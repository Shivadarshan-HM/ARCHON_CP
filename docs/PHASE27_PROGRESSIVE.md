# ARCHON Phase 27 - Progressive architecture visualization

## Contributor experience

The local worker indexes a ZIP, folder or public GitHub input and filters unsupported and sensitive paths. Before opening eligible source files it publishes the initial structure. Select a folder or file with the mouse, Enter or Space. The inspector shows parsed, skipped and pending counts, internal imports and up to three parsed paths. The Structure view uses dashed lines to indicate containment.

When an import between two displayed groups is confirmed, Linked groups shows incoming, outgoing and mutual relationships. Arrows point to dependencies. Select a linked group to change focus. The preview automatically gives way to the existing workspace when validation finishes. Its temporary selection is discarded. Final 2D and 3D navigation, evidence and exports use the completed report.

Very small analyses can finish before the page paints every intermediate update. There is no artificial delay. A saved portable session opens through existing validation without replaying a scan.

## Evidence and resource limits

- Paths are grouped by their next component below the longest common directory. A group can represent a folder or one file. The preview makes no inference about whether a folder is a frontend, service or database.
- Resolution uses the complete eligible path set from the start. An ambiguous import stays unresolved. A forward import waits for its target. Failed, filtered, missing and skipped targets do not generate preview links. Repeated import statements count separately, including imports inside one group.
- The worker publishes the initial map, first parsed file, first resolved imports and last update. Other updates are paced at 120 ms on the standard profile and 240 ms on the constrained profile. Stage messages remain independent. The UI replaces the prior preview rather than accumulating a history.
- The preview shows the 24 largest groups, six per page, in stable order. Global counters include all eligible sources and resolved imports. The link matrix only describes displayed groups. Additional paths remain available in the final workspace within the existing analysis limits.
- The preview carries summary counts, group names and sampled paths. It contains no source bodies, credentials, raw import expressions or serialized workspace. The application uses the existing worker and does not add network requests or persistent storage. GitHub URL analysis still contacts GitHub directly. Local ZIP and folder analysis stays on the device.
- Worker messages are checked before display. Request identity and worker termination prevent cancelled or replaced previews from overwriting the active scan. Completion, cancellation, failure, replacement and clearing all remove the temporary map.

## Preservation and implementation inventory

The pre-edit backup at `backups/phase27-before/workspace.zip` matched all 377 tracked and nonignored untracked project files. Its SHA-256 is `d43496da9bdb94d7448e57bd35cd6a15d550eb9b4e0087cede0b793b29def92e`. Existing unstaged work remains in place. No new dependencies, backend, database, API key, authentication, deployment or Git commit.

| Area | Files |
| --- | --- |
| Shared analyzer | `phase1/analysis.ts` |
| Browser worker and protocol under `frontend/src/browser/engine/` | New `liveArchitecture.ts`, updated `worker.ts`, `browserAnalysis.ts`, `types.ts` |
| Browser state under `frontend/src/browser/state/` | `AnalysisController.ts`, `analysisReducer.ts` |
| React views under `frontend/src/browser/` | New `architecture/LiveArchitecture.tsx`, updated `architecture/Diagram.tsx`, `main.tsx` |
| Browser assets and checks under `frontend/browser/` | New `progressive.check.mjs`, updated `style.css`, `session.check.mjs`, `hybrid.check.mjs`, `README.md` |
| Report | New `docs/PHASE27_PROGRESSIVE.md` |

## Verification

- Production type check and build passed. Browser tests passed 106/106 and legacy frontend tests passed 17/17. New tests cover pending and cyclic imports, invalid messages, wide and empty inputs, stale jobs, cancellation and failure.
- The browser integration test pauses delivery of real worker messages from a synthetic ZIP to inspect intermediate states without changing production timing. Chrome and Edge showed the initial structure, the first file without a premature import, then two mutual imports. The preview and final report agreed on 11 parsed, one skipped and three resolved imports. Ignored paths and source contents were absent from the preview. Keyboard activation, 360 px layout, pagination, handoff, clearing and cancellation passed.
- Chrome and Edge controlled GitHub tests passed raw retrieval, REST recovery, truncation, interruption, mismatch, throttling, cancellation and storage checks. A paused GitHub request showed the structure before the first file arrived. These tests use controlled responses and do not measure live GitHub availability.
- Chrome passed folder and ZIP input parity, architecture navigation, keyboard and mobile release checks, partial coverage and exports. The memory fixture still returned a 40-byte first excerpt, a 40,020-byte ZIP location table for 2,001 files and zero active workers after the preview.

- The shared Phase 1 suite passed through 5,000 files and verified exact import chains, cancellation, local-only loads and error handling. The clean runtime test produced identical sets of ten assets with and without synthetic service credentials. Chrome passed service and tab isolation.
- Chrome processed a synthetic ZIP with 30,000 small JavaScript files in 6.28 seconds, and a separate 500 MiB expanded archive with 250 padded TypeScript files in 137.96 seconds. The 200 MiB ZIP, 2 MiB preview, clear and privacy checks passed. These are individual test runs on synthetic inputs. They do not guarantee completion for dense code or slower hardware.

## Reproducing the checks

Run `npm.cmd run build`, `npm.cmd run test:browser`, `npm.cmd run test:runtime` and `npm.cmd --prefix phase1 test` from the project root. In `frontend/browser`, set BROWSER_CHANNEL to chrome or msedge and run `node progressive.check.mjs` and `node hybrid.check.mjs`. The ZIP stress test runs separately with `node streaming.check.mjs`.

Final comparison found 12 modified originals, four new project files and zero deleted originals. Phase 28 remains pending.
