# Phase 6 — Repository analysis and evidence verification

The [migration plan](BROWSER_MIGRATION_PLAN.md) combines Phases 5 and 6 into one analysis and evidence milestone. Phase 6 targets precise source locations, additional static import and reference patterns, unsupported targets and false positives. Phase 7 has not started. The legacy application, backend, authentication, databases and deployment configuration remain in place.

## Try it

Open http://127.0.0.1:4179/ and refresh an older tab. Choose the seven-file local archive at scratch/phase6/archon-evidence-demo.zip. It contains small, inert examples, intended only for static inspection. Expand **Analysis evidence**, search for **PATCH /edit** and select **src/web.ts:2** to inspect the cited request. Search for **Dynamic target** to see why the worker declined to guess a link. Search also matches relative filenames and the explanation behind a finding. Clearing a search restores the full category list. Source excerpts remain local to ZIP and folder sessions.

## Changes and boundaries

- The browser analyzer recognizes literal CommonJS require calls and dynamic import calls in the supported JavaScript and TypeScript family. Nonliteral targets are counted separately as unresolved. No module code is executed. Explicit trailing directory imports consider index files. Ambiguous, out-of-root, missing and skipped targets remain outside the resolved graph.
- Multiline Python imports of the form from . import (...) now cite each imported name. The report carries source line counts. Session construction checks symbol, edge and parsed-source finding locations against the reported file length. Selections past the end are rejected before any read. These checks cannot prove that an arbitrary in-range citation is semantically correct. The fixture suite checks the actual locations and selected lines.
- A fetch call with a direct literal local URL and a single explicit literal method in a supported options object can contribute a request finding. The supported verbs are GET, POST, PUT, PATCH, DELETE, OPTIONS and HEAD. Duplicate method keys, spreads, computed properties and dynamic values are treated conservatively. Express registrations require at least one plausible handler expression beyond the path.
- Environment reads include Python os.environ literal subscripts and os.environ.get, plus JavaScript process.env literal brackets. Existing os.getenv and dot notation remain supported. Simple direct writes and deletes are excluded. No variable values or request bodies are added to the finding. The local source inspector can still show source literals.
- Conservative function-level guards keep a locally named require, process, fetch or os from hiding legitimate uses in unrelated functions. This is limited static binding analysis. It does not implement full language scope semantics, package exports, TypeScript paths, bundler aliases, runtime routers, or data flow. Complex destructuring, aliases, custom handlers, indirect calls and nested blocks can still yield omissions or false positives.
- Import diagnostics now explain likely causes and what to inspect. The interface searches only existing evidence metadata. GitHub tree fallback retains the 20-file ceiling and skips additional manifest reads. Existing size restrictions and the 10,000-finding cap remain in force.

## Independent comparison

The [new cases](../tests/phase6/cases.json) were written and run against the Phase 5 build before modifying the analyzer. Each fixture is zipped separately. The browser checker observes real worker results, compares a sorted list including duplicates, and rejects extra as well as missing links or non-technology findings. It checks for a synthetic secret marker and restricts test traffic to the local preview. Language labels are covered by the existing suite rather than counted as new results.

| Case | Phase 5 | Phase 6 | Expected rows |
| --- | --- | --- | ---: |
| Literal and computed loads | Miss | Pass | 4 |
| Locally bound require | Pass | Pass | 0 |
| Directory-only import, ambiguity and skipped targets | Miss | Pass | 5 |
| Multiline Python import lines | Miss | Pass | 3 |
| Explicit fetch options and uncertain methods | Miss | Pass | 3 |
| Environment reads versus writes | Miss | Pass | 5 |
| Function-local bindings | Miss | Pass | 4 |
| Valid and invalid route handlers | Miss | Pass | 5 |
| Python root ambiguity | Pass | Pass | 2 |
| Import cycle and incoming nonmember | Pass | Pass | 4 |
| Comments, strings, ignored files and unrelated calls | Pass | Pass | 0 |
| **Total** | **4/11** | **11/11** | **35** |

