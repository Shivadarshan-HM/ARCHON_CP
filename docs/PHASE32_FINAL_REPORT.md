# ARCHON | Phase 32 final verification

## Scope and outcome

Phase 32 finishes the browser-only plan. This phase adds regression checks and documentation. The application and its previous functionality are unchanged. No backend, account, database, service credentials, new dependency, tracking service or deployment was added. Older backend and account sources remain in the checkout for preservation. They are excluded from the ten-asset browser build. A static HTTP origin serves HTML, JavaScript, styles and WebAssembly. Opening index.html directly from disk is unsupported.

## Privacy boundaries

| Action | What happens |
| --- | --- |
| Open the app | The browser loads static assets. No sign-in or repository request is needed. |
| Choose ZIP or folder | Selected files and derived evidence are processed in browser memory. Local analysis requires no external origin. Reading source excerpts can reread the selected local file. |
| Submit a public repository | The browser contacts GitHub directly. GitHub can see the requested repository, requested files and IP address. Retrieval uses anonymous requests with omitted credentials, no referrer and no-store. GitHub limits, CORS and missing files can reduce coverage. |
| Explore | Filters, progress, selected files and graph views are temporary session state. Tab isolation, clearing, replacement and reload are checked. |
| Optional local AI | Static analysis runs independently. A supported browser may download and retain its own model after opt-in. The controlled tests exercise availability, fallback and cancellation, not a real model download. |
| Copy or download | An explicit user action can create clipboard content, Markdown, ZIP or portable JSON files outside the active session. Treat exports as potentially sensitive. Clearing ARCHON does not erase copies saved by the user. |
| Leave the page | The application clears its active session on pagehide. This is lifecycle cleanup, not a guarantee of immediate memory erasure or control over browser history, extensions, OS swap, browser crash reports, server access logs or previously saved files. |

For private projects, use local ZIP or folder mode. Avoid putting sensitive information in URLs. Source previews can contain project code. Filtering and redaction do not guarantee that a repository or exported document is safe to share.

## Repeatable checks

From the project root with the existing locked dependencies installed and Chrome available, run the following command.

```powershell
npm run test:final
```

This core command runs a production build, the browser project unit tests, the focused privacy check and the isolated runtime check. The isolated check creates and removes its own temporary build copy. For an existing build use `npm run test:privacy`. To use Microsoft Edge set the process environment variable BROWSER_CHANNEL to msedge. For the extended regression matrix, use a PowerShell session from the project root after building.

```powershell
Set-Location frontend/browser
$env:ARCHON_TEST_CLIPBOARD = 'memory'
$env:ARCHON_CAPTURE = ''
$env:ARCHON_SCREENSHOT = ''
node check.mjs
node architecture.check.mjs --3d
node orbit.touch.mjs
$checks = 'launcher inputs retrieval hybrid accuracy evidence release architecture hierarchy clusters modules progressive memory http environment data symbols workflow impact guide contributor localAI exports largeGraph streaming'
foreach ($check in $checks.Split(' ')) {
  node "$check.check.mjs"
  if ($LASTEXITCODE) { throw "Failed $check" }
}
```

Use synthetic fixtures for verification. The export test accepts an in-memory clipboard to avoid changing the workstation clipboard. Normal application copy and download actions are unchanged. The full streaming test is resource intensive. It includes the shared large-graph navigation check. The standalone largeGraph script also checks a special long-name replacement case.

## What the new check observes

The new privacy suite scans all built JavaScript entry points, including both workers, for common persistence and transport APIs. It also instruments page calls to Web Storage mutation methods, cookie assignment, IndexedDB opening, Cache Storage opening, origin-private directory access, service worker registration, beacon sending, clipboard writing and file-save pickers when available. The test records API names only. It verifies empty browser storage and history state in a clean context, listens for unexpected requests, downloads, popups, WebSockets, page errors and a synthetic source marker in console output, and checks preview response headers.

The test opens a local ZIP, checks a second tab, explores clusters, replaces the project, clears the session, simulates pagehide and reloads the page. A separate controlled GitHub response verifies explicit submission and a bodyless GET without authorization, cookie or referrer headers. Local requests are limited to the static origin and expected asset names. The static scan is a regression guard. Page hooks do not instrument every possible browser operation or worker API. These checks are not a formal security audit.

