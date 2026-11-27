# ARCHON Deep Codebase Intelligence Audit

## Scope and evidence

This audit covers the current repository ingestion, extraction, source analysis,
graph construction, context generation, Gemini documentation pipeline, SQLite
storage, API schemas/routes, and frontend rendering. It is based on the
implementation currently present in:

- `backend/app/services/github_service.py`
- `backend/app/services/repository_analyzer.py`
- `backend/app/services/repository_intelligence.py`
- `backend/app/services/documentation_generator.py`
- `backend/app/services/documentation_store.py`
- `backend/app/routes/repository.py`
- `backend/app/routes/documentation.py`
- `backend/app/schemas/*.py`
- `frontend/src/Workspace.tsx`
- `frontend/src/services/api.ts`
- `frontend/src/types/api.ts`
- `backend/tests/*.py`

Verification performed during the audit: `20 passed` with `pytest -q` in the
backend virtual environment. The only reported test warning is the existing
Starlette/httpx deprecation warning.

## 1. What the current engine understands

### Repository acquisition and safety

The GitHub service currently understands:

- HTTPS GitHub repository URLs with exactly an owner and repository segment.
- Rejection of non-GitHub hosts, HTTP URLs, credentials, query strings,
  fragments, malformed segments, and empty repository names.
- GitHub repository metadata such as owner, name, description, default branch,
  visibility, stars, forks, language API URL, and archive URL.
- GitHub API rate-limit fallback using a limited `main`/`master` archive path.
- Archive download size limits and HTTP/network/not-found error categories.

The analyzer safely extracts ZIP archives without executing repository code. It
rejects unsafe archive paths, skips symlinks, excludes sensitive names and
suffixes, skips known binary asset types, ignores binary content, limits files
to 2 MB each, limits extracted text/source content to 100 MB, and caps the
number of archive entries at 10,000. Temporary extraction directories are
created with `TemporaryDirectory`, so they are cleaned up after analysis.

### Repository inventory

`traverse_repository` currently produces:

- Recursive directory paths.
- Relative file paths.
- Four file categories: `source`, `configuration`, `documentation`, and
  `other`.
- A suffix-based language label for a fixed set of languages.
- Per-file byte size.
- Total accepted file size.

`analyze_repository` additionally produces:

- Detected languages from accepted source suffixes.
- Configuration files.
- Documentation/configuration-based important files.
- Source-file and total-file counts.
- GitHub language byte counts when the API is available.
- A JSON-serializable `RepositoryMetadata` object.

### Python source analysis

Python files are parsed with the standard-library `ast` module. The current
implementation extracts:

- `import` and `from ... import ...` statements.
- Classes.
- Functions and async functions.
- A best-effort class parent for methods.
- Function signatures containing argument names.
- Source line numbers.
- A short count-based summary.

### JavaScript, TypeScript, and Java analysis

Non-Python analysis is conservative regular-expression analysis. It recognizes
some forms of:

- ES module imports.
- CommonJS `require`.
- Basic bare imports.
- JavaScript/TypeScript classes.
- Function declarations.
- Simple arrow-function declarations.
- Java methods.
- Indented JavaScript/TypeScript methods.
- A limited set of route decorator/call patterns.

### Technology and entry-point evidence

Technology detection currently uses:

- `package.json` to infer Node.js.
- `dependencies` and `devDependencies` to infer React, Next.js, and Express.
- `requirements.txt` or `pyproject.toml` to infer Python.
- `tsconfig.json` to infer TypeScript.
- Python imports named `fastapi`, `django`, or `flask`.

The analyzer marks a small fixed set of filenames as important entry points:
`main.py`, `app.py`, `index.js`, `index.ts`, and `server.js`, plus
`manage.py` and `cli.py` in a later condition.

### Current graph and context

The current graph contains:

- One file node for every analyzed source file.
- One node for each extracted class/function/method-like symbol.
- One dependency edge for each extracted import.
- Internal edge resolution for a narrow set of relative paths and extensions.
- External/unknown edges when resolution fails.

The current context contains:

