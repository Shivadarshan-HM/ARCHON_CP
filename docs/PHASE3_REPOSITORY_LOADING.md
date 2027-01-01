# Phase 3 — Repository input and loading

The browser application at http://127.0.0.1:4179/ accepts public GitHub URLs, conventional ZIP32 archives and local folders. Phase 4 has not started. The existing authenticated application remains a separate entry.

## How to use it

From the repository root in PowerShell, run the following with the existing frontend and phase1 dependencies installed.

```powershell
Set-Location frontend/browser
node build.mjs
node serve.mjs
```

Open the preview, then use one of the following inputs.

| Input | Behavior |
| --- | --- |
| Choose folder | Select one project directory. Your browser may describe this as uploading files. The application reads selected files on the device. File paths are relative to the selected folder. For browsers without directory selection, use ZIP. |
| Choose ZIP or drop a ZIP onto the local panel | Analyze a single .zip file. The ZIP reader removes a common outer directory when present. The included phase1/example.zip has seven parsed files and four links. |
| GitHub | Paste an HTTPS repository root such as https://github.com/pypa/sampleproject. The www form and optional .git suffix are accepted. GitHub receives the requested public repository details. No account or token is used. |

Use Clear session to return to all three choices. Replace ZIP immediately discards the old session. Reload also clears the application. No repository history is saved.

## Implementation

The new worker turns each source into the same in-memory list of relative paths, sizes and lazy byte readers. This is a loading interface. The visible file list continues to show only parsed source. The worker validates paths, duplicate names, file/directory collisions and sizes before invoking the existing analyzer. The selected folder root is removed once, and mixed roots and inconsistent names are rejected. The app keeps file references for parsed folder files to support local source navigation and releases them on disposal. The browser still controls garbage collection.

Public GitHub loads resolve the default branch to a commit, attempt the commit ZIP, then use the bounded tree/blob path if that download fails. Requests use the existing fixed GitHub hosts, no credentials and no redirects. The fallback reads at most 20 eligible files and flags incomplete results. Remote source excerpts remain unavailable. Local source is treated as data and never executed.

| Files added | Role |
| --- | --- |
| phase1/analysis.ts | Existing parser and import resolution extracted from the Phase 1 worker for both worker entries |
| frontend/src/browser/engine/loadRepository.ts, worker.ts | Input adapters, validation, progress, analysis handoff and cleanup |
| frontend/browser/loaders.check.mjs, inputs.check.mjs | Loader unit checks and real browser input tests |
| docs/PHASE3_REPOSITORY_LOADING.md | This report |

| Files updated | Role |
| --- | --- |
| phase1/worker.ts | Keeps the original prototype message contract and calls the shared analyzer |
| frontend/browser/build.mjs, check.mjs, style.css | Browser worker entry, ZIP-specific test selectors, controlled interception and local input styles |
| frontend/src/browser/main.tsx, Workspace.tsx | Folder picker, ZIP drop, input guidance and source label |
| frontend/src/browser/engine/types.ts, browserAnalysis.ts, AnalysisSession.ts, excerpt.ts | Typed folder messages, direct local excerpts and cleanup |

No packages or lockfiles were added or changed. The build reuses both existing dependency trees.

## Verification

| Run | Observed result |
| --- | --- |
| Strict builds | Browser entry and Phase 1 passed. Browser bundle check passed. |
| Loader unit suite | 9/9 passed. URL allowlist, path and root errors, lazy reads, Unicode, folder and ZIP parity, limits, pinned archive and fallback, unavailable GitHub responses. |
| Session suite | 10/10 passed, including cancellation, stale results and disposal. |
| Existing frontend tests | 17/17 passed. |
| Phase 1 npm test | All checks passed including 11 baseline fixtures, corrupt archives, symlinks, limits, cancellation, controlled remote failures and exact dependency counts at 10, 100, 500, 1,000 and 5,000 synthetic files. |
| Live GitHub in Chrome | pypa/sampleproject at 621e4974ca25ce531773def586ba3ed8e736b3fc used the tree fallback. 12 listed, 5 eligible, 5 parsed, 1 resolved import and 3 external or unresolved. The direct archive success case was covered by a controlled response only. |
| Folder and ZIP in Chrome and Edge | Real temporary folder with nested imports, ignored dependency and credential paths, README, binary, invalid UTF-8 and oversized source. Both routes gave 8 listed, 3 outside scope, 5 eligible, 4 read, 2 parsed, 3 skipped and 1 resolved link. Verified folder reselection, source navigation, invalid drop, local-only requests and 375px layout. |
| Controlled remote limit | A 21-file fixture resulted in 20 blob requests, 20 parsed files, 1 skipped and visible partial coverage. |

The first Edge rate-limit simulation unexpectedly reached the live public sample after cancelling the preceding request. The test now keeps one interceptor across cancellation and retry, checks the request count and blocks GitHub DNS resolution in non-live browser runs. The corrected regression suite passed in Chrome and twice in Edge. It exercised 11 archives, 65-file paging, inert HTML, cancellation, simulated denial, replacement, reload and storage checks.

## Reproduction

Run from frontend/browser after building. The browser checks use installed Chrome and Edge. Only the live run needs public GitHub access.

```powershell
node --test session.check.mjs loaders.check.mjs
node inputs.check.mjs
node check.mjs
node check.mjs --live
$env:BROWSER_CHANNEL = 'msedge'
node inputs.check.mjs
node check.mjs
Remove-Item Env:BROWSER_CHANNEL
Set-Location ../../phase1
npm.cmd test
```

## Boundaries

- Up to 10,000 selected folder files before filtering, or 10,000 ZIP entries. A directory with large dependency or Git folders may need a smaller selection or a cleaned ZIP. Browser enumeration happens before the page can enforce the selection limit.
- Up to 5,000 eligible sources, 256 KiB per file, 64 MiB readable folder source or expanded ZIP, 24 MiB compressed ZIP. Parsing covers Python, JavaScript, JSX, TypeScript and TSX.
- Selection depends on browser directory support. Empty directories have no file representation. A ZIP with a single top-level directory is treated as a wrapped project. Path and filename filtering cannot guarantee detection of every secret embedded in ordinary source code.
- Chrome and Edge were exercised on Windows. Physical mobile devices, Firefox, Safari, production hosting and the backend were outside this run.

## Recovery

The private ignored backup backups/phase3-before/workspace.zip has SHA-256 31c5e20d52d57bda7cfedac8f76b0d25c809e299c9eb04f57ef9c13dbe9284e8. It contains 260 tracked and non-ignored original files. It excludes ignored databases, credentials, dependency directories and generated builds. Extract into a separate empty directory for comparison. Git HEAD remained 036c5ccd63fccce195ee63e0523226ab40461cdd on codex/browser-migration. No staging, commits, pushes or migrations were performed.

The final byte comparison against the archive found 250 unchanged files and the 10 intentional updates listed above. All originals remain present. Six new files were added including this report.
