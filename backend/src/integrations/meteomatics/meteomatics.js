// Client and strict parser for the Meteomatics Weather API, used ONLY for the "rain forecast, next 7 days" outlook.
//
//   Service:  Meteomatics (commercial). This is a weather-MODEL FORECAST. It is not NASA data and not a measurement, and the
//             planting-window decision never uses it. Credit Meteomatics wherever it is shown.
//   Request:  https://api.meteomatics.com/<from>--<to>:PT1H/<parameters>/<lat>,<lon>/json   (HTTP Basic login)
//   Verified: by the team's probe (HTTP 200, shape below) and the Meteomatics docs (getting-started, appendix):
//               { status: 'OK', dateGenerated, data: [ { parameter, coordinates: [ { lat, lon, dates: [ { date, value } ] } ] } ] }
//             Times are UTC. Interval parameters are "right-aligned": precip_1h at time T is the rain in the hour ENDING at T.
//   Point:    one latitude/longitude (the district centre), not an area and not a farm.
//
// Every parser here is strict: anything unexpected is REFUSED with an error that says what was wrong, never guessed.
// Missing, negative or implausible values become null, never zero.

export const METEOMATICS_BASE = 'https://api.meteomatics.com';
export const PRECIP_PARAM = 'precip_1h:mm';
export const TEMP_PARAM = 't_2m:C';
export const PARAMETERS = Object.freeze([PRECIP_PARAM, TEMP_PARAM]);
export const FORECAST_DAYS = 7;
export const DHAKA_OFFSET_MS = 6 * 3600 * 1000; // Bangladesh Standard Time is UTC+6, no daylight saving
export const MAX_MM_PER_HOUR = 300; // above this a value is implausible and becomes missing
export const TEMP_RANGE_C = Object.freeze([-60, 60]);
export const CREDIT = 'Meteomatics Weather API (commercial weather-model forecast; not NASA data)';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const HOUR_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/;

export class MeteomaticsError extends Error {
  constructor(message, { retryable = false, fatal = false } = {}) {
    super(message);
    this.name = 'MeteomaticsError';
    this.retryable = retryable;
    this.fatal = fatal;
  }
}

const isoHour = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';

