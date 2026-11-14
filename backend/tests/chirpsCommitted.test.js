// Checks the REAL committed CHIRPS files and comparison reports in data/chirps/ (not fixtures): that every district has a
// valid, unedited file covering 2001-2025, that its report matches the file, and that the API provider serves it.
// If you re-run `npm run fetch:chirps` you must re-run `npm run compare:chirps` too, or the hash test below fails.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CHIRPS_DIR, createCrossCheckProvider, loadChirpsFile } from '../src/data/chirpsStore.js';
import { DISTRICTS } from '../src/data/reference/districts.js';

const slugs = DISTRICTS.map((d) => d.slug);
const report = (slug) => JSON.parse(fs.readFileSync(path.join(DEFAULT_CHIRPS_DIR, `compare-${slug}.json`), 'utf8'));

describe('committed CHIRPS data', () => {
  it('covers every district', () => {
    expect(slugs.length).toBeGreaterThan(0);
  });

  describe.each(slugs)('%s', (slug) => {
    it('has a valid, unedited, real (non-synthetic) file for 2001-01-01..2025-12-31 with no missing days', () => {
      const { file, series } = loadChirpsFile(slug); // throws with the reason if invalid or hash-mismatched
      expect(file.provenance.isSynthetic).toBe(false);
      expect(series[0].date).toBe('2001-01-01');
      expect(series.at(-1).date).toBe('2025-12-31');
      expect(series).toHaveLength(9131);
      expect(series.filter((r) => r.precipMm === null)).toHaveLength(0);
    });

    it('has a comparison report made from exactly this file, with day boundaries aligned', () => {
      const { file } = loadChirpsFile(slug);
      const r = report(slug);
      expect(r.chirpsSha256).toBe(file.sha256);
      expect(r.chirpsRetrievedAt).toBe(file.provenance.retrievedAt);
      expect(r.dailyAlignment.bestLag).toBe(0);
      expect(Object.keys(r.crops).sort()).toEqual(['aman', 'aus']);
    });

    it('is served by the API cross-check provider for both crops', () => {
      const provider = createCrossCheckProvider();
      for (const crop of ['aus', 'aman']) {
        const s = provider(slug, crop);
        expect(s).not.toBeNull();
        expect(typeof s.sameVerdict).toBe('boolean');
        expect(s.yearsCompared).toBe(25);
      }
    });
  });
});
