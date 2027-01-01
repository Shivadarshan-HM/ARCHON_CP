# Phase 0 regression baseline

## Scope and reproducibility

The baseline uses the uncommitted working tree preserved in [the checkpoint](BROWSER_MIGRATION_PLAN.md), including local application additions absent from HEAD. Windows, Git 2.51.0.windows.1, Node v20.20.2 and Python 3.11.9. Existing dependency installations were reused. No install, schema migration, server launch, remote API call or deployment was required.

The following commands run from the project root with the existing backend virtual environment. Both launchers isolate legacy module discovery from the checkout's dotenv files. The second command reports the existing failures and returns a nonzero status.

```powershell
& .\backend\.venv\Scripts\python.exe -I -B tests/phase0/check_legacy.py
& .\backend\.venv\Scripts\python.exe -I -B tests/phase0/run_offline.py
```

### Preservation verification

The backup was created before writing tests or reports. The ZIP hash and 215 per-file digests matched the working tree after branch creation. The documented PowerShell recovery procedure was exercised in a fresh temporary directory and all 215 recovered hashes matched. No files were staged, committed or pushed. The branch is a workspace for changes, not an independent copy of working-tree edits. Protect the private local checkpoint.

### Static analysis comparison

All 11 exact legacy projections reproduced on a separate run. 49 of 55 hand-authored positive facts matched, with no forbidden facts across 16 negative checks. See [capability matrix](ANALYSIS_CAPABILITY_MATRIX.md). This tests the reference engine only. The other files in the benchmark are [input and independent goals](../tests/phase0/cases.json) and [frozen observations](../tests/phase0/legacy.json). To inspect current observations without changing expectations, append `--show` to the first command.

### Legacy backend suite

**125 passed, 8 failed, 2 skipped** across 135 collected cases. Two warnings concerned the legacy Starlette HTTPX test client and a deliberately short test signing key in the rejected-algorithm test.

[run_offline.py](../tests/phase0/run_offline.py) copies Python sources and selected build inputs into a new temporary tree. It starts the existing Python interpreter with an allowlisted environment, no project dotenv, disabled external pytest plugin autoload and a disposable SQLite default. A Python audit hook denies DNS and outgoing IP socket connections except the Windows standard-library loopback socket pair used by asyncio. This is a test guard for these trusted project tests, not a general sandbox for untrusted code. Fixture code is never imported.

The first isolation attempt blocked asyncio's internal socket pair. Those harness errors are superseded by the corrected launcher above. The two whole modules excluded from collection were `test_migration_integrity.py`, which names the real D-drive database, and `test_postgres_adapter.py`, which targets PostgreSQL. The live PostgreSQL concurrency test and a Redis availability test skipped. No production credentials, Redis availability, PostgreSQL behavior or live auth were validated.

| Failing test (without test_ prefix) | Observed behavior on disposable SQLite |
|---|---|
| cross_tenant_workspace_and_repository_isolation | A second user saw the first user's repository. Reproduced on an independent new database |
| cross_tenant_documentation_isolation | Another user's document returned HTTP 200 instead of 404. Reproduced on an independent new database |
| legacy_data_unassigned_isolation | Unassigned repository retrieval returned 200 instead of 404 |
| source_analysis_cache_partitioning | Same cache key returned the first user's analysis for a second user |
| first_time_signup_and_workspace_creation | Count was 1 instead of 0. Passed by itself on a new database |
| legacy_data_hidden_from_new_user_workspace | Count was 1 instead of 0. Passed by itself on a new database |
| existing_users_retain_repositories_and_workspaces | Count was 2 instead of 1. Passed by itself on a new database |
| claim_legacy_data_safeguards_and_execution | Dry run requires PostgreSQL. SQLite returned exit code 1. Live claim was not reached |

The first four cases are in `backend/tests/test_multi_tenant_security.py` and the others in `backend/tests/test_personal_workspace_phase3.py`. Five individual reruns used distinct temporary database URLs and one pytest selection per process. A single-test pass does not establish ownership isolation when other users' rows are present.

**Legacy release risk.** Do not use this SQLite configuration as a shared multi-user service. The existing SQLite adapter accepts user IDs but the reads at `backend/app/services/db/sqlite_adapter.py` lines 307, 600, 691 and 715 omit ownership conditions. No live data exposure was tested or established. The result does not characterize the PostgreSQL adapter. No application fix was made in this preservation phase. The browser replacement needs explicit tests that opening a new project discards the previous session, source excerpts, worker messages, graph selections and export state.

### Frontend

**17 of 17 Node tests passed. The configured production build exited 0.** Both ran on the recovered snapshot with a copy of installed dependencies, synthetic Supabase client settings and no real environment files. Tests cover retry logic, client initialization, authentication helpers, dashboard contracts, 3D layout and reset handling. Several assertions inspect source text or mocks. They do not establish end-to-end operation. Run `node --test` and `npm run build` in the frontend directory of a disposable checkout with these settings and matching dependencies.

The temporary wrapper printed the successful build exit code and then hit a Windows cp1252 encoding error printing a Unicode line character from the captured build log. The complete warning output is unavailable. The backend results above came from the independent launcher. Build artifacts stayed in the temporary copy.

**Separate TypeScript check failed with 161 diagnostics.** The current `frontend/tsconfig.app.json` sets `noCheck` to true. From `frontend`, run `.\node_modules\.bin\tsc.cmd --project tsconfig.app.json --noCheck false --noEmit --incremental false --pretty false`. This diagnostic uses installed tools without changing the configuration. Findings include unused imports, implicit any and canvas references typed as never.

| Existing TSX file | Diagnostics |
|---|---:|
| LandingPage | 72 |
| SystemUniverse | 21 |
| Workspace | 15 |
| ExecutionFlow | 12 |
| KnowledgeWiki | 12 |
| OverviewView | 8 |
| SourceIntelligence | 8 |
| ApiExplorer | 7 |
| DatabaseExplorer | 5 |
| ModularExplorer | 1 |

Track errors by file when introducing new browser modules. The count is a baseline of compiler messages, not a count of distinct user-facing defects.

### Further verification outside Phase 0

- Authenticated download through the wiki, live GitHub and Gemini calls and real auth callbacks were not exercised. The current ZIP link bypasses the bearer interceptor. Treat this as a review finding until verified.
- The legacy analysis fixtures do not exercise browser memory, performance, network privacy, public URL coverage or static hosting. Those are later acceptance gates.
- No prototype, migration of runtime data, disabling of accounts or deletion of cloud resources was performed.
