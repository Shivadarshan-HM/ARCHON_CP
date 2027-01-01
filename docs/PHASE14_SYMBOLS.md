# ARCHON Phase 14 — Code symbols and call sites

## Scope decision

The revised migration plan groups Phases 11–15 under deeper exploration. It gives no individual title for Phase 14. With HTTP, configuration and data already covered, I implemented symbol exploration and direct call-site navigation. Workflow reconstruction remains separate. Phase 15 has not started.

## Contributor walkthrough

After running `npm run build` and `npm run preview` at the repository root, open http://127.0.0.1:4180/ and choose `scratch/phase14/symbols-demo.zip`. This is a synthetic Python, TypeScript and TSX repository processed by the existing ZIP loader and worker. No example findings are embedded in the app.

1. Choose **Explore symbols** in the architecture inspector or scroll to **Code symbols** below the data models. The example has nine definitions, six supported call sites and four candidate targets.
2. Choose checkout in app/checkout.ts. The inspector shows its source range, items and region parameters, export status and two calls. Select the citation at line 3 to see calculate(items) in context. Choose **Return to symbols** to continue.
3. Select **Explore total**. The local alias calculate is backed by a named import of total from lib/prices.ts. **Callers** leads back to checkout. **Calls** shows subtotal. Use **Back** to retrace a jump.
4. Search for Cart.submit and follow self.validate. Choose the parent Cart to browse both methods under **Members**. Use the kind selector to isolate functions, classes, methods or interfaces when available.
5. Open app/ on either architecture map and select **Explore symbols**. The scope limits the list. Navigation can follow a candidate outside that list and marks the change. **All symbol sources** clears the scope. Clearing the session removes the graph.

## Evidence and limits

The shared parser now provides the browser worker with an optional callback for the same named declarations already indexed. The browser extracts line spans, simple parameter names, direct export flags, enclosing symbols and direct calls. Tree nodes are consumed before the parser releases each file. The new metadata excludes argument expressions, parameter default expressions and source snippets. The existing original-source viewer can still display local text, including hardcoded strings. Phase 12 protections remain in place for detected environment references.

- **Calls** shows supported direct calls inside the selected definition body, with path and line. **Callers** shows sites for which the selected definition is the candidate. Counts are per site. A repeated call can appear more than once. **Members** shows indexed nested definitions and class members.
- The candidate graph matches unique file-level names, same-class self or this method names and explicit JavaScript/TypeScript named imports, including aliases. Import matching requires one resolved internal file edge on the import line and a unique directly exported definition. Missing links and uncertain targets remain unresolved. A self-link is marked as possible recursion.
- Name matching is conservative but cannot implement full lexical binding or runtime dispatch. Common parameter shadowing, simple local assignments, duplicate names and unsupported enclosing scopes suppress matches. Complex destructuring, closures, decorators, inheritance, overloads, module re-exports, Python cross-file imports and dynamic calls are incomplete or unsupported. Anonymous callback bodies and default expressions are excluded from enclosing function body calls. Module-level calls and arbitrary object member calls are outside this view.
- The worker validates line bounds, parent ordering, names, parameter lists and import metadata. It collects up to 20,000 recognized sites per report, 32 simple parameter names per definition and searches up to 128 ancestor levels. A partial-coverage notice appears when these limits truncate evidence or repository coverage is incomplete. Existing file and symbol limits remain. Six definitions and four links are displayed per page. The trail holds up to 32 entries. Back returns to the prior definition and the inspector opens its default tab.
- Links are static candidates. They do not establish execution, order, frequency, argument values or return values. ARCHON does not execute analyzed code or call an external service for these results.

## Files

