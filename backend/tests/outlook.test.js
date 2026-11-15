// Unit tests for the Bangladesh-day totals. Rain values are right-aligned (the value stamped T is the hour ENDING at T).
import { describe, expect, it } from 'vitest';
import { RAIN_DAY_MM, localDaySummaries, summarizeOutlook } from '../src/science/outlook.js';
import { hoursBetween } from './helpers/meteomaticsSample.js';

// Rows for 2026-11-14 .. 2026-11-20 (Bangladesh), exactly as outlookWindow requests them: 2026-11-13T18:00Z .. 2026-11-20T18:00Z.
const FROM = '2026-11-13T18:00:00Z';
const TO = '2026-11-20T18:00:00Z';
const rows = (precipFor = () => 0, tempFor = () => 20) => hoursBetween(FROM, TO).map((date, i) => ({ date, precipMm: precipFor(date, i), t2mC: tempFor(date, i) }));

describe('localDaySummaries', () => {
  it('gives 7 days of 24 hours each', () => {
    const days = localDaySummaries(rows(() => 1), '2026-11-14', 7);
    expect(days).toHaveLength(7);
    for (const d of days) expect(d).toMatchObject({ precipMm: 24, precipHours: 24 });
  });

  it('puts the hour stamped 19:00 UTC (00:00-01:00 Bangladesh, the first hour of a new day) in the NEW day', () => {
    // stamped 2026-11-14T19:00Z = rain in 18:00-19:00 UTC = 00:00-01:00 on 15 Nov in Bangladesh -> belongs to 15 Nov
    const days = localDaySummaries(rows((d) => (d === '2026-11-14T19:00:00Z' ? 10 : 0)), '2026-11-14', 7);
    expect(days[0].precipMm).toBe(0);
    expect(days[1].precipMm).toBe(10);
  });

  it('puts the hour stamped 18:00 UTC (23:00-24:00 Bangladesh, the last hour of a day) in the SAME day', () => {
    // stamped 2026-11-14T18:00Z = rain in 17:00-18:00 UTC = 23:00-24:00 on 14 Nov in Bangladesh -> belongs to 14 Nov
    const days = localDaySummaries(rows((d) => (d === '2026-11-14T18:00:00Z' ? 7 : 0)), '2026-11-14', 7);
    expect(days[0].precipMm).toBe(7);
    expect(days[1].precipMm).toBe(0);
  });

  it('ignores the request\'s first rain value (it belongs to the day before today)', () => {
    const days = localDaySummaries(rows((d) => (d === FROM ? 50 : 0)), '2026-11-14', 7);
    expect(days.every((d) => d.precipMm === 0)).toBe(true);
  });

  it('leaves a day with any missing hour as null, never as a dry day', () => {
    const days = localDaySummaries(rows((d, i) => (i === 30 ? null : 0)), '2026-11-14', 7);
    expect(days.filter((d) => d.precipMm === null)).toHaveLength(1);
    expect(days.find((d) => d.precipMm === null).precipHours).toBe(23);
  });

  it('takes temperature min and max by the Bangladesh date of the reading, including 00:00 of day one', () => {
    // 2026-11-13T18:00Z is 00:00 on 14 Nov in Bangladesh -> day one
    const days = localDaySummaries(rows(() => 0, (d) => (d === FROM ? 12 : d === '2026-11-14T06:00:00Z' ? 31 : 20)), '2026-11-14', 7);
    expect(days[0].tMinC).toBe(12);
    expect(days[0].tMaxC).toBe(31);
    expect(days[1].tMinC).toBe(20);
  });

  it('rounds totals to 0.1 mm and rejects bad input', () => {
    const days = localDaySummaries(rows((d, i) => (i >= 1 && i <= 24 ? 0.04 : 0)), '2026-11-14', 7);
    expect(days[0].precipMm).toBe(1); // 24 x 0.04 = 0.96 -> 1.0
    expect(() => localDaySummaries('x', '2026-11-14', 7)).toThrow();
    expect(() => localDaySummaries([], '14-11-2026', 7)).toThrow();
  });
});

describe('summarizeOutlook', () => {
  const day = (date, precipMm, tMinC = 15, tMaxC = 28) => ({ date, precipMm, precipHours: precipMm === null ? 20 : 24, tMinC, tMaxC });

  it('totals, counts rain days at the threshold (inclusive) and names the wettest day', () => {
    const s = summarizeOutlook([day('a', 0), day('b', RAIN_DAY_MM), day('c', 0.9), day('d', 25.3)]);
    expect(s).toMatchObject({ days: 4, daysMissing: 0, totalMm: 27.2, rainDays: 2, wettestDay: { date: 'd', precipMm: 25.3 }, tMinC: 15, tMaxC: 28 });
  });
  it('has no wettest day when every day is under the threshold', () => {
    expect(summarizeOutlook([day('a', 0), day('b', 0.4)]).wettestDay).toBeNull();
  });
  it('gives no total when any day is missing, and counts the rest', () => {
    const s = summarizeOutlook([day('a', 5), day('b', null)]);
    expect(s).toMatchObject({ totalMm: null, daysMissing: 1, rainDays: 1 });
  });
  it('handles an empty list', () => {
    expect(summarizeOutlook([])).toMatchObject({ days: 0, totalMm: null, rainDays: 0, wettestDay: null, tMinC: null });
  });
});
