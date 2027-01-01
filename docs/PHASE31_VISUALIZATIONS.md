# ARCHON Phase 31 | Architecture visualization and navigation

## Contributor workflow

Open Architecture. Choose 2D, 3D or List. The existing responsive defaults remain 3D for a wide viewport and 2D for a narrow one. The display selection is shared with the cluster view and module explorer for this workspace. The list uses the same visible rows, filters and pagination as the map. Standard and module rows open their targets. Cluster rows select a group for inspection, expansion or file opening.

To trace a dependency, select a group in the diagram. Incoming shows which other groups import from the selection. Outgoing shows what the selection imports. All links restores the level. Mutual connections show one arrowhead when a single direction is filtered. A status strip names the selected group and shows the relevant count. Color dots connect the graph, list and inspector. A dashed ring and text distinguish the selection without relying on color alone.

Directional controls only change the cluster diagram. The inspector retains the complete evidence for that group, including references within the group and across the current scope. The full list also stays available. Switching levels or grouping modes resets directional filtering. A change between display modes preserves the group and direction. A group with no links in the requested direction shows an explanation.

On a focused diagram cluster, Left and Right select adjacent nodes in group order, wrapping at the ends. Home and End select the first and last nodes. Enter and Space still select the focused node. The selected group is announced through a status region. At widths up to 1030 pixels the inspector stacks under the graph. View details moves keyboard focus to that region. Back to map returns focus to the map heading.

## Implementation and boundaries

The work covers the standard architecture view, cluster diagrams and module explorer. It reuses existing results and does not modify parsing, grouping, evidence resolution, quotas or storage. List mode uses the existing six-item page or group limit. Long file paths can wrap. Cluster names can still represent path ranges, and compact graph labels may be shortened. The list is a way to read available labels without abbreviation.

No new runtime packages, servers, API keys, authentication, persistence or deployment. Display settings use React state in the current tab. GitHub analysis continues to make direct browser requests to GitHub. Local analysis stays local. The screenshots use generated test repositories.

## Files

Under frontend/src/browser/architecture/

- MapDisplay.tsx is new and contains the shared view selector, inspector navigation and list renderers.
- Architecture.tsx and ModuleExplorer.tsx integrate the shared controls and use the existing open actions.
- ClusterMap.tsx handles selection context, list display, direction filtering and evidence cues.
- ClusterPlot.tsx draws filtered arrows, updates connection titles and supports keyboard navigation.

Under frontend/browser/

- style.css adds responsive rows, selected states, focus indicators and controls.
- README.md documents how to use the views.
- clusters.check.mjs covers directional arrows, selection, list transitions, empty states and mobile navigation.
- largeGraph.check.mjs exercises list pagination and a long filename at a narrow width.

This report is docs/PHASE31_VISUALIZATIONS.md.

## Verification

- Production build passed strict TypeScript and the dependency allowlist. The browser project passed 117 automated tests. All 17 selected legacy tests passed.
- Chrome and Edge passed the expanded cluster checks. These used a 600-file partial fixture with 661 imports, a fully connected 48-file fixture and a single-file fixture. Checks included direction-specific arrowheads on a mutual edge, wrapped keyboard selection, retained selection across display changes, list drill-down, evidence paging, module history, the no-link message and focus transfers on a 360-pixel viewport.
- Both browsers passed the 30,000-file ZIP check. The list showed six groups and paged the module rows six at a time. Forward and reverse paging, filtering to f29999.js, source opening, replacement and clearing passed. A 93-character filename rendered in standard and cluster lists without horizontal page overflow at 360 pixels.
- No off-origin requests or page errors were observed in the local cluster and large-graph runs. After clearing, cookies, local storage, session storage, IndexedDB and Cache Storage were empty.
- Chrome architecture and hierarchy regressions passed navigation, history, filtering, import directions, narrow layouts, source evidence, keyboard controls and empty states.
- Chrome module regressions passed 2D and 3D checks for folder scope, definitions, TypeScript and Python methods, calls between files, source evidence, mobile navigation, partial coverage and lazy source reads.
- Reviewed screenshots of the 2D graph, 3D graph and mobile list. Mobile checks used browser viewport emulation. Physical phones, Safari, Firefox and screen-reader software were not tested.

## Preservation

The pre-phase archive contains 393 tracked and non-ignored files. Its path is backups/phase31-before/workspace.zip. SHA-256 is 4c2d83151eb82b917636091a40a13a609234c73a382f16bd85866a145e6c0ef6. All 393 remain present. Eight existing files changed and two were added, including this report. Screenshots are beside the archive. No staging, commit, deployment or Phase 32 work was performed.
