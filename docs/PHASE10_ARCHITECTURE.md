# ARCHON Phase 10 — Architecture hierarchy, module inspector and navigation

The visual core now supports direct navigation to parsed paths in the 2D and 3D maps. All analysis still uses the active browser session. The legacy application and its 3D implementation are unchanged.

## Try it

Run `npm run build` and `npm run preview` from the root and open http://127.0.0.1:4180/. Select the local ZIP in `scratch/phase10/architecture-demo.zip`. This synthetic storefront example contains ten TypeScript source files. The normal ZIP loader and parser generate the findings.

1. Open **web**. The inspector shows three parsed files. Six distinct files import pricing.ts. One is inside web and five are in jobs.
2. Select **Incoming 5**. Page through the citations. Select a citation to inspect the import line or use **Explore connected files** to open the outside file on the map. Back restores the evidence page. Forward revisits the file.
3. Select **Outgoing 1** to see web/pricing.ts import shared/format.ts. Select the source citation and use **Return to architecture** to get back to the same map.
4. Open **Hierarchy** and search for `index.ts`. The results include jobs/index.ts and web/index.ts with full paths. Search for `Cart`, open web/components/Cart.tsx, then choose web in the breadcrumb trail to go directly to that ancestor.
5. Toggle between 2D and 3D. Clear the session to discard the repository and map state.

## Interpretation and limits

- A module is a real folder containing parsed files. Counts include parsed descendants. The original repository browser remains available for the wider file inventory. Unsupported files and empty directories do not become map nodes.
- **Most imported files** lists up to three files in the selected folder ranked by distinct importing paths across the parsed repository. Repeated imports from the same source count once in this ranking. Self-imports do not increase it. Ties use full path order. This is a navigation aid, not a claim about runtime importance.
- **Across** counts import records between different immediate children. **Within** counts records with both endpoints in one child. **Incoming** and **Outgoing** count import records crossing the selected folder boundary. Their sum equals **Outside this folder**. Unresolved and external references do not create links. Coverage warnings remain visible.
- The hierarchy expands and collapses independently of the graph. Search scans all indexed paths, including collapsed branches, case-insensitively. The list renders 50 entries at a time. The graph continues to show six neighbors per page and the inspector three citations per page.
- Back and Forward retain up to 64 previous map views, including the node filter, node page, import group and citation page. A new destination clears the forward branch. Camera orientation, source scrolling and the hierarchy's transient search are separate from map history. Session state stays in memory.

## Files

| File | Change |
| --- | --- |
| frontend/src/browser/architecture/model.ts | Parsed hierarchy index, ancestors, visible paths, languages, distinct importer counts and directional boundary evidence |
| frontend/src/browser/architecture/Hierarchy.tsx | New searchable dialog, expandable branches, path counts and current location |
| frontend/src/browser/architecture/ModuleInspector.tsx | New language summary and ranked file navigation |
| frontend/src/browser/architecture/Architecture.tsx | Shared inspector integration, breadcrumb trail, evidence groups, connected files and two-way history |
| frontend/src/browser/Workspace.tsx | Return from file inspection to the architecture map |
| frontend/browser/style.css | Responsive hierarchy, navigation and inspector styling |
| frontend/browser/architecture.unit.mjs | Hierarchy and module tests |
| frontend/browser/hierarchy.check.mjs | New walkthrough, generated fixture and optional screenshots |
| frontend/package.json | Include hierarchy walkthrough in test:architecture |
| docs/PHASE10_ARCHITECTURE.md | This report |

No dependencies or lockfiles changed. No backend, database, authentication, analytics or new network calls were added.

## Verification

| Scope | Results |
| --- | --- |
| Static build | TypeScript strict checking and browser bundle passed |
| Browser app unit tests | 36 passed. New coverage includes parent and sibling boundaries, collapsed paths, Unicode and case-insensitive search, deterministic ranking, duplicate imports, self-imports and missing targets |
| Existing frontend suite | 17 passed across API retries, accounts, dashboard, legacy layout and password reset |
| Phase 10 walkthrough | Chrome and Edge, 2D and 3D. Checked inbound and outbound links, source lines and return, citation pagination, filter retention, Back, Forward, branching, nested breadcrumbs, expansion, collapse, duplicate names, empty searches, Enter, Escape, 375-pixel viewport, 65 paths, clear and local-only requests |
| Earlier visualization tests | 2D and 3D navigation, camera, zoom, keyboard, cycles, mobile layout, touch emulation and reduced motion passed in Chrome and Edge |
| Analysis and input regression | Both browsers passed 11 accuracy cases each, evidence fixtures, folder and ZIP checks, malformed inputs, cancellation, coverage, 65-file navigation, replacement, reload and simulated GitHub errors |
| Isolated runtime | Chrome passed clean-build equivalence with and without synthetic service settings, stale links, tab isolation, opt-in GitHub requests and clear |

Two failures were corrected during testing. A search field consumed Escape when populated. The dialog now focuses a text field on open and Escape dismisses it even with a query. A closed hierarchy also left hidden filenames in the DOM. It now creates path rows only while open. The final strict build, hierarchy walkthroughs and original workspace checks were repeated after the change. Other suites ran during implementation.

From the root, run `npm run test:browser`, `npm --prefix frontend run test:architecture` and `npm run test:runtime`. Set `$env:BROWSER_CHANNEL='msedge'` for Edge interaction tests. To regenerate the local screenshots and example ZIP, set `$env:ARCHON_CAPTURE='1'` and run `node hierarchy.check.mjs` from frontend/browser after building. Additional browser suites in that folder are accuracy.check.mjs, inputs.check.mjs, evidence.check.mjs and check.mjs.

The exercises used local fixtures and controlled GitHub responses. Live GitHub, physical mobile hardware, Firefox and Safari were not tested.

## Preservation

The snapshot at `backups/phase10-before/workspace.zip` contains 297 tracked and non-ignored files, including pre-existing edits. Its SHA-256 is `471149c880dcfa451f9de89a2f07c829b87f1284fe6b12c25979732999af1155`. The comparison found six changed originals, four new files and no removals. The previous browser renderers, backend, database and legacy application were left intact. Nothing was staged, committed or deployed.

Phase 11 has not started.