- Source file analyses.
- Import-derived dependencies.
- Architecture nodes and edges.
- A technology stack.
- Configuration and important-file lists.
- Filename/path heuristic layers: `backend`, `frontend`, and `database`.
- Route strings found by the limited API regular expression.
- A list of guessed entry-point files.

## 2. What the current engine cannot understand

The following capabilities are not currently implemented or are only partial:

### Repository and build semantics

- No Git history, commit evolution, authorship, change hotspots, or blame.
- No monorepo/workspace model, package boundaries, or service ownership model.
- No package-lock/pnpm/yarn/poetry/uv/Gradle dependency graph with versions,
  transitive dependencies, or scripts.
- No framework configuration semantics beyond a few dependency names.
- No Dockerfile, CI workflow, deployment manifest, Terraform, Kubernetes,
  serverless, or cloud-resource model.
- No environment-variable definition-to-use relationships.
- No database schema, migration, ORM model, query, or persistence relationship
  model.

### Language and syntax semantics

- No parser-backed JavaScript/TypeScript/Java analysis.
- No TypeScript types, interfaces, enums, decorators, JSX component tree, or
  export/import binding resolution.
- No Python decorators, type annotations, control flow, call expressions,
  exception flow, comprehensions, async boundaries, or dynamic dispatch model.
- No inheritance, interface implementation, overload, alias, re-export, or
  symbol-resolution model.
- No reliable handling of multiline imports, comments/strings containing
  import-like text, dynamic imports, wildcard imports, path aliases, package
  exports, or index/module resolution.
- No call graph, data flow, control-flow graph, event flow, or execution trace.
- No source-to-test relationships or test coverage map.

### Architecture and API semantics

- API detection returns route strings only; it does not identify HTTP methods
  reliably in the output, request schemas, response schemas, middleware,
  authentication, handlers, or caller relationships.
- No frontend route/component/state/API-client relationship model.
- No backend route/service/repository/model call chain.
- No message queues, scheduled jobs, webhooks, background workers, or external
  service interactions.
- No deployment topology derived from infrastructure evidence. Deployment
  diagrams in generated documents are therefore model inferences unless the
  repository evidence explicitly contains those facts.
- No confidence, provenance, source span, or evidence type is attached to
  extracted relationships.

### Product workflow limitations

- Repository analyses are held in the process-local `_analyses` dictionary.
  Although metadata is saved in SQLite, startup does not hydrate `_analyses`,
  so persisted analyses are not sufficient for API retrieval after restart.
- Documentation generation re-fetches and re-analyzes the repository instead
  of consuming a stored analysis record.
- Documentation generation is synchronous inside the request handler.
- The frontend automatically starts documentation generation immediately after
  repository analysis, coupling fast exploration to a slow external AI call.
- The workspace presents lists and Markdown; it does not yet provide an
  interactive architecture graph, symbol navigation, execution-flow explorer,
  source-to-source relationship navigation, or evidence inspection.

## 3. Missing relationships

The current `DependencyEdge` model has only `source`, `target`, `kind`, and a
free-text `evidence` field. That is sufficient for basic import edges but not
for an interconnected code knowledge graph.

The most important missing relationship types are:

| Relationship | Required detail |
|---|---|
| File -> module | Canonical module identity, exports, package boundary |
| Import -> symbol | Imported binding, alias, source span, resolved target |
| Symbol -> symbol | Calls, references, overrides, inheritance, implementation |
| Route -> handler | HTTP method, path, framework, handler symbol |
| Handler -> service | Direct call/reference chain |
| Service -> repository/model | Persistence boundary and operation |
| Frontend route -> component | Route, page, layout, component tree |
| Component -> API client | Request method, URL, caller |
| API client -> backend route | Cross-side endpoint match and confidence |
| Configuration -> usage | Variable/key definition, read site, required/optional status |
| Package -> package | Direct dependency, version range, workspace scope |
| Test -> subject | Test file, test case, covered symbol/route |
| Job -> trigger | Scheduler, queue, webhook, or CLI trigger |
| Source -> external service | SDK/import, URL/config evidence, operation |
| Schema -> producer/consumer | Request, response, event, database, or file schema |
| Deployment resource -> runtime | Hosting, container, database, storage, network edge |
| Evidence -> fact | Exact file path, line/span, extraction method, confidence |

