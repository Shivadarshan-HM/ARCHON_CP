# Phase 23 | GitHub retrieval feasibility and privacy

## Decision

The browser can read commit-pinned raw files on the tested public repository. A controlled, optional raw retrieval path is worth evaluating in Phase 24. This phase leaves the real loader on its existing commit archive and GitHub REST tree/blob paths. The raw host is allowed only on the isolated live test page. No deployment, credentials, persistent data store, analytics, server-side fetcher or external AI service was introduced.

## Live investigation

Both Chrome 159.0.8154.113 and Edge 159.0.4402.72 ran the same experiment on a temporary loopback origin. They requested only the fixed public example sindresorhus/is-plain-obj at commit 666df7c10035f7e26f27ec214fe5ae3173435f34. The local test server delivered a blank document with an isolated connection policy. The browser performed the requests, size checks and comparisons in memory. The test did not load the remote source as executable code, copy credentials, log response bodies or write a repository to disk.

| Browser request | Chrome | Edge |
| --- | --- | --- |
| Direct codeload ZIP | Unreadable, AllowOriginMismatch | Unreadable, AllowOriginMismatch |
| REST zipball with manual redirect handling | Redirect | Redirect |
| Recursive commit tree | HTTP 200 | HTTP 200 |
| Raw index.js and test.js | Both HTTP 200 | Both HTTP 200 |
| REST blobs from the same tree | Both HTTP 200 | Both HTTP 200 |
| Raw bytes compared with blob bytes and tree sizes | Both matched | Both matched |

Browser network diagnostics identified a cross-origin permission mismatch on the tested archive URL. The server's allowed origin did not match the local page. The REST archive request returned a redirect, not a readable archive body. No cross-origin protections were disabled. A normal application fetch cannot reliably distinguish a CORS rejection from a network failure. Results apply to these origins, browsers and files. They do not establish unlimited or universal raw access.

A later smoke check in the actual application received HTTP 403 at the first metadata request. The app showed the access or quota warning and offered a local ZIP. No successful live end-to-end repository analysis is claimed for this phase. The 403 did not establish its cause. Controlled browser tests verified the application's ZIP and fallback results independently.

## What changed in ARCHON

- The results header distinguishes a public commit ZIP from the tree fallback. The launcher explains that a GitHub submission discloses the request and IP to GitHub, and offers local-only input.
- Fallback warnings identify a visible HTTP status, timeout, missing response body, size ceiling or unreadable network response. They keep the existing coverage and truncated-tree notices. They do not echo transport exception messages, URLs or response bodies.
- The loader cancels unreadable error responses and rejects excessive declared lengths before consuming the body. The stream byte limit still applies independently of the declared size. Invalid ZIP contents stop analysis without triggering additional file requests.
- The URL form clears its temporary draft and validation message on pagehide. This supplements existing cancellation, session disposal and worker termination. Retry still works while the user stays on the page.

## Privacy boundary

Analysis runs in browser memory. Local ZIP and folder inputs need no external repository service. Explicit GitHub analysis necessarily sends requests to GitHub. The app does not persist a user account, analysis history, source files, diagnostic report or repository URL. Manual exports and copies remain under user control. Browser or operating system retention and third-party network logs are outside the app's control. This is not a guarantee of physical memory erasure.

The live test uses a fixed public fixture with no user input, no-store requests and omitted credentials. It compares only two small files and checks for empty cookies, Web Storage, IndexedDB and Cache Storage. The production policy remains unchanged. Its browser suite checked explicit submission, request destinations, GET-only traffic, omitted referrer and credentials, local isolation, no unexpected network traffic, clear/reload and a simulated pagehide. Browser-managed back/forward cache eviction was not measured.

## Verification

| Check | Outcome |
| --- | --- |
| Strict browser build and changed-file formatting | Passed |
| Browser unit tests | 92 passed |
| Legacy Node tests | 17 passed |
| New production-worker suite | Chrome and Edge passed controlled ZIP success, HTTP 503, CORS mismatch, connection failure, malformed archive, recovery and storage checks |
| Existing browser suites | Launcher, inputs, release, general browser checks, contributor journey and exports passed in both browsers, 12 runs |
| Isolated runtime | Chrome passed. Ten static files were identical with clean and synthetic service environment settings |
| Shared Phase 1 suite | Passed 11 baseline fixtures, unsafe and malformed inputs, five sizes through 5,000 files, cancellation, quota and interrupted retrieval |
| Live probe | Raw-file comparisons passed in both browsers. Archive and later metadata constraints are recorded above |

The added loader test covers declared and streamed oversize responses, HTTP error, timeout, missing body, opaque transport error, truncated tree, unsafe paths, invalid ZIP, request settings and omission of synthetic private error data.

## Repeat from the workspace root

With installed dependencies and Chrome or Edge available, run the local checks first.

```powershell
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:runtime
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  npm.cmd --prefix frontend run test:retrieval
}
```

Only the following optional experiment needs public GitHub access. It makes anonymous requests and can fail when quota is exhausted. Inspect each printed outcome. The success assertions cover raw content parity and browser storage. ZIP availability is reported separately.

```powershell
npm.cmd --prefix frontend run test:retrieval:live
```

## Files and preservation

- phase1/input.ts handles bounded network responses and archive diagnostics.
- frontend/src/browser/RepositoryForm.tsx and Workspace.tsx present privacy and retrieval information.
- frontend/browser/loaders.check.mjs extends the loader unit suite.
- frontend/browser/retrieval.check.mjs and retrieval.live.mjs are new, separate test programs.
- frontend/package.json adds two test commands. No package or lockfile changes beyond those scripts.
- frontend/browser/README.md and docs/PHASE23_RETRIEVAL.md document these checks.

Before editing, 365 tracked and non-ignored untracked files were backed up and compared with the workspace. The archive is backups/phase23-before/workspace.zip. SHA-256 e75783e643405574824e1e2c167b209c0877076cc3528f60463b99b2e36d70e0. Ignored artifacts, dependencies and Git history are outside that snapshot. Six originals changed, three files were added and no original files were deleted. Nothing was staged or committed.

## Phase 24 handoff

Keep the 40-file ceiling and existing ZIP limits until a separate implementation is tested. Require commit pinning, safe per-segment path encoding, filtered paths before requests, credential omission, no redirects, response and total byte limits, bounded concurrency, cancellation, throttling and accurate incomplete-coverage messages. Test more repositories and browsers, including unusual paths, missing files, truncated trees and API quota exhaustion. Raw downloads still need a way to discover paths and the revision. Local ZIP and folder input remain the reliable options when metadata cannot be read.
