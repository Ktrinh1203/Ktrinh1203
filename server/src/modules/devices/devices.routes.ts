import { timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { unauthorized } from '../../lib/errors.js';
import { getAuth, requireAuth } from '../../middleware/auth.js';
import {
  bleSyncSchema,
  captureSessionSchema,
  createDeviceSchema,
  deviceCommandSchema,
  gatewayVerifyAuthSchema,
  ingestAlertSchema,
  ingestCommandAckSchema,
  ingestEpochSchema,
  ingestHeartbeatSchema,
  ingestSamplesSchema,
  ingestTelemetrySchema,
  simulateDeviceSchema,
  updateDeviceSchema,
} from './devices.schemas.js';
import * as devicesService from './devices.service.js';

const uuidParamSchema = z.string().uuid('ID thiết bị không hợp lệ');
const commandIdParamSchema = z.string().trim().min(1, 'commandId không hợp lệ').max(120);

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function requireNodeRedSecret(req: Request, _res: Response, next: NextFunction): void {
  const provided = req.header('x-nodered-secret')?.trim();
  if (!provided || !timingSafeSecretEqual(provided, env.NODERED_INGEST_SECRET)) {
    next(unauthorized('Missing or invalid x-nodered-secret header'));
    return;
  }
  next();
}

function extractIngestHeaders(req: Request) {
  return {
    nodeRedSecret: req.header('x-nodered-secret') ?? undefined,
    deviceKey: req.header('x-device-key') ?? undefined,
  };
}

function extractBodyDeviceCode(body: unknown): string | undefined {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const code = (body as Record<string, unknown>).deviceCode;
    if (typeof code === 'string' && code.trim().length > 0) return code.trim();
  }
  return undefined;
}

/**
 * Hardware & Node-RED gateway ingestion router.
 * MUST be mounted BEFORE `csrfProtection` in `app.ts` because external IoT gateways
 * authenticate via `x-nodered-secret` or `x-device-key` rather than session cookies.
 */
export const devicesIngestRouter = Router();

devicesIngestRouter.post('/telemetry', async (req, res) => {
  const auth = await devicesService.authenticateIngestRequest({
    ...extractIngestHeaders(req),
    deviceCodeHint: extractBodyDeviceCode(req.body),
  });
  const input = ingestTelemetrySchema.parse(req.body);

  const result = await devicesService.ingestTelemetry({
    flatFields: input,
    telemetry: input.telemetry,
    gatewayBootId: input.gatewayBootId,
    sessionSeq: input.sessionSeq,
    source: input.source ?? (auth.authMode === 'nodered' ? 'NODERED_HTTP' : 'DEVICE_HTTP'),
    ipAddress: req.ip,
    authenticatedDevice: auth.authenticatedDevice,
  });

  res.json(result);
});

devicesIngestRouter.post('/samples', async (req, res) => {
  const auth = await devicesService.authenticateIngestRequest({
    ...extractIngestHeaders(req),
    deviceCodeHint: extractBodyDeviceCode(req.body),
  });
  const input = ingestSamplesSchema.parse(req.body);

  const result = await devicesService.ingestSamples({
    deviceId: input.deviceId,
    deviceCode: input.deviceCode,
    gatewayBootId: input.gatewayBootId,
    sessionSeq: input.sessionSeq,
    montage: input.montage,
    sampleRateSps: input.sampleRateSps,
    channels: input.channels,
    samples: input.samples,
    source: input.source ?? (auth.authMode === 'nodered' ? 'NODERED_HTTP' : 'DEVICE_HTTP'),
    ipAddress: req.ip,
    authenticatedDevice: auth.authenticatedDevice,
  });

  res.json(result);
});

devicesIngestRouter.post('/alert', async (req, res) => {
  const auth = await devicesService.authenticateIngestRequest({
    ...extractIngestHeaders(req),
    deviceCodeHint: extractBodyDeviceCode(req.body),
  });
  const input = ingestAlertSchema.parse(req.body);

  const result = await devicesService.ingestAlert(input, auth.authenticatedDevice);
  res.json(result);
});

