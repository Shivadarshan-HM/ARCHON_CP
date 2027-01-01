# ARCHON Phase 38 verification

The browser build passed strict checking. All 110 unit tests passed, including five new tests. No runtime dependencies, accounts, backend services or persistence were added. No deployment was performed.

## Implementation

| File under frontend/src/browser | Behavior |
| --- | --- |
| http/links.ts | Index parameterized routes by path segment. Keep literal and parameter alternatives so overlapping endpoints remain ambiguous. Preserve method checks and source order within each priority group. |
| data/usage.ts | Sweep function and method ranges in line order per file. Attribute an operation only when a single owner is active. Preserve original operation order. |
| engine/liveArchitecture.ts | Slow intermediate previews as the number of groups and measured snapshot cost grow. Always publish the initial map, first parsed file, first resolved import and final state when available. |
| engine/githubSources.ts | Retry raw HTTP 502, 503 and 504 once per affected file after 250 ms, with at most three retries per repository. Keep blob verification and existing REST limits. Stop new requests on 403 or 429. |

## Measurements

Single runs on this Windows machine with Node 20.20.2. Timing varies with CPU load and browser startup. The synthetic unit checks time only the lookup functions on fresh inputs. Each verifies all 5,000 associations.

| Workload | Before | After |
| --- | ---: | ---: |
| 5,000 requests against 5,000 parameterized routes sharing a prefix | 5,735.2 ms | 156.4 ms |
| 5,000 operations against 5,000 methods in reverse line order | 811.0 ms | 19.9 ms |
| ARCHON browser source ZIP to visible dashboard sidebar in Chrome | 4,329 ms | 4,474 ms |

The dashboard run used the source tree at each stage, so the two archives differed. Both contained 109 eligible TS and TSX files. The baseline reported 535 symbols and the revised source reported 539. These observations do not establish a general loading speedup or a reduction in peak memory. The indexes trade temporary memory for less repeated scanning.

## Browser checks

| Input | Chrome 159 | Edge 159 |
| --- | --- | --- |
| ARCHON ZIP through dashboard | 109/109, 539 symbols | 109/109, 539 symbols, 4,748 ms |
| Installed fflate browser.js through folder worker | 114 symbols | 114 symbols |
| Synthetic wide folder through worker | 10,000/10,000 parsed, 39 previews | 10,000/10,000 parsed, 44 previews |
| Local privacy and session lifecycle | Passed | Passed |

The ZIP run navigated Workflows, Data models, API endpoints and Architecture at 1366 × 768 with no horizontal overflow or uncaught page errors. The folder checks used browser File objects directly. The wide test verifies the final worker preview count, not rendering 10,000 simultaneous objects. A separate Chrome regression passed client-to-model tracing, API navigation, method mismatch reporting, data usage, prompt privacy and Markdown source attribution.

The live Chrome test used [sindresorhus/is-plain-obj](https://github.com/sindresorhus/is-plain-obj/tree/666df7c10035f7e26f27ec214fe5ae3173435f34). The ZIP was unreadable. All six eligible files were retrieved via verified raw reads with zero REST file reads. One file received text analysis only. The 503 recovery and throttling checks used controlled unit inputs. The live run did not exercise every error status.

## Privacy and remaining limits

The built scripts were scanned for persistence and transport APIs. Local sessions showed no external requests, cookies, web storage entries, IndexedDB databases, Cache Storage entries, registered service workers or history state. Tests checked a second tab, repository replacement, clearing, simulated pagehide and reload. The environment sentinel stayed out of rendered text. The intercepted GitHub opt-in request carried no local marker or request body.

Public URL analysis contacts GitHub and exposes ordinary network metadata to GitHub. Local files stay within the browser in the tested flows. Explicit downloads remain on the device. These checks cannot guarantee immediate memory erasure, control browser extensions or verify every possible input. Browser RAM, provider restrictions, ambiguous runtime behavior and parser coverage remain limits. Firefox, Safari and physical mobile devices were not tested.

## Reproduce from frontend/browser in PowerShell

Run with existing project dependencies and installed browsers. The last command contacts public GitHub and follows the current default branch.

```powershell
node build.mjs
node --test --test-concurrency=2 --test-reporter=spec (Get-ChildItem -Name *.unit.mjs)
$env:BROWSER_CHANNEL='chrome'
node phase38.check.mjs
node phase37.check.mjs
node privacy.check.mjs
$env:BROWSER_CHANNEL='msedge'
node phase38.check.mjs
node privacy.check.mjs
node phase35.check.mjs --live
```
