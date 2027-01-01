# ARCHON Phase 26 - Browser memory and worker performance

## Scope

Local ZIP and folder analysis stays in the browser. GitHub mode still contacts GitHub directly for public repository data. There is no new storage, service, key, authentication or deployment. The processing limits from Phase 25 remain in effect. Users can still explicitly export reports.

## Implementation

- During ZIP analysis, adjacent stored files of up to 4 KiB can reuse the existing 64 KiB read window. Only the selected bytes are returned to the parser. Deflated members use bounded streaming as before. Source line counting uses one pass without creating an array of strings.
- Each parsed ZIP file has five unsigned 32-bit fields for the validated payload offset, compressed length, expanded length, method and CRC. The analysis worker transfers the buffer to the page once. At the 30,000-source ceiling this costs 600,000 bytes. The table is specific to the selected File, held privately by the session and excluded from portable exports. The report and evidence still use structured cloning.
- Preview workers now read the selected ZIP member directly. They check bounds, size, compression method and integrity, then locate UTF-8 line boundaries and decode the requested window. The page keeps one excerpt of up to 19 lines. A very long single line can still be as large as the source limit. Changing windows rereads that member. This trades some repeated decompression for less retained source data.
- Workers stay short-lived so cancellation, clearing and replacement can terminate work and release parser memory. Parser instances are deleted immediately after analysis before evidence finalization, with cleanup on failure. Intermediate progress updates for the same stage are paced while initial, stage transition and completion messages remain visible.
- Devices reporting at most 4 GiB of memory or two logical processors use 120 ms progress intervals and at most two concurrent raw GitHub reads. The standard settings are 60 ms and four reads. Missing hints use standard defaults. Hardware hints are neither retained nor transmitted. A slower connection or fewer parallel reads can lead to partial GitHub results under the existing time limit.

## Chrome comparison

The same synthetic ZIP was run against the Phase 25 build and the Phase 26 build. It contains 2,001 stored TypeScript files. The first has a million blank lines to expose line splitting costs. A fresh browser page opens the first excerpt. The test samples page JavaScript heap through the Chrome DevTools Protocol after requested garbage collection. The delta subtracts the launcher's initial heap.

| Metric | Phase 25 | Phase 26 |
| --- | ---: | ---: |
| Page heap increase while open | 8,577,744 bytes | 3,575,548 bytes |
| First preview text sent to page | 1,000,043 bytes | 40 bytes |
| ZIP location buffer | 0 bytes | 40,020 bytes |
| Parsing progress messages | 82 | 9 |
| Time through first preview | 5,318 ms | 1,930 ms |
| Active analysis or preview workers after first preview | 0 | 0 |

The page heap increase dropped about 58% on this fixture. A repeat with navigation checks measured 3,577,388 bytes and 10 progress messages. These observations cover page JavaScript memory, excluding worker peak memory, native buffers, GPU and total browser memory. Timings are single runs under variable machine load. Most real files contain fewer blank lines. Clearing drops session ownership, with reclamation controlled by the browser.

## Files and preservation

- Shared parser and ZIP reader in `phase1/analysis.ts` and `phase1/input.ts`.
- Updated files in `frontend/src/browser/engine/` are `AnalysisSession.ts`, `browserAnalysis.ts`, `excerpt.ts`, `githubSources.ts`, `loadRepository.ts`, `types.ts` and `worker.ts`. Added `previewLines.ts` and `workerBudget.ts`.
- In `frontend/browser/` updated `README.md`, `release.check.mjs` and `session.check.mjs`. Added `memory.check.mjs`. This report is `docs/PHASE26_WORKERS.md`.
- Source backup `backups/phase26-before/workspace.zip` covers 373 tracked and nonignored untracked files. SHA-256 `e38ca704ac326fbd4110a24af9e1def784a6574c5d86826557bd14c0242858e0`. No installed dependencies or application user data were needed for the backup.

## Verification

Run `npm.cmd run build`, `npm.cmd run test:browser`, `npm.cmd run test:runtime` and `npm.cmd --prefix phase1 test` from the root. For the memory check run `node memory.check.mjs` in `frontend/browser` with BROWSER_CHANNEL set to chrome or msedge. Run `node streaming.check.mjs` separately for the ZIP boundary fixtures.

- Strict TypeScript production build passed. Browser unit and loader tests passed 102/102. Legacy frontend tests passed 17/17. Shared prototype tests passed through 5,000 files.
- Chrome and Edge passed the memory and navigation check. Edge observed 3,558,980 bytes of additional page heap, 40 preview bytes, seven parsing messages and zero active workers after the first preview. Both browsers passed ZIP and folder inputs, cancellation and replacement, coverage parity and offline fallback.
- Chrome passed the export and service isolation checks. Clean builds produced ten identical assets with and without synthetic service settings. Controlled GitHub tests exercise raw file retrieval, REST fallback, throttling and integrity checks. No live GitHub throughput was measured.
- Chrome passed the 200 MiB archive and 2 MiB source boundaries. The 30,000 small source fixture took 11.7 seconds and 5.8 seconds in two runs. On the first 500 MiB expanded test, other suites were active and the five-minute worker deadline fired. The same test passed with fewer competing workloads in 144.7 seconds. The fixture uses 250 padded TypeScript files. No external requests or persistent app data were observed. The deadline remains unchanged. The size ceilings are not guarantees of completion under load.
- Chrome and Edge release and hybrid suites passed. Both parsed 85/85 sources in the controlled raw retrieval case with zero REST blob requests and peak concurrency of four. Both passed missing, interrupted, mismatched and throttled responses as well as keyboard and mobile release checks.

## Final state

Backup comparison confirmed 12 modified originals, four additions and no removed originals. No dependency changes, staging, commit or deployment. Phase 27 has not started.
