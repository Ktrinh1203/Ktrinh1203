import { Router } from 'express';
import { z } from 'zod';
import { getAuth, requireAuth } from '../../middleware/auth.js';
import {
  createNeuralSampleSchema,
  exportNeuralDbQuerySchema,
  listNeuralSamplesQuerySchema,
  verifyNeuralSampleSchema,
} from './neural-db.schemas.js';
import * as neuralDbService from './neural-db.service.js';

export const neuralDbRouter = Router();

neuralDbRouter.use(requireAuth);

neuralDbRouter.get('/stats', async (req, res) => {
  const auth = getAuth(req);
  const stats = await neuralDbService.getNeuralDbStats(auth.userId, auth.role);
  res.json(stats);
});

neuralDbRouter.get('/samples', async (req, res) => {
  const auth = getAuth(req);
  const query = listNeuralSamplesQuerySchema.parse(req.query);
  const compact = req.query.compact === '1' || req.query.compact === 'true';
  const samples = await neuralDbService.listNeuralSamples(auth.userId, auth.role, {
    ...query,
    compact,
  });
  res.json({ samples });
});

neuralDbRouter.get('/samples/:id', async (req, res) => {
  const auth = getAuth(req);
  const sampleId = z.string().uuid().parse(req.params.id);
  const sample = await neuralDbService.getNeuralSampleById(auth.userId, sampleId, auth.role);
  res.json({ sample });
});

neuralDbRouter.post('/samples', async (req, res) => {
  const auth = getAuth(req);
  const input = createNeuralSampleSchema.parse(req.body);
  const sample = await neuralDbService.createNeuralSample(auth.userId, input);
  res.status(201).json({ sample });
});

neuralDbRouter.patch('/samples/:id/verify', async (req, res) => {
  const auth = getAuth(req);
  const sampleId = z.string().uuid().parse(req.params.id);
  const input = verifyNeuralSampleSchema.parse(req.body ?? {});
  const sample = await neuralDbService.verifyNeuralSample(auth.userId, sampleId, input);
  res.json({ sample });
});

neuralDbRouter.get('/export', async (req, res) => {
  const auth = getAuth(req);
  const query = exportNeuralDbQuerySchema.parse(req.query);
  const exported = await neuralDbService.exportNeuralDataset(auth.userId, auth.role, query);
  res.setHeader('Content-Type', exported.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
  res.setHeader('X-NeuroLink-Eligibility-Policy', exported.eligibilityMeta.policyVersion);
  res.setHeader('X-NeuroLink-Eligibility-Enforced', 'true');
  res.setHeader('X-NeuroLink-Eligible-Count', String(exported.eligibilityMeta.eligibleCount));
  res.setHeader('X-NeuroLink-Excluded-Count', String(exported.eligibilityMeta.excludedCount));
  if (exported.eligibilityMeta.exclusionSummary) {
    res.setHeader('X-NeuroLink-Exclusion-Summary', exported.eligibilityMeta.exclusionSummary);
  }
  if (exported.hasMixedSchemas) {
    res.setHeader('X-NeuroLink-Mixed-Schemas', 'true');
    res.setHeader('X-NeuroLink-Schemas', exported.distinctSchemas.join(','));
  }
  res.send(exported.body);
});
