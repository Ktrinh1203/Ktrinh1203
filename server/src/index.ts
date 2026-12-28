import { env } from './config/env.js';
import { createApp } from './app.js';
import {
  ensureDbRecovery,
  isPrismaConnectionError,
  prisma,
  shutdownPrisma,
} from './lib/prisma.js';
import { commandTracker } from './modules/devices/device-protocol.js';
import { reconcileDevicesOnStartup } from './modules/devices/devices.service.js';
import {
  attachHardwareWebSocketServer,
  closeAllHardwareWsConnections,
  stopWsHeartbeatSweeper,
} from './modules/devices/hardware.ws.js';
import { validateStateStoreStartup } from './modules/state-store/state-store.config.js';
import { getStateStoreConfig } from './modules/state-store/state-store.registry.js';

const SHUTDOWN_TIMEOUT_MS = 5000;

async function boot() {
  const startupResult = await validateStateStoreStartup(prisma, getStateStoreConfig());
  if (startupResult.backend !== 'json') {
    console.log(
      `[state-store] initialized backend=${startupResult.backend} verifiedTables=${startupResult.verifiedTables.length}`,
    );
  }

  try {
    const reconciled = await reconcileDevicesOnStartup();
    if (reconciled.resetCount > 0) {
      console.log(`[devices] reconciled ${reconciled.resetCount} stale device(s) on startup`);
    }
  } catch (err) {
    if (isPrismaConnectionError(err)) {
      console.warn(
        '[devices] startup reconciliation deferred: database unavailable, triggering background recovery',
      );
      void ensureDbRecovery();
    } else {
      console.error('[devices] startup reconciliation failed', err);
    }
  }

  const app = createApp();

  const server = app.listen(env.PORT, env.HOST, () => {
    console.log(
      `[server] PBL4_Web API listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`,
    );
    console.log(
      `[server] Hardware WebSocket gateway ready at ws://${env.HOST}:${env.PORT}/ws/hardware`,
    );
  });

  attachHardwareWebSocketServer(server);

  // Periodically purge expired sessions.
  const cleanup = setInterval(
    () => {
      prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch((err) => {
        if (isPrismaConnectionError(err)) {
          void ensureDbRecovery();
        }
        console.error('[server] session cleanup failed', err);
      });
    },
    60 * 60 * 1000,
  );
  cleanup.unref();

  let shuttingDown = false;

  async function shutdown(signal: string) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[server] ${signal} received, shutting down`);

    clearInterval(cleanup);
    stopWsHeartbeatSweeper();
    closeAllHardwareWsConnections();
    commandTracker.dispose();

    const closeServerPromise = new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    let serverTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        closeServerPromise,
        new Promise<void>((resolve) => {
          serverTimeout = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
          serverTimeout.unref?.();
        }),
      ]);
    } finally {
      if (serverTimeout !== undefined) {
        clearTimeout(serverTimeout);
      }
    }

    let prismaTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        shutdownPrisma(),
        new Promise<void>((resolve) => {
          prismaTimeout = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
          prismaTimeout.unref?.();
        }),
      ]);
    } finally {
      if (prismaTimeout !== undefined) {
        clearTimeout(prismaTimeout);
      }
    }

    process.exit(0);
  }
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

boot().catch((err) => {
  console.error('[server] fatal startup failure', err);
  process.exit(1);
});
