# ARCHON Deep System Understanding: Audit and Implementation Plan

**Audit date:** 2026-11-14  
**Scope:** Existing repository implementation and the requested deep-system-understanding acceptance criteria.

## Executive audit

ARCHON has moved beyond the original starter project. The backend safely fetches public GitHub archives, inventories files, extracts Python symbols with `ast`, recognizes some JavaScript/TypeScript/Java constructs with regular expressions, builds legacy and normalized graphs, generates six Markdown documents, builds a hierarchical wiki, and offers source-cited Q&A. The frontend has a repository workspace, evidence-oriented panels, an interactive graph view, and documentation/wiki navigation.

Those capabilities are a useful base, but the repository does not yet establish a complete, reliable model of a software system. The largest risks are parser accuracy, weak symbol resolution, heuristic architecture/workflow inference, analyses that are not retrievable from persistent storage after restart, and a graph view that lays out/caps nodes for display rather than navigating a stable repository-scale graph. The main implementation path is a parser-backed symbol index feeding a provenance-first normalized graph. Higher-level architecture, flows, documents, Q&A, and visualizations should consume that same persisted analysis artifact.

No reference screenshots were present in the workspace during this audit. The acceptance criteria below therefore use the written requirements and synthetic repositories with known expected relationships.

## Current implementation audit

| Area | Present implementation | Gap against acceptance criteria |
|---|---|---|
| Repository ingestion | GitHub URL validation, metadata/archive fetch, ZIP safety checks, bounded extraction, temporary directories | Analysis identity is based mainly on repository name; commit/archive identity and skipped-file reasons are not a first-class persisted artifact |
| Source parsing | Python AST extracts imports, classes, functions, methods, signatures, decorators, bases, docstrings, and line spans; JS/TS/Java rely on regular expressions | No common parser IR or stable qualified symbol index; regex parsing can misread comments/strings, nested scopes, multiline syntax, and bindings; several languages have no analysis |
| Relationships | Basic imports/calls/inheritance and route-like relationships; some edges contain path, lines, method, confidence, and resolution state | Resolution is name/path heuristic; call ownership and imported binding resolution are weak; there is no universal evidence record/provenance identity |
| Normalized graph | Deterministic node/edge IDs and typed node/edge values; separate deployment graph endpoint | Graph is assembled directly from current analyses and heuristics; several types are placeholders or sparsely populated; no persisted graph queries or graph versioning |
| Subsystems and architecture | Filename/path roles, frontend/backend/database layers, package/config file identification | Roles and applications are mostly path heuristics; no robust package boundaries, framework semantics, service boundaries, or topology parsed from deployment manifests |
| Execution flows | Route-pattern scan and candidate handler association; heuristic flow steps | Handler association may pick an unrelated first symbol; no call-chain proof across frontend client, backend route, services, data access, and storage |
| Documentation | Six Gemini Markdown documents, persisted synthesis passes, and a deterministic hierarchical wiki with evidence references | Standard documents are still model-authored summaries; evidence is not checked claim by claim; sections are not regenerated from graph/evidence queries |
| Citation verification | Ask ARCHON checks cited paths and line ranges against selected source files; wiki records evidence references | No general citation verifier for generated documents; citation correctness does not currently prove that the cited lines entail the claim |
| Repository Q&A | Gemini Q&A with selected source, symbols, graph relationships, and validated file/line citations | Retrieval ranks mostly by keyword overlap; route fetch re-downloads the repository; evidence selection and answer-to-evidence entailment need stronger checks |
| Graph workspace | 2D SVG and Three Fiber 3D views, filters, orbit navigation, selection inspector | Nodes are capped and placed from list order; 3D nodes have no in-scene labels; rendering is not a repository-scale layout and cannot reliably navigate from nodes to source evidence |
| Documentation workspace | Document list, Markdown preview, copy/ZIP actions, wiki pages and source-reference display | Evidence references are not consistently clickable to exact source spans; generated docs and wiki are not tied to a durable analysis ID |
| Persistence/performance | SQLite documentation/synthesis storage and completed-document fingerprint cache | Repository reads use process-local `_analyses`; restart loses API access; documentation and Q&A can re-fetch/re-analyze; no file-level incremental parser cache |
| Demonstration UX | Live `/dashboard` workspace plus a large landing/demo surface | The landing surface includes extensive illustrative repository content; ensure demo examples cannot be mistaken for live analysis results |

