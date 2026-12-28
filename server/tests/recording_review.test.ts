import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { csrfProtection } from '../src/middleware/csrf.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { qeegRouter } from '../src/modules/qeeg/qeeg.routes.js';

const app = express();
app.use((req, _res, next) => {
  if (req.get('x-test-user')) {
    Object.assign(req, { auth: { userId: 'test', session: { csrfToken: 'test-csrf' } } });
  }
  next();
});
app.use(csrfProtection, qeegRouter, errorHandler);
const route = '/review-recording';
const upload = () => request(app).post(route).set('x-test-user', '1').set('x-csrf-token', 'test-csrf')
  .attach('recording', Buffer.from('test-samples'), 'private-filename.csv');
const result = {
  model: 'M63.3-StudentV2-f0-6501+6502', sampleCount: 30000, clock: 'SAMPLE',
  quality: Array(24).fill(true), status: 'REVIEW', reviewSeconds: [120],
};
afterEach(() => { vi.unstubAllGlobals(); });

describe('EEG recording review', () => {
  it('requires both session and CSRF', async () => {
    await request(app).post(route).expect(401);
    await request(app).post(route).set('x-test-user', '1').expect(403);
  });

  it('passes only samples and returns a no-store review', async () => {
    const proxy = vi.fn(async (_url: string, _options: RequestInit) => Response.json(result));
    vi.stubGlobal('fetch', proxy);
    const res = await upload().expect(200);
    expect(res.body).toEqual(result);
    expect(res.headers['cache-control']).toBe('no-store');
    const [url, options] = proxy.mock.calls[0]!;
    expect(url).toMatch(/\/api\/qeeg\/review-recording$/);
    expect(Buffer.from(options.body as Uint8Array).toString()).toBe('test-samples');
    expect(JSON.stringify(options.headers)).not.toContain('private-filename');
  });

  it('rejects invalid times, fallback models and inconsistent decisions', async () => {
    for (const payload of [{ ...result, reviewSeconds: [125] }, { ...result, model: 'demo' },
      { ...result, quality: Array(24).fill(false) }, { ...result, status: 'NO_MARK' }]) {
      vi.stubGlobal('fetch', async () => Response.json(payload));
      await upload().expect(502);
    }
  });

  it('does not echo the original signal in upstream errors', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ detail: 'private-samples' }, { status: 422 }));
    const res = await upload().expect(422);
    expect(res.text).not.toContain('private-samples');
  });
});
