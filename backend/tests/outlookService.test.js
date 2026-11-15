// Tests for the outlook service and the snapshot store: live, memory cache, saved snapshot, and every "unavailable" path.
// Responses and snapshots are labelled fixtures; no network is used.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildOutlookFile, loadOutlookFile, validateOutlookFile, writeOutlookFile } from '../src/data/outlookStore.js';
import { DISTRICTS } from '../src/data/reference/districts.js';
import { PARAMETERS, outlookWindow, parseForecast } from '../src/integrations/meteomatics/meteomatics.js';
import { createOutlookService, SNAPSHOT_MAX_AGE_MS } from '../src/services/outlookService.js';
import { fakeFetch, fixtureForecastResponse } from './helpers/meteomaticsSample.js';

const NOW = Date.parse('2026-11-14T14:25:00Z');
const win = outlookWindow(NOW);
const login = { meteomaticsUsername: 'u', meteomaticsPassword: 'secret-pw' };
const body = (extra = {}) => fixtureForecastResponse({
  from: win.from, to: win.to,
  // 25.3 mm in total on 20 Nov Bangladesh time: one hour of rain stamped 2026-11-20T10:00Z, which is the hour ending 16:00 local
  precipFor: (d) => (d === '2026-11-20T10:00:00Z' ? 25.3 : 0),
  ...extra,
});
const rajshahi = DISTRICTS.find((d) => d.slug === 'rajshahi');
const noSleep = async () => {};

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlook-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

function saveSnapshot({ retrievedAt = '2026-11-14T08:00:00.000Z', window = win, mutate } = {}) {
  const rows = parseForecast(fixtureForecastResponse({ from: window.from, to: window.to }), window);
  const file = buildOutlookFile({
    district: rajshahi,
    rows,
    provenance: { source: 'Meteomatics Weather API', isSynthetic: false, retrievedAt, generatedAt: retrievedAt, parameters: [...PARAMETERS], request: { url: 'https://example.test/x', from: window.from, to: window.to } },
  });
  if (mutate) mutate(file);
  writeOutlookFile(file, dir);
  return file;
}

const make = (overrides = {}) => createOutlookService({ config: login, now: () => NOW, snapshotDir: dir, sleep: noSleep, ...overrides });

describe('live forecast', () => {
  it('returns 7 Bangladesh days with a summary and honest provenance', async () => {
    const f = fakeFetch({ body: body() });
    const r = await make({ fetchImpl: f }).get('rajshahi');
    expect(r.days).toHaveLength(7);
    expect(r.days[0].date).toBe('2026-11-14');
    expect(r.days[6]).toMatchObject({ date: '2026-11-20', precipMm: 25.3 });
    expect(r.summary).toMatchObject({ totalMm: 25.3, rainDays: 1, wettestDay: { date: '2026-11-20', precipMm: 25.3 } });
    expect(r.point).toEqual({ latitude: 24.37, longitude: 88.6 });
    expect(r.provenance).toMatchObject({ dataStatus: 'live', isSynthetic: false, usedForDecision: false, ageHours: 0, generatedAt: '2026-11-14T14:25:45Z' });
    expect(r.provenance.credit).toMatch(/not NASA data/);
    expect(JSON.stringify(r)).not.toContain('secret-pw');
  });

  it('remembers a live answer for the cache time, then asks again', async () => {
    const f = fakeFetch({ body: body() });
    let t = NOW;
    const svc = make({ fetchImpl: f, now: () => t, ttlMs: 1000 });
    await svc.get('rajshahi');
    await svc.get('rajshahi');
    expect(f.calls).toHaveLength(1);
    t += 2000;
    await svc.get('rajshahi');
    expect(f.calls).toHaveLength(2);
  });

  it('makes one upstream call for simultaneous requests', async () => {
    const f = fakeFetch({ body: body() });
    const svc = make({ fetchImpl: f });
    await Promise.all([svc.get('rajshahi'), svc.get('rajshahi'), svc.get('rajshahi')]);
    expect(f.calls).toHaveLength(1);
  });

  it('asks for the point of the district asked for', async () => {
    const f = fakeFetch({ body: body() });
    await make({ fetchImpl: f }).get('sylhet');
    expect(f.calls[0].url).toContain('/24.9,91.87/json');
  });
});

