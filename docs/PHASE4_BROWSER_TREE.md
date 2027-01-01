# ARCHON Phase 4 — Repository tree and worker lifecycle

**Complete for the browser entry. Phase 5 has not started.**

The [migration plan](BROWSER_MIGRATION_PLAN.md) defines a combined session and loading gate for Phases 2–4. Phase 3 normalized inputs inside a worker. Phase 4 keeps a browsable index in the active session after that worker exits. Source analysis rules, graph inference and the legacy application's default entry remain unchanged.

## Try the result

Open http://127.0.0.1:4179/ and reload if an older bundle is still open. Choose a folder, a ZIP such as phase1/example.zip or a public GitHub repository. Expand **Repository files** below the coverage counts. Navigate into a directory, use the up arrow or Root to return, and select a parsed source to open it in the inspector. The tree opens automatically when nothing parsed. Clear session to release the project.

| What the user sees | Meaning |
| --- | --- |
| Parsed | A file backed by a successful parser result. Selection opens definitions and links, with source excerpts for local inputs. |
| Skipped | An eligible file that could not be parsed. The row gives the worker's reason, including size, encoding, binary content, syntax or complexity, retrieval failure or unavailability. |
| Outside parser scope | File metadata is visible, but its extension is outside the supported languages. No source button is offered. |
| Filtered | Existing filename and directory exclusions are reported as a count. Their paths are omitted from the index. |

The visible count plus filtered count equals listed files. The outside-scope metric includes both unsupported and filtered files. For truncated remote trees all counts describe only the returned portion. Empty directories are not represented.

## Implementation and constraints

- A sorted, session-only path index represents each input. Each visible record contains a relative path, byte size, status and optional skip reason. It contains no reader, file handle, source text or archive bytes. The view computes immediate children on demand, groups folders first and pages 40 rows at a time. The existing parsed-file search remains available.
- The shared parser now emits an optional skip callback and final progress count. The browser worker builds the index, drops the temporary entry list, then sends the report. The client checks path safety, filtering, duplicates, sizes, source membership and coverage totals. Invalid progress counters terminate the request. The progress bar displays stage counts when available and uses indeterminate mode otherwise.
- The active session still keeps the original ZIP File or parsed folder File references and one decoded file cache for local excerpt navigation. Disposal releases application references. Worker termination and reference cleanup were observed or unit-tested. Browser garbage collection and immediate physical memory reclamation cannot be guaranteed.
- The current input limits remain in effect. These include 10,000 entries, 5,000 eligible sources, 256 KiB per source, 24 MiB compressed ZIP, 64 MiB expanded ZIP or readable folder source, and at most 20 eligible GitHub fallback reads. Remote source excerpts are unavailable. Filtering is filename-based and cannot identify every sensitive path or embedded secret. No new accounts, backend calls, packages, lockfiles or storage were introduced.

## Changes

| Location | Change |
| --- | --- |
| frontend/src/browser/engine/repositoryIndex.ts | New metadata construction, validation and directory traversal |
| frontend/src/browser/RepositoryBrowser.tsx | New paged directory browser and selection |
| frontend/src/browser/engine/types.ts, worker.ts, AnalysisSession.ts, browserAnalysis.ts | Browser report contract, worker handoff, validation and progress guards |
| frontend/src/browser/main.tsx, Workspace.tsx and frontend/browser/style.css | Progress bar, file browser integration, empty results and responsive styling |
| phase1/analysis.ts | Optional reporting hooks, preserving parser and import resolution behavior |
| frontend/browser/session.check.mjs, inputs.check.mjs | Unit and browser lifecycle, index and navigation tests |
| docs/PHASE4_BROWSER_TREE.md | This report |

## Verification results

| Run | Result |
| --- | --- |
| Strict TypeScript and bundling | Browser and Phase 1 builds passed. Browser legacy-client dependency check passed. |
| Node tests | All 14 session, 9 loader and 17 legacy frontend tests passed. New checks reject unsafe or inconsistent indexes, disallow unavailable selections, reject impossible progress and suppress callbacks after abort. |
| Phase 1 regression | Passed the 11 baseline fixtures, malformed inputs, network handling, source evidence, exact synthetic chain counts at 10, 100, 500, 1,000 and 5,000 files and active cancellation at 5,000 files. |
| Headless Chrome 159 and Edge 159 on Windows | Both passed check.mjs and inputs.check.mjs. Equivalent folder and ZIP indexes were identical. Eight listed files produced six visible rows across directories, two filtered paths, two parsed sources, one unsupported file and three skipped sources. Source selection, root-level parent return, skip reasons and mobile-width overflow checks passed. |
| Empty and paged results | A 43-file documentation-only archive displayed 40 then 3 rows. A filtered-only archive displayed an empty state without the excluded path. |
| Progress and cleanup | Observed 5/5 parser progress, index stage and zero active instrumented workers after local reads. Cancelled a 2,000-file ZIP, verified worker termination and immediately reopened a folder. |
| Controlled GitHub fallback | 21 entries, 20 blob requests, 20 selectable files and one unavailable row. Partial coverage was visible. Cancellation and simulated access denial passed. |
| Live Chrome | pypa/sampleproject at 621e4974ca25ce531773def586ba3ed8e736b3fc used the fallback. 12 listed and visible, 5 parsed, 0 skipped, 1 internal import, 3 external or unresolved. Direct archive success was tested with controlled responses. |
| Privacy and compatibility | Local integration checks observed only local requests. Existing clean-context browser storage, reload, error recovery and page-error checks passed. Firefox, Safari, physical mobile, production hosting and backend tests were outside this run. |

## Reproduce

Use the existing frontend and phase1 dependencies and installed Chrome and Edge. The live option contacts public GitHub.

```powershell
Set-Location phase1
npm.cmd test
Set-Location ../frontend
node --test test/apiRetry.test.js test/authIntegration.test.js test/dashboardIntegration.test.js test/graph3dLayout.test.js test/resetPassword.test.js
Set-Location browser
node build.mjs
node --test session.check.mjs loaders.check.mjs
node inputs.check.mjs
node check.mjs
node check.mjs --live
$env:BROWSER_CHANNEL = 'msedge'
node inputs.check.mjs
node check.mjs
Remove-Item Env:BROWSER_CHANNEL
# Start only if the preview is stopped
node serve.mjs
```

## Preservation

The ignored private recovery archive backups/phase4-before/workspace.zip has SHA-256 b5cd86912669789fa8027d50ca1420bee5ab4eb9981d78f03cbe1c78d17d2866. It covers the 266 tracked and non-ignored files present before Phase 4. It excludes ignored data, credentials, dependencies and generated builds. Extract into a separate empty directory to compare. The final comparison found 256 byte-identical originals, 10 intended edits, 3 additions including this report and no deletions. Git HEAD remained 036c5ccd63fccce195ee63e0523226ab40461cdd on codex/browser-migration. No staging, commit, push or deployment occurred.

The next gate concerns analysis accuracy and evidence. No Phase 5 work was started.