### Security and reliability baseline to preserve

- Keep public-GitHub host validation, safe ZIP path handling, symlink rejection, sensitive/binary-file filtering, and size limits.
- Never run downloaded code, install repository dependencies, or invoke repository scripts.
- Do not put secrets in parser evidence, prompts, logs, graph labels, or downloadable documentation.
- Keep unsupported syntax and dynamic behavior explicitly unknown. Confidence and an attractive graph must not turn a guess into a fact.
- Keep SQLite and the existing modular monolith; no new database or distributed infrastructure is required.

## Target architecture

```text
GitHub snapshot
  -> bounded safe extraction and file hashes
  -> language parser adapters
  -> common source IR + stable symbol index
  -> evidence records + resolved typed relationships
  -> persisted normalized knowledge graph
  -> subsystem, API/data, and execution-flow projections
  -> evidence query service
       -> hierarchical documentation + claim verification
       -> repository Q&A + citation verification
       -> graph, source, and documentation workspace
  -> content-addressed incremental reuse
```

### Canonical analysis artifact

Use the existing SQLite storage rather than adding infrastructure. An analysis snapshot should be addressable by an opaque analysis ID and record the normalized repository URL, commit/archive fingerprint, analyzer/schema version, status, timestamps, file hashes, parse status, and skipped/unsupported reasons. Source IR, evidence, graph, and derived projections must be read from that snapshot so API calls, documentation, and Q&A describe the same repository revision.

### Parser and symbol contract

Each language adapter emits a shared representation: file identity, parser status, imports/exports, symbols with stable IDs and qualified names, source spans, signatures/types where parsed, and raw relationship candidates. Python uses `ast`; JavaScript/TypeScript should use a real parser before claims are marked complete; other languages remain explicitly syntax-limited until an adapter exists. Parser failures are per-file and do not abort the repository analysis.

### Evidence and graph contract

Facts and relationships should reference evidence IDs. Evidence records include a safe source path, exact line/column span when available, extraction method and version, confidence, resolution status, and fact type. Graph nodes use stable typed IDs; edges use stable typed relations and point to one or more evidence records. Keep `inferred` distinct from `resolved`, and preserve unresolved imports/calls rather than labeling them as external dependencies.

### Derived intelligence

Architecture, subsystem boundaries, API maps, data access, deployment topology, and execution workflows are projections over parser evidence and graph edges. A workflow is emitted only when its path is supported by relationships; partial paths and missing links are described as unknown. Deployment topology remains separate from source/module relationships.

### Documentation, Q&A, and UI

Documentation sections and Q&A contexts query the same analysis snapshot. Every generated factual claim should carry evidence references and pass validation for known paths/symbols/endpoints/relationships. The workspace consumes paginated graph/query APIs, supports focus and source-span navigation, and displays confidence/resolution status. The 3D view is an alternative navigation mode over actual graph relationships, not a fabricated topology.

## Ordered implementation plan

The stages intentionally follow the requested order. Each stage ends with synthetic golden fixtures, automated tests, inspection of actual output, a real-repository check when the stage can be exercised without credentials or unsafe execution, and a short limitation report. A later stage must not make an earlier heuristic appear more certain.

