# Phase 2 browser application foundation

**Status** — Implemented and tested as a separate browser entry. Phase 3 has not started.

## Scope and preservation

The revised browser migration plan governs this entry. It runs without an ARCHON backend, sign-in, database, API key or saved analysis history. The existing authenticated application remains the default and its data was left in place. This keeps the existing app and Phase 1 available for comparison. See the [quickstart](../frontend/browser/README.md).

Before the additions, the local branch was codex/browser-migration at 036c5ccd63fccce195ee63e0523226ab40461cdd with 119 existing Git status entries. The ignored local backup `backups/phase2-before/workspace.zip` contains 242 tracked and non-ignored source/workspace files. Its SHA-256 is `39290b9c6bab35528d5b309f6f5690f0379f7441a303b2a52cb186b25f56bf8f`. Treat this archive as private. It excludes ignored databases, secrets, dependencies and build outputs and offers no protection against drive loss. Extract only into a separate empty directory for comparison. No commit, staging, deployment or data migration is required.

## What changed

| New files | Responsibility |
| --- | --- |
| frontend/src/browser/engine/types.ts, AnalysisSession.ts | Define the browser engine, repository snapshot, capabilities, source selection, coverage and session operations. Adapt the Phase 1 report using existing frontend graph, import, symbol and excerpt types. Reject inconsistent counts, missing edge endpoints, duplicates and invalid evidence lines. |
| frontend/src/browser/engine/browserAnalysis.ts, excerpt.ts | Run analysis and ZIP source reads in separate short-lived workers. Terminate on completion, cancellation, failure or 90-second timeout. |
| frontend/src/browser/state/analysisReducer.ts, AnalysisController.ts, AnalysisProvider.tsx | Own one tab-local session, progress, selection and error recovery. Ignore obsolete completions. Dispose on replacement, clear, pagehide and unmount. |
| frontend/src/browser/main.tsx, Workspace.tsx | Reuse the existing repository form. Add local ZIP selection, progress, cancellation, replacement, file filtering and paging, symbols, import navigation and bounded line excerpts. |
| frontend/browser/index.html, style.css, tsconfig.json, build.mjs, serve.mjs | Separate strict TypeScript build, static entry, WASM assets and loopback-only static preview with a restrictive content security policy. |
| frontend/browser/session.check.mjs, check.mjs, README.md | Lifecycle tests, headless integration checks and run instructions. |

No packages or lockfile changes were added. The entry reuses frontend React, React DOM, Lucide and Phase 1 TypeScript, esbuild, Tree-sitter WASM grammars, fflate and Playwright Core. Both dependency trees are needed to build. Generated files live in frontend/browser/dist.

## Session behavior

1. A new analysis revokes any previous session immediately. An invalid replacement also discards the previous result. Cancel interrupts work. Retry starts cleanly.
2. The worker produces parsed source files, definitions, resolved internal imports and coverage. The snapshot exposes file nodes, grouped paths and evidence lines. Unknown imports stay separate. Counts distinguish listed, outside scope, eligible, read, parsed and skipped files. Skips are reported in aggregate where available.
3. A local session retains the selected ZIP File reference and caches one decoded source file at a time. A cache miss rereads the bounded archive in a worker. The UI displays up to 19 source lines at once, 60 files per page and 80 adjacent links per selection. Clearing drops application references. Browser garbage collection determines when memory is reclaimed.
4. Public GitHub mode contacts GitHub directly. Phase 1 discards remote source text, so this mode shows symbols and relationships with a ZIP prompt for excerpts. No silent refetch occurs. The local ZIP route needs only the static assets.

## Verification

| Check | Result |
| --- | --- |
| Strict build and bundle dependency check | Passed. The build rejects known legacy API, auth and route imports. |
| Node lifecycle suite | 10/10 passed, including invalid evidence, stale progress and completions, cancelled reads, retries, timeouts and worker cleanup. |
| Existing frontend tests | 17/17 passed across API retries, authentication integration, dashboard integration, graph layout and password reset. |
| Headless Chrome 159 and Edge 159 | Both passed the ZIP flow, malformed ZIP recovery, file filtering, import-to-source navigation, replacement, clear, reload, simulated GitHub denial and cancellation during a held request. |
| Phase 0 fixture archives | All 11 opened in each browser. Parsed counts were Python 2, FastAPI 1, React 2, TypeScript 2, Express 1, monorepo 2, database 1, ML 2, no-manifest 1, cycle 2 and configuration 1. Checks compare displayed file counts to parsed totals and look for the exclusion marker. These checks do not establish framework detection. |
| Navigation and layout | Example ZIP produced 7 parsed files and 4 import links. A generated 65-file archive exercised list and excerpt paging and displayed embedded HTML as inert text. No horizontal page overflow at 1280 or 375 CSS pixels in the checked views. |
| Privacy observations | Local runs requested only local resources. No app cookies, localStorage, sessionStorage, IndexedDB databases or Cache Storage entries were observed at checkpoints in clean browser contexts. No uncaught page errors. |
| Live Chrome run | pypa/sampleproject at 621e4974ca25ce531773def586ba3ed8e736b3fc listed 12 files. All 5 eligible files parsed, 1 internal link resolved and 3 imports remained external or unresolved. The ZIP route was unavailable. The tree fallback succeeded and switching back to local ZIP passed. |

## Remaining scope

The Phase 1 loader limits still apply, including a 24 MiB compressed ZIP, 64 MiB expanded archive budget, 256 KiB per source file and up to 20 eligible files in GitHub fallback mode. Anonymous GitHub availability and quotas vary. Python and the JS/TS family are supported. Source evidence is static and incomplete for dynamic relationships. The graph currently feeds a clickable relationship list. Architecture-first 3D exploration, full module inference, endpoint and setup views, documentation and export are later work.

No folder loader or unified virtual input tree was added. Those are next in the migration sequence. The original backend, database, legacy production build, Firefox, Safari, physical mobile devices and production hosting were outside these tests. This phase does not establish full feature parity or permanent offline availability.
