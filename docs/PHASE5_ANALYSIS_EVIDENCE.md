# Phase 5 — Repository analysis and source evidence

**Scope.** The [migration plan](BROWSER_MIGRATION_PLAN.md) combines Phases 5–6 into an analysis and evidence gate. This implementation covers static, source-located findings, more conservative import resolution and an independent browser benchmark. Phase 6 has not started. The default authenticated application, deployment configuration, database and original fixtures remain unchanged.

## Using the preview

Open http://127.0.0.1:4179/ after building the browser entry. Choose the local sample at scratch/phase5/archon-monorepo-demo.zip or your own project. The sample contains exactly the five files of the existing monorepo fixture. No project code needs to run. Expand **Analysis evidence**. Choose **Route** and open api/main.py:3. Then choose **Request** and open web/App.tsx:2. Local source citations open the inspector at the matching line. The matching GET /items strings alone cannot establish that a running frontend reaches that server.

Technology entries identify a file or manifest key. JSON dependency evidence uses a path and field, with no invented line number. Manifest files remain outside the source parser and are not opened as excerpts. Remote sessions show source metadata and definitions. Use a local ZIP or folder for excerpts.

## What is analyzed

| Area | Evidence and limits |
| --- | --- |
| Languages and technologies | Python, JavaScript and TypeScript from parsed source, with JSX and TSX grouped into those language families. Root and nested package.json dependency sections and simple requirements.txt entries identify selected packages. Declarations can include dev or optional dependencies and do not prove runtime use. |
| HTTP registrations | Direct top-level FastAPI decorators and Express method registrations with a recognized imported factory and a literal local path. Supported methods are GET, POST, PUT, PATCH, DELETE, OPTIONS and HEAD. |
| HTTP requests | Single-argument fetch with a literal local path is a GET candidate. Dynamic expressions, hosts, query strings and options objects are omitted. |
| Models and configuration | Simple SQLAlchemy classes using declarative_base and a literal table name. Uppercase names referenced via os.getenv and process.env. Evidence excludes defaults, assigned values and version strings. Local source excerpts still display selected source text. |
| Imports | Existing path resolution now distinguishes ambiguous, missing, out-of-root, package or alias and skipped targets. All eligible source candidates are considered before accepting a parsed target. A failed parse cannot make an otherwise ambiguous link look unique. Unresolved entries include the source location and a reason. Raw import strings are not copied to the evidence list. |
| Cycles | Iterative strongly connected components over resolved file imports. Each entry lists members and cites one internal edge. Membership is not execution order or proof of recursive calls. |

The analysis runs in the existing browser worker. A session validates evidence categories, visible paths, positive line numbers and basic coverage counts. The benchmark additionally checks fixture line bounds. The UI offers category filters and 20 findings per page. The worker caps findings at 10,000 and displays a limit warning. Additional manifest processing is bounded to 64 attempts, 256 KiB per manifest and 1 MiB total. GitHub tree fallback skips manifest reads to preserve its existing 20-source request budget. Unread or malformed manifests are counted separately. No new third-party dependency, API key, persistence or runtime service is required.

## Independent benchmark

The new browser suite loads each [original case](../tests/phase0/cases.json) as its own local ZIP and observes the actual worker report. It compares the projected facts to the unchanged expected and forbidden lists. It does not use legacy output as ground truth.

| Case | Exact positive matches |
| --- | ---: |
| Python | 6/6 |
| FastAPI | 4/4 |
| React | 5/5 |
| TypeScript | 5/5 |
| Express | 4/4 |
| Monorepo | 8/8 |
| Database | 5/5 |
| ML | 6/6 |
| No manifest | 2/2 |
| Cycle | 6/6 |
| Configuration | 4/4 |
| **Total** | **55/55** |

All 16 forbidden findings were absent. The [frozen legacy comparison](ANALYSIS_CAPABILITY_MATRIX.md) recorded 49/55 positives and 16/16 exclusions. The six additional matches were the two FastAPI labels, Express POST registration, nested React declaration, PyTorch label and APP_MODE reference. This is a small, known fixture set. Extra findings outside the forbidden list are not comprehensively scored. It cannot establish production precision or recall.

## Verification

