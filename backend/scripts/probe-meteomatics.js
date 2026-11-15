// Probes the Meteomatics Weather API with three read-only requests and prints a SUMMARY of each (no raw dump):
//   1. the 7-day forecast, 2. a 16-day request (how far ahead can we ask?), 3. one historical month (is the archive open?).
// Needs METEOMATICS_USERNAME and METEOMATICS_PASSWORD in backend/.env.   Run:  npm run probe:meteomatics
const { METEOMATICS_USERNAME: user, METEOMATICS_PASSWORD: pass } = process.env;
if (!user || !pass) {
  console.error('Set METEOMATICS_USERNAME and METEOMATICS_PASSWORD in backend/.env first.');
  process.exit(1);
}

const auth = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const loc = '24.37,88.6'; // Rajshahi
const build = (from, to) => `https://api.meteomatics.com/${from}T00:00:00Z--${to}T00:00:00Z:PT1H/precip_1h:mm,t_2m:C/${loc}/json`;

function summarize(json) {
  console.log(`  status=${json.status} generated=${json.dateGenerated} parameters=${json.data?.length}`);
  for (const p of json.data ?? []) {
    const dates = p.coordinates?.[0]?.dates ?? [];
    const values = dates.map((d) => d.value);
    const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
    const gaps = dates.filter((d, i) => i > 0 && Date.parse(d.date) - Date.parse(dates[i - 1].date) !== 3600000).length;
    const sum = nums.reduce((a, b) => a + b, 0);
    console.log(`  ${p.parameter}: ${dates.length} points, ${dates.length - nums.length} non-numeric, ${gaps} irregular steps, ${dates[0]?.date} -> ${dates.at(-1)?.date}`);
    console.log(`    min ${Math.min(...nums)}  max ${Math.max(...nums)}  ${p.parameter.startsWith('precip') ? `sum ${sum.toFixed(1)} mm` : `mean ${(sum / nums.length).toFixed(1)}`}`);
    if (p.parameter.startsWith('precip') && dates.length <= 24 * 17) {
      const byDay = {};
      for (const d of dates) byDay[d.date.slice(0, 10)] = (byDay[d.date.slice(0, 10)] ?? 0) + (d.value ?? 0);
      console.log(`    UTC daily totals (mm): ${Object.entries(byDay).map(([k, v]) => `${k.slice(5)}=${v.toFixed(1)}`).join('  ')}`);
    }
  }
}

async function probe(label, url) {
  console.log(`\n=== ${label} ===\n  ${url}`);
  try {
    const res = await fetch(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    console.log(`  HTTP ${res.status}`);
    if (!res.ok) { console.log(`  ${text.replace(/\s+/g, ' ').slice(0, 400)}`); return; }
    try { summarize(JSON.parse(text)); } catch (e) { console.log(`  Could not summarize: ${e.message}\n  ${text.slice(0, 300)}`); }
  } catch (error) {
    console.log(`  FAILED: ${error.message}`);
  }
}

await probe('1. forecast, next 7 days', build(day(0), day(7)));
await probe('2. horizon test, next 16 days', build(day(0), day(16)));
await probe('3. historical month, June 2020', build('2020-06-01', '2020-07-01'));
