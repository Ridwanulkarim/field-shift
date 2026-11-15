// Saves a snapshot of the 7-day Meteomatics forecast for one district (or all) into backend/data/meteomatics/<district>.json.
// The snapshot lets the demo show a forecast, labelled with its age, when the live service is unreachable. It goes stale: the API
// ignores one older than 48 hours, and the folder is git-ignored. Re-run this shortly before a demo.
//
//   npm run fetch:outlook -- --district=rajshahi
//   npm run fetch:outlook -- --district=all
// Needs METEOMATICS_USERNAME and METEOMATICS_PASSWORD in backend/.env. Real data only: nothing here can write a fixture.
import { parseArgs } from 'node:util';
import { DEFAULT_OUTLOOK_DIR, buildOutlookFile, writeOutlookFile } from '../src/data/outlookStore.js';
import { DISTRICTS } from '../src/data/reference/districts.js';
import { CREDIT, PARAMETERS, fetchForecast, outlookWindow } from '../src/integrations/meteomatics/meteomatics.js';

const { values } = parseArgs({
  options: {
    district: { type: 'string', default: 'rajshahi' },
    out: { type: 'string', default: DEFAULT_OUTLOOK_DIR },
  },
});

const { METEOMATICS_USERNAME: username, METEOMATICS_PASSWORD: password } = process.env;
if (!username || !password) {
  console.error('Set METEOMATICS_USERNAME and METEOMATICS_PASSWORD in backend/.env first.');
  process.exit(1);
}
const targets = values.district === 'all' ? DISTRICTS : DISTRICTS.filter((d) => d.slug === values.district);
if (targets.length === 0) {
  console.error(`Unknown district "${values.district}". Use one of: ${DISTRICTS.map((d) => d.slug).join(', ')}, or all.`);
  process.exit(1);
}

let failed = 0;
for (const district of targets) {
  const window = outlookWindow(Date.now());
  try {
    const { rows, generatedAt, url } = await fetchForecast({ username, password, latitude: district.latitude, longitude: district.longitude, window });
    const file = buildOutlookFile({
      district,
      rows,
      provenance: {
        source: 'Meteomatics Weather API',
        credit: CREDIT,
        isSynthetic: false,
        dataStatus: 'cached',
        retrievedAt: new Date().toISOString(),
        generatedAt,
        point: { latitude: district.latitude, longitude: district.longitude },
        parameters: [...PARAMETERS],
        timeStep: 'PT1H',
        alignment: 'precip_1h values are right-aligned: the value at T is the rain in the hour ending at T (Meteomatics appendix).',
        request: { url, from: window.from, to: window.to },
      },
    });
    const target = writeOutlookFile(file, values.out);
    const missing = rows.filter((r) => r.precipMm === null || r.t2mC === null).length;
    console.log(`${district.slug}: ${rows.length} hourly rows (${missing} missing) -> ${target}`);
  } catch (error) {
    failed += 1;
    console.error(`${district.slug}: FAILED: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