| Stage | Scope and reviewable output | Main verification |
|---|---|---|
| 1. Deep source parser and symbol index | Common parser adapter contract; richer Python AST; stable qualified symbol IDs/index; explicit parse status for other languages | Nested Python classes/functions, decorators, imports, exports, malformed syntax, duplicate names, deterministic IDs |
| 2. Relationship extraction and provenance | Binding-aware imports, calls, inheritance/implementation candidates, spans, extractor/confidence metadata, evidence IDs | Synthetic two/three-module fixtures with known and unresolved links; prove every edge points to source evidence |
| 3. Normalized knowledge graph | Canonical versioned node/edge/evidence schema and stable IDs; backward-compatible graph projection | Golden graph equality, ID stability, no duplicate nodes/edges, unresolved vs external separation |
| 4. Subsystem and architecture analysis | Package/workspace boundaries, frontend/backend layers, APIs/data/config/deployment evidence and explicit inference labels | Synthetic monolith, frontend/backend, monorepo, and deployment fixtures; no topology without manifest evidence |
| 5. Execution-flow analysis | Route-to-handler, component-to-client, client-to-route, service/data call paths assembled from edges | Synthetic end-to-end feature with exact expected chain plus deliberately missing links |
| 6. Hierarchical documentation engine | Evidence-query-driven subsystem/module/API/data/workflow pages; section-level regeneration | Golden pages for expected subsystems, explicit unknowns, stable file references, bounded context |
| 7. Citation and evidence verification | Claim/evidence references and validators for paths, symbols, edges, endpoints, commands, diagrams, and line spans | Inject unsupported claims/citations and assert they are rejected or marked unverified |
| 8. Repository-grounded Q&A | Snapshot-backed retrieval over symbols, graph, flows, and bounded source excerpts; verified citations | Known-answer and insufficient-evidence question fixtures; no refetch and no fabricated citation |
| 9. Interactive 3D graph | Graph query/pagination, layout from relationships, labels/focus/search, node-to-evidence navigation | Browser interaction against fixture graph and large graph; verify all displayed edges exist in API data |
| 10. Deep documentation workspace | Source/evidence drawer, hierarchical navigation, API/data/flow views, verified document citations, clear live/demo state | UI/API integration with synthetic analysis; desktop/mobile build and manual interaction review |
| 11. Incremental analysis and performance | Content-hash parser cache, snapshot reuse, cancellation/time limits, bounded graph/document generation | Unchanged-file reuse, single-file invalidation, deleted/renamed file handling, timing/memory on synthetic large repo |

### Dependency and compatibility notes

- Stages 1–3 establish the canonical contract. Preserve current API response fields while adding versioned analysis and symbol/evidence surfaces; retire legacy fields only after the frontend moves.
- Stage 4–5 derive architecture and execution from the graph, not from a second independent set of guesses.
- Stage 6–8 consume persisted evidence; do not re-fetch the repository per document or question.
- Stage 9–10 are only accepted when they display backend graph facts and navigate to their evidence.
- Stage 11 must be correctness-preserving: cache keys include file content, parser version, and relevant configuration.

## Acceptance coverage

| Requested result | Owning stages | Evidence required for acceptance |
|---|---|---|
| Infrastructure/deployment topology | 2–4, 9–10 | Deployment resource nodes and edges cite actual Docker/CI/cloud configuration; otherwise report unavailable |
| Frontend architecture | 1–5, 9–10 | Page/component/render/API-client relationships with parser evidence |
| Backend architecture | 1–5, 9–10 | Route/handler/service/data relationships with source spans |
| API endpoint relationships | 2–5, 9–10 | Method/path/handler and client-to-server matches with confidence and evidence |
| Module dependency graph | 1–3, 9 | Resolved, unresolved, and external imports distinctly represented |
| Function/class relationship graph | 1–3, 9 | Stable qualified symbols and supported calls/inheritance/implementation |
| Database models and access | 2–5, 9–10 | Model/schema/migration/query and access edges only when parser evidence exists |
| Frontend-to-backend workflows | 2–5, 8–10 | Connected static path or explicit missing/unknown segment |
| Hierarchical subsystem docs | 4, 6–7, 10 | Pages tied to graph facts and source references |
| Grounded explanations with file/line refs | 1–8, 10 | Verifiable spans and claim-to-evidence checks |
| Interactive 3D navigation | 3, 9–10 | Actual graph data, stable node selection, labels, filtering, evidence navigation |
| Repository-grounded Q&A | 1–8 | Snapshot-backed context, valid citations, insufficient evidence behavior |

