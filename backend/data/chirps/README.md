# CHIRPS cross-check files

This folder holds daily **CHIRPS rainfall** (area average over the same NASA POWER grid cell the advisory uses), one `<district>.json` per district, fetched through NASA SERVIR **ClimateSERV**. It is used only to check the NASA POWER rainfall that the planting advisory is built on. The advisory shows the comparison beside its decision; it **never changes** the decision or the window.

All 12 districts are fetched (2001-01-01 to 2025-12-31) and compared. Never put test or stand-in data here (the fetch script refuses to). Files are never edited by hand: each carries a sha256, and `tests/chirpsCommitted.test.js` checks it.

```bash
cd backend
npm run fetch:chirps -- --district=rajshahi --from=2020-06-01 --to=2020-06-30 --out=/tmp/chirps-probe   # 1. probe: one month, check the sample values
npm run fetch:chirps -- --district=rajshahi                                                               # 2. the real 2001-2025 fetch
npm run compare:chirps -- --district=rajshahi                                                             # 3. onset dates side by side
npm run summarize:chirps                                                                                  # 4. one table over every committed report
```

Full guide: [docs/CHIRPS_CROSSCHECK.md](../../../docs/CHIRPS_CROSSCHECK.md).
