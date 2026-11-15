// Unit tests for the Meteomatics client and parser. All responses are labelled fixtures (helpers/meteomaticsSample.js).
import { describe, expect, it } from 'vitest';
import {
  MeteomaticsError, buildForecastUrl, fetchForecast, localDateOf, outlookWindow, parseForecast,
} from '../src/integrations/meteomatics/meteomatics.js';
import { fakeFetch, fixtureForecastResponse } from './helpers/meteomaticsSample.js';

const NOW = Date.parse('2026-11-14T14:25:00Z'); // 20:25 on 14 Nov in Bangladesh
const win = outlookWindow(NOW);
const good = () => fixtureForecastResponse({ from: win.from, to: win.to });
const noSleep = async () => {};

describe('outlookWindow', () => {
  it('covers 7 Bangladesh days starting today with 169 hourly points', () => {
    expect(win).toMatchObject({ firstLocalDate: '2026-11-14', lastLocalDate: '2026-11-20', from: '2026-11-13T18:00:00Z', to: '2026-11-20T18:00:00Z', points: 169 });
  });
  it('uses the Bangladesh date, which is already tomorrow after 18:00 UTC', () => {
    const late = outlookWindow(Date.parse('2026-11-14T18:30:00Z')); // 00:30 on 15 Nov in Bangladesh
    expect(late.firstLocalDate).toBe('2026-11-15');
    expect(late.from).toBe('2026-11-14T18:00:00Z');
    expect(localDateOf(Date.parse('2026-11-14T17:59:00Z'))).toBe('2026-11-14');
  });
  it('rejects a bad time or day count', () => {
    expect(() => outlookWindow(NaN)).toThrow(MeteomaticsError);
    expect(() => outlookWindow(NOW, 0)).toThrow(/days/);
    expect(() => outlookWindow(NOW, 15)).toThrow(/days/);
  });
});

describe('buildForecastUrl', () => {
  it('builds the documented URL and never contains a login', () => {
    const url = buildForecastUrl({ from: win.from, to: win.to, latitude: 24.37, longitude: 88.6 });
    expect(url).toBe('https://api.meteomatics.com/2026-11-13T18:00:00Z--2026-11-20T18:00:00Z:PT1H/precip_1h:mm,t_2m:C/24.37,88.6/json');
    expect(url).not.toMatch(/@|password|username/i);
  });
  it('rejects bad times and coordinates', () => {
    expect(() => buildForecastUrl({ from: '2026-11-13', to: win.to, latitude: 24, longitude: 88 })).toThrow(/whole-hour/);
    expect(() => buildForecastUrl({ from: win.to, to: win.from, latitude: 24, longitude: 88 })).toThrow(/from <= to/);
    expect(() => buildForecastUrl({ from: win.from, to: win.to, latitude: 91, longitude: 88 })).toThrow(/latitude/);
    expect(() => buildForecastUrl({ from: win.from, to: win.to, latitude: NaN, longitude: 88 })).toThrow(/latitude/);
  });
});

