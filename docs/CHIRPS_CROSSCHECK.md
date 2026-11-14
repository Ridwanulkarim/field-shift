# CHIRPS cross-check (via NASA SERVIR ClimateSERV)

**Question:** does the planting advisory's usable-rain onset (and its early-vs-late shift) depend on using NASA POWER rainfall? We repeat the same calculation with a second, independent rainfall product and compare the results year by year.

**Not a validation against ground truth.** CHIRPS is itself a satellite-plus-station estimate. Agreement raises confidence; disagreement tells us how much the advisory depends on its source. Neither source measures a single farm.

## Sources
| | NASA POWER (existing) | CHIRPS (new, diagnostic) |
|---|---|---|
| Made by | NASA (model/satellite-based) | UC Santa Barbara Climate Hazards Center with USGS |
| Reached through | POWER API, stored in `data/offline/` | NASA SERVIR ClimateSERV, stored in `data/chirps/` |
| Area | one 0.5 x 0.625 degree grid cell | the **same cell**, as an area average (polygon) |
| Record | 2001-2025 as stored | 1981 to present (we fetch 2001-2025 to match) |

CHIRPS's own grid is finer than a POWER cell (the ClimateSERV documentation does not state it; check before quoting a figure).

## Status of the code
`src/integrations/climateserv/climateserv.js` follows the public ClimateSERV API documentation. It was run live by the team (Rajshahi one-month probe, then all 12 districts, 2001-2025: 9131 days each, 0 missing; samples looked like mm/day). `tests/chirpsCommitted.test.js` checks every committed file and report (valid, unedited, 2001-2025, no gaps, report matches file hash, best daily lag 0, served by the API). Its parsers stay strict and refuse anything unexpected (gaps, duplicates, fill or negative values become missing, never zero). Unit tests use clearly labelled fixtures.

## Steps
1. **Probe** (one month): `npm run fetch:chirps -- --district=rajshahi --from=2020-06-01 --to=2020-06-30 --out=/tmp/chirps-probe`. Read the printed sample. Values should be plausible mm/day (0 to a few tens in June). If the script refuses the response, its message says what differed; fix the parser, do not loosen it blindly.
2. **Fetch Rajshahi** 2001-2025 (25 requests, one per year): `npm run fetch:chirps -- --district=rajshahi`.
3. **Compare**: `npm run compare:chirps -- --district=rajshahi`. Read: the year-by-year table, how many years are within 3 and 7 days, whether the early-vs-late verdict and shift match, and how many onsets fall on the first allowed day in each source.
4. **Decide** from those numbers (this is a judgement, no threshold is built in). Rajshahi's two sources told the same story, so `--district=all` was run for the other 11 districts (done; results below).
5. Only after that, consider a separate "this week" forecast panel (CHIRPS-GEFS). It is a different product with its own validation and is not started.

## What each outcome means
- **Close agreement and the same verdict:** the advisory's conclusion does not hinge on POWER. Say so in the advisory's source note, with both sources named.
- **Close dates but a different verdict:** the shift is near the test's threshold; report the verdict as uncertain.
- **Different dates:** the advisory depends on its rainfall source. Keep the "one modelled source" caveat and the experimental labels, and say how large the difference is.

## Result for Rajshahi first (run by the team, 2001-2025, same POWER cell)
| Crop | Verdict POWER | Verdict CHIRPS | Shift POWER / CHIRPS | Median abs. difference | Within 7 days | r |
|---|---|---|---|---|---|---|
| Aus | earlier onset | earlier onset | -14.5 / -14 days | 9 days | 32% | 0.63 |
| Aman | no distinguishable shift | no distinguishable shift | +2.5 / +3.5 days | 4 days | 68% | 0.37 |

Reading: the **early-vs-late verdicts agree**, but **individual years only agree moderately**. POWER puts 24% of Aus onsets (2017-2022 in particular) on the first allowed day, 1 May, against 4% for CHIRPS, so POWER may be pinned at the window edge in those years. These are the measurements for this district alone; the 12-district table below covers the rest.

## Results for all 12 districts (2001-2025, same POWER cell per district)
Produced by `npm run summarize:chirps` from the committed reports. "Verdict" is the early-versus-late test on onset dates (first half of the record against the second); "none" means no distinguishable shift. Jashore and Khulna share one POWER cell, so their rows are identical.

