# Refreshing the built-in data files

Several lists in Semper Nexus are not fetched when a user opens the site. They are JavaScript data files under `lib/` that maintainers regenerate with the scripts below and commit. The scripts are Node.js ES modules in `scripts/` and run with the same Node.js version as the build (22). The package has no test suite.

| Script | Command | Writes | Notes |
|---|---|---|---|
| `fetch-fa-checklists.mjs` | `npm run fetch-fa` | `lib/fa-checklists.js` | IGMC functional area checklists |
| `fetch-court-martial.mjs` | `npm run fetch-cmr` | `lib/court-martial-data.js` | Keeps the committed data if the scrape is empty or sharply smaller. If the source site refuses GitHub Actions runners, run it locally. |
| `fetch-dodi.mjs` | `npm run fetch-dodi` | `lib/dodi-data.js` | DoD issuances; same guard, same fallback |
| `fetch-dd-forms.mjs` | `npm run fetch-dd-forms` | `lib/dd-forms-data.js` | DD forms listing pages |
| `fetch-secnav.mjs`, `generate-secnav-data.mjs` | `npm run fetch-secnav`, `npm run generate-secnav` | `lib/secnav-data.js` | SECNAV directives |
| `fetch-alnav.mjs`, `generate-alnav-data.mjs` | `npm run fetch-alnav`, `npm run generate-alnav` | `lib/alnav-data.js` | ALNAV messages |
| `fetch-how-to-videos.mjs` | `npm run fetch-videos` | `lib/how-to-videos.js` | Reads a local video catalog that is not part of this repository |

Combined commands:

- `npm run generate-static` runs the SECNAV and ALNAV generators; `npm run update-data` does the same.
- `npm run fetch-static` (also `fetch-all`) runs the FA checklist, court-martial, DoDI and DD forms fetches, then the SECNAV and ALNAV generators.
- `npm run update-vendor` copies DOMPurify and the web-vitals library from `node_modules` into `vendor/`. Run it after updating those dependencies.

## Scheduled refresh

The **Update Static Data** workflow (`.github/workflows/update-fa-checklists.yml`) runs every two days and on demand. It runs `npm run fetch-static` and commits every data file that step rewrites: FA checklists, court-martial, DoDI, DD forms, SECNAV and ALNAV. The list of files is the `DATA_FILES` value at the top of the job; the change check and the commit both read it.

Until 24 December 2026 the workflow committed only the FA checklist, SECNAV and ALNAV files, on the understanding that the court-martial, DoDI and DD forms sources refuse GitHub Actions runners. In practice the runs on 4, 9, 23 and 24 December 2026 each fetched all three from a runner, and the results were discarded. If a source starts refusing runners again, its script exits non-zero, the run fails, nothing is committed, and the committed data stays in place. Run that script from a workstation and commit the file.

The scripts run as one chain, so one failed fetch stops the ones after it.

## From a data commit to a visitor

- The data commit is an ordinary push to `main`, so it starts the same workflows as any other push: the Pages deploy and the GenAI build guard. The GitLab mirror workflow also runs on pushes, but it is currently disabled in the repository's Actions settings. Its message must not carry a skip marker. Until 24 December 2026 it did, and refreshed data waited on `main` for the next unrelated push.
- The data commit cannot start the Update Static Data workflow again. That workflow's push trigger lists scripts and its own file, not `lib/`.
- The service worker (`service-worker.js`) takes every `lib/` data file from the network first and falls back to its cached copy offline. These files are deployed under the same URL every time, with no `?v=` stamp, so a cache-first rule held a returning visitor on the copy from their first visit. `test/service-worker.test.mjs` checks that every file in the job's `DATA_FILES` list is fetched network-first.
- The cloud.gov copy of the site is deployed by hand and gets new data only then.

See [STATIC_DATA.md](../STATIC_DATA.md) and [scripts/README.md](../scripts/README.md) for the per-script behavior.