describe('parseForecast', () => {
  it('returns one row per hour', () => {
    const rows = parseForecast(good(), win);
    expect(rows).toHaveLength(169);
    expect(rows[0]).toEqual({ date: '2026-11-13T18:00:00Z', precipMm: 0, t2mC: 20 });
  });
  it('turns null, negative, implausible and out-of-range values into null, never zero', () => {
    const json = fixtureForecastResponse({
      from: win.from, to: win.to,
      precipFor: (d, i) => (i in { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1 } ? [null, -1, 301, 300, 0.5][i] : 0),
      tempFor: (d, i) => (i < 4 ? [null, 61, -61, 60][i] : 20),
    });
    const rows = parseForecast(json, win);
    expect(rows.slice(0, 5).map((r) => r.precipMm)).toEqual([null, null, null, 300, 0.5]);
    expect(rows.slice(0, 4).map((r) => r.t2mC)).toEqual([null, null, null, 60]);
  });
  it.each([
    ['a non-OK status', (j) => { j.status = 'ERROR'; }, /status/],
    ['no data array', (j) => { delete j.data; }, /no "data"/],
    ['a missing parameter', (j) => { j.data.pop(); }, /t_2m:C/],
    ['a duplicated parameter block', (j) => { j.data.push(j.data[0]); }, /exactly one/],
    ['a gap (one hour missing)', (j) => { j.data[0].coordinates[0].dates.splice(50, 1); }, /gaps or extras/],
    ['an extra hour', (j) => { j.data[0].coordinates[0].dates.push({ date: '2026-11-20T19:00:00Z', value: 0 }); }, /gaps or extras/],
    ['a wrong first date', (j) => { j.data[1].coordinates[0].dates[0].date = '2026-11-13T19:00:00Z'; }, /expected 2026-11-13T18/],
    ['a duplicated date', (j) => { j.data[0].coordinates[0].dates[10].date = j.data[0].coordinates[0].dates[9].date; }, /expected/],
    ['a text value', (j) => { j.data[0].coordinates[0].dates[3].value = '0.0'; }, /number or null/],
    ['two coordinate blocks', (j) => { j.data[0].coordinates.push(j.data[0].coordinates[0]); }, /one coordinate/],
  ])('refuses %s', (_label, mutate, pattern) => {
    const json = good();
    mutate(json);
    expect(() => parseForecast(json, win)).toThrow(pattern);
  });
  it('refuses something that is not an object', () => {
    expect(() => parseForecast(null, win)).toThrow(/not a JSON object/);
  });
});

describe('fetchForecast', () => {
  const args = (fetchImpl) => ({ username: 'user', password: 'secret-pw', latitude: 24.37, longitude: 88.6, window: win, fetchImpl, sleep: noSleep });

  it('sends the login in the Authorization header only, and returns parsed rows', async () => {
    const f = fakeFetch({ body: good() });
    const out = await fetchForecast(args(f));
    expect(out.rows).toHaveLength(169);
    expect(out.generatedAt).toBe('2026-11-14T14:25:45Z');
    expect(f.calls[0].options.headers.Authorization).toBe(`Basic ${Buffer.from('user:secret-pw').toString('base64')}`);
    expect(f.calls[0].url).not.toContain('secret-pw');
    expect(out.url).not.toContain('secret-pw');
  });
  it('retries a 503 and then succeeds', async () => {
    const f = fakeFetch({ status: 503 }, { body: good() });
    expect((await fetchForecast(args(f))).rows).toHaveLength(169);
    expect(f.calls).toHaveLength(2);
  });
  it('retries a network error and then succeeds', async () => {
    const f = fakeFetch(new TypeError('fetch failed'), { body: good() });
    expect((await fetchForecast(args(f))).rows).toHaveLength(169);
  });
  it('gives up after the retries on a persistent 503', async () => {
    const f = fakeFetch({ status: 503 });
    await expect(fetchForecast(args(f))).rejects.toThrow(/HTTP 503/);
    expect(f.calls).toHaveLength(3);
  });
  it('does not retry a refused login (401) or access (403)', async () => {
    for (const status of [401, 403]) {
      const f = fakeFetch({ status });
      await expect(fetchForecast(args(f))).rejects.toThrow(/refused/);
      expect(f.calls).toHaveLength(1);
    }
  });
  it('does not retry a response the parser refuses', async () => {
    const bad = good();
    bad.status = 'ERROR';
    const f = fakeFetch({ body: bad });
    await expect(fetchForecast(args(f))).rejects.toThrow(/status/);
    expect(f.calls).toHaveLength(1);
  });
  it('refuses to run without credentials and makes no request', async () => {
    const f = fakeFetch({ body: good() });
    await expect(fetchForecast({ ...args(f), password: '' })).rejects.toThrow(/credentials/);
    expect(f.calls).toHaveLength(0);
  });
});