| File | Work |
| --- | --- |
| phase1/analysis.ts | Optional named-definition syntax hook, retaining the original prototype path |
| frontend/src/browser/engine/definitions.ts | New extraction of spans, parents, names, calls and import bindings |
| frontend/src/browser/engine/evidence.ts | Collect per-file metadata with a report-wide call budget |
| frontend/src/browser/engine/types.ts | Optional typed symbol details on browser evidence |
| frontend/src/browser/engine/verifyEvidence.ts | Validate new worker metadata before creating a session |
| frontend/src/browser/symbols/model.ts | New candidate indexing, reverse links, scope and search |
| frontend/src/browser/symbols/SymbolMap.tsx | New inspector, call navigation, filters, paging and history |
| frontend/src/browser/architecture/Architecture.tsx | Repository, folder and file shortcuts |
| frontend/src/browser/Workspace.tsx | Panel integration and source return navigation |
| frontend/browser/style.css | Responsive symbol controls, call cards and connections |
| frontend/browser/symbols.unit.mjs | New graph and validation tests |
| frontend/browser/symbols.check.mjs | New browser checks and optional local demo capture |
| frontend/package.json | Include symbol unit tests and expose test:symbols |
| docs/PHASE14_SYMBOLS.md | This report |

No dependencies or lockfiles changed. No backend, account, database or persistent storage changes.

## Verification

| Run | Observed result |
| --- | --- |
| Browser build and preview | Strict TypeScript and static build passed. The local preview returned HTTP 200 with the updated bundle |
| npm run test:browser | 55 passed. Five new cases cover recursion, duplicate names, methods, named import resolution, malformed reports and 20,000 synthetic call sites |
| Existing frontend Node suites | 17 passed across the legacy graph, retry, dashboard, account and password reset tests |
| npm --prefix frontend run test:symbols | Chrome and Edge passed navigation in both directions, aliased imports, source highlighting, class members, parent links, interfaces, named arrow functions, scope changes, pagination, recursion, local and parameter shadowing, default argument exclusion, comments, empty and partial results, keyboard interaction, 375-pixel viewport, session cleanup and network isolation |
| Earlier explorer suites | Architecture, hierarchy, 2D and 3D camera controls, touch emulation, HTTP, environment and SQLAlchemy browser tests passed in both browsers |
| Accuracy, evidence, loading and workspace checks | Both browsers passed 11 accuracy cases each, evidence fixtures, malformed input, simulated GitHub errors, limits, replacement, cancellation and reload |
| npm --prefix phase1 test | Original prototype passed all 11 Phase 0 fixtures, input and privacy checks, exact synthetic chain sizes of 10, 100, 500, 1,000 and 5,000 files, cancellation and controlled GitHub failures |
| npm run test:runtime | Clean and synthetic service settings produced the same ten assets. Isolated Chrome passed stale links, service and tab isolation, direct GitHub opt-in, reload, fallback and clear |

The initial strict build caught an optional parent reference in a click handler. After correction the build passed. Final refinements excluded default-parameter calls from body attribution, suppressed simple local shadow matches and excluded default exports from named-import matching. The browser build, unit suite, Chrome and Edge symbol tests, Chrome accuracy and evidence checks and runtime isolation passed after the refinements. Broader regressions ran during implementation.

To regenerate the walkthrough ZIP and screenshots after building, set `$env:ARCHON_CAPTURE='1'` and run the symbol browser command from the repository root. Set `$env:BROWSER_CHANNEL='msedge'` for Edge. Local captures are under scratch/phase14. The other frontend commands are test:architecture, test:http, test:environment and test:data.

No physical mobile hardware, live GitHub availability, Safari or Firefox tests were performed. The 5,000-file benchmark covers the original prototype. The 20,000-site test exercises the symbol graph only. Neither measures end-to-end Phase 14 performance on a large live repository.

## Preservation

The pre-edit recovery archive at `backups/phase14-before/workspace.zip` was compared byte for byte with 318 tracked and non-ignored files, including earlier uncommitted work. SHA-256 is `70a1bd89dd45cde9f54b7dbfc6cd1a6ec1925970d7d3bdd4517769a7c2190d19`. Eight original files changed, six were added and none were removed. The branch and HEAD are unchanged. No staging, commit or deployment.
