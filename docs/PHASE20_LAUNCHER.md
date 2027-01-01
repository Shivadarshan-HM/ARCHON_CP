# ARCHON Phase 20 | Browser launcher

The migration plan groups phases 20 through 22. This phase covers the first release task, removing simulated launcher behavior. It includes local release checks. No deployment or Phase 21 work was performed.

## What changed

The default static app already used the analysis worker. The separate Vite app could still render a timer-driven demo at `/landing`. Its old code chose results from the URL. The old design remains intact in `frontend/src/LandingPage.tsx` for reference. Both launch paths now open the browser tool. Neither build imports that page.

- Open a public GitHub repository, a local ZIP, a folder, or a saved analysis. Example links only fill the URL. Submission is explicit. The form explains direct GitHub traffic and the existing 20-file fallback limit.
- The GitHub form comes first on phones and desktops. The launcher describes the architecture map and contributor tools. Input-specific labels accompany worker progress. Restoring a saved analysis reports validation. Progress stays indeterminate until counts are available.
- Cancel or encounter a GitHub failure and the validated URL returns to the form for editing or manual retry. Changing input type, completing analysis and clearing a session remove the retry state. No credentials, backend, new persistence, external AI service or authentication are needed.
- The legacy Vite server mounts the ten allowed browser assets under `/landing/`. The produced HTML references the nested stylesheet and module. Workers and grammars resolve relative to their scripts. Legacy React navigation opens that standalone document. Old query strings and fragments are stripped before use. The normal static app still uses the root path.

## File inventory

| Location | Change |
| --- | --- |
| frontend/src/browser/main.tsx, RepositoryForm.tsx | Launcher order, instructions, source labels and retry URL |
| frontend/src/browser/state/AnalysisController.ts, analysisReducer.ts | Source kind, validation stage, retry lifecycle |
| frontend/src/browser/normalizeEntry.ts | Handle nested launch without entering the legacy app |
| frontend/browser/style.css | Form layout, input sizing, button and status styles |
| frontend/src/App.tsx, frontend/vite.config.ts | Replace the simulated route and register the legacy build integration |
| frontend/browserLauncher.ts, frontend/browser/static.d.mts | New Vite integration and types for the existing asset and policy definitions |
| frontend/browser/launcher.check.mjs, frontend/browser/session.check.mjs | New browser suite and saved-session regression test |
| frontend/package.json | New test:launcher command |
| docs/PHASE20_LAUNCHER.md | This report |

No packages or lockfiles changed. The legacy build now runs the existing browser compiler and needs its installed phase1 tools. Restart the legacy dev server to pick up browser source edits. Use the normal browser development script for ongoing browser work.

## Validation

| Check | Result |
| --- | --- |
| Strict browser production build | Passed. Ten static assets |
| Browser unit and legacy Node tests | 89 and 17 passed respectively, zero failures |
| Launcher checks in Chrome and Edge | Passed on the standalone app, Vite development server and production preview |
| Existing browser regression suites | 17 runs in each browser passed |
| Isolated Chrome runtime | Clean and synthetic service environments built identical assets. Unapproved imports were rejected. Stale links, separate tabs, storage, explicit GitHub access, reload and clear passed |
| Legacy production build | TypeScript and Vite passed. The scratch output was outside the app and left intact. Vite flagged a large legacy workspace chunk and the extra browser build time |
| Layout | Checked horizontal overflow at 320, 390 and 1280 pixels. Visually inspected 320 and 1280 pixel captures |
| Formatting | Prettier checks passed for the launcher implementation and tests. Tracked entry file whitespace checks passed |

The launcher suite held a GitHub request for 1.9 seconds, past the old demo delay. It verified a single request and no workspace, then cancellation, an explicit retry returning HTTP 403, and a successful retry with controlled metadata, commit and ZIP responses. The real parser showed exactly the supplied file. Other checks covered invalid credentials in a URL, example selection, keyboard submission, invalid saved data, local ZIP source recovery and clearing. Both Vite modes ran the worker and displayed a source excerpt. A unit test held a saved-session read open while a prior job finished and verified that the late response could not replace validation.

Regression coverage included 11 accuracy cases per browser, input limits, evidence, session lifecycle, 2D and 3D maps, touch, hierarchy, HTTP methods, configuration, data models, symbols, workflows, impact, exports, contributor guidance and optional local AI. Controlled local AI and fallback checks passed. Chrome's native availability check timed out and Edge lacked the API. Real model generation remains unverified.

### Live GitHub checks in Chrome

Both archive requests to codeload.github.com failed with net::ERR_FAILED. API calls succeeded and ARCHON used the existing tree and blob fallback. The cause of the archive failure was not established. The archive success path was exercised with controlled responses only.

- octocat/Hello-World at 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d listed one file outside scope and showed the unavailable architecture state.
- sindresorhus/is-plain-obj at 666df7c10035f7e26f27ec214fe5ae3173435f34 listed 14 files, parsed five and showed five architecture nodes with two imports into index.js. The fallback remains capped at 20 eligible files. Use a local folder or ZIP for deeper coverage and source excerpts.

## Reproduction

Run from the repository root with installed dependencies.

```powershell
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:runtime
npm.cmd --prefix frontend run test:launcher
npm.cmd --prefix frontend run build:legacy -- --outDir ../scratch/phase20/legacy-dist
npm.cmd --prefix frontend run test:launcher -- --legacy
$env:BROWSER_CHANNEL='msedge'
npm.cmd --prefix frontend run test:launcher -- --legacy
```

The optional legacy check expects that scratch build. The normal app serves from `frontend/browser/dist`. The legacy output is only for compatibility checks.

## Preservation and handoff

The local pre-edit archive `backups/phase20-before/workspace.zip` contains the 352 tracked and non-ignored untracked files present at the start. It excludes ignored artifacts. SHA-256 `99d98596e738a73d4a1c5e779d40440f199039606e7f8512109dd9991a6bb746`. Comparison found ten edited originals, four additions including this report, and no deleted originals. No changes were staged or committed. The original landing source, backend, analysis algorithms, other workspace tools and lockfiles were preserved.

The remaining release work includes hosted static deployment checks, broader resource and accessibility testing and contributor task validation. Phase 21 is pending.