| District | Crop | POWER verdict (shift d) | CHIRPS verdict (shift d) | Same verdict | Median abs diff (d) | Within 7 d | r | 1st-day onsets POWER / CHIRPS | Best daily lag |
|---|---|---|---|---|---|---|---|---|---|
| barishal | aus | none (-9) | none (+4.5) | yes | 2 | 68% | 0.454 | 36% / 36% | 0 |
| barishal | aman | none (0) | none (0) | yes | 0 | 92% | 0.307 | 64% / 68% | 0 |
| bogura | aus | earlier (-9) | none (+6) | **no** | 2 | 76% | 0.249 | 32% / 28% | 0 |
| bogura | aman | none (0) | none (0) | yes | 0 | 84% | 0.538 | 60% / 60% | 0 |
| chattogram | aus | none (-0.5) | none (+1.5) | yes | 2 | 68% | 0.29 | 36% / 28% | 0 |
| chattogram | aman | none (-0.5) | none (0) | yes | 0 | 92% | 0.648 | 60% / 84% | 0 |
| cumilla | aus | none (0) | none (+3) | yes | 2 | 92% | 0.499 | 56% / 48% | 0 |
| cumilla | aman | none (0) | none (0) | yes | 0 | 92% | 0.755 | 80% / 72% | 0 |
| dhaka | aus | none (-3.5) | none (-1) | yes | 2 | 76% | 0.295 | 52% / 52% | 0 |
| dhaka | aman | none (0) | none (0) | yes | 0 | 92% | 0.781 | 76% / 72% | 0 |
| dinajpur | aus | none (-4) | none (-2) | yes | 5 | 64% | 0.52 | 12% / 24% | 0 |
| dinajpur | aman | none (-4) | none (0) | yes | 0 | 84% | 0.526 | 48% / 60% | 0 |
| jashore | aus | earlier (-18.5) | none (-4) | **no** | 2 | 56% | 0.629 | 36% / 32% | 0 |
| jashore | aman | none (-4.5) | none (+4) | yes | 2 | 100% | 0.928 | 36% / 48% | 0 |
| khulna | aus | earlier (-18.5) | none (-4) | **no** | 2 | 56% | 0.629 | 36% / 32% | 0 |
| khulna | aman | none (-4.5) | none (+4) | yes | 2 | 100% | 0.928 | 36% / 48% | 0 |
| mymensingh | aus | none (-0.5) | none (0) | yes | 0 | 92% | 0.123 | 64% / 60% | 0 |
| mymensingh | aman | none (0) | none (0) | yes | 0 | 96% | 0.732 | 72% / 76% | 0 |
| rajshahi | aus | earlier (-14.5) | earlier (-14) | yes | 9 | 32% | 0.626 | 24% / 4% | 0 |
| rajshahi | aman | none (+2.5) | none (+3.5) | yes | 4 | 68% | 0.369 | 40% / 36% | 0 |
| rangpur | aus | none (+0.5) | none (-4) | yes | 2 | 68% | 0.142 | 36% / 40% | 0 |
| rangpur | aman | none (-0.5) | none (0) | yes | 0 | 88% | 0.121 | 56% / 88% | 0 |
| sylhet | aus | none (0) | none (0) | yes | 0 | 100% | 0.429 | 80% / 68% | 0 |
| sylhet | aman | none (0) | none (0) | yes | 0 | 96% | 0.859 | 92% / 92% | 0 |

Same early-vs-late verdict in 21 of 24 district-crop pairs.

How to read it:
- **The sources agree on the verdict in 21 of 24 district-crop pairs.** The three disagreements are all Aus: Bogura, Jashore and Khulna are "earlier onset" in POWER but "no distinguishable shift" in CHIRPS. Report those as uncertain. Rajshahi Aus is the only Aus "earlier onset" that both sources show (-14.5 and -14 days).
- **No district shows a "later onset" in either source, and no Aman shift is distinguishable in either source.** The planting-window shift for Aman is therefore not supported by this cross-check anywhere, Rajshahi included (+2.5 POWER, +3.5 CHIRPS days, not distinguishable).
- **Individual years agree only moderately for Aus** (within 7 days: 32% to 100%; correlation 0.12 to 0.63). Aman agrees better (68% to 100% within 7 days).
- **Window-edge caution.** The share of years whose onset falls on the first allowed day is high for Aman in both sources (up to 92% in Sylhet, 88% for CHIRPS in Rangpur). Where most onsets sit on the window's first day, the test has little room to detect a shift, so "no shift" there partly reflects the definition (window 1 June to 31 August, 50 mm in 7 days), not only the climate.
- **Daily alignment:** the best lag is 0 in all 12 reports, so a day-boundary offset between the two products is not driving onset differences.

## How it appears in the product
- `npm run compare:chirps` writes `data/chirps/compare-<slug>.json` (summary, daily alignment, SHA-256 of both series).
- At start-up the API reads those reports (`createCrossCheckProvider`). If a report exists for a district and crop, the advisory response carries `crossCheck` and the sentence's source caveat changes from "one modelled source" to "second source agrees / differs". **The decision and the window are never changed by the cross-check.** No report, no change.
- The advisory page shows the comparison in a section "Checked against a second source".
- Restart the backend after running the compare script.

## Daily alignment check
The compare script also prints the correlation of daily rainfall at lags of -2..+2 days. The best lag should be 0. If it is 1 or -1, the two products' day boundaries differ (for example UTC versus local day), and onset differences of a day or two are partly an artefact. Verified for all 12 districts: the best lag is 0 in every report.

## Forecast probe
`npm run probe:climateserv` prints the raw parameter and dataset listings. A 10-day "this week" panel is intentionally not built: the forecast dataset numbers are unknown until the probe output is seen.
