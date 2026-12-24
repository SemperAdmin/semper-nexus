# Refreshing the built-in data files

Several lists in Semper Nexus are not fetched when a user opens the site. They are JavaScript data files under `lib/` that maintainers regenerate with the scripts below and commit. The scripts are Node.js ES modules in `scripts/` and run with the same Node.js version as the build (22). The package has no test suite.

| Script | Command | Writes | Notes |
|---|---|---|---|
| `fetch-fa-checklists.mjs` | `npm run fetch-fa` | `lib/fa-checklists.js` | IGMC functional area checklists |
| `fetch-court-martial.mjs` | `npm run fetch-cmr` | `lib/court-martial-data.js` | Keeps the committed data if the scrape is empty or sharply smaller. If the source site refuses GitHub Actions runners, run it locally. |
| `fetch-dodi.mjs` | `npm run fetch-dodi` | `lib/dodi-data.js` | DoD issuances; same guard, same fallback |
| `fetch-dd-forms.mjs` | `npm run fetch-dd-forms` | `lib/dd-forms-data.js` | DD forms listing pages |
| `fetch-secnav.mjs`, `generate-secnav-data.mjs` | `npm run fetch-secnav`, `npm run generate-secnav` | `lib/secnav-data.js` | SECNAV directives |
| `fetch-alnav.mjs` | `npm run fetch-alnav` | `lib/alnav-data.js` | ALNAV messages, read from the yearly list pages on MyNavyHR: the current year and the two before it. Stops without writing if a page cannot be fetched, if an earlier year comes back empty, or if the result is sharply smaller than the committed data. |
| `fetch-how-to-videos.mjs` | `npm run fetch-videos` | `lib/how-to-videos.js` | Reads a local video catalog that is not part of this repository |

Combined commands:

- `npm run generate-static` runs the SECNAV generator; `npm run update-data` does the same.
- `npm run fetch-static` (also `fetch-all`) runs the FA checklist, court-martial, DoDI and DD forms fetches, then the SECNAV generator, then the ALNAV fetch.
- `npm run update-vendor` copies DOMPurify and the web-vitals library from `node_modules` into `vendor/`. Run it after updating those dependencies.

## Scheduled refresh

The **Update Static Data** workflow (`.github/workflows/update-fa-checklists.yml`) runs every two days and on demand. It runs each script that `npm run fetch-static` runs and commits every data file they rewrite: FA checklists, court-martial, DoDI, DD forms, SECNAV and ALNAV. The list of files is the `DATA_FILES` value at the top of the job; the change check and the commit both read it.

Until 24 December 2026 the workflow committed only the FA checklist, SECNAV and ALNAV files, on the understanding that the court-martial, DoDI and DD forms sources refuse GitHub Actions runners. In practice the runs on 4, 9, 23 and 24 December 2026 each fetched all three from a runner, and the results were discarded. If a source starts refusing runners again, its script exits non-zero and leaves its data file as it was. Run that script from a workstation and commit the file.

The workflow runs the scripts one at a time and carries on past a failure. The sources that did refresh are committed, and then the run is marked failed and names the ones that did not. Run from a workstation, `npm run fetch-static` is still one chain and stops at the first failure.

Until 24 December 2026 the ALNAV file was not fetched. It came from a generator that wrote placeholder entries: an estimated number of messages per year, each with a generic subject, a date spread evenly through the year and a guessed file link. `fetch-alnav.mjs` existed but looked for the message number in the link text, where the page does not put it, and found nothing. The generator is gone, and every ALNAV record now comes from a row on the Navy's list pages.

## From a data commit to a visitor

- The data commit is an ordinary push to `main`, so it starts the same workflows as any other push: the Pages deploy and the GenAI build guard. The GitLab mirror workflow also runs on pushes, but it is currently disabled in the repository's Actions settings. Its message must not carry a skip marker. Until 24 December 2026 it did, and refreshed data waited on `main` for the next unrelated push.
- The data commit cannot start the Update Static Data workflow again. That workflow's push trigger lists scripts and its own file, not `lib/`.
- The service worker (`service-worker.js`) takes every `lib/` data file from the network first and falls back to its cached copy offline. These files are deployed under the same URL every time, with no `?v=` stamp, so a cache-first rule held a returning visitor on the copy from their first visit. `test/service-worker.test.mjs` checks that every file in the job's `DATA_FILES` list is fetched network-first.
- The cloud.gov copy of the site is deployed by hand and gets new data only then.

See [STATIC_DATA.md](../STATIC_DATA.md) and [scripts/README.md](../scripts/README.md) for the per-script behavior.