## Audit limitations

- The workspace has no visible `.git` directory, so this audit cannot distinguish tracked changes from local edits or use commit history.
- The original project-local Python environment referenced a missing Windows Store executable. A matching Python 3.11.9 runtime is now installed under the ignored `backend/.python-runtime/` directory, and the local venv points to it.
- The initial audit was read-only and did not include a real-repository network run. Stage 1 has since completed both the synthetic fixture gate and a public-repository ingestion check.

## Stage 1 implementation report

**Status:** implemented and locally verified; the non-Python parser expansion remains a stated limitation.

- Python AST parsing now records nested qualified symbols, stable symbol IDs, parent symbol IDs, decorators, bases, typed signatures, explicit `__all__` exports, columns, and line ranges. Default argument values are represented by an ellipsis marker rather than copying literal values into the symbol signature.
- Python imports now preserve each imported binding and alias separately with source line/column spans.
- `RepositoryContext.symbol_index` and `GET /api/repository/{repository_id}/symbols?q=...` (also the owner/repository path form) expose a searchable index.
- Python syntax failures are reported as `parse_status=failed` with a bounded error summary. Regex-only languages are marked `partial` rather than `complete`.
- Synthetic tests cover nested symbols, stable IDs, source spans, explicit exports, aliased imports, and malformed Python.
- Verification: `backend/.venv/Scripts/python.exe -m pytest -q` → **27 passed**, one existing Starlette/httpx deprecation warning. `frontend/npm run build` → **passed**; Vite reports the existing large JavaScript chunk warning.
- Real-repository check: public `psf/requests` archive → 114 accepted files, 39 source files, 37 Python files parsed completely, 0 Python parse failures, and 807 indexed symbols. A sample of qualified names and line references was inspected.
- Limitation: stage 1 does not yet add parser-backed JavaScript/TypeScript/Java support, binding-aware resolution, or cross-file call ownership. Those remain stages 2–3 inputs and are not claimed as complete.

## Stage 2 implementation report

**Status:** implemented and verified for Python relationships; non-Python relationships remain explicitly heuristic.

- Python imports now resolve repository-relative modules and imported names where a matching source file and symbol exist. Calls retain caller/target symbol IDs and exact call-site spans when AST-backed resolution succeeds; unresolved and external calls stay distinct.
- Same-file inheritance and imported base classes are represented as relationship edges with stable evidence IDs. Regex-derived non-Python call candidates are marked inferred with lower confidence.
- Added structured `EvidenceRecord` items for symbols and relationships. Legacy and normalized edges now carry evidence IDs, confidence, extractor/version, resolution status, and available line/column spans. Graph-only structural inferences also receive evidence records with no invented line number.
- Synthetic test covers relative import alias resolution, a method call, inheritance, graph endpoint IDs, evidence referential integrity, and exact call-site line/columns.
- Verification: backend `pytest -q` → **28 passed**, one existing Starlette/httpx deprecation warning. Frontend production build → **passed**. Public `psf/requests` check → 807 symbols, 2,319 evidence records, 726 call candidates, 558 resolved Python calls, and all 2,045 normalized graph edges linked to existing evidence IDs.
- Limitation: resolution is static and name based where language semantics permit it. Dynamic dispatch, monkey-patching, complex aliases, and non-Python binding resolution remain unknown or heuristic.

## Stage 3 implementation report

**Status:** normalized graph contract and integrity checks implemented.

- Knowledge and deployment graphs now include schema version and repository identity. Typed node/edge vocabularies cover the next architecture and execution extractors.
- Symbol graph nodes use the symbol index's stable IDs and retain qualified names, source spans, symbol evidence, and deployment resource kinds.
- Graph construction validates unique node/edge IDs, complete edge endpoints, and evidence references before returning analysis output.
- Synthetic checks rerun analysis twice and verify stable IDs, valid endpoints, and evidence integrity. Existing graph routes remain backward compatible through additive schema fields.
- Verification after stage 3: backend **28 passed**; frontend production build passed.
- Limitation: graph storage remains embedded in persisted repository metadata JSON. Graph query pagination and normalized relational graph storage are outside the implemented stages; parser-derived node types were populated incrementally.

