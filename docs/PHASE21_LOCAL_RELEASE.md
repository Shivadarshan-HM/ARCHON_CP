# Phase 21 | Browser reliability and local release checks

The migration plan groups phases 20 through 22. This phase covers public repository loading, bounded analysis, export validation and keyboard use on the local static application. Deployment was explicitly excluded. No hosting configuration, backend, database, login or AI integration changed.

## Behavior

1. Submit a public URL to load metadata and a pinned revision. ARCHON still tries the commit archive first. In tree fallback it observes GitHub's remaining request count and subtracts five for later use. It reads at most 40 eligible source files, or 20 if the quota was never reported. This is a ceiling, not a guarantee. Every file also has to pass the existing path, size and language checks.
2. Remaining quota is tracked across the current scan only. Known quota decreases with requests. Later headers may lower the budget. A low quota before obtaining a tree produces a local-input recommendation. With a tree and no remaining source budget, the index remains available with zero blob reads. A zero budget also blocks manifest reads. Other tabs and users sharing an IP can spend the same quota.
3. The coverage warning appears above the architecture map. Skipped and failed reads remain visible. A truncated tree still carries a warning when retrieval stops. GitHub mode does not provide source excerpts. Use a local ZIP or project folder for wider coverage.
4. The fallback reports the actual source reads it attempts. It no longer emits a message per skipped file after the request budget is exhausted. Local ZIP and folder progress keeps the previous stage names.
5. Keyboard focus follows the analysis state. Invalid URL submission returns focus to the input. Starting work focuses Cancel. Results focus the repository heading, and failures or cancellation focus their messages. Dismissing a failure or clearing a workspace focuses the URL field. The launcher separates the live status from the Cancel button.
6. Existing ceilings remain in force. The ZIP limit is 24 MiB. Readable input is bounded at 64 MiB, individual source files at 256 KiB, indexed entries at 10,000 and eligible files at 5,000. Portable sessions remain limited to 8 MiB. Request and worker timeouts remain 12 and 90 seconds respectively.

## Measurements

The new browser suite uses controlled GitHub responses and real analysis workers. Counts include progress messages from loading and indexing. Both browsers returned the same counts.

| Eligible sources | Reported remaining at tree | Source requests | Worker progress messages |
| ---: | ---: | ---: | ---: |
| 41 | 55 | 40 | 50 |
| 5,000 | 7 | 2 | 12 |
| 41 | 5 | 0 | 9 |

The 5,000-file fallback retained accurate skipped counts and marked the exported project overview as partial. With five reported requests left, no source or manifest requests were made. The 5,001-file ZIP was rejected. A separate 5,000-file ZIP could be cancelled by keyboard and replaced immediately. In the first run, preparing and opening 5,000 short TypeScript files took 1,512 ms in Chrome and 1,436 ms in Edge. When repeated under load after the keyboard fix, the times were 4,441 ms and 9,804 ms respectively. These measurements include fixture creation, file transfer and rendering. The synthetic sources are tiny and the variation makes them unsuitable for predicting the speed of a real project.

A live Chrome run against sindresorhus/is-plain-obj at commit 666df7c10035f7e26f27ec214fe5ae3173435f34 received HTTP 200 from GitHub's API. The archive endpoint failed with net::ERR_FAILED. ARCHON selected a 35-file ceiling, listed 14 files, parsed all five eligible files, and displayed five nodes and two internal imports. Six external or unresolved references were reported. The live archive failure remains unexplained. A controlled ZIP response exercises the success path separately.

## Verification

| Test | Result |
| --- | --- |
| Browser production build | Strict TypeScript and bundle checks passed |
| Browser unit tests | 91 passed, including missing, malformed, zero, reduced and high quotas, early stops and branch validation |
| Legacy Node tests | 17 passed across five suites |
| Browser regressions | 18 existing checks plus the new release suite per browser. All 38 Chrome and Edge runs passed |
| Isolated Chrome runtime | Ten static assets were identical with and without synthetic service environment settings. Service isolation, stale links, tab isolation, direct GitHub opt-in, fallback, reload and clear passed |
| Shared Phase 1 prototype | Passed fixture, ZIP, quota, interruption, input limit, import chain, cancellation and storage tests. The separate 5,000-file chain reported 8,423 ms elapsed and a 175.6 ms maximum heartbeat gap |
| Formatting and consistency | Prettier passed on changed TS, TSX, CSS and test files. The local preview returned HTTP 200 |
| Accessibility | Keyboard recovery, old-link cancellation, reduced motion, 360 pixel width and existing keyboard, touch and responsive checks passed. No formal conformance audit or screen reader certification was performed |

The browser suites covered accuracy, inputs, evidence, sessions, the launcher, architecture in 2D and 3D, touch, hierarchy, local AI, contributor guidance, exports, impact, workflows, symbols, data, HTTP and environment views. Export checks compared Markdown, clipboard and ZIP, verified redaction and portable session restoration, and rejected invalid and oversized imports. Controlled local AI behavior passed. The Chrome native model availability check timed out and Edge had no API. Native generation was not verified.

One initial test caught a changed completion label for local sources. The original label was restored and the input suite rerun in both browsers. A follow-up check covered old links where an earlier notice could take keyboard focus from Cancel. Both release suites passed again with this correction.

## Files

| Paths | Purpose |
| --- | --- |
| phase1/input.ts, phase1/analysis.ts | Shared API quota checks, branch validation, bounded progress and partial retrieval reporting |
| frontend/src/browser/engine/evidence.ts | Treat zero as a real fallback budget for manifests |
| frontend/src/browser/RepositoryForm.tsx, main.tsx, Workspace.tsx | Input guidance, keyboard recovery, result heading, visible coverage notice |
| frontend/browser/style.css | Focus indicator for programmatically focused elements |
| frontend/browser/loaders.check.mjs, release.check.mjs | Quota unit tests and new browser checks |
| frontend/package.json | test:release script |
| frontend/browser/README.md, docs/PHASE21_LOCAL_RELEASE.md | Browser usage and verification record |

No dependencies added. No lockfiles changed.

## Repeat locally

From the repository root with the existing dependencies installed, run the following in PowerShell.

```powershell
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:runtime
npm.cmd --prefix phase1 test
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL=$channel
  npm.cmd --prefix frontend run test:release
}
```

The release test uses a loopback server, generated ZIPs and intercepted remote responses. It does not require GitHub access. The live smoke test was separate.

## Preservation and next steps

The verified local archive `backups/phase21-before/workspace.zip` contains 356 original tracked and non-ignored untracked files. SHA-256 `9acd7f059c38ba963c776eb36648b428c0673e7ebae10ee0d4bcabc0752df611`. Ignored files, dependencies, build output, Git history and environment secrets are outside this snapshot. The final comparison found 10 modified originals, two additions including this report and zero deletions. The branch and HEAD stayed unchanged, with no staged changes.

Phase 22 has not started. Real contributor task completion, assistive technology testing with people and final presentation review remain open. No deployment was attempted.
