// Read and write saved Meteomatics forecast snapshots (one file per district), made by `npm run fetch:outlook`.
//
// A snapshot is what Meteomatics returned at one moment, kept so the demo can still show a forecast (clearly labelled with its
// age) when the live service or the internet is not available. It goes stale fast, so the service refuses one older than 48 hours.
// Files are never edited by hand: a sha256 over provenance + rows detects that, and a file that fails any check is ignored.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUTLOOK_FORMAT = 'field-shift-meteomatics-outlook/1';
export const OUTLOOK_COLUMNS = ['date', 'precipMm', 't2mC'];
export const DEFAULT_OUTLOOK_DIR = fileURLToPath(new URL('../../data/meteomatics/', import.meta.url));

const hashOf = (provenance, rows) => crypto.createHash('sha256').update(JSON.stringify({ provenance, rows })).digest('hex');
const HOUR_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/;
const HOUR_MS = 3600 * 1000;

export function buildOutlookFile({ district, provenance, rows }) {
  const tuples = rows.map((r) => [r.date, r.precipMm, r.t2mC]);
  return {
    format: OUTLOOK_FORMAT,
    district: { slug: district.slug, nameEn: district.nameEn, latitude: district.latitude, longitude: district.longitude },
    provenance,
    columns: OUTLOOK_COLUMNS,
    rows: tuples,
    sha256: hashOf(provenance, tuples),
  };
}

export function validateOutlookFile(file, expectedSlug) {
  const problems = [];
  if (!file || typeof file !== 'object') return ['not a JSON object'];
  if (file.format !== OUTLOOK_FORMAT) problems.push(`format must be ${OUTLOOK_FORMAT}`);
  if (file.district?.slug !== expectedSlug) problems.push(`district.slug is ${file.district?.slug}, expected ${expectedSlug}`);
  if (file.provenance?.isSynthetic !== false) problems.push('provenance.isSynthetic must be false (fixtures never go in this folder)');
  if (Number.isNaN(Date.parse(file.provenance?.retrievedAt))) problems.push('provenance.retrievedAt is not a date');
  if (!HOUR_ISO.test(file.provenance?.request?.from ?? '')) problems.push('provenance.request.from is not a whole-hour UTC time');
  if (!Array.isArray(file.rows) || file.rows.length === 0) return [...problems, 'rows is empty'];
  let previous = null;
  for (const [i, row] of file.rows.entries()) {
    const [date, rain, temp] = Array.isArray(row) ? row : [];
    if (typeof date !== 'string' || !HOUR_ISO.test(date)) { problems.push(`row ${i}: bad date`); break; }
    if (previous !== null && Date.parse(date) - previous !== HOUR_MS) { problems.push(`row ${i}: ${date} is not one hour after the previous row`); break; }
    if ([rain, temp].some((v) => v !== null && (typeof v !== 'number' || !Number.isFinite(v)))) { problems.push(`row ${i}: bad value`); break; }
    if (rain !== null && rain < 0) { problems.push(`row ${i}: negative rain`); break; }
    previous = Date.parse(date);
  }
  if (!problems.length && file.sha256 !== hashOf(file.provenance, file.rows)) problems.push('sha256 does not match (file was edited)');
  return problems;
}

export const outlookPath = (slug, dir = DEFAULT_OUTLOOK_DIR) => path.join(dir, `${slug}.json`);

export function writeOutlookFile(file, dir = DEFAULT_OUTLOOK_DIR) {
  fs.mkdirSync(dir, { recursive: true });
  const target = outlookPath(file.district.slug, dir);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(file)}\n`);
  fs.renameSync(tmp, target);
  return target;
}

// Returns { file, rows } or throws an Error saying why the snapshot cannot be used.
export function loadOutlookFile(slug, dir = DEFAULT_OUTLOOK_DIR) {
  const target = outlookPath(slug, dir);
  if (!fs.existsSync(target)) throw new Error(`No saved forecast for ${slug}. Run: npm run fetch:outlook -- --district=${slug}`);
  const file = JSON.parse(fs.readFileSync(target, 'utf8'));
  const problems = validateOutlookFile(file, slug);
  if (problems.length) throw new Error(`${target} is not valid: ${problems.join('; ')}`);
  return { file, rows: file.rows.map(([date, precipMm, t2mC]) => ({ date, precipMm, t2mC })) };
}