The graph also needs typed nodes beyond `file`, `module`, `class`, and
`function`: package, symbol, route, HTTP operation, component, schema,
environment variable, database table, migration, job, queue, external service,
deployment resource, test, and documentation section.

## 4. Source-grounded outputs vs AI-generated inferences

### Directly source-grounded today

These are produced from repository/API evidence without Gemini:

- GitHub metadata and archive branch.
- Accepted file paths, categories, suffix-based language labels, sizes, and
  directory paths.
- Python AST imports, classes, functions, method names, signatures, and line
  numbers.
- Regex-detected imports, symbols, and route strings.
- Narrow internal import targets when a matching known path is found.
- Counts of source files, files, graph nodes, and graph edges.
- Technology labels derived from recognized filenames, package dependency keys,
  and a few imports.
- Heuristic layers and entry-point filename matches.

These facts are serialized into Pydantic response models and are also passed
into the documentation prompt.

### AI-generated or AI-interpreted today

Gemini generates all six Markdown documents:

- `README.md`
- `PROJECT_OVERVIEW.md`
- `ARCHITECTURE.md`
- `INSTALLATION.md`
- `API_DOCUMENTATION.md`
- `CODE_EXPLANATION.md`

The prompt instructs Gemini to stay within serialized evidence, state missing
information, include paths, and restrict Mermaid to represented relationships.
The response is validated as a six-key JSON object with non-empty string
values. However, the system does not validate each generated claim against a
fact/evidence index after generation. Therefore prose explanations, summaries,
architecture interpretations, setup commands, API descriptions, and Mermaid
diagrams remain AI-generated interpretations even when the prompt is
source-grounded.

The current prompt also truncates large contexts by keeping important files,
the first 100 dependencies, and the first 150 graph nodes before repeatedly
halving selected lists. This keeps requests bounded but can remove relevant
relationships without recording what was omitted.

## 5. What must be implemented for deep intelligence

### A. Introduce a versioned analysis artifact

Create a persisted analysis record with:

- Repository commit/archive identity.
- Analyzer version.
- Analysis status and timestamps.
- File inventory and content hashes.
- Structured evidence records with path, line/span, extractor, confidence,
  and fact type.
- Errors and skipped-file reasons.

All API reads should use this persisted artifact rather than process-local
state. Documentation generation should accept an analysis ID and consume the
same artifact instead of re-fetching the repository.

### B. Replace regex-only language analysis with parser-backed adapters

Use an adapter interface by language:

- Python: retain AST, add decorators, calls, annotations, inheritance,
  exports, route metadata, and source spans.
- TypeScript/JavaScript/JSX: use a real parser and resolver for imports,
  exports, aliases, JSX components, routes, calls, and types.
- Java and additional languages: add parser-backed support incrementally,
  otherwise explicitly label analysis as syntax-limited.

Every adapter should emit a common intermediate representation rather than
writing directly to the current shallow graph.

### C. Build a typed evidence graph

Add normalized node and edge schemas with:

- Stable IDs.
- Typed relationships.
- Source spans.
- Confidence and resolution status.
- Evidence snippets or bounded references.
- Extractor/version metadata.

Resolve relative imports, package exports, aliases, index files, workspace
packages, and re-exports. Keep unresolved relationships explicitly unresolved
instead of treating them as equivalent to external dependencies.

### D. Add architectural and execution-flow extraction

Implement dedicated extractors for:

- Routes and handlers.
- Function/method call graphs.
- Frontend route/component trees.
- API client to backend endpoint matching.
- Services, repositories, models, schemas, and migrations.
- Configuration/environment variables.
- Tests and tested subjects.
- Jobs, queues, webhooks, and external integrations.
- Docker/CI/deployment resources.

Generate bounded flow paths such as:

`Browser route -> component -> API client -> backend route -> service -> model -> database`

Each path must be assembled from graph edges and cite its source evidence.

### E. Make documentation generation fact-driven

Generate document sections from structured fact queries, not one large flattened
prompt. Each section should retain citations to evidence IDs. Add post-generation
validation for:

