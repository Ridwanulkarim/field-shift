// API tests for GET /api/districts/:slug/outlook. The service gets a fake fetch; no network is used.
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { outlookWindow } from '../src/integrations/meteomatics/meteomatics.js';
import { createOutlookService } from '../src/services/outlookService.js';
import { fakeFetch, fixtureForecastResponse } from './helpers/meteomaticsSample.js';

const NOW = Date.parse('2026-11-14T14:25:00Z');
const win = outlookWindow(NOW);
const config = loadConfig({ METEOMATICS_USERNAME: 'u', METEOMATICS_PASSWORD: 'secret-pw' });
const appWith = (fetchImpl, cfg = config) => createApp(cfg, { outlookService: createOutlookService({ config: cfg, fetchImpl, now: () => NOW, snapshotDir: '/nonexistent-folder', sleep: async () => {} }) });

describe('config', () => {
  it('reads the Meteomatics login from the environment and defaults to none', () => {
    expect(config).toMatchObject({ meteomaticsUsername: 'u', meteomaticsPassword: 'secret-pw', meteomaticsTimeoutMs: 30000 });
    expect(loadConfig({})).toMatchObject({ meteomaticsUsername: '', meteomaticsPassword: '' });
    expect(() => loadConfig({ METEOMATICS_TIMEOUT_MS: 'abc' })).toThrow(/METEOMATICS_TIMEOUT_MS/);
  });
});

describe('GET /api/districts/:slug/outlook', () => {
  it('returns the 7-day outlook with provenance and never the password', async () => {
    const f = fakeFetch({ body: fixtureForecastResponse({ from: win.from, to: win.to }) });
    const res = await request(appWith(f)).get('/api/districts/rajshahi/outlook');
    expect(res.status).toBe(200);
    expect(res.body.days).toHaveLength(7);
    expect(res.body.summary).toMatchObject({ days: 7, totalMm: 0, rainDays: 0, wettestDay: null });
    expect(res.body.provenance).toMatchObject({ dataStatus: 'live', usedForDecision: false, isSynthetic: false });
    expect(res.headers['cache-control']).toMatch(/max-age/);
    expect(res.text).not.toContain('secret-pw');
  });

  it('answers 404 in the standard error shape for an unknown district', async () => {
    const res = await request(appWith(fakeFetch({ status: 503 }))).get('/api/districts/atlantis/outlook');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('DISTRICT_NOT_FOUND');
  });

  it('answers 503 OUTLOOK_UNAVAILABLE when the live request fails and nothing is saved', async () => {
    const res = await request(appWith(fakeFetch({ status: 503 }))).get('/api/districts/rajshahi/outlook');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('OUTLOOK_UNAVAILABLE');
    expect(res.text).not.toContain('secret-pw');
  });

  it('answers 503 and touches no network when no login is configured', async () => {
    const f = fakeFetch({ body: fixtureForecastResponse({ from: win.from, to: win.to }) });
    const res = await request(appWith(f, loadConfig({}))).get('/api/districts/rajshahi/outlook');
    expect(res.status).toBe(503);
    expect(f.calls).toHaveLength(0);
  });
});
