# ARCHON Phase 24 | GitHub analysis beyond 40 files

The fixed 40-file GitHub ceiling has been removed from the browser application. This is still a bounded analysis tool. No backend, credentials, analytics, persistent repository store, new packages or hosting operation were added. Phase 25 has not started.

## What now happens after Analyze Repository

1. The browser resolves a public repository to its default branch and commit. It tries the commit ZIP first. An invalid or unsafe ZIP is still rejected.
2. If the ZIP request fails, the browser asks GitHub for the recursive tree. Paths, duplicates, file conflicts and entry limits are checked before any individual source request. The analyzer excludes sensitive names, ignored folders, unsupported languages and links. It skips oversized files.
3. The worker reads eligible files from raw.githubusercontent.com using the selected commit and individually encoded path segments. It compares raw lengths and the Git blob identifiers against the pinned tree. Only verified raw bytes enter parsing. No downloaded script is executed.
4. After the first successful raw read, the worker can read four files at once. Each batch is consumed in tree order. An individual failure or content mismatch can use the corresponding REST blob. Three consecutive batches with no successful raw response and a failed read disable raw requests for the remainder of that scan. Explicit raw 403 or 429 stops new source requests. Already-started requests may finish.
5. The notice above the map reports successful raw and REST reads. Read, parsed, skipped and unresolved counts have different meanings. Use the file index to inspect omissions. Truncated trees remain marked partial. A full local ZIP or folder is preferable for excerpts or if GitHub will not return the tree.

## Results and limits

### Live GitHub

An initial Express metadata request returned HTTP 403. A later Chrome run with the actual browser worker successfully opened expressjs/express at commit 43fca52d28a422c8be48fd489cbd4f2d6152bab6. The direct ZIP was unreadable. Of 216 listed files, 142 were eligible, 66 were read and parsed, and 76 were skipped. ARCHON found 72 internal import links. It accepted 16 raw files and read 50 REST blobs. The result was partial.

That live run crossed 40 files and also showed that an isolated failed raw read could turn off raw retrieval too early. The final implementation tolerates isolated failures. The corrected recovery behavior was verified with controlled browser responses. No claim is made that all 142 eligible files were subsequently retrieved live.

### Controlled browser checks

The new suite uses intercepted responses, the real compiled worker and parsers, generated JavaScript sources and the full UI. Both Chrome and Edge were checked.

| Case | Expected and verified result |
| --- | --- |
| 85 linked source files | 85 parsed, 84 internal imports, no REST blob requests, at most four raw downloads in flight |
| Five remaining API requests at tree time | All 85 eligible in-budget sources read using raw access alone. One oversized source skipped. Sensitive and ignored paths, a symlink and an unsupported file were not fetched |
| Missing file, interrupted download or same-length content mismatch | Each separate scenario recovered with one REST blob and parsed all 85 files |
| Raw throttling | Scheduling stopped after the current batch. Coverage remained partial |
| Truncated tree and unsafe path | Truncation labeled partial. Unsafe path rejected before source retrieval |
| Raw host unavailable | REST-only run read 50 of 55 files with 55 reported requests left. Low quota cases read two and zero REST blobs. Unknown quota retained its 20-blob safeguard |
| Cancel and reload | In-flight work cancelled, input reset and no saved session in browser storage |

The first file and subsequent batches are subject to the existing resource limits. Scheduling stops at 65 seconds from the start of loading to leave time for processing within the 90-second worker timeout. Per-request timeout is 12 seconds. The worker reserves the expected file size before each attempt, including retries. The 64 MiB budget can therefore be reached earlier with retries. ZIP input stays at 24 MiB, source files at 256 KiB each, tree entries at 10,000 and eligible files at 5,000.

The known REST quota budget leaves five reported requests unused when possible. Unknown quota allows up to 20 REST blob attempts. These safeguards do not cap successful raw reads. API access is required for metadata and the file tree. Concurrent use of the same IP, request throttling, slow connections, unavailable browser cryptography or incomplete metadata can reduce coverage.

## Privacy

GitHub retrieval begins on explicit submission. GitHub sees the IP address, repository, commit and requested source paths. Requests omit credentials and referrers, reject redirects and request no-store caching. The connection policy adds only the raw GitHub origin. Local ZIP and folder analysis stay on device. User-initiated downloads and clipboard copies remain available. ARCHON does not save repository history or create a persistent cache. The app cannot control third-party service logs, the user's explicit exports or operating system memory handling.

The tests checked for cookies, localStorage, sessionStorage, IndexedDB, Cache Storage, history state, unexpected network destinations, authorization headers and referrers. There were no application storage entries in the tested sessions.

## Verification

- Strict production build, changed-code formatting and isolated runtime checks passed. An isolated clean build and synthetic service configuration produced the same ten assets.
- 94 browser unit tests and 17 legacy Node tests passed. The loader tests include the scheduling deadline, explicit denial, quota accounting, encoded paths, no-store, omitted credentials and no referrer.
- Hybrid, release, retrieval, input, general browser and launcher suites passed in both Chrome and Edge. The hybrid and release suites were rerun after the recovery adjustment. The contributor and export suites also passed in Chrome.
- The Phase 1 shared parser checks passed baseline fixtures, corrupt archives, limits, cancellation, controlled network failures and synthetic sizes through 5,000 files.
- The older running preview on port 4180 retained its original in-memory connection policy. It was left intact to preserve existing work. A fresh preview at http://127.0.0.1:4181/ returned HTTP 200 with the new policy and worker. Restart any other old preview processes before testing raw access.

To reproduce the focused checks from the repository root with existing dependencies, use PowerShell.

```powershell
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:runtime
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  npm.cmd --prefix frontend run test:hybrid
  npm.cmd --prefix frontend run test:retrieval
  npm.cmd --prefix frontend run test:release
}
```

The commands above use controlled GitHub responses. A real repository submission is separate and consumes anonymous GitHub quota.

## Preservation and file inventory

The pre-edit snapshot at backups/phase24-before/workspace.zip contains 368 tracked and non-ignored untracked files. SHA-256 `19d49b31b1bf58d71121e728d0fc43960f8d79f786b912672b9b31829796c7c6`. Ignored artifacts, dependencies, build output and Git history are outside this ZIP. Fourteen existing files changed, three files were added including this report and no originals were deleted. No staging or commits.

| Location | Changes |
| --- | --- |
| phase1/input.ts, phase1/analysis.ts | Pinned raw file reader, REST quota budget, source iteration and shared parsing |
| frontend/src/browser/engine/githubSources.ts, loadRepository.ts | New bounded retrieval scheduler and integration after tree validation |
| frontend/src/browser/RepositoryForm.tsx | Updated GitHub privacy and retrieval description |
| frontend/browser/static.mjs, frontend/vercel.json | Matching browser connection policies for raw.githubusercontent.com. No deployment |
| frontend/browser/hybrid.check.mjs, frontend/package.json | New test suite and command |
| frontend/browser/check.mjs, inputs.check.mjs, loaders.check.mjs, release.check.mjs, retrieval.check.mjs, retrieval.live.mjs | Network, quota, safety and regression checks |
| frontend/browser/README.md, docs/PHASE24_HYBRID.md | User guidance and phase report |

Phase 25 remains separate. It should address streaming ZIP reads and evaluate higher size limits with measured memory use before increasing them.