describe('saved snapshot fallback', () => {
  it('serves a snapshot labelled cached, with its age, when the live request fails', async () => {
    saveSnapshot({ retrievedAt: '2026-11-14T08:25:00.000Z' }); // 6 h before NOW
    const f = fakeFetch({ status: 503 });
    const r = await make({ fetchImpl: f }).get('rajshahi');
    expect(r.provenance).toMatchObject({ dataStatus: 'cached', ageHours: 6, isSynthetic: false, retrievedAt: '2026-11-14T08:25:00.000Z' });
    expect(r.provenance.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.days).toHaveLength(7);
  });

  it('drops days that are already past when the snapshot is from yesterday', async () => {
    saveSnapshot({ retrievedAt: '2026-11-14T08:25:00.000Z' }); // first day is 14 Nov
    const later = NOW + 24 * 3600 * 1000; // 15 Nov 14:25 UTC (age 30 h): the 14th is now past
    const r = await make({ fetchImpl: fakeFetch({ status: 503 }), now: () => later }).get('rajshahi');
    expect(r.days[0].date).toBe('2026-11-15');
    expect(r.days).toHaveLength(6);
  });

  it('refuses a snapshot older than 48 hours', async () => {
    saveSnapshot({ retrievedAt: new Date(NOW - SNAPSHOT_MAX_AGE_MS - 3600000).toISOString() });
    await expect(make({ fetchImpl: fakeFetch({ status: 503 }) }).get('rajshahi')).rejects.toMatchObject({ status: 503, code: 'OUTLOOK_UNAVAILABLE' });
  });

  it('refuses a fresh-looking snapshot whose forecast days are all in the past', async () => {
    saveSnapshot({ window: outlookWindow(NOW - 10 * 86400 * 1000), retrievedAt: '2026-11-14T08:25:00.000Z' }); // consistent file, but it covers 4-10 Nov
    const err = await make({ fetchImpl: fakeFetch({ status: 503 }) }).get('rajshahi').catch((e) => e);
    expect(err).toMatchObject({ status: 503, code: 'OUTLOOK_UNAVAILABLE' });
    expect(err.message).toMatch(/already past/);
  });

  it('ignores a snapshot that was edited by hand', async () => {
    saveSnapshot({ mutate: (file) => { file.rows[5][1] = 99; } });
    await expect(make({ fetchImpl: fakeFetch({ status: 503 }) }).get('rajshahi')).rejects.toMatchObject({ code: 'OUTLOOK_UNAVAILABLE' });
  });
});

describe('unavailable and special modes', () => {
  it('answers 503 OUTLOOK_UNAVAILABLE with the reasons, not a fake forecast, when there is neither live nor saved data', async () => {
    const err = await make({ fetchImpl: fakeFetch({ status: 503 }) }).get('rajshahi').catch((e) => e);
    expect(err).toMatchObject({ status: 503, code: 'OUTLOOK_UNAVAILABLE' });
    expect(err.message).toMatch(/live request failed/);
    expect(err.message).toMatch(/no usable saved forecast/);
    expect(err.message).not.toContain('secret-pw');
  });

  it('makes no network request without credentials, and uses a snapshot if there is one', async () => {
    saveSnapshot();
    const f = fakeFetch({ body: body() });
    const r = await make({ config: {}, fetchImpl: f }).get('rajshahi');
    expect(f.calls).toHaveLength(0);
    expect(r.provenance.dataStatus).toBe('cached');
  });

  it('makes no network request in offline mode even with credentials', async () => {
    const f = fakeFetch({ body: body() });
    await expect(make({ config: { ...login, offline: true }, fetchImpl: f }).get('rajshahi')).rejects.toMatchObject({ code: 'OUTLOOK_UNAVAILABLE' });
    expect(f.calls).toHaveLength(0);
  });

  it('answers 404 for an unknown district', async () => {
    await expect(make({ fetchImpl: fakeFetch({ body: body() }) }).get('atlantis')).rejects.toMatchObject({ status: 404, code: 'DISTRICT_NOT_FOUND' });
  });
});

describe('outlook snapshot files', () => {
  it('round-trips and validates', () => {
    saveSnapshot();
    const { file, rows } = loadOutlookFile('rajshahi', dir);
    expect(rows).toHaveLength(169);
    expect(validateOutlookFile(file, 'rajshahi')).toEqual([]);
  });
  it('rejects a synthetic, wrong-district, gapped or missing file', () => {
    const file = saveSnapshot();
    expect(validateOutlookFile({ ...file, provenance: { ...file.provenance, isSynthetic: true } }, 'rajshahi').join()).toMatch(/isSynthetic/);
    expect(validateOutlookFile(file, 'dhaka').join()).toMatch(/district.slug/);
    const gapped = { ...file, rows: file.rows.filter((_, i) => i !== 40) };
    expect(validateOutlookFile(gapped, 'rajshahi').join()).toMatch(/one hour after/);
    expect(() => loadOutlookFile('dhaka', dir)).toThrow(/No saved forecast/);
  });
});
