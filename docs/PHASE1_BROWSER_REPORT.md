# Phase 1 · ARCHON browser feasibility report

**Decision — feasible for a bounded local-first prototype.** ZIP analysis and evidence-linked import graphs ran in two installed Chromium browsers without the ARCHON API, an account, a database or an AI service. Public URL analysis worked for two small projects via bounded GitHub REST retrieval. Direct archive access failed from Chrome in both live cases. Do not promise complete URL coverage or smooth operation on all devices. Phase 2 is paused.

[Instructions](../phase1/README.md) · [Screenshot](../phase1/preview.png) · [Example ZIP](../phase1/example.zip) · [Chrome measurements](../phase1/chrome-results.json) · [Edge measurements](../phase1/msedge-results.json) · [Live comparison](../phase1/live-results.json)

## Preservation and scope

Branch `codex/browser-migration`, HEAD `036c5ccd63fccce195ee63e0523226ab40461cdd`. Before development, the 215 original files matched the Phase 0 hashes. A second pre-change archive covers those plus the eight Phase 0 additions. The local, ignored `backups/phase1-before/workspace.zip` contains 223 files and has SHA-256 `3c2d83b35f43d30cb0fc7027077cbe8c49e2b488d58db45a1ff3fa5d9d376f0e`. It is a same-drive private checkpoint and excludes ignored environment files, databases, backups, dependencies and build output. Recover into a separate directory. No application edits, database migration, account changes, staging, commits or pushes were required.

The prototype is separate from the authenticated application. The existing setup, TypeScript diagnostic backlog and SQLite isolation concerns in [Phase 0](REGRESSION_BASELINE.md) remain. Do not use the old SQLite implementation for shared multi-user storage.

## What was built

| New paths under phase1 | Role |
|---|---|
| input.ts | ZIP32 directory validation, safe in-memory reads, size ceilings, CRC of read entries, source filtering and public GitHub retrieval |
| worker.ts, model.ts | Single disposable Web Worker per run. Loads grammar assets as needed, traverses syntax trees, extracts named definitions and static import sites, deletes parser trees and emits typed results |
| main.ts, index.html, style.css | Input, progress and cancellation, per-file inspector, selectable directed import neighborhood, paging, rotation and coverage |
| tsconfig.json, package.json, package-lock.json, build.mjs, serve.mjs | Isolated strict TypeScript, bundling, parser asset copying and static preview |
| test.mjs, three results JSON files | Browser automation, fixture comparisons, controlled failures, synthetic tiers and optional live URL/ZIP comparison |
| README.md, example.zip, preview.png | Reproduction guide, inert mixed-language demonstration and genuine Chrome output |

Pinned runtime inputs are web-tree-sitter 0.25.10 and tree-sitter-wasms 0.1.13. Development tools are TypeScript 5.9.3, esbuild 0.25.12, playwright-core 1.56.1, fflate 0.8.2 for generating test archives and Prettier 3.6.2. The browser uses native DecompressionStream for deflate. Existing frontend package files were not changed. The static output is about 6 MiB uncompressed, dominated by the four grammar assets. Each analysis loads only needed grammars.

### Visualization decision

