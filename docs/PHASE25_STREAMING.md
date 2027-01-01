# ARCHON Phase 25 - Streaming local ZIP analysis

The static browser application reads a ZIP selected by the user in a dedicated worker. No upload, account, API key, database or persistent repository cache is involved. A File reference stays available for local previews until the session is cleared or the page closes. The browser controls garbage collection. Explicit exports still create user-requested downloads.

## Local ZIP limits

| Guard | Before | Now |
| --- | ---: | ---: |
| Archive size | 24 MiB | 200 MiB |
| Sum of declared expanded sizes, including ignored members | 64 MiB | 500 MiB |
| Individual parsed source | 256 KiB | 2 MiB |
| Directory entries including folders | 10,000 | 100,000 |
| Eligible source files | 5,000 | 30,000 |
| Analysis deadline | 90 seconds | 5 minutes |

Excess archive, expansion, entry or eligible counts stop the operation. An oversized source is skipped with a visible reason. The parser still enforces its symbol, import and complexity limits. Manifests retain their smaller independent evidence budget. Portable sessions remain limited to 8 MiB. GitHub direct download and tree retrieval, folders and the historical Phase 1 prototype keep their previous input limits.

## Implementation

1. Read up to 65,557 bytes from the end to locate the central directory. Read metadata using a 64 KiB window. Validate paths, duplicate names, methods, counts, encryption flags, expansion, local headers and non-overlapping data ranges. Skip directory and symlink entries. Ordinary single-disk ZIP32 and ZIP64 counts with conventional member offsets are supported. Multi-disk, encrypted and arbitrary ZIP64 archives are outside scope.
2. Open eligible entries sequentially. Stored content uses a Blob stream. Deflated input enters native DecompressionStream in 4 KiB chunks. Each selected file gets one bounded output buffer, with actual size and CRC checked before parsing. The directory is indexed in memory. Ignored payloads are never inflated or CRC checked. Preview reindexes the archive and opens only the requested source.
3. Pass ZIP budgets into the shared analyzer. Validate larger indexes and portable report counts, report indexing progress and keep cancellation by worker termination. Limits are independent ceilings. Dense code, device memory and elapsed time still determine whether an analysis completes.

## Preservation and file inventory

Before editing, archived the 371 tracked and nonignored untracked files to `backups/phase25-before/workspace.zip`. SHA-256 `f3094ed686b5f872cd7c71cf188e7d977254ed676e9063d3cf5663db036a8d7f`. This is a development source backup, separate from application data. No new dependency, database, deployment, Git staging or commit.

- Shared reader, analyzer and prototype caller - `phase1/input.ts`, `phase1/analysis.ts`, `phase1/worker.ts`.
- Browser application under `frontend/src/browser/` - `engine/loadRepository.ts`, `engine/excerpt.ts`, `engine/browserAnalysis.ts`, `engine/repositoryIndex.ts`, `exports/portable.ts`, `main.tsx`.
- Tests and instructions under `frontend/browser/` - `README.md`, `loaders.check.mjs`, `inputs.check.mjs`, `release.check.mjs`, new `streaming.check.mjs`.
- New report in `docs/PHASE25_STREAMING.md`.

## Verification

Run `npm.cmd run build`, `npm.cmd run test:browser`, `npm.cmd --prefix phase1 test` and `npm.cmd run test:runtime` from the root. From `frontend/browser`, run `node streaming.check.mjs` with BROWSER_CHANNEL set to chrome or msedge. The stress tests use synthetic data. They are separate from the fast test command.

- Strict production build passed. All 98 browser application tests and 17 legacy frontend tests passed. Shared prototype tests passed through 5,000 files.
- Loader checks verified bounded reads, 100,000 indexed entries, rejection at 100,001, 200 MiB plus one byte, 500 MiB plus one byte, forged expansion, malformed locator, corrupt CRC, mismatched local paths, encryption and overlapping payloads.
- Chrome and Edge release, inputs and hybrid checks passed. Covered 5,001 parsed files, rejection at 30,001, cancellation and replacement, folder parity, private paths, partial GitHub coverage and offline fallback. Edge export checks passed.
- Chrome and Edge opened a 200 MiB archive with a stored padding asset and a 2 MiB deflated TypeScript source, displayed the preview and cleared the session. No external requests, cookies, cache storage, IndexedDB, local storage or session storage were observed in the clean test contexts.
- Chrome parsed 30,000 tiny JavaScript files in 110.3 seconds and Edge in 46.7 seconds. Edge also parsed all 250 deflated TypeScript files at 2 MiB each, 500 MiB total, in 102.5 seconds. These were separate synthetic cases under varying system load. The padded files exercise byte volume and have very little syntax. These timings do not predict performance for complex repositories.
- The Chrome isolation suite passed. Clean builds produced ten identical static assets with and without synthetic service keys. The initial sandboxed run could not create its temporary build. The approved rerun completed successfully.
- Backup comparison found 13 modified originals and two added files. No original was removed. Phase 26 remains pending.