- Chrome 159 and Edge 159 on Windows passed all three browser suites, including the 375 CSS pixel view, route and request source jumps, folder and ZIP equivalence, cancellation, fallback limits, clean-session storage and local network checks. Both browsers reproduced all 55 positives and 16 exclusions. The sample ZIP was also opened against the running preview.
- A separate Phase 5 Chrome preview run loaded a generated ZIP with 5,000 short TypeScript files, a chain of 4,999 imports and three environment references per file. All 5,000 parsed with 4,999 links and zero unresolved imports. The list stopped at 10,000 findings with a visible warning and the session cleared. Time from input to workspace was 1.802 seconds for this one synthetic run only.
- Strict browser build and Phase 1 TypeScript build passed. Node suites passed 15 session and lifecycle tests, 9 loader tests and 17 existing frontend tests.
- The prototype regression suite passed 11 baseline cases, corrupt and unsafe inputs, controlled network failures, synthetic import chains from 10 to 5,000 files and cancellation at 5,000 files. The prototype scale run does not measure Phase 5 extraction overhead.
- The new browser suite covers misleading comments and prose, unrelated method calls, local bindings named fetch, process or os, settings reads without Express handlers, malformed and ignored manifests, a 65-manifest limit test, evidence pagination, unresolved imports, exact source lines, three-file and self cycles, synthetic value exclusion and local-only requests.
- Live Chrome used pypa/sampleproject at 621e4974ca25ce531773def586ba3ed8e736b3fc. The tree fallback reported 12 listed, 5 eligible and parsed, 1 internal link, 3 unresolved or external references and 4 findings. Direct archive success was checked using controlled responses.
- Testing exposed two selector collisions involving Next.js labels and the existing file browser. The suite targets the exact pagination button and the new panel has its own control. An initial negative-control assertion was corrected to include the legitimate unresolved Python os import. The original expectations were never edited.

## Reproduction

Use the existing frontend and phase1 installs with Chrome and Edge installed. Run in PowerShell from the workspace root. The live option contacts GitHub.

```powershell
Set-Location phase1
npm.cmd test
Set-Location ../frontend
node --test test/apiRetry.test.js test/authIntegration.test.js test/dashboardIntegration.test.js test/graph3dLayout.test.js test/resetPassword.test.js
Set-Location browser
node build.mjs
node --test session.check.mjs loaders.check.mjs
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  node evidence.check.mjs
  node inputs.check.mjs
  node check.mjs
}
Remove-Item Env:BROWSER_CHANNEL
node check.mjs --live
# Run only if the local preview is stopped
node serve.mjs
```

## File inventory and recovery

- Added frontend/src/browser/EvidencePanel.tsx and engine/evidence.ts, engine/syntaxEvidence.ts, engine/importCycles.ts and engine/verifyEvidence.ts under that same browser source directory. Added frontend/browser/evidence.check.mjs and this report.
- Modified phase1/analysis.ts, frontend/src/browser/Workspace.tsx, frontend/src/browser/engine/AnalysisSession.ts, types.ts and worker.ts in that engine directory, frontend/browser/session.check.mjs and frontend/browser/style.css.
- The ignored private backup backups/phase5-before/workspace.zip has SHA-256 39c185201b86c65377358aa80c8ac6e90bb3d578e752996a9199452f690974ab. It covers 269 tracked and non-ignored original files. Ignored databases, credentials, dependencies and generated outputs are excluded. Extract into a separate empty directory for comparison. The local demo ZIP is an ignored convenience file.
- Byte comparison found 262 unchanged originals, seven intended edits, seven additions and zero deletions. Branch codex/browser-migration remains at 036c5ccd63fccce195ee63e0523226ab40461cdd with no staged changes, commits or deployments.

## Remaining limits

Static patterns can miss aliases, indirect handlers, framework routers, middleware, package exports, dynamic imports, nonstandard project layouts, alternate manifest formats and scope-dependent behavior. Local name guards are conservative and can suppress a valid use elsewhere in the same file. The model detector does not resolve foreign keys. No workflow or runtime connectivity is inferred. The benchmark is not a security audit. Physical mobile devices, Firefox, Safari, production hosting and legacy backend integration were outside the verification run.