## Stage 4 implementation report

**Status:** subsystem, database-model, and deployment inventory implemented with explicit evidence/confidence.

- Added `architecture_analyzer.py` to build nested subsystem boundaries from package manifests and directory structure. Path-only boundaries stay inferred; manifest-backed package identity gets higher confidence.
- Detects database models only from ORM-specific evidence: Django model bases, SQLAlchemy declarative/table markers, SQLModel `table=True`, SQL `CREATE TABLE`, and Prisma `model` declarations. Pydantic/request DTOs alone do not count as database tables.
- Parses a bounded subset of Docker Compose services and `depends_on`, Dockerfile `FROM`, GitHub Actions workflow files, and Terraform `resource` blocks. Deployment topology is kept in the deployment graph and has evidence line references where the configuration supplies them.
- Synthetic architecture fixture verifies frontend/backend/data subsystems, a SQLAlchemy model, three Compose services, expected dependency edges, and edge provenance.
- Verification: backend **29 passed**, one existing Starlette/httpx deprecation warning; frontend production build passed with the existing large-chunk warning.
- Real-repository check: `tiangolo/full-stack-fastapi-template` (237 accepted files) yielded frontend/backend/API subsystem groups, SQLModel tables `User` and `Item`, and Compose dependencies `playwright -> backend/mailpit`, `adminer -> db`, and `backend -> db`; all deployment edges referenced evidence.
- Limitations: Compose parsing intentionally supports common `services`/`depends_on` forms, not the full YAML specification; Terraform parsing identifies declared resources but does not infer provider/network semantics; deployment without explicit configuration remains unavailable.

## Stage 5 implementation report

**Status:** evidence-backed route/client/data relationships and bounded execution paths are implemented and verified. This does not complete the overall product acceptance criteria.

- Replaced the first-symbol route guess with Python AST extraction that binds FastAPI, Starlette, and Flask decorators to the decorated function. Static `APIRouter` prefixes and imported routers mounted with a literal `include_router(prefix=...)` are combined. Generic `@app.get`-style decorators without framework imports remain visible as inferred, unverified route candidates.
- Extracts literal and template-string `fetch` calls and common Axios-style calls, including TypeScript generic call syntax. Matches method and normalized path against in-repository routes; dynamic path segments can match static client values. Unmatched calls remain unresolved. Text-based caller ownership uses source brace spans and is labeled inferred.
- Adds ORM reads/writes when a declared model class is present in the call subtree, plus inline SQLite `CREATE TABLE` declarations and literal `SELECT`/`INSERT`/`UPDATE`/`DELETE` accesses. Database access evidence links the source function, model/table node, source line, and graph edge.
- Builds bounded execution flows from matched frontend operation through route and handler, then follows resolved Python calls and identified database accesses. Simple instances of imported classes are resolved to their declared methods, so service/store calls can continue across files. Missing route handlers are omitted and described; dynamic dispatch and unparsed segments are not filled in.
- Synthetic fixtures cover a frontend-to-route-to-handler-to-service-to-SQLAlchemy-model read chain, an unrelated unresolved HTTP path, local and mounted router prefixes, and inline SQLite schema/query evidence.
- Verification: backend `pytest -q` â†’ **33 passed**, one existing Starlette/httpx deprecation warning. Frontend TypeScript production build passed; Vite retained the existing large-chunk warning.
- Real-repository check: filtered local ARCHON source tree (84 accepted files, 39 source files) produced 23 FastAPI routes with mounted prefixes, 11/11 frontend HTTP calls matched to routes and attributed to source functions, 3 inline SQLite tables, 7 database access sites, 23 execution flows, and a graph with 609 nodes / 1,841 edges. The `POST /api/repository/analyze` flow includes the frontend `analyzeRepository` caller, route handler, `analyze_repository`, `DocumentationStore.save_analysis`, and the `repository_analyses` write. The analysis skipped virtual environments, `node_modules`, build output, and generated caches.
- Limitations: JavaScript/TypeScript ownership and request extraction are still syntax-pattern based, not parser-backed; client extraction requires a recognized call shape and literal/template path; router prefixes must be statically declared strings; ORM access requires a model reference in the call subtree; inline SQL detection requires literal strings and an unambiguous table name. Complex reassignment, subclass dispatch, dynamic SQL, arbitrary query builders, middleware, branches, and external services may be missing. Non-data call traversal and total flow length are bounded. A flow documents these gaps instead of asserting an unsupported connection.