devicesIngestRouter.post('/epoch', async (req, res) => {
  const auth = await devicesService.authenticateIngestRequest({
    ...extractIngestHeaders(req),
    deviceCodeHint: extractBodyDeviceCode(req.body),
  });
  const input = ingestEpochSchema.parse(req.body);

  const result = await devicesService.ingestEpoch(input, auth.authenticatedDevice);
  res.json(result);
});

devicesIngestRouter.post('/command-ack', requireNodeRedSecret, async (req, res) => {
  const input = ingestCommandAckSchema.parse(req.body);
  const result = await devicesService.handleIngestCommandAck(input);
  res.json(result);
});

devicesIngestRouter.post('/heartbeat', requireNodeRedSecret, async (req, res) => {
  const input = ingestHeartbeatSchema.parse(req.body);
  const result = await devicesService.handleIngestHeartbeat({
    ...input,
    ipAddress: input.ipAddress ?? req.ip,
  });
  res.json(result);
});

/**
 * Hardware device management router (`/api/devices/*`).
 */
export const devicesRouter = Router();

// Gateway credential verification uses x-nodered-secret rather than a browser user session.
devicesRouter.post('/gateway/verify-auth', requireNodeRedSecret, async (req, res) => {
  const input = gatewayVerifyAuthSchema.parse(req.body);
  const result = await devicesService.verifyGatewayDeviceAuth(input);
  res.status(result.verified ? 200 : 401).json({
    ok: result.verified,
    ...result,
  });
});

devicesRouter.use(requireAuth);

devicesRouter.get('/', async (req, res) => {
  const auth = getAuth(req);
  const data = await devicesService.listDevicesDashboard(auth.userId, auth.role);
  res.json(data);
});

devicesRouter.post('/', async (req, res) => {
  const auth = getAuth(req);
  const input = createDeviceSchema.parse(req.body);
  const result = await devicesService.registerDevice(auth.userId, input);
  res.status(201).json(result);
});

devicesRouter.patch('/:id', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const input = updateDeviceSchema.parse(req.body);
  const result = await devicesService.updateDevice(auth.userId, auth.role, deviceId, input);
  res.json(result);
});

devicesRouter.delete('/:id', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  await devicesService.deleteDevice(auth.userId, auth.role, deviceId);
  res.status(204).send();
});

devicesRouter.get('/:id/telemetry', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
  const limit = Number.isFinite(rawLimit) ? rawLimit : 100;
  const result = await devicesService.getDeviceTelemetry(auth.userId, auth.role, deviceId, limit);
  res.json(result);
});

devicesRouter.get('/:id/diagnostics', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const result = await devicesService.getDeviceDiagnostics(auth, deviceId);
  res.json(result);
});

devicesRouter.get('/:id/commands/:commandId', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const commandId = commandIdParamSchema.parse(req.params.commandId);
  const result = await devicesService.getDeviceCommandStatus(
    auth.userId,
    auth.role,
    deviceId,
    commandId,
  );
  res.json(result);
});

devicesRouter.post('/:id/command', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const input = deviceCommandSchema.parse(req.body);
  const result = await devicesService.sendDeviceCommand(
    auth.userId,
    auth.role,
    deviceId,
    input.command,
  );
  res.json(result);
});

devicesRouter.post('/:id/simulate', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const input = simulateDeviceSchema.parse(req.body ?? {});
  const result = await devicesService.simulateDeviceBurst(
    auth.userId,
    auth.role,
    deviceId,
    input.scenario,
  );
  res.json(result);
});

devicesRouter.post('/:id/alerts/:alertId/ack', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const alertId = uuidParamSchema.parse(req.params.alertId);
  const result = await devicesService.acknowledgeAlert(auth.userId, auth.role, deviceId, alertId);
  res.json(result);
});

devicesRouter.post('/:id/sessions/capture', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const input = captureSessionSchema.parse(req.body ?? {});
  const result = await devicesService.captureRecordingSession(
    auth.userId,
    auth.role,
    deviceId,
    input,
  );
  res.status(201).json(result);
});

devicesRouter.post('/:id/ble-sync', async (req, res) => {
  const auth = getAuth(req);
  const deviceId = uuidParamSchema.parse(req.params.id);
  const input = bleSyncSchema.parse(req.body ?? {});
  const result = await devicesService.syncBleFieldBatch(
    auth.userId,
    auth.role,
    deviceId,
    input,
  );
  res.json(result);
});