- Unknown paths.
- Undeclared endpoints.
- Dependencies not present in manifests.
- Commands not found in scripts or documentation evidence.
- Mermaid nodes/edges absent from the graph.

Use separate generation tasks for overview, architecture, API, installation,
code explanations, and deployment. This improves bounded context selection and
allows partial regeneration.

### F. Upgrade the API contract

Add endpoints for:

- Analysis status and persisted analysis retrieval.
- Evidence records by file/symbol/relationship.
- Typed graph queries and filtered subgraphs.
- Symbol details and callers/callees.
- Route/API maps.
- Execution-flow paths.
- Technology/dependency manifests.
- Documentation generation status and section-level regeneration.

Extend schemas with provenance, confidence, spans, node types, edge types,
analysis version, and skipped/unsupported evidence.

### G. Upgrade the frontend workspace

Add:

- Interactive 2D/3D graph with filtering and focus modes.
- File -> symbol -> relationship drill-down.
- Caller/callee and route-flow exploration.
- Evidence drawer showing exact file paths and line spans.
- Architecture layers and deployment views clearly separated by evidence
  confidence.
- Search across files, symbols, routes, packages, and technologies.
- Async analysis progress with distinct ingestion, parsing, graph, and
  documentation stages.
- Documentation citations that navigate back to graph/source evidence.

## 6. Recommended implementation order

1. Persist analysis artifacts and remove process-local-only retrieval.
2. Define the common intermediate representation and evidence graph schemas.
3. Add source spans, confidence, and extractor provenance to existing facts.
4. Improve Python AST extraction and add parser-backed TypeScript/JavaScript.
5. Implement symbol resolution, typed import edges, and call relationships.
6. Add route/API, frontend, configuration, test, and deployment extractors.
7. Add graph-query and evidence APIs.
8. Refactor Gemini generation into fact-query-based document sections with
   citation validation.
9. Build the interactive workspace on the stable graph contract.
10. Add fixture repositories and golden graph/documentation tests for each
    supported language and architecture pattern.

## Audit conclusion

ARCHON already has a reliable ingestion foundation, bounded extraction,
Python AST support, basic multi-language heuristics, typed API responses,
SQLite documentation persistence, and validated Gemini output shape. It does
not yet have deep codebase intelligence: the current graph is primarily a
file/import graph, the context is a shallow summary, and generated documents
are not claim-level validated against source evidence. The central upgrade is
therefore a persisted, provenance-aware, typed evidence graph with parser-backed
symbol and relationship extraction. Prompt changes alone would not meet the
target quality shown by a DeepWiki-style system.

## Phase 3 implementation note

ARCHON now also emits a normalized `knowledge_graph` alongside the legacy
architecture graph. Knowledge nodes have deterministic SHA-256-derived IDs and
support repository, application, package, module, file, component, function,
class, method, interface, API endpoint, database model, external service,
configuration, feature, and workflow types.

Knowledge edges have deterministic IDs and carry the source node, target node,
relationship type, evidence file, line range, analysis method, confidence, and
resolution status. Source-code relationships such as `IMPORTS`, `CALLS`,
`EXTENDS`, `ROUTES_TO`, and `CONTAINS` are kept separate from the
`deployment_graph`, which currently contains only deployment-file evidence and
does not reuse source import or runtime edges.

The normalized graph is available through
`GET /api/repository/{repository_id}/knowledge-graph` and deployment evidence
through `GET /api/repository/{repository_id}/deployment-graph`. Existing graph
and context endpoints remain backward compatible.

## Phase 5 implementation note

Documentation records now preserve the six Gemini-generated Markdown export
artifacts and a hierarchical `DocumentationWiki`. Wiki pages are generated
from repository metadata, source analyses, normalized graph nodes/edges,
execution-flow evidence, and deployment-file evidence. Page sections
explicitly state when authentication, schemas, database constraints, network
communication, or other details were not established by static evidence.

The wiki is available inside the documentation workspace and through
`GET /api/documentation/{document_id}/wiki`. The existing ZIP export continues
to contain the six standard Markdown documents; wiki pages are an additional
interactive knowledge surface rather than a replacement for those artifacts.