## Stage 6 implementation report

**Status:** deterministic hierarchical knowledge pages now derive from subsystem, module, symbol, API, data, workflow, and deployment evidence.

- Rebuilt the wiki page generator around stable IDs derived from repository node identities. Pages now nest from repository overview and architecture to detected subsystems, directories, files, and individual symbols. API routes, client operations, database models/tables, execution flows, and deployment resources receive distinct pages.
- Evidence references now retain evidence ID, path, line span, extraction method, confidence, resolution state, claim type, and the source fact description. Workflow references are built from step evidence IDs, fixing the previous free-text path/line split. Unsupported items such as authentication, request/response schemas, migrations, and runtime reachability are explicitly marked as unestablished.
- Wiki relationships and diagrams are derived from normalized knowledge/deployment graph edges. Duplicate symbol titles no longer collide because page IDs use stable symbol/node identities. Module and symbol pages resolve to valid parent pages and breadcrumbs.
- Synthetic verification checks stable page IDs, unique pages, valid hierarchy, exact route evidence, source-backed workflow references, and symbol-to-file nesting.
- Verification: backend **33 passed**, one existing Starlette/httpx deprecation warning; frontend TypeScript production build passed with the existing large-chunk warning.
- Real-repository check: filtered local ARCHON source produced 519 wiki pages: 6 subsystem pages, 109 module/file pages, 342 symbol pages, 34 API/client pages, 3 database pages, and 23 workflow pages. All parent links resolved; every symbol page had a line reference; database and workflow pages cite extracted evidence.
- Limitations: these pages are deterministic evidence summaries, not prose synthesized from a fully parsed language model. They can be numerous for large repositories; pagination and incremental page generation remain stage 11 work. Existing six Gemini Markdown documents still need claim-level validation, covered in stage 7.

## Stage 7 implementation report

**Status:** citation locations and common generated artifacts are checked against extracted repository evidence. The verifier does not claim semantic entailment.

- Added a versioned validation report to generated-document responses and SQLite persistence. Existing database files gain the report column through an additive migration.
- Validates known repository paths, cited line bounds, overlap with extracted evidence IDs, route method/path claims, simple Mermaid relationships, common setup commands, explicit inline-code symbol names, and prose citation coverage. The verifier skips the generated document's own filename and code-fenced snippets when checking source paths/symbols.
- Reports unsupported or unmapped references and uncited prose separately. It explicitly sets `claim_entailment_verified=false`: static location checks cannot prove that cited lines semantically support the sentence.
- Added synthetic tests for evidence-mapped citations, uncited factual prose, explicit unknown statements, unsupported endpoints, invented Mermaid edges, commands, symbols, invalid paths, verified routes, response serialization, and database round-tripping.
- Verification: backend `pytest -q` -> **36 passed**, one existing Starlette/httpx deprecation warning. Frontend TypeScript production build passed; Vite retains the existing large JavaScript chunk warning.
- Real local ARCHON check: 74 accepted files / 39 source files, 23 routes. A document citing an actual route source line passed with 1 evidence-backed reference, no invalid references, no unsupported endpoints, and no uncited claims. Semantic entailment remains unverified by design.
- Limitations: claim boundaries use Markdown paragraph heuristics; citation coverage does not guarantee entailment. Route and symbol checks cover statically extracted indexes, command checking covers common syntax only, and Mermaid checking handles simple edges with labels. Dynamic commands, complex Mermaid forms, and semantic equivalence remain unresolved.

