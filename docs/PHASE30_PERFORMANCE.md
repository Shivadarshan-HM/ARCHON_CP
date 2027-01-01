# ARCHON Phase 30 | Large repository performance and stability

## Scope

This phase optimizes navigation in the browser after repository analysis. It keeps the Phase 29 rendering thresholds, parser limits, filtering, progressive preview and source availability rules. There are no new packages, backend calls, service keys, database writes, persistent caches, user accounts or deployment changes. GitHub mode still retrieves public data directly from GitHub. Local ZIP and folder exploration stays local.

## Changes

- Workspace builds one architecture map for the current snapshot. The file panel uses its adjacency lists for incoming and outgoing references in their original order. This removes a scan of all imports for each newly selected path. Existing rendering still shows at most 80 rows.
- File selection uses the session's path-to-index map. The snapshot and file index follow the same validated report order. Unknown paths return undefined. A disposed session rejects lookup. This index is cleared by session disposal.
- Folder clusters, module navigation and hierarchy share the lazily sorted path array. Import proximity marks a neighbour seen on discovery, so duplicate citations do not multiply queued neighbours. Sorting still determines traversal order. Citation arrays keep the original evidence, including repeated references.
- For zero imports, both groupings use the sorted path order. No adjacency traversal or per-level ownership map is needed.
- The mounted cluster view computes each root on first use and keeps at most two root views. Returning from a deeper group or switching back reuses that root. Deeper levels are transient. Cached roots reference existing citations and can hold extra arrays proportional to the graph. Switching to Standard map unmounts the cluster view. Session replacement and clearing release the old view. Nothing is persisted.
- Standard-map counts skip scans in cluster mode. On the standard map, one pass over findings replaces separate filtered arrays. Empty filters reuse their input lists. Nonempty filters normalize the search query once.

## Performance experiment

Synthetic model benchmark with 30,000 TypeScript paths and 50,000 resolved imports. The graph was built before measurement. First use builds both grouping roots, then six switches revisit those roots. A paired comparison bundled the original model from the verified pre-phase archive and the updated model in one Node process. Execution order alternated over four rounds. Each visit verified 50,000 citations.

| Final paired run, milliseconds | Original | Phase 30 |
| --- | --- | --- |
| First pair, median | 438.94 | 498.95 |
| Six repeated switches, median | 1100.53 | 0.054 |
| Six repeated switches, range | 758.639 to 2687.208 | 0.043 to 0.114 |

These are model timings only. They exclude React, layout, painting, file input and parsing. The repeated timing measures cached lookups, not click-to-paint time. First-use results varied substantially, including a slower median in the final comparison. No cold-start speedup is established. First-time ordering and aggregation still run on the browser main thread. The stable improvement is removal of repeated work, verified by object identity tests. The included clusters.bench.mjs measures the installed implementation.

## Changed files

Under frontend/src/browser/

- Workspace.tsx and architecture/Architecture.tsx share the architecture map, streamline filtering and skip unnecessary counts.
- architecture/model.ts, architecture/clusters.ts and architecture/ClusterMap.tsx share path ordering and reuse root views.
- engine/AnalysisSession.ts and engine/types.ts expose indexed file lookup.

Under frontend/browser/

- architecture.unit.mjs and session.check.mjs add reuse, isolation, no-edge and lookup checks.
- streaming.check.mjs calls the extracted 30,000-file test in largeGraph.check.mjs. It can also run separately from maximum-byte stress tests.
- clusters.bench.mjs provides a repeatable synthetic benchmark.

This report is docs/PHASE30_PERFORMANCE.md.

## Verification

- npm run build passed strict type checking and the dependency allowlist. npm run test:browser passed 117 tests. The 26 session checks also passed separately after adding indexed lookup and disposal assertions. Seventeen legacy Node regression tests passed. Session checks overlap the browser test suite and are not counted twice.
- Chrome and Edge passed clusters.check.mjs and largeGraph.check.mjs. Synthetic local ZIPs exercised a 600-file mixed graph, a 48-file fully connected graph, 2D/3D navigation, evidence, mobile layout and a 30,000-file flat repository. Eight additional switches preserved six groups and all 30,000 paths. The test filtered to f29999.js, selected it, cleared the session and opened a one-file replacement. No off-origin requests, page errors or leftover local/session storage, cookies, IndexedDB or Cache Storage entries were observed in the dedicated large-graph runs.
- The 30,000-file test measured from ZIP creation to the workspace becoming available. Chrome took 5.704 seconds and Edge 9.643 seconds in the dedicated runs. The independent Chrome streaming run took 6.986 seconds at the same step. These measurements include ZIP construction and browser automation. They are examples on one machine, not limits or guarantees.
- Chrome streaming.check.mjs passed the 200 MiB ZIP boundary, 2 MiB file, preview and clear checks and parsed 500 MiB of expanded padded sources in 149.594 seconds. These inputs exercise size handling, not realistic code complexity.
- The isolated runtime check passed. It produced identical ten-asset builds with and without synthetic service settings. Chrome verified opt-in GitHub access, service and tab isolation, reload, fallback and clear.
- Chrome architecture, hierarchy and module explorer checks passed standard and clustered navigation regressions, keyboard controls, mobile layouts, import evidence, file definitions, calls and on-demand previews.
- Progressive rendering passed staged handoff, skipped and ambiguous targets and cancellation checks. The Chrome memory fixture reported 0 active workers at measurement and a 3,360,264-byte live heap increase on its 2,001-file workload. This is a separate fixture from the 30,000-file run. Heap after clearing remained above the initial value. These figures do not establish a universal heap bound or prove absence of leaks.
- Chrome release checks passed controlled GitHub quota and limit scenarios, partial exports, keyboard recovery, mobile, reduced motion and local isolation. The test harness took several minutes to exit after the memory results, so release checks were also run independently. Both runs reported success. No live GitHub performance claim is made.

## Reproduction

From the project root with the existing dependencies installed, run npm run build, npm run test:browser and npm run test:runtime. Run node frontend/browser/clusters.bench.mjs for the model measurement. Use node frontend/browser/largeGraph.check.mjs for the standalone 30,000-file check or node frontend/browser/streaming.check.mjs for the full streaming run. The browser scripts use Chrome by default. Set BROWSER_CHANNEL to msedge for Edge.

## Preservation

The verified archive backups/phase30-before/workspace.zip covers 390 tracked and non-ignored files. SHA-256 is 4aa5d6dc975afeda7bf86b2332c9ac335c8c3abf5bd3017a62741bc3a52788ef. All originals remain present. Ten existing files changed and three files were added, including this report. No staging, commit, deployment or Phase 31 work was performed.
