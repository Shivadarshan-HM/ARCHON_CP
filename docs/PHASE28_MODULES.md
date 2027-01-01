# ARCHON Phase 28 - On-demand module exploration

## How to use the feature

1. Analyze a public GitHub repository, a local ZIP or a folder, or reopen a portable analysis. Choose **Explore module** on the Architecture toolbar. It starts at the current folder or file. At the repository root, it starts with the direct children.
2. Choose a node or the corresponding row. **Contents** lists children of a directory. **Definitions** on a folder searches definitions below it, including nested files. On a file, **Definitions** starts with top-level definitions. **Imports** shows the selected file's resolved import relationships.
3. Open a class to see its **Members**. Choose a method or function to follow **Calls**. An arrow points from a caller to a callee. A mutual connection has arrows in both directions. Recursion stays in the evidence list. Unresolved names have a source citation when available and no guessed target.
4. Select **Inspect definition** or choose a call/import citation. The file panel opens at the recorded line. **Return to architecture** returns to the explorer. ZIP and folder inputs can show source excerpts. GitHub and portable inputs expose analysis metadata only.
5. Use search, breadcrumbs, Up, Back and Forward. Search applies to the active level. A folder's Definitions mode lets you search across that subtree. Switching between 2D and 3D keeps the current level. Closing the explorer returns to the previous architecture selection and filter.

## What is on demand

The first repository pass still performs the existing browser parsing, evidence collection and symbol resolution. Phase 28 uses those results. It avoids another analysis, a server trip or fetching files that were skipped. The existing workspace can still request its usual initial local preview. Browsing the new explorer does not start additional source reads. Explicit file and citation actions use the existing excerpt controls.

The path index is sorted only when a directory range is needed. Binary search locates that range and skips nested branches when listing children. Folder import counts use the selected files' adjacency lists. An internal edge is counted at its source, with incoming boundary edges handled at their destination. The hierarchy dialog now defers generating its tree until opened.

The explorer builds the selected level and renders six nodes per page. At most three evidence entries are displayed per page. A folder-wide definition search enumerates all matching definitions in that folder. Root-level queries can still cover the entire repository. Back and Forward hold at most 64 prior positions and refer to the existing analysis. They do not cache rendered graphs or raw files. Session clearing releases the explorer.

## Coverage and limitations

ARCHON represents modules as parsed file paths and folders. It does not infer architectural roles from names. The call graph uses the existing static symbol resolver. It supports recorded calls such as unambiguous local calls, supported named imports and recognized this/self methods. Arbitrary object dispatch, runtime routing, reflection and some dynamically generated calls can be absent. A zero count means no recorded evidence. It cannot establish that a function is unused. The panel displays a partial coverage notice when existing parsing or evidence limits apply.

The explorer runs after the completed report. The progressive preview from Phase 27 remains available while scanning. On-demand exploration does not expand repository limits or restore inaccessible content. There is no new storage, account, authentication, API key, backend, service or deployment. GitHub input continues to contact GitHub for initial retrieval. No additional requests are needed to navigate the explorer. User-initiated exports continue to work.

## Tests

- Strict TypeScript and static production build passed. All 110 browser application tests and 17 legacy frontend tests passed. The new model tests cover path boundaries, import counts, repeated calls, same-name definitions, recursion, mutual calls, unresolved references and nested navigation.
- A synthetic 30,000-file scope test visited the 100 symbol lists within the selected directory. Chrome parsed the separate 30,000-file ZIP in 5.93 seconds in one run. The browser test confirmed six visible nodes, filtered to the final numbered file, opened it and restored the filter on Back. This is a synthetic result and does not predict processing time on another device or with complex code.
- Chrome and Edge passed the new 2D and 3D explorer suites with TypeScript classes, Python methods, cross-file calls, imports, exact citation navigation, missing definitions, partial coverage, history, keyboard interaction and a 360 px viewport. The checks measured no additional excerpt workers during graph-only browsing. Clearing removed explorer state. The local tests observed no external requests or persistent application storage.
- Chrome passed architecture, hierarchy, symbol, progressive visualization and memory regression checks. The 2,001-file memory check still transferred a 40-byte first excerpt and found zero active workers after the preview.
- Controlled GitHub tests passed including navigation from a file to its imports without additional raw or REST file requests. No live GitHub performance was measured. Chrome export tests restored a portable report, traversed a cross-file call and verified that no original source was displayed. Markdown and ZIP export checks passed.

- Chrome passed the 200 MiB archive, 2 MiB source preview and 500 MiB expanded tests. The 500 MiB fixture used 250 padded files and took 193.93 seconds. More complex inputs can hit the existing time or complexity limits.
- Edge also passed the 2D and 3D hierarchy regression suite. The clean runtime test produced ten identical assets with and without synthetic service credentials. Service isolation, tab isolation, stale links, reload, fallback and clear passed.

## Source preservation and file inventory

The final comparison found 13 modified originals, four new project files and zero removed originals. No dependencies were added, no files were staged and no deployment or Phase 29 work was performed. Before changes, `backups/phase28-before/workspace.zip` was checked against all 381 tracked and nonignored untracked files. SHA-256 `3023b777568e42018f4d48ec4150fa743d6dae2f08b55e22a75116de36083603`. Screenshots under that same directory were generated later from the synthetic test fixture. They are outside the source archive.

| Area | Files |
| --- | --- |
| New explorer under `frontend/src/browser/architecture/` | `ModuleExplorer.tsx`, `moduleLevel.ts` |
| Updated architecture files | `Architecture.tsx`, `model.ts`, `Hierarchy.tsx`, `ModuleInspector.tsx`, `Diagram.tsx`, `OrbitView.tsx` |
| Integration and styling | `frontend/src/browser/Workspace.tsx`, `frontend/browser/style.css` |
| Tests in `frontend/browser/` | New `modules.check.mjs`, updated `architecture.unit.mjs`, `hybrid.check.mjs`, `exports.check.mjs`, `streaming.check.mjs` |
| Documentation | Updated `frontend/browser/README.md` and new `docs/PHASE28_MODULES.md` |

## Repeating the checks

From the project root run `npm.cmd run build`, `npm.cmd run test:browser` and `npm.cmd run test:runtime`. From `frontend/browser`, run `node modules.check.mjs` with BROWSER_CHANNEL set to chrome or msedge. The other browser checks run with `node` and their respective filenames. Run the streaming stress suite separately on a machine with sufficient memory.