## Final results

| Area | Result and evidence |
| --- | --- |
| Build | Strict type checks and browser dependency allowlist passed. The isolated build produced identical ten-asset output with and without synthetic backend, account, database and AI configuration. The runtime test rejected an intentionally misplaced import in its temporary copy. |
| Automated checks | 117 browser project tests and 17 legacy regression tests passed. Repeated test runs are counted once. |
| New privacy check | Chrome and Edge passed local request restrictions, storage monitoring, tab isolation, replacement, clearing, simulated pagehide, reload and controlled GitHub opt-in. |
| Inputs | Chrome passed folder and ZIP parity, drag and drop, invalid and oversized inputs, skipped files, progress, cancellation, retry and partial coverage. |
| GitHub retrieval | Controlled responses covered archive success and failure, raw file retrieval, bounded concurrency, REST fallback, throttling, interruption, cancellation and quotas. One fixture read 85 raw files with a peak of four concurrent requests. No live service was needed. |
| Analysis | All 11 accuracy fixtures passed. Evidence checks covered Python, FastAPI, React, TypeScript, Express, monorepo, database, ML, missing manifests, cycles and configuration. Negative controls covered ambiguous and unresolved links and inert repository content. |
| Visualizations | Chrome passed 2D, 3D, touch emulation, reduced motion, hierarchy, clusters, list navigation, module browsing, progressive handoff, evidence and keyboard interaction. |
| Contributor features | Chrome passed HTTP methods, environment names, data, code symbols, workflows, change impact, setup guide and the end-to-end contributor walkthrough across 11 destinations. |
| Exports | Chrome verified six Markdown documents, a ZIP, portable export and import, redaction, malformed and oversized imports, and the copy fallback. The copy test used an in-memory clipboard. It did not verify the operating system clipboard. |
| Size checks | The 30,000-file fixture reached the workspace in 5.758 seconds in Chrome and 4.622 seconds in Edge. Paging and navigation passed. The standalone Edge run also tested a long filename, replacement and clearing. Chrome passed the 200 MiB ZIP and 2 MiB source cases, and parsed 500 MiB of expanded padded sources in 111.119 seconds. |
| Optional AI | Chrome exposed the native API but the availability check timed out. Edge did not expose the API. Both browsers passed the controlled tests for opt-in, valid and invalid references, cancellation, failures, privacy and fallback. No native model response was verified. |
| Memory | The Chrome worker fixture measured zero active workers at completion. Its live JavaScript heap increased by 3,367,964 bytes. The measured heap after clearing was still above the initial baseline. This fixture does not prove the absence of leaks. |
| Isolation | Chrome passed old link normalization, service isolation, direct GitHub opt-in, session clearing, missing API routes and reload in the temporary isolated build. |

Local ZIP limits remain 200 MiB compressed, 500 MiB expanded, 2 MiB per source, 100,000 entries, 30,000 eligible sources and a five-minute analysis deadline. Folder and GitHub budgets are separate. See the [browser guide](../frontend/browser/README.md) for details.

These timings are for synthetic test fixtures on this machine. File sizes, source complexity, available memory and CPU load affect real performance. No unlimited repository size or complete resolution of dynamic code is implied. Check each report's coverage and skipped-file counts. Desktop Chrome received the extended suite. Edge received targeted privacy, optional AI and large-repository checks. Mobile and touch checks used emulation. No physical phone, Firefox, Safari, live GitHub availability or production hosting check was performed.

## Workspace changes and preservation

- package.json adds test:privacy and test:final.
- frontend/browser/privacy.check.mjs is the new browser and bundle privacy regression check.
- frontend/browser/exports.check.mjs adds an optional in-memory clipboard for unattended testing.
- README.md links to the verification instructions and explains the privacy boundary.
- docs/PHASE32_FINAL_REPORT.md is this report.

The pre-phase snapshot at backups/phase32-before/workspace.zip contains 395 tracked and non-ignored files. SHA-256 is b23f845f50c8b7253d86beabe16b6cd9b85099ef889d1b83309dafbf337e54f7. No original file was removed. Three existing files changed and two were added. No staging, commit, backend startup, account configuration or deployment was performed.
