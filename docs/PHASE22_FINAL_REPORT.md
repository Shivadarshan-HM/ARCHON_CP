# Phase 22 | Final local validation

ARCHON now supports the contributor walkthrough from repository input to a documented handoff. The [sample archive](parcel-demo.zip) and [illustrated exercise](CONTRIBUTOR_DEMO.md) work with the local browser build. No deployment was requested or performed.

## Implementation

- Added a workspace navigation landmark with 11 destinations. Select a destination and use Go. The bar stays visible on long pages and unpins on short screens. Back to top returns focus to the project title. Selected source is disabled when there is no file.
- Kept graph selection in the architecture view. Opening a source reference explicitly moves focus to the file header. The related return action follows in keyboard order. The shared source action clears outdated return destinations. Existing scope, checklist and protected preview behavior are retained.
- Fixed a missed Express registration discovered in the walkthrough. A top-level exported variable declaration has an extra syntax tree layer. ARCHON now checks the declaration for an app binding and applies the existing route evidence rules. The sample uses an exported Express app and registers GET /delivery at api/routes.js line 4.
- Added a seven-file local reading exercise, illustrated documentation, a facilitator checklist and a repeatable browser test. No application code from an analyzed repository is executed.

## Contributor task results

| Task | Observed outcome in Chrome and Edge |
| --- | --- |
| Understand the structure | Loaded four eligible JavaScript files across api, lib, tests and web. Drilled from the graph to the route file while keeping focus on the map |
| Find instructions and implementation | Located CONTRIBUTING.md in the index. Found GET /delivery, inspected line 4, verified source protection, deliberately revealed the sample and hid it again |
| Trace a proposed change | Opened the estimate workflow, inspected impact and followed the test import to tests/routes.test.js |
| Review and move between panels | Completed all four review reminders. Checked all 11 destinations across desktop and mobile widths with visible focus below the navigation bar |
| Hand off findings | Checked the route in API_DOCUMENTATION.md from the exported ZIP. Reopened a portable analysis without source text and verified reset checkboxes |
| Handle missing source | Opened a documentation-only archive, checked the empty architecture state, disabled source destination and accessible file list |
| Keep local work local | Observed no external page or worker requests during the local exercise and no page errors |

These are automated task results and visual inspection. No human participants were recruited. Time saved, ease of discovery and real screen reader experience remain unmeasured. The exercise includes an observation checklist for that purpose.

## Test record

| Check | Result |
| --- | --- |
| Strict browser build, formatting | Passed |
| Browser unit tests | 91 passed |
| Legacy Node tests | 17 passed |
| Chrome and Edge | 19 existing suite runs per browser plus the new contributor journey in each, 40 passing runs in total |
| Repeated after the Express correction | HTTP, accuracy, evidence, contributor guidance, workflows and full contributor journey passed in both browsers. The isolated runtime and unit tests passed again |
| Isolated Chrome runtime | Identical ten-file outputs under clean and synthetic service environments. Service isolation, stale links, direct GitHub opt-in, reload, separate tabs and clear passed |
| Real public GitHub repository | Chrome loaded sindresorhus/is-plain-obj commit 666df7c10035f7e26f27ec214fe5ae3173435f34 through the API fallback. Five parsed files produced five nodes and two internal imports |
| Local preview | HTTP 200 at the existing loopback preview on port 4180 |

The existing suites covered loading, quota and resource limits, evidence, launcher recovery, sessions, architecture in 2D and 3D, touch, hierarchy, HTTP, environment variables, data models, symbols, workflows, impact, guidance, exports and optional AI. The 5,000-file and over-limit checks passed. No timing guarantees are inferred.

During development, the first journey test exposed the missing Express route. Other early assertions selected an ambiguous heading, expected raw content during protected preview, or acted before keyboard focus returned. The final test identifies the exact route, checks protected content first, waits for focus and checks the disabled option directly.

## Reproduce the main checks

Run from the workspace root with installed dependencies. For setup see the [browser quickstart](../README.md#browser-quickstart).

```powershell
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:runtime
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  npm.cmd --prefix frontend run test:contributor
  npm.cmd --prefix frontend run test:release
}
```

For a presentation, use the [walkthrough](CONTRIBUTOR_DEMO.md). It requires no external repository service. The live GitHub smoke test was separate.

## File inventory and preservation

| Files | Change |
| --- | --- |
| frontend/src/browser/WorkspaceNav.tsx | New navigation component |
| frontend/src/browser/Workspace.tsx, EvidencePanel.tsx, architecture/Architecture.tsx | Focus management, graph selection and navigation integration |
| frontend/src/browser/engine/syntaxEvidence.ts | Exported Express app detection |
| frontend/browser/style.css | Responsive navigation and focus clearance |
| frontend/browser/contributor.check.mjs, frontend/package.json | New journey test and test:contributor command |
| README.md, docs/CONTRIBUTOR_DEMO.md | Quickstart link and illustrated contributor exercise |
| docs/parcel-demo.zip, docs/phase22-map.png, docs/phase22-guide.png | Sample project and actual browser captures |
| docs/PHASE22_FINAL_REPORT.md | This report |

Verified archive before editing at `backups/phase22-before/workspace.zip`. It contains 358 tracked and non-ignored untracked files. SHA-256 `55376108f1bd348da4a1e674ebf7b1d331ec4d7b9aea94570787c1f2c9454e0d`. Excluded items include ignored files, build output, dependencies and Git history. Seven original files changed, seven files were added including this report and no originals were deleted. No dependencies, lockfiles, backend code or deployment configuration changed. No staging or commits.

## Limitations

The live codeload.github.com ZIP request failed with net::ERR_FAILED. GitHub API fallback succeeded. Coverage still depends on quota, supported source languages and the 40-file fallback ceiling. Use local ZIP or folder input for more complete evidence and source excerpts.

Chrome timed out during native AI availability detection and Edge exposed no native model API. Controlled opt-in, failure handling and static fallback passed. Actual on-device generation was not verified.

The results demonstrate the local browser workflow. They do not certify accessibility conformance or hosted operation. Deployment remains excluded.
