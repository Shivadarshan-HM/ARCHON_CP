# ARCHON Phase 8 — Architecture visualization foundation

## What a contributor can do

After analysis, the first workspace panel is an interactive 2D map. Start with the repository, open a folder and pick a file. Follow an arrow to explore a dependency or choose a citation in the inspector to inspect the importing file at its reported line when source preview is available. Back restores the previous map, node page and filter. Up goes to the parent and Root returns to the overview. Enter and Space open nodes.

The migration plan groups visual work across Phases 8–10. This phase establishes the shared data model and an SVG view. The legacy 3D implementation is preserved. Browser-native 3D work remains for a later phase.

### How to read the map

- **Structure** uses dashed lines for containment. Children are real directories and files from parsed paths. Directories are ordered by file count then path, followed by files in path order. A directory name alone does not establish a runtime service or module role.
- **Imports** uses solid arrows from the importing file to its dependency. Two arrowheads indicate mutual imports. Multiple import records share one spoke with separate evidence. Self-imports remain in the inspector.
- **Counts** reflect resolved import records. Within means both endpoints belong to the same child. Across means different children. Outside means exactly one endpoint belongs to the current folder. Totals and citations cover the entire current selection even when filtering or paging nodes.
- **Coverage** follows the browser analyzer. Both endpoints must be parsed and the import must be internal, resolved and have a positive integer line. External packages, unresolved imports and unsupported files do not supply edges. Empty and partial results are labeled. Static imports cannot establish runtime execution order.
- **Scale** is bounded to six neighbors per page, three citations per page and 64 previous views. Below 620 pixels of drawing width the layout switches to a single column. The 5,000-file test exercises the model only. Existing repository input limits remain in effect.

## Try the tested example

Run `npm run build` and `npm run preview` from the project root. Open http://127.0.0.1:4180/ and select the local ZIP in `scratch/phase8/architecture-demo.zip`. This synthetic fixture goes through normal repository analysis.

1. Check the four folders, five parsed files, three cross-folder imports and one within-folder import.
2. Open **web → App.tsx**. Follow the links to **format.ts** or **client.ts**. The second citation on App.tsx opens the client import at line 2.
3. Open **shared/format.ts** to see incoming imports from orders.ts and App.tsx. Use Back and Up to retrace the route. Clear the session to remove the analysis.

Screenshots and the ZIP are local test artifacts. To regenerate them after building, set `$env:ARCHON_CAPTURE='1'` in PowerShell before running the architecture browser test.

## Changes

| Path | Change |
| --- | --- |
| frontend/src/browser/architecture/model.ts | New pure graph projection, grouping, citations, neighbor lookup and layout |
| frontend/src/browser/architecture/Diagram.tsx | New SVG renderer with focusable nodes, responsive lanes and direction markers |
| frontend/src/browser/architecture/Architecture.tsx | New navigation, inspector, filtering, coverage and evidence actions |
| frontend/src/browser/Workspace.tsx | Mount the map before statistics and consolidate the empty state |
| frontend/src/browser/main.tsx | Describe map and source navigation on the landing page |
| frontend/browser/style.css | Add scoped responsive map styles |
| frontend/browser/architecture.unit.mjs | New graph and layout tests |
| frontend/browser/architecture.check.mjs | New real-browser navigation and isolation checks |
| frontend/package.json | Include model tests in test:browser and expose test:architecture |
| docs/PHASE8_ARCHITECTURE.md | This report |

No dependency or lockfile changes. The visualization reads the existing session snapshot and uses React, Lucide, SVG and ResizeObserver. No new network requests, storage, database, credentials, account services or backend processes are needed.

## Verification

| Run | Result |
| --- | --- |
| npm run build | Strict browser build passed |
| npm run test:browser | 31 passed including five new model tests, eight widths with one to six cards, cycles, invalid evidence, stable grouping and a 5,000-file chain |
| npm --prefix frontend run test:architecture | Chrome and Edge passed keyboard and pointer traversal, file and folder citations, incoming and outgoing directions, mutual imports, responsive layout, paging, filters, history, missing imports, empty results, clear and local request checks |
| accuracy.check.mjs and evidence.check.mjs | Both browsers passed 11 accuracy cases and the evidence suite spanning 11 fixture categories, including negative controls |
| inputs.check.mjs and check.mjs | Both browsers passed folder and ZIP input, replacement, limits, privacy, cancellation, reload, 65-file pagination, partial GitHub fallback and simulated rate limits |
| npm run test:runtime | Isolated Chrome passed. Clean and synthetic service environments produced the same ten assets. Stale links, tab isolation, reload, opt-in GitHub access and clear passed |
| Existing frontend Node suites | 17 passed across API retries, auth, dashboard, legacy 3D layout and password reset |

To repeat browser checks after building, set `$env:BROWSER_CHANNEL` to `chrome` or `msedge`. Run the architecture command above from the root. Run each additional .mjs suite with Node from frontend/browser. GitHub responses were controlled in this run. Live GitHub availability, Firefox, Safari and physical touch devices were not tested. The phone check used a 375-pixel browser viewport.

## Preservation and handoff

The pre-edit archive `backups/phase8-before/workspace.zip` covers 286 tracked and non-ignored files, including existing uncommitted changes. SHA-256 is `7d17b910ac773911bce7f10dc03dcff9452d86453ccd01a3d01e57d8f3c0beed`. Four originals changed and six files were added. No original was removed. The branch remains codex/browser-migration at 036c5ccd63fccce195ee63e0523226ab40461cdd. No staging, commit or deployment.

Phase 9 has not started. The next visualization work can reuse the model for 3D and retain the 2D view for keyboard users and devices with limited graphics support.