The original [Phase 0 cases](../tests/phase0/cases.json) remain unchanged. The Phase 5 browser harness now expects the explicit POST /x request in its supplemental fetch example, with no false GET. That update reflects new method support and is separate from the frozen original expectations. These deliberately small regression cases measure known patterns. They cannot establish accuracy across arbitrary real projects.

## Verification

- Headless Chrome 159 and Edge 159 on Windows passed all four browser suites. Both reproduced 55/55 original positives with 16/16 forbidden findings absent and 11/11 new exact cases covering 35 rows. The tests verified evidence search, local line jumps for PATCH, unresolved Python and computed imports, 375 CSS pixel layout, folder/ZIP parity, simulated GitHub limits, cancellation, clean-session storage and local-only network checks.

- Browser and Phase 1 TypeScript builds passed. 17 session tests, 9 loader tests and 17 existing frontend tests passed. The new session tests reject missing file lengths, out-of-range findings, symbols, links and source selections.
- The Phase 1 prototype suite passed the original fixtures, ZIP and input protections, cancellation, controlled GitHub failure scenarios and exact synthetic import chains through 5,000 files.
- During integration, the new cycle fixture caught an encoding error in the cycle separator. The previous environment default test caught an overly broad check for assignments. Both implementation defects were corrected without relaxing their assertions.
- In the Phase 6 Chrome preview a separate 5,000-file JavaScript ZIP produced 5,000 parsed files, 4,999 internal CommonJS links, zero unresolved imports and 5,001 findings. The session cleared. The local demo citation was verified in the running preview.
- **Live GitHub was incomplete.** Chrome reached pypa/sampleproject at commit 621e4974ca25ce531773def586ba3ed8e736b3fc. The tree fallback listed 12 files, 5 eligible, 3 read and parsed, 2 skipped. The page marked the analysis partial. A single retry returned HTTP 403 with x-ratelimit-remaining equal to 0. Full live retrieval was not verified in this phase. This does not affect local ZIP or folder processing. No credentials or proxy were introduced.
- Verification was limited to the local Windows environment. The narrow viewport checks are not physical mobile tests. Firefox, Safari, deployed hosting and backend integration are outside this phase.

## Files and preservation

Added the function binding helper at frontend/src/browser/engine/bindings.ts, browser test frontend/browser/accuracy.check.mjs, tests/phase6/cases.json and this report. Updated phase1/analysis.ts, phase1/model.ts, frontend/src/browser/EvidencePanel.tsx, four modules under frontend/src/browser/engine (AnalysisSession.ts, evidence.ts, syntaxEvidence.ts and verifyEvidence.ts), and frontend/browser/evidence.check.mjs and session.check.mjs. No package or lockfile changes.

The private ignored backup backups/phase6-before/workspace.zip has SHA-256 029cef357c12e7d81b594b1ade2c5930dfdfd19890209a0d8e4c15335919e5a0. It covers all 276 tracked and non-ignored original files, excluding ignored credentials, databases, dependency folders and generated output. Extract to a separate empty directory if a comparison is needed. The final byte comparison found 267 unchanged originals, 9 intended edits, 4 additions and zero deletions. The local demo is an additional ignored file. The branch remains codex/browser-migration at 036c5ccd63fccce195ee63e0523226ab40461cdd. Nothing was staged, committed, pushed or deployed.

## Repeat the checks

Use the installed dependencies in phase1 and frontend, with Chrome and Edge installed. Run from the repository root in PowerShell.

```powershell
Set-Location phase1
npm.cmd test
Set-Location ../frontend
node --test test/apiRetry.test.js test/authIntegration.test.js test/dashboardIntegration.test.js test/graph3dLayout.test.js test/resetPassword.test.js
Set-Location browser
node build.mjs
node --test loaders.check.mjs session.check.mjs
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  node accuracy.check.mjs
  node inputs.check.mjs
  node evidence.check.mjs
  node check.mjs
}
Remove-Item Env:BROWSER_CHANNEL
# Optional live public GitHub check, subject to anonymous quota
node check.mjs --live
# Start only if the preview is stopped
node serve.mjs
```
