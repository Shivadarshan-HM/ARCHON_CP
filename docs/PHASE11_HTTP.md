# ARCHON Phase 11 — API endpoints and HTTP methods

## Contributor walkthrough

Build from the repository root with `npm run build` and serve with `npm run preview`. Open http://127.0.0.1:4180/ and load `scratch/phase11/api-demo.zip`. The fixture contains synthetic TypeScript, JavaScript and Python examples that go through the ordinary ZIP loader and browser parser. It is a source analysis sample, not a live service.

1. Open **Explore HTTP evidence** at the repository center or scroll to **API endpoints** below the architecture map and coverage metrics.
2. **Server routes** shows ten distinct method and path pairs across six literal paths. Select GET in the method chart to see four GET paths. Choose All to clear the method filter.
3. Select PATCH beside /orders/:id. Its Express registration is in api/server.ts on line 6. Click the source citation, then **Return to API endpoints**. The selection and filters stay in place.
4. Search for FastAPI to see /health and /reports/{id}. The latter is a router-local path. The router prefix is not joined to it.
5. Choose **Client requests** for four fetch signatures. POST /orders occurs in web/client.ts on line 2. The identical server signature does not establish the destination of that request.
6. On either architecture map, open api/ and use **Explore HTTP evidence** to restrict the view to eight signatures. Open api/users.js for its two router declarations. Select **All files** to restore repository coverage.

## How to read the visualization

- A bar counts unique method and exact literal path combinations in the chosen source scope, side and search results. Its length is the share of matching pairs. The method buttons filter the path list. Method names remain readable without color.
- A path can carry multiple verbs. Repeated registrations share one visual entry with separate source citations, even across different applications. Trailing slashes, case, Express parameters and FastAPI placeholders are preserved. Counts represent static signatures, not distinct deployed services or request volumes.
- Search matches method and path, source filename or detection basis. A matching signature retains all its citations in the current scope. Eight paths and four citations are displayed per page.
- The seven methods are GET, POST, PUT, PATCH, DELETE, HEAD and OPTIONS. The client detector accepts a single literal fetch argument as GET or a supported literal method in an unambiguous options object.
- The server detector covers direct Express and FastAPI declarations, including Express loaded through a direct unshadowed CommonJS require, express.Router() and FastAPI APIRouter. Matching is deliberately conservative. Dynamic expressions, arbitrary hosts, query strings, fragments, computed verbs and unsupported syntax may be omitted. Other frameworks, middleware chains, mount prefixes, authentication requirements and runtime reachability are outside this phase.
- The panel uses the existing browser evidence and source viewer. It never sends a request to a detected path. An empty result means no supported findings. Partial input coverage and the existing evidence limit trigger a warning. Source excerpts remain subject to existing input capabilities.

## Changes

| Path | Work |
| --- | --- |
| frontend/src/browser/http/model.ts | New scope filtering, method grouping, exact path indexing and search |
| frontend/src/browser/http/EndpointMap.tsx | New method chart, path rows, source inspector, paging, coverage and empty states |
| frontend/src/browser/engine/syntaxEvidence.ts | Recognize direct CommonJS Express factories and Express and FastAPI router registrations |
| frontend/src/browser/architecture/Architecture.tsx | Contextual HTTP shortcut for repository, module or file |
| frontend/src/browser/Workspace.tsx | Scope coordination and source navigation in both directions |
| frontend/browser/style.css | Responsive visual treatment and method distribution |
| frontend/browser/http.unit.mjs | New pure model tests |
| frontend/browser/http.check.mjs | New end-to-end scenarios, demo ZIP and optional captures |
| frontend/package.json | Add test:http and include HTTP unit tests in test:browser |
| docs/PHASE11_HTTP.md | This report |

No new dependencies, lockfile edits, backend, database, account, persistence or service configuration changes.

## Verification

| Area | Result |
| --- | --- |
| Strict TypeScript and static build | Passed. Preview returned HTTP 200 and served the updated bundle |
| Browser model and session suites | 40 passed, including four HTTP tests for exact grouping, scope boundaries, malformed and unrelated findings, and 10,000 synthetic records |
| Existing frontend Node tests | 17 passed across legacy layout, API retry, dashboard and account behavior |
| HTTP walkthrough, Chrome and Edge | Passed all seven methods for server and client evidence, framework search, selected source lines, scoped navigation, keyboard selection, empty and partial results, repeated declarations, paging and 375-pixel layout |
| Negative controls | Ignored unrelated method calls, comments, absolute URLs, query strings, dynamic methods, shadowed require and ambiguous fetch options. Local walkthroughs recorded no external requests |
| Architecture regression | Chrome and Edge passed 2D and 3D maps, camera interaction, hierarchy, module inspector, history, touch emulation, reduced motion and session clearing |
| Input, accuracy, evidence and workspace suites | Both browsers passed 11 accuracy cases each, evidence fixtures, folder and ZIP limits, simulated GitHub fallback and errors, worker cancellation, replacement, pagination and reload |
| Runtime isolation | Clean and synthetic service configurations produced the same ten assets. Chrome passed service, tab, stale-link, direct GitHub opt-in and clear checks |

The first visual check showed excessively wide method bars on mobile. A responsive grid corrected that. The strict build and HTTP walkthroughs were repeated after this adjustment. Testing used installed Chrome and Edge with controlled fixtures. Physical devices, Firefox, Safari and live GitHub availability were not tested. The 10,000-record test exercises the model only.

Run `npm run test:browser`, `npm --prefix frontend run test:http`, `npm --prefix frontend run test:architecture` and `npm run test:runtime` after building. Use `$env:BROWSER_CHANNEL='msedge'` for Edge interaction tests. Set `$env:ARCHON_CAPTURE='1'` before the HTTP walkthrough to generate the local ZIP and screenshots in scratch/phase11.

## Preservation and handoff

The pre-edit recovery snapshot at `backups/phase11-before/workspace.zip` was verified against 301 tracked and non-ignored files including pre-existing edits. Its SHA-256 is `f7a567d170cfd233dc5a38184f11da339370650ba660e5a0ea3c751a96641dfc`. Five original files changed and five were added. No originals were deleted. The pre-existing CRLF convention in frontend/package.json is retained. The standard Git whitespace check flags these carriage returns and passes with cr-at-eol enabled. No staging, commit or deployment.

Phase 12 has not started.