// The calendar date in Bangladesh (UTC+6) of a moment given in epoch milliseconds.
export const localDateOf = (ms) => new Date(ms + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
export const addDaysIso = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// The hourly range to request so that `days` whole Bangladesh days are covered, starting with today (Bangladesh date).
// Day D runs from D 00:00 (= D-1 18:00 UTC) to D+1 00:00. Rain values are right-aligned, so the 24 values of a day are the ones
// stamped D-1 19:00 UTC .. D 18:00 UTC; the request starts one hour earlier (D-1 18:00 UTC) so the first day also gets its
// 00:00 temperature. That first rain value belongs to the previous day and is ignored when summing.
export function outlookWindow(nowMs, days = FORECAST_DAYS) {
  if (!Number.isFinite(nowMs)) throw new MeteomaticsError('A valid current time is required.', { fatal: true });
  if (!Number.isInteger(days) || days < 1 || days > 14) throw new MeteomaticsError('days must be a whole number from 1 to 14.', { fatal: true });
  const firstLocalDate = localDateOf(nowMs);
  const day0 = Date.parse(`${firstLocalDate}T00:00:00Z`);
  const fromMs = day0 - DHAKA_OFFSET_MS;
  const toMs = day0 + days * DAY_MS - DHAKA_OFFSET_MS;
  return {
    firstLocalDate,
    lastLocalDate: addDaysIso(firstLocalDate, days - 1),
    days,
    from: isoHour(fromMs),
    to: isoHour(toMs),
    points: (toMs - fromMs) / HOUR_MS + 1,
  };
}

// ---- request building ---------------------------------------------------------------------------

// The login is NEVER part of the URL: it goes in the Authorization header (see fetchForecast).
export function buildForecastUrl({ from, to, latitude, longitude, base = METEOMATICS_BASE }) {
  if (!HOUR_ISO.test(from) || !HOUR_ISO.test(to) || from > to) throw new MeteomaticsError('from and to must be whole-hour UTC times (YYYY-MM-DDTHH:00:00Z) with from <= to.', { fatal: true });
  if (![latitude, longitude].every((n) => typeof n === 'number' && Number.isFinite(n)) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new MeteomaticsError('latitude and longitude must be finite numbers in range.', { fatal: true });
  }
  return `${base}/${from}--${to}:PT1H/${PARAMETERS.join(',')}/${latitude},${longitude}/json`;
}

// ---- response parsing (strict) ------------------------------------------------------------------

// Returns [{ date: 'YYYY-MM-DDTHH:00:00Z', precipMm: number | null, t2mC: number | null }], exactly one per hour of [from, to].
export function parseForecast(json, { from, to }) {
  if (!json || typeof json !== 'object') throw new MeteomaticsError('The response is not a JSON object.');
  if (json.status !== 'OK') throw new MeteomaticsError(`The response status is ${JSON.stringify(json.status)}, expected "OK".`);
  if (!Array.isArray(json.data)) throw new MeteomaticsError('The response has no "data" array.');

  const expected = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += HOUR_MS) expected.push(isoHour(t));

  const series = {};
  for (const parameter of PARAMETERS) {
    const entries = json.data.filter((p) => p?.parameter === parameter);
    if (entries.length !== 1) throw new MeteomaticsError(`Expected exactly one "${parameter}" block, found ${entries.length}.`);
    const coordinates = entries[0].coordinates;
    if (!Array.isArray(coordinates) || coordinates.length !== 1) throw new MeteomaticsError(`"${parameter}" must have exactly one coordinate block.`);
    const dates = coordinates[0]?.dates;
    if (!Array.isArray(dates)) throw new MeteomaticsError(`"${parameter}" has no "dates" array.`);
    if (dates.length !== expected.length) throw new MeteomaticsError(`"${parameter}" has ${dates.length} values, expected ${expected.length} (one per hour); refusing a series with gaps or extras.`);
    const values = dates.map((entry, i) => {
      if (entry?.date !== expected[i]) throw new MeteomaticsError(`"${parameter}" value ${i} is dated ${JSON.stringify(entry?.date)}, expected ${expected[i]}.`);
      const raw = entry.value;
      if (raw !== null && typeof raw !== 'number') throw new MeteomaticsError(`"${parameter}" at ${entry.date}: expected a number or null, got ${JSON.stringify(raw)?.slice(0, 40)}.`);
      if (raw === null || !Number.isFinite(raw)) return null;
      if (parameter === PRECIP_PARAM) return raw < 0 || raw > MAX_MM_PER_HOUR ? null : raw;
      return raw < TEMP_RANGE_C[0] || raw > TEMP_RANGE_C[1] ? null : raw;
    });
    series[parameter] = values;
  }
  return expected.map((date, i) => ({ date, precipMm: series[PRECIP_PARAM][i], t2mC: series[TEMP_PARAM][i] }));
}

// ---- fetching -----------------------------------------------------------------------------------

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One forecast request. Retries network errors, HTTP 429 and 5xx (twice, with a growing pause); 401/403 and other 4xx are
// final. Returns { rows, generatedAt, url } where url has no login in it.
export async function fetchForecast({ username, password, latitude, longitude, window, fetchImpl = fetch, sleep = defaultSleep, retries = 2, timeoutMs = 30000, base = METEOMATICS_BASE }) {
  if (!username || !password) throw new MeteomaticsError('Meteomatics credentials are not configured.', { fatal: true });
  const url = buildForecastUrl({ from: window.from, to: window.to, latitude, longitude, base });
  const headers = { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` };
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 500 || res.status === 429) throw new MeteomaticsError(`Meteomatics answered HTTP ${res.status}.`, { retryable: true });
      if (res.status === 401 || res.status === 403) throw new MeteomaticsError(`Meteomatics refused the login or the request (HTTP ${res.status}). Check the account and its access.`, { fatal: true });
      if (!res.ok) throw new MeteomaticsError(`Meteomatics answered HTTP ${res.status}.`, { fatal: true });
      const json = await res.json();
      const rows = parseForecast(json, { from: window.from, to: window.to });
      const generatedAt = typeof json.dateGenerated === 'string' && !Number.isNaN(Date.parse(json.dateGenerated)) ? json.dateGenerated : null;
      return { rows, generatedAt, url };
    } catch (error) {
      last = error;
      const retryable = error instanceof MeteomaticsError ? error.retryable : !(error instanceof SyntaxError); // network errors and timeouts
      if (!retryable || attempt === retries) break;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw last instanceof MeteomaticsError ? last : new MeteomaticsError(`Could not reach Meteomatics: ${last?.message ?? last}`, { retryable: true });
}
