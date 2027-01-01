# ARCHON Phase 15 · Workflow visualization

## Result

Contributors can start at an HTTP registration or a named function, follow one plausible call chain across files and inspect the supporting source. The explorer runs inside the existing browser session. Phase 16 has not started.

## Try it locally

Open [the static preview](http://127.0.0.1:4180/) and choose the ZIP at [scratch/phase15/workflow-demo.zip](../scratch/phase15/workflow-demo.zip). The demo is generated from the browser test fixture. The application analyzes it normally. For a fresh preview, run `npm --prefix frontend run build` and `npm --prefix frontend run preview` from the repository root.

1. Find **Workflow explorer** below **Code symbols**. Choose **POST /orders**. The route registration points to checkout in app/routes.ts. Two branches are available.
2. Follow **submit**. The source calls send(), an alias for the direct export submit in lib/orders.ts. The active card shows the API_KEY name and POST /payments. The code target of fetch() is unresolved even though the HTTP request is recognizable.
3. Open **Called from** to inspect line 8, then **Return to workflow**. Follow **save**. The next call would revisit step 2, so the explorer marks the cycle and stops. Click step 1 to try validate instead.
4. Search for **/health** and follow status to see a Python environment read. Compare **/inline**, where only the registration is supported.
5. From the architecture inspector, explore symbols, select a function or method and choose **Trace workflow** to start a separate path. Clearing the session removes the path.

Local captures show the [route](../scratch/phase15/start.png), [cross-file branch](../scratch/phase15/branch.png), [mobile view](../scratch/phase15/mobile.png), [cycle](../scratch/phase15/mobile-cycle.png) and [depth limit](../scratch/phase15/depth.png). These artifacts and the backup are local and excluded from source control.

## Design and evidence

- Static analysis suggests possible calls. Path order reflects the contributor's choices. Branches follow source order. Neither ordering proves runtime behavior. ARCHON does not run repository code, invoke detected endpoints or evaluate defaults.
- A supported Python decorator identifies the named function from the syntax tree. An Express registration can point to a unique top-level named function or assigned arrow/function expression in the same file when the last handler argument is an identifier. This remains a candidate. Middleware chains, reassignment, imported handlers, anonymous handlers and dynamic dispatch are not reconstructed.
- Requests and environment reads use the enclosing syntax node and function body. Default arguments, module-level reads and anonymous callbacks are excluded from the outer function. Nested named functions have separate identities. Worker findings carry an optional file-local definition index. Validation checks index, file, finding kind, top-level handler scope and body evidence line bounds. Parser nodes stay in the worker.
- Code symbols and workflows share one call graph. Existing direct-call matching handles supported local calls, named JS/TS imports and simple this/self calls. Each chosen edge retains its own call-site citation. Duplicate names alone cannot establish a cross-file match. Matching URLs alone do not link a request to a server.
- Search covers routes, handler names, functions and paths. Five starts, three outgoing calls and three facts appear per page. The active path is capped at 24 definitions and stops at repeated identities. These are UI choices for legibility and bounded traversal. Partial analysis is labeled. Empty or unresolved branches do not imply that actual execution ends there.
- Evidence displays variable names and supported HTTP labels. Existing protected source preview rules remain in effect. No backend, accounts, persistent history, database, model calls, new network clients or dependencies were added.

## Change inventory

All paths below are relative to frontend/ except the report.

| New files | Purpose |
| --- | --- |
| src/browser/workflow/model.ts | Start selection, ownership lookup, evidence grouping and cycle/depth rules |
| src/browser/workflow/WorkflowMap.tsx | Interactive path, branches, evidence, navigation and search |
| src/browser/symbols/Pages.tsx | Existing symbol pagination extracted for reuse |
| browser/workflow.unit.mjs and browser/workflow.check.mjs | Model, validation and end-to-end tests |
| docs/PHASE15_WORKFLOWS.md at repository root | This report |

| Modified files | Purpose |
| --- | --- |
| src/browser/engine/definitions.ts, evidence.ts, syntaxEvidence.ts | Associate syntactic evidence during the existing parse |
| src/browser/engine/types.ts, verifyEvidence.ts | Optional owner field and worker boundary checks |
| src/browser/symbols/model.ts, SymbolMap.tsx | File-local definition ordering, shared graph and workflow shortcut |
| src/browser/Workspace.tsx | Shared graph lifetime, workflow section and source return |
| browser/style.css | Responsive path, connectors, cards and shared styles |
| package.json | Include workflow unit tests and expose test:workflow |

## Verification

| Check | Observed result |
| --- | --- |
| Strict TypeScript and static build | Passed |
| npm run test:browser | 59 passed, 0 failed, including four new workflow tests |
| Legacy frontend Node suites | 17 passed, 0 failed across apiRetry, authIntegration, dashboardIntegration, graph3dLayout and resetPassword |
| npm --prefix frontend run test:workflow | Passed in Chrome 159 and Edge 159 using BROWSER_CHANNEL=msedge for Edge |
| Existing browser regression runs | All 12 runs per browser passed in Chrome and Edge |
| npm run test:runtime | Clean and synthetic service builds produced identical sets of ten assets with matching contents. Chrome passed service and tab isolation, opt-in GitHub requests, stale links, reload, fallback and clear |
| Preview and workspace | Local index and main bundle returned HTTP 200, bundle contains Workflow explorer, scoped Git whitespace check passed |

The first new boundary test omitted a parsed file record in its valid fixture. The validator rejected it. Adding that record fixed the fixture and the full suite passed without relaxing validation.

The browser workflow suite analyzed local ZIP fixtures through the actual worker. It checked Express and FastAPI, aliased cross-file calls, branch changes, keyboard activation, line navigation, return, back, reset, search, pagination, duplicate and inline handlers, recursion, multi-step cycles, the 24-step cap, narrow layout at 360 px, same-line nesting, anonymous callbacks, defaults, empty inputs, partial analysis, session clearing, fallback-value exclusion and local-only requests.

Existing runs used frontend/browser scripts accuracy.check.mjs, inputs.check.mjs, evidence.check.mjs, check.mjs, symbols.check.mjs, data.check.mjs, http.check.mjs, environment.check.mjs, architecture.check.mjs in both modes, orbit.touch.mjs and hierarchy.check.mjs. These exercised loader errors, cancellation, GitHub fallback, evidence quality, source privacy, diagrams, navigation, touch emulation and session behavior. Live GitHub availability, physical phones, Firefox and Safari were not tested.

## Preservation and handoff

Before changes, 324 tracked and non-ignored files were archived and byte-checked against [the local recovery ZIP](../backups/phase15-before/workspace.zip). SHA-256 is `dca60531790179b4d178afc7a9b93aad3619f4d543189f46d070516d63705791`. The archive excludes ignored files and Git metadata. Keep it private. The final comparison found 314 originals identical, 10 intentionally edited and none missing. Six files were added including this report. The branch remains codex/browser-migration at 036c5ccd63fccce195ee63e0523226ab40461cdd. No staging, commits, pushes, deployment or legacy removal.

Phase 15 stops here. Runtime order, database transactions, conditions and end-to-end request delivery remain unknown. Broader impact analysis and export work are outside this phase.
