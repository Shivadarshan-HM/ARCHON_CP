# Phase 42 · Browser analysis reliability

## Verification on public repositories

The browser fetched both repositories from their public GitHub URLs without a key or authenticated requests. The individual-file path completed both runs. Counts describe the revisions served during testing. Branches can move.

| Repository | Listed | Outside scope | Eligible | Retrieved | Analyzed | Text scans included | Resolved import links |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| expressjs/express | 223 | 24 | 199 | 199 | 199 | 21 | 137 |
| microsoft/PyRIT | 5228 | 320 | 4908 | 4908 | 4904 | 1248 | 14109 |

PyRIT had two syntax or complexity exclusions and two invalid UTF-8 exclusions. Text scans provide less structural evidence. The dashboard can therefore report partial analysis even with 100% retrieval. ARCHON never executed the downloaded code.

## What changed

- The build supplies the C locale character check that the Bash WebAssembly scanner imported. Scanner aborts and assertions become catchable errors. Runtime failures degrade to a text scan where possible, with a coverage warning. Invalid syntax and unsupported encodings can still be skipped.
- The loader bounds decoded response bytes. A gzip response can be larger than its decoded content. Raw bodies are checked against the Git tree blob identifier. The REST fallback checks length and requests the exact blob by ID.
- The loader adapts parallelism, retries transient raw failures, probes periodically during extended connectivity failures and isolates individual REST failures. Explicit denials stop the relevant requests. Where GitHub exposes a retry time the UI delays manual retry.
- On the architecture dashboard choose the missing-file count to inspect retrieval reasons. Retry missing files reuses successful files and the original commit tree in tab memory, then rebuilds analysis. Cancellation or failure during recovery restores the previous session. A retrieval retry cannot fix excluded encodings or syntax.
- No new runtime dependencies, backend, deployment, account, storage service or API key. Existing portable exports omit recovery state and file bodies.

## Optional extension 1.2.0

Use the local static preview on http://127.0.0.1:5173/ and load frontend/browser/extension in Chrome. Reload an existing unpacked installation and open a fresh analyzer tab. The toolbar action checks the public GitHub repository and opens ARCHON with the repository name. Start analysis to retrieve a commit-pinned snapshot.

The extension uses a short-lived extension frame for the download so that the background worker can go idle. The bridge runs only on the local preview. The frame checks the parent origin, repository name and commit ID. It only requests https://codeload.github.com with credentials omitted, redirects blocked and caching disabled. Binary chunks transfer over message ports. The app checks the final byte count before passing the ZIP to the existing archive reader. Cancellation removes the frame. The individual-file path remains available when the helper is absent or fails.

Verify the retrieval method using Runs in your browser. A successful extension download is labeled ARCHON extension ZIP. A tree fallback can also yield full retrieval, so file counts alone do not prove the extension worked.

### Chrome verification

Chrome reported extension ZIP for microsoft/PyRIT at 3a7351659f9d0e70a6d23fb0ace98f665673f7dc. All 4,908 eligible files were retrieved. ARCHON inspected 4,904 and reported two syntax or complexity skips and two invalid UTF-8 skips. The dashboard showed 16,164 resolved import links. These counts describe that run separately from the earlier individual-file tests.

A new isolated Chrome profile took approximately 40 seconds to initialize the extension frame, exceeding the earlier 15-second wait. The local analyzer now allows 90 seconds after the bridge acknowledges the request. Absent helpers still time out after 1.8 seconds. Once ready, a 45-second inactivity timer resets with each chunk. Cancel closes the transfer at any stage.

After rebuilding, the isolated Chrome test retrieved expressjs/express through the extension with two successful metadata requests and one successful codeload response. All 199 eligible files were inspected with no skips or individual-file fallback. The focused Phase 41 and 42 unit tests cover discovery, startup, cancellation, incomplete transfers and idle timeouts.

## Tests

Run from frontend/browser after node build.mjs.

- node --test --test-concurrency=2 *.unit.mjs loaders.check.mjs — 151 checks passed with shell glob expansion.
- node phase42.check.mjs — all 32 WebAssembly grammars, unavailable grammar, forced parser exception, pinned missing-only retry.
- node phase42.bridge.mjs — requires a local preview on port 5173 and ARCHON_TEST_CHROMIUM pointing at Chrome for Testing. A temporary unpacked copy uses a fixture for the archive network request.
- node hybrid.check.mjs, node privacy.check.mjs and node release.check.mjs — throttling, response mismatch, cancellation, storage isolation, quota, large fixtures, keyboard and mobile checks.
- node phase42.live.mjs — opt-in public network test. Set REPO to expressjs/express or microsoft/PyRIT for a single run. GitHub availability and anonymous quotas affect reproducibility. Set ARCHON_TEST_CHROMIUM to run in extension mode with the preview on port 5173.
