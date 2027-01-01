# Browser migration plan

## Phase 0 boundary

This change records a source checkpoint, existing product behavior and test evidence. The application still uses FastAPI, authentication, persistent storage and a worker. No browser loader, parser or alternate runtime was added. Phase 1 needs a separate go-ahead.

The revised product direction supersedes the backend and authentication targets in the original project brief for the future browser release. Keep the existing implementation usable as a reference until the browser replacement has been demonstrated. Preserve all current user data separately from the code migration.

## Target experience

Open a public GitHub URL, local ZIP or selected folder without an account. Show actual analysis coverage and open the architecture first. Follow a component into modules, source and functions, then follow evidence-backed calls, API and data relationships. Provide setup and contribution guidance and allow explicit offline export. Keep source and results in session memory only. No server-side processing, embedded secrets, persistent browser database, mandatory AI or execution of project files.

## Recovery checkpoint

- Source branch `main`, HEAD `036c5ccd63fccce195ee63e0523226ab40461cdd`. Work continues on `codex/browser-migration` from the same HEAD.
- Local files `backups/phase0-036c5cc/sources.zip` and `backups/phase0-036c5cc/manifest.json`. The archive has 215 tracked and non-ignored untracked files from before Phase 0. SHA-256 is `6840fb89f7f26c6bfaf47189ab18eb438a080b750bd9c7b6058a4c16df569e2e`.
- The manifest records branch, HEAD, original porcelain status and SHA-256 per file. The index was clean. There were 29 tracked edits and 63 untracked files. Switching branches alone will not restore those changes.
- This is an ignored local backup on the same drive. It does not travel with Git and does not protect against drive loss. Treat it as private. No remote copy was made.
- Ignored environment files, local databases, SQL dumps, scratch, previous backups, caches, dependency directories and build output were left in place. Git history and filesystem metadata are outside the ZIP. The archive cannot restore ignored data or remote resources.

### Recover without overwriting newer work

Run from the checkout root. Verify the ZIP first and expand only into a fresh directory. This needs no application credentials or running services.

```powershell
$ErrorActionPreference = 'Stop'
$base = 'backups/phase0-036c5cc'
$zip = Join-Path $base 'sources.zip'
$manifest = Get-Content -Raw (Join-Path $base 'manifest.json') | ConvertFrom-Json
$expected = '6840fb89f7f26c6bfaf47189ab18eb438a080b750bd9c7b6058a4c16df569e2e'
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected) { throw 'Archive checksum differs' }
$dest = Join-Path $env:TEMP ('archon-recovery-' + [guid]::NewGuid())
Expand-Archive -LiteralPath $zip -DestinationPath $dest
foreach ($file in $manifest.files.PSObject.Properties) {
    $path = Join-Path $dest $file.Name
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $file.Value) { throw $file.Name }
}
Write-Output $dest
```

Inspect the recovered files alongside the current tree. To reproduce the Git diff, use a separate clean checkout of the recorded HEAD and overlay the verified files there, including untracked files. Compare with the manifest status. Do not reset or clean the working checkout.

## Migration gates

| Phases | Deliverable | Evidence needed before retiring the previous path |
|---|---|---|
| 0 | Preservation and audit | Verified checkpoint, behavior inventory, independent fixtures and measured gaps |
| 1 | Isolated feasibility prototype | ZIP to Python and TS dependency graph with FastAPI stopped. Check public URL limits, blocked downloads, partial trees, memory, cancellation and responsiveness |
| 2–4 | Session and loaders | One virtual tree for URL, ZIP and folder. Progress from worker events. Release raw buffers and reject stale messages on session change |
| 5–6 | Analysis and evidence | Compare with the independent expectations. Verify source locations, false positives and unresolved links. Do not require legacy mistakes for parity |
| 7 | Remove runtime service dependencies | Fresh static build works with API, auth, database and queue unavailable. No login, hosted key or persisted project. Opening a stale link offers to reopen the input |
| 8–10 | Visual core | Architecture first, stable 3D and 2D layouts, clear edges, hierarchy, inspector and reversible navigation |
| 11–15 | Deeper exploration | Link symbols, workflows, APIs, data and configuration to actual evidence. Mark inferred execution and unknown values |
| 16–18 | Contributor tools | Bounded impact traversal, Markdown, ZIP, sanitized portable sessions and linked contributor guidance |
| 19 | Optional local AI | Explicit opt-in, device checks and local-only inference. Core must work without it |
| 20–22 | Release | Remove simulation from the launcher. Validate static deployment, network behavior, resource limits, exports, accessibility and contributor task completion |

## Phase 1 decision record to collect later

1. Run the same small repositories through ZIP and available public retrieval paths. Record commit identity, eligible, fetched, parsed and skipped file counts. Do not label a partial graph complete.
2. Measure cold parser load, elapsed analysis time, responsiveness, memory where measurable and cancellation for 10, 100, 500, 1,000 and 5,000 source files. Stop at tested limits. Record browser, hardware and input bytes.
3. Inspect network traffic with the API stopped. For local inputs, no project data should leave the tab. GitHub retrieval should contact only approved hosts. Do not embed credentials or add a proxy to make the experiment pass.
4. Verify at least one real resolved cross-file link each for Python and TypeScript with file and line evidence. Compare with [fixture targets](ANALYSIS_CAPABILITY_MATRIX.md).
5. Report feasibility and unresolved issues before changing the live workspace. Decommissioning cloud data is a separate decision outside code migration.
