// The "rain forecast, next 7 days" outlook for one district.
//
// Order of preference, and what the answer says about it (provenance.dataStatus):
//   1. a LIVE Meteomatics request ("live"), kept in memory for a few hours so the account is not hit on every page view;
//   2. a SAVED snapshot from `npm run fetch:outlook` ("cached"), only if it is under 48 hours old; days already past are dropped;
//   3. nothing: HTTP 503 OUTLOOK_UNAVAILABLE. A forecast is never invented and never filled with demo numbers.
// OFFLINE=1, or no credentials, skips step 1 (no network is touched). The planting-window advisory never depends on this.
import { DISTRICTS } from '../data/reference/districts.js';
import { DEFAULT_OUTLOOK_DIR, loadOutlookFile } from '../data/outlookStore.js';
import { CREDIT, FORECAST_DAYS, PARAMETERS, fetchForecast, localDateOf, outlookWindow } from '../integrations/meteomatics/meteomatics.js';
import { localDaySummaries, summarizeOutlook } from '../science/outlook.js';
import { HttpError, notFound } from '../utils/errors.js';
import { boundedSet } from '../utils/boundedCache.js';

export const SNAPSHOT_MAX_AGE_MS = 48 * 3600 * 1000;
export const DEFAULT_TTL_MS = 3 * 3600 * 1000;

const unavailable = (message) => new HttpError(503, 'OUTLOOK_UNAVAILABLE', message);

export function createOutlookService({ config = {}, districts = DISTRICTS, fetchImpl = fetch, now = () => Date.now(), snapshotDir = DEFAULT_OUTLOOK_DIR, ttlMs = DEFAULT_TTL_MS, sleep } = {}) {
  const memory = new Map(); // slug -> { at, result }
  const inflight = new Map(); // slug -> Promise (so two page views at once make one upstream call)
  const haveLogin = Boolean(config.meteomaticsUsername && config.meteomaticsPassword);

  const shape = ({ district, days, provenance }) => ({
    district: { slug: district.slug, nameEn: district.nameEn, nameBn: district.nameBn },
    point: { latitude: district.latitude, longitude: district.longitude },
    timeZone: 'Asia/Dhaka (UTC+6)',
    days,
    summary: summarizeOutlook(days),
    provenance: { ...provenance, parameters: [...PARAMETERS], credit: CREDIT, isSynthetic: false, usedForDecision: false },
  });

  async function live(district) {
    const window = outlookWindow(now());
    const { rows, generatedAt, url } = await fetchForecast({
      username: config.meteomaticsUsername,
      password: config.meteomaticsPassword,
      latitude: district.latitude,
      longitude: district.longitude,
      window,
      fetchImpl,
      timeoutMs: config.meteomaticsTimeoutMs ?? 30000,
      ...(sleep ? { sleep } : {}),
    });
    return shape({
      district,
      days: localDaySummaries(rows, window.firstLocalDate, window.days),
      provenance: { dataStatus: 'live', retrievedAt: new Date(now()).toISOString(), generatedAt, request: url, ageHours: 0 },
    });
  }

  function snapshot(district) {
    const { file, rows } = loadOutlookFile(district.slug, snapshotDir);
    const ageMs = now() - Date.parse(file.provenance.retrievedAt);
    if (ageMs > SNAPSHOT_MAX_AGE_MS) throw new Error(`the saved forecast is ${Math.round(ageMs / 3600000)} hours old (limit 48)`);
    const firstLocalDate = localDateOf(Date.parse(file.provenance.request.from));
    const today = localDateOf(now());
    const days = localDaySummaries(rows, firstLocalDate, FORECAST_DAYS).filter((d) => d.date >= today);
    if (days.length === 0) throw new Error('every day in the saved forecast is already past');
    return shape({
      district,
      days,
      provenance: {
        dataStatus: 'cached',
        retrievedAt: file.provenance.retrievedAt,
        generatedAt: file.provenance.generatedAt ?? null,
        request: file.provenance.request.url ?? null,
        ageHours: Math.max(0, Math.round(ageMs / 3600000)),
        sha256: file.sha256,
      },
    });
  }

  async function resolve(district) {
    const reasons = [];
    if (config.offline) reasons.push('offline mode: the network is not used');
    else if (!haveLogin) reasons.push('Meteomatics credentials are not configured');
    else {
      try { return await live(district); } catch (error) { reasons.push(`live request failed: ${error.message}`); }
    }
    try { return snapshot(district); } catch (error) { reasons.push(`no usable saved forecast: ${error.message}`); }
    throw unavailable(`The rain forecast is not available right now (${reasons.join('; ')}).`);
  }

  return {
    async get(slug) {
      const district = districts.find((d) => d.slug === slug);
      if (!district) throw notFound('DISTRICT_NOT_FOUND', `No district "${slug}".`);
      const hit = memory.get(slug);
      if (hit && now() - hit.at < ttlMs) return hit.result;
      if (!inflight.has(slug)) {
        inflight.set(slug, resolve(district)
          .then((result) => {
            // Only a LIVE answer is remembered: a snapshot is cheap to re-read and must keep recomputing its age.
            if (result.provenance.dataStatus === 'live') boundedSet(memory, slug, { at: now(), result }, 50);
            return result;
          })
          .finally(() => inflight.delete(slug)));
      }
      return inflight.get(slug);
    },
  };
}