## Stage 8 implementation report

**Status:** repository Q&A uses the persisted analysis snapshot and returns server-verified source citations. This is static evidence validation, not semantic proof.

- Repository analysis and documentation generation now store a fingerprinted SQLite snapshot containing analyzed metadata and up to 20 MiB of accepted UTF-8 source files. Sensitive/binary files and files above the analyzer's per-file cap are excluded; snapshot capture is bounded and temporary extraction is cleaned up.
- Ask ARCHON loads snapshot metadata and source files from SQLite, including after process restart. It no longer downloads or re-analyzes a repository for each question. Legacy analyses without a snapshot get a clear re-analyze response.
- Prompt construction now includes question-relevant source, symbols, graph relationships, extracted evidence, API/data relationships, and a bounded set of execution flows. Context is reduced deterministically when it exceeds the configured character limit.
- The server validates cited paths and line spans, replaces model-provided excerpts with actual source lines, adds overlapping evidence IDs, and marks citations as evidence-backed or source-location-only. A response claiming sufficient evidence is downgraded when any citation lacks extracted evidence or no citation exists.
- Synthetic tests cover citation validation/downgrade, snapshot persistence, and the Ask endpoint loading persisted analysis after in-memory state is cleared while a network stub rejects any refetch.
- Verification: backend `pytest -q` -> **38 passed**, one existing Starlette/httpx deprecation warning. Frontend TypeScript production build passed; Vite retains the existing large JavaScript chunk warning.
- Real local ARCHON check: 74 accepted files / 39 source files; a question about the extracted `GET /api/health` route produced a citation to `backend/app/main.py:22`, mapped 1 evidence ID, and retained `evidence_sufficient=true` using a fake provider response. No Gemini network request was made.
- Limitations: Q&A can only cite source included in the bounded snapshot (20 MiB total), and relevance selection is lexical/static. It does not prove that a cited line semantically entails the complete natural-language answer; that distinction remains visible in evidence status.

## Stage 9 implementation report

**Status:** the interactive 3D explorer uses the normalized repository graph and relationship-aware deterministic positioning.

- Replaced index-grid placement with a deterministic force layout: nodes repel to avoid overlap while actual normalized edges pull connected nodes into related positions. Positioning is derived from the current graph subset and is stable for the same input.
- Added a searchable graph node catalog, click-to-select and camera focus, selected-node labels, orbit/zoom controls, type colors, confidence opacity, and distinct styling for inferred/unresolved and API/data relationships. The inspector can open a node's source file or the source cited by an adjacent edge.
- Expanded graph mode filters to include subsystem, deployment, database-table, HTTP-operation, schema, and migration node types where relevant.
- Added a render bound of 240 nodes / 900 relationships to keep the Three.js scene responsive. The interface reports how many nodes and edges are shown; repository search can narrow the set to reach nodes outside the current cap.
- Added synthetic Node tests for stable finite positions and for graph edges affecting layout. Verification: `npm run test:graph` -> **2 passed**; `npm run build` -> passed. The existing Vite large JavaScript chunk warning remains.
- Limitations: node positions are a static force-layout snapshot, not a continuously animated simulation. Above the render bound, users should search/filter to navigate the remaining graph. The graph is still only as complete as the static parser and extracted normalized relationships.

## Stage 10 implementation report

**Status:** the documentation workspace now supports hierarchical navigation, evidence inspection, validation feedback, source navigation, and individual Markdown export.

