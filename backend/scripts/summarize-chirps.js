// Prints one table summarising every committed CHIRPS-vs-POWER comparison report (data/chirps/compare-<district>.json).
// Read-only: it opens no network connection and changes no file. Use its output for docs/CHIRPS_CROSSCHECK.md.
//
//   npm run summarize:chirps
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CHIRPS_DIR } from '../src/data/chirpsStore.js';

const reports = fs.readdirSync(DEFAULT_CHIRPS_DIR)
  .filter((f) => /^compare-.+\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(DEFAULT_CHIRPS_DIR, f), 'utf8')));

if (!reports.length) {
  console.error('No compare-*.json reports found. Run: npm run compare:chirps -- --district=all');
  process.exit(1);
}

const shift = (v) => `${v.shiftDays > 0 ? '+' : ''}${v.shiftDays}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const label = { earlier_onset: 'earlier', later_onset: 'later', no_distinguishable_shift: 'none' };

console.log('| District | Crop | POWER verdict (shift d) | CHIRPS verdict (shift d) | Same verdict | Median abs diff (d) | Within 7 d | r | 1st-day onsets POWER / CHIRPS | Best daily lag |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
let agree = 0;
let total = 0;
for (const r of reports) {
  for (const [crop, c] of Object.entries(r.crops)) {
    total += 1;
    if (c.verdicts.sameVerdict) agree += 1;
    console.log(`| ${r.district.nameEn ?? r.district.slug ?? r.district} | ${crop} | ${label[c.verdicts.a.verdict] ?? c.verdicts.a.verdict} (${shift(c.verdicts.a)}) | ${label[c.verdicts.b.verdict] ?? c.verdicts.b.verdict} (${shift(c.verdicts.b)}) | ${c.verdicts.sameVerdict ? 'yes' : '**no**'} | ${c.summary.medianAbsDiffDays} | ${pct(c.summary.within7DaysShare)} | ${c.summary.correlation} | ${pct(c.firstDayShare.power)} / ${pct(c.firstDayShare.chirps)} | ${r.dailyAlignment.bestLag} |`);
  }
}
console.log(`\nSame early-vs-late verdict in ${agree} of ${total} district-crop pairs.`);
