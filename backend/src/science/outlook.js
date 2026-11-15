// Turns the hourly Meteomatics forecast into Bangladesh-day totals and a short summary. Pure functions: no network, no files.
//
// Alignment (from the Meteomatics appendix): an hourly rain value stamped T is the rain that fell in the hour ENDING at T, i.e.
// during (T-1h, T]. A Bangladesh day (UTC+6) therefore owns the 24 values stamped from D-1 19:00 UTC to D 18:00 UTC.
// Temperature at T is an instant, so it belongs to the Bangladesh date of T itself.
import { addDaysIso, localDateOf } from '../integrations/meteomatics/meteomatics.js';

export const RAIN_DAY_MM = 1; // a "rain day" has at least this much rain in the Bangladesh day. A plain counting rule, not an agronomic threshold.
const HOUR_MS = 3600 * 1000;
const round1 = (x) => Math.round(x * 10) / 10;

// rows: [{ date, precipMm, t2mC }] hourly. Returns one summary per Bangladesh day, in order.
// precipMm is null unless ALL 24 hourly values of that day are present (a partial day must not look like a dry one).
export function localDaySummaries(rows, firstLocalDate, days) {
  if (!Array.isArray(rows)) throw new Error('rows must be an array.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstLocalDate)) throw new Error('firstLocalDate must be YYYY-MM-DD.');
  const dates = Array.from({ length: days }, (_, i) => addDaysIso(firstLocalDate, i));
  const acc = new Map(dates.map((d) => [d, { rain: [], temps: [] }]));
  for (const row of rows) {
    const t = Date.parse(row.date);
    if (Number.isNaN(t)) continue;
    const rainDay = acc.get(localDateOf(t - HOUR_MS)); // the hour that ENDS at t started at t-1h
    if (rainDay && typeof row.precipMm === 'number') rainDay.rain.push(row.precipMm);
    const tempDay = acc.get(localDateOf(t));
    if (tempDay && typeof row.t2mC === 'number') tempDay.temps.push(row.t2mC);
  }
  return dates.map((date) => {
    const { rain, temps } = acc.get(date);
    return {
      date,
      precipMm: rain.length === 24 ? round1(rain.reduce((a, b) => a + b, 0)) : null,
      precipHours: rain.length,
      tMinC: temps.length ? round1(Math.min(...temps)) : null,
      tMaxC: temps.length ? round1(Math.max(...temps)) : null,
    };
  });
}

// What the page says in one line. Totals are only given when every day is complete.
export function summarizeOutlook(days) {
  const known = days.filter((d) => d.precipMm !== null);
  const complete = known.length === days.length && days.length > 0;
  const wettest = known.length ? known.reduce((m, d) => (d.precipMm > m.precipMm ? d : m)) : null;
  const temps = days.filter((d) => d.tMinC !== null);
  return {
    days: days.length,
    daysMissing: days.length - known.length,
    totalMm: complete ? round1(known.reduce((a, d) => a + d.precipMm, 0)) : null,
    rainDays: known.filter((d) => d.precipMm >= RAIN_DAY_MM).length,
    rainDayThresholdMm: RAIN_DAY_MM,
    wettestDay: wettest && wettest.precipMm >= RAIN_DAY_MM ? { date: wettest.date, precipMm: wettest.precipMm } : null,
    tMinC: temps.length ? Math.min(...temps.map((d) => d.tMinC)) : null,
    tMaxC: temps.length ? Math.max(...temps.map((d) => d.tMaxC)) : null,
  };
}
