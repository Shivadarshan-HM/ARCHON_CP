# Phase 29 | Large graph clustering and rendering

## Contributor workflow

Open Architecture after analysis. Choose Clusters on a small graph or use the automatic cluster view on a large one. Choose a group, follow its import counts to source references, or expand it. Collapse or use the repository breadcrumb to move back. A single file opens the existing module explorer. Closing that explorer restores the cluster view. Standard map returns to the original architecture controls.

The initial cutoffs of 500 parsed files or 2,000 resolved imports are UI defaults. They leave the existing input, memory and analysis budgets unchanged. Small, highly connected graphs can qualify on import count alone.

## Design and limits

- Folders sorts parsed paths and skips common directory prefixes. It keeps sibling paths in contiguous ranges when the level is wide. Import proximity orders files by a deterministic breadth-first traversal of incoming and outgoing resolved imports, including isolated files. It partitions that order into balanced ranges. A change of grouping starts at the root. Proximity is a navigation heuristic and does not establish service ownership.
- Both modes draw at most six groups and fifteen paths per level. One connector represents a pair of groups with arrowheads for the observed directions. The 3D view uses the existing perspective projection with SVG. Rotation, reset, keyboard selection, 2D and a narrow layout are supported.
- Membership is computed for the current range. Counts distinguish imports inside groups, between groups and across the level boundary. A resolved citation is counted once, including self-imports. Separate citations between the same files remain separate. Select counts for evidence in pages of three. File search spans the current level and shows five matches at a time.
- The path order and current evidence references are held in memory. The drawing stays bounded while ordering and aggregation still depend on graph size and run on the main thread. Switching grouping recomputes the order. No device-independent latency guarantee is implied.
- Results use the existing parsed graph. Missing files, parse failures, ambiguous imports and unsupported dynamic dependencies can leave gaps. Source previews follow the existing input-specific availability rules. The progressive analysis view remains in place until the result is ready.
- No additional dependencies, backend, API keys, accounts, telemetry or persistence. Local inputs stay local. Public GitHub analysis still uses its existing browser requests to GitHub. Clustering needs no further fetches.

## Files

New implementation under frontend/src/browser/architecture/

- clusters.ts implements ordering, thresholds, partitioning and citation aggregation.
- ClusterPlot.tsx draws the interactive diagram.
- ClusterMap.tsx handles grouping, navigation, counts, evidence and module handoff.

Updated Architecture.tsx integrates both views. Under frontend/browser/, style.css handles responsive presentation, README.md covers usage, architecture.unit.mjs covers graph invariants, streaming.check.mjs covers the large ZIP and the new clusters.check.mjs exercises the built application. This report is docs/PHASE29_CLUSTERS.md.

## Validation

- npm run build passed strict checking. npm run test:browser passed 115 tests, including five new cluster tests. All 17 selected legacy Node tests passed.
- Model tests cover threshold boundaries, repeat citations, mutual and self-imports, invalid references, isolated files, deterministic order and recursive membership and count reconciliation. A synthetic graph with 30,000 files and 50,000 imports was checked in both modes.
- clusters.check.mjs passed in Chrome and Edge with synthetic ZIP inputs. The six-folder case had 600 parsed files and 661 imports (600 within and 61 between groups). Partial coverage and sensitive-file filtering, direction, evidence pages, boundary evidence, navigation, keyboard input, narrow layouts and both projections were exercised. The dense 48-file case accounted for 1,920 between-group and 336 internal imports with 15 two-way connectors. Expanding a group showed 640 crossing citations. A single-file case checked manual access.
- The cluster ZIP runs recorded no off-origin requests or page errors. After clear, cookies, local and session storage, IndexedDB and Cache Storage were empty. npm run test:runtime produced identical ten-asset builds with and without synthetic service settings and passed Chrome service, tab, reload and session isolation checks.
- Chrome regression checks covered architecture, hierarchy, module exploration, progressive handoff and worker memory during development. The release suite passed with controlled GitHub responses, quota handling, partial exports, local recovery, mobile layout and reduced motion. These tests did not depend on a live GitHub repository.
- The Chrome streaming check parsed 30,000 small files in 7.12 seconds in this run. It verified six groups, zero fabricated edges, expansion to 5,000 files, switching to import proximity, finding f29999.js and opening it in the module explorer. This ZIP and the 50,000-import model stress case are separate tests.
- The same streaming suite passed the 200 MiB ZIP, 2 MiB source, preview and clear checks. It expanded and parsed 500 MiB of padded sources in 204.475 seconds.

## Preservation and scope

The pre-phase snapshot at backups/phase29-before/workspace.zip contains 385 tracked and non-ignored untracked files. SHA-256 is e20372c8a84053625f2e3446a5a5b113c8a9c4155c81c86e359f50387347128f. All remain present. Five existing files changed and five were added including this report. The screenshots alongside the backup use synthetic test data. No staging, commit, deployment or Phase 30 work was performed.