The existing [System Universe](../frontend/src/components/SystemUniverse.tsx) has preset zones, minimum percentages and fixed inter-zone beams. Those could imply dependencies absent from the fixture. The lab uses [ARCHON's existing layout helper](../frontend/src/graph3dLayout.js) to order and position neighbors in an SVG projection. The inspector shows import direction and one-based source locations. This demonstrates data compatibility at the layout level only. The live React workspace and full 3D renderer were not integrated.

### Analysis scope

- Python module imports use relative paths, repository-root modules, packages and a conventional src root. JS and TypeScript support basic relative static imports and re-exports, including extension and index candidates. A link requires a unique matching parsed target. Unresolved and external references are counted together. Runtime import paths, alias maps, dynamic loading and complete language semantics remain open.
- A result is partial when visible eligible files are skipped or the GitHub tree is truncated. Listed files include unsupported or filtered files. Eligible files are supported paths after filtering. Read counts successful selected file reads. Parsed excludes malformed, binary, oversized and unsupported inputs. Counts are not an accuracy percentage.
- ZIP limits and other ceilings are listed in the README. Additional safeguards include 2,500 selected AST nodes per file, 50,000 symbols and 50,000 references across a run, a 90-second UI watchdog and 12-second fetch timeouts. Worker termination also stops pending analysis. No fixture code was executed.

## Verification

### Browser suite

Strict no-emit TypeScript and static bundling passed. The final inspector wording adjustment was followed by another strict build and the seven-file Chrome smoke test. Automated checks used temporary headless browser profiles on Windows, Node 20.20.2, Intel Core i5-13420H, 12 logical processors, 16 GiB RAM. No listener was observed on the legacy API's default port 8000 in the before and after checks. The preview serves static GETs only.

Both Chrome 159.0.8154.112 and Edge 159.0.4402.72 passed all 12 recorded check groups. They use the same browser engine family. No Firefox, Safari or physical mobile result is claimed.

- All 11 [Phase 0 fixtures](../tests/phase0/cases.json) ran as ZIPs. All **26 applicable positive symbol and file-import expectations** matched per browser. The other 29 positives, including routes, framework names, database models and configuration, are outside this comparison. No comparison of overall accuracy to the Phase 0 49/55 score is justified.
- Explicit examples include `main.py:1 → pricing.py`, `index.ts:1 → math.ts`, `src/App.tsx:1 → src/Label.tsx` and the two-way a.py/b.py cycle. Click-through and selected file state were tested. The standalone seven-file example has four edges. Its UI and API directories are independent.
- Tested stored and deflated ZIPs, CRC failure, malformed data, unsafe paths, ignored symlinks, 5,001 eligible files, oversized source, non-UTF-8, binary and invalid syntax. Tests include an inert throwing file, a markup-like path, a sensitive marker, ignored dependency directories, ambiguous targets, src-root imports and unsupported-only input.
- Browser checks include a 375-pixel viewport overflow assertion, clear, reload, file paging, rotation, cancelling a 5,000-file worker and immediately opening a different project.
- Local input tests observed only GET requests for the page, stylesheet, two JavaScript files and local parser WASM files. No request to FastAPI or an external origin was observed in those cases. The test found empty localStorage, sessionStorage and IndexedDB after reload. This is scoped request observation, not a comprehensive security audit, OS memory guarantee or offline cold-start test.
- Controlled browser-only request interception covered 403, 404, blocked archives, truncated trees, a 21-file tree capped at 20 reads, and a 429 during file retrieval. No stubs are in the application. The live run used no request interception.

### Real GitHub projects

| Public repository and tested commit | Listed | Eligible / read / parsed | Eligible skipped | Links / unresolved | URL time | Independent ZIP |
|---|---:|---:|---:|---:|---:|---|
| [pypa/sampleproject](https://github.com/pypa/sampleproject/tree/621e4974ca25ce531773def586ba3ed8e736b3fc) | 12 | 5 / 5 / 5 | 0 | 1 / 3 | 5.04 s | 10,342 bytes, matched |
| [sindresorhus/is](https://github.com/sindresorhus/is/tree/e9c026c611c1160eaad50da00be4e676b626018f) | 18 | 5 / 5 / 5 | 0 | 6 / 13 | 5.18 s | 979,000 bytes, matched |

Each URL test made nine external browser requests including a failed codeload attempt, metadata, default branch commit, tree and five blobs. The observed error was net::ERR_FAILED. The precise cause was not established. The test harness independently fetched each pinned archive into memory and supplied it through the normal file picker. It compared sorted parsed file records including symbols and sorted directed import edges, not just counts. An initial ZIP rejection on the TypeScript repository traced to a symlink. The reader now ignores those entries without dereferencing them. A separate regression verifies that behavior.

The public fallback is sequential and stops after 20 eligible blob attempts or the first failed read. This is a prototype budget, not a guaranteed quota. Large trees, rate limits, network or browser policy can still prevent analysis. Use local ZIP for more complete coverage. No server proxy or embedded token was used.

### Performance

Single samples per tier and browser on the test machine. Each ZIP contains tiny alternating Python and TypeScript chains with two independent roots. All eligible files were fetched and parsed. Each tier produced exactly N−2 links with zero skipped files. The same test can run slower or faster under CPU contention and garbage collection.

| Files | ZIP bytes | Links | Chrome elapsed | Edge elapsed | Chrome / Edge parser setup ms | Chrome / Edge longest timer gap ms |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1,572 | 8 | 315 ms | 462 ms | 163 / 223 | 40 / 36 |
| 100 | 16,195 | 98 | 1.10 s | 1.06 s | 353 / 233 | 52 / 27 |
| 500 | 82,393 | 498 | 1.99 s | 8.98 s | 190 / 1,039 | 47 / 54 |
| 1,000 | 165,143 | 998 | 4.56 s | 8.05 s | 221 / 414 | 96 / 82 |
| 5,000 | 839,135 | 4,998 | 25.77 s | 23.57 s | 184 / 258 | 275 / 376 |

- Parser setup is fresh-worker initialization and grammar loading. Browser and OS caching may still occur. Elapsed time ends after initial DOM construction, before guaranteed paint. Longest gap is from a nominal 16 ms page timer, including test instrumentation. The non-monotonic Edge measurements warrant repetitions before setting targets.
- At 5,000 files, measured parser traversal took 2.93 s in Chrome and 3.24 s in Edge. Worker-post-to-handler time was 50.6 and 35.1 ms. Most elapsed time lies outside parsing. Profile decompression and scheduling before redesigning parsing.
- Cancel-to-confirmation measured 150 ms in Chrome and 109 ms in Edge including automation overhead. The replacement project loaded correctly. The largest tier still showed visible stalls with the selector paged at 80 entries.
- End-of-run main-thread JS heap samples ranged from about 8.8 to 25.1 MiB in Chrome and 4.9 to 20.7 MiB in Edge. The worker heap field was unavailable. These samples exclude a reliable peak for parser WASM, worker and native memory. The 5,000 tiny-file result is not a capacity guarantee for large real repositories.

## Recommendation before Phase 2

Keep the ZIP path as the dependable starting point. Preserve explicit partial coverage and allow interruption. Keep the current application intact. Accept the experiment for source-level feasibility only. Prioritize repeated performance runs, worker memory measurement and large real input tests before claiming production-scale support. No Phase 2 session provider, API replacement, backend retirement or production release was implemented.