- Fixed document selection so the six generated Markdown artifacts and the knowledge wiki are independently navigable. Wiki pages are searchable and visually indented by hierarchy depth; related pages and page-outline headings are actionable.
- Added a validation summary that exposes citation coverage, verified source-reference counts, semantic-entailment limits, and expandable verifier findings.
- Added evidence-reference panels with source path/line, extraction method, claim type, resolution state, and confidence. Wiki evidence, Markdown path/line citations, graph evidence, and Q&A citations navigate to the matching source excerpt.
- Added `GET /api/repository/{owner}/{repository}/source` and the one-segment repository ID variant. The endpoint reads only normalized repository-relative paths from the persisted snapshot, caps excerpts at 200 lines, rejects traversal, and returns actual line numbers. Source workspace now displays raw excerpts alongside parser symbols and imports, and can show configuration/documentation evidence as well as parsed code.
- Snapshot capture now prioritizes parsed source files, then configuration and documentation files, within its 20 MiB bound. Secret-like assignments, bearer tokens, and common token prefixes are redacted without changing line count; excerpts and Q&A reuse the redacted snapshot.
- Added per-document Markdown download beside copy and ZIP export. Synthetic API tests cover bounded source excerpts, traversal rejection, and line-preserving secret redaction. Existing Q&A/document tests also cover evidence status and persistence.
- Verification: backend `pytest -q` -> **40 passed**, one existing Starlette/httpx deprecation warning. Frontend production build passed; Vite retains the existing large JavaScript chunk warning. The graph layout Node tests remain **2 passed**.
- Limitations: source retrieval is limited to accepted files included in the bounded snapshot; files skipped by the total-size cap cannot be opened. Secret redaction is pattern-based and cannot guarantee detection of every custom secret format. Markdown claim-to-citation entailment remains unverified.

## Stage 11 implementation report

**Status:** incremental source parsing, repository snapshot reuse, versioned synthesis/documentation caches, and persisted analysis history are implemented and verified.

- Added a SQLite source-analysis cache keyed by parser version, normalized repository path, detected language, and file contents. Only parser results are reused; import resolution, relationship extraction, graph construction, and repository-wide analysis still run against the current tree. The global parser-result cache retains the most recent 3,000 entries.
- Repository analyses now use the SHA-256 fingerprint of the downloaded archive to reuse an exact persisted snapshot without rerunning parsing. Snapshot history is capped at five per repository. Cache hit/miss details and parser version are stored with analysis metadata, returned by the API, and shown in the workspace's history panel.
- Bumped synthesis and documentation cache namespaces so changes to those pipelines can invalidate prior results by version. Tests cover parser reuse and file-content invalidation, exact snapshot reuse, pass-key versioning, cache storage, and snapshot retention.
- Verification: backend `pytest` -> **44 passed**, one existing Starlette/httpx deprecation warning. `frontend/npm run test:graph` -> **2 passed**. `frontend/npm run build` -> **passed**; Vite retains the existing ~2.19 MB JavaScript chunk warning.
- Real local ARCHON check (excluding generated dependencies and environments): 77 accepted files, 42 source analyses, 403 indexed symbols, 679 graph nodes, and 2,252 graph edges. Cold parse: 42 misses / 0 hits. Identical warm parse: 0 misses / 42 hits. Exact-snapshot and history behavior is verified with a synthetic repository/API fixture.
- Limitations: ARCHON still has to download the archive before it can calculate its fingerprint, so this cache avoids repeat analysis work but not GitHub transfer time. ZIP metadata changes can change the raw archive fingerprint even when file contents are equivalent. Repository-level relationship and graph passes are recomputed on a parser-cache hit. Five snapshots can retain up to roughly 100 MiB of redacted source per repository under the existing 20 MiB snapshot cap. The 3,000-entry parser cache is global to the configured SQLite database.

## Final acceptance check

All twelve requested capability groups have an implementation path in the analyzer/workspace. Synthetic fixtures verify the structural, provenance, route, database, workflow, validation, caching, and source-history paths; real repository checks validate the static analysis against actual code. The outputs report unresolved or unsupported relationships rather than treating them as runtime facts.

The project is not marked fully verified against the final acceptance criteria because no reference screenshots were available in the workspace for direct comparison, no live Gemini generation or public GitHub request was made in the final integration run, and some analysis remains language-heuristic or statically inferred. These limits are visible in the UI and API: dynamic behavior is not established, semantic entailment is not proven, and unsupported frameworks/configurations are left unknown. The frontend production bundle and Starlette test-client deprecation warnings remain maintenance items.

