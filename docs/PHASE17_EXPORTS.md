# ARCHON Phase 17 · Offline reports and portable analysis

The [revised plan](BROWSER_MIGRATION_PLAN.md) groups Phases 16–18. Following Phase 16's change impact work, I implemented Markdown, ZIP and sanitized portable sessions together. Contributor guidance remains for Phase 18.

## Try the feature

1. Open [the local preview](http://127.0.0.1:4180/). Choose **Open saved session** on the start page and load [the example analysis](../scratch/phase17/analysis.archon.json). Clear an existing session first only if you are finished with it. Refreshing clears in-memory work.
2. Explore POST /order and follow calculate. Use **Check step impact** to inspect its callers. The example contains a deliberately skipped binary file, so it also demonstrates partial coverage.
3. Choose **Export analysis** beside the repository title. Switch documents, inspect the Markdown text, copy it or download an individual file. **Download ZIP** bundles the same documents. The archive has fixed member names, and the session file is a separate download.
4. **Save portable session** writes a versioned .archon.json file to the browser’s downloads. Reopening rebuilds the evidence views, architecture, call graph, workflows and impact analysis. Source excerpts, original files, transient selections and navigation history are unavailable. Reopen the original ZIP or folder to inspect source.

Local examples include the [desktop preview](../scratch/phase17/preview.png), [mobile preview](../scratch/phase17/mobile.png), [API report](../scratch/phase17/API_DOCUMENTATION.md) and [complete Markdown ZIP](../scratch/phase17/archon-docs.zip). These files came from the browser test fixture. They are ignored local artifacts.

## Report contents

| Document | Evidence included |
| --- | --- |
| README.md | Repository identity, coverage, counts, languages, observed technologies and report guide |
| PROJECT_OVERVIEW.md | File coverage, manifests, technology citations, model evidence and skipped sources |
| ARCHITECTURE.md | Parsed files, resolved imports with locations, detected cycles and unresolved imports |
| INSTALLATION.md | Known manifest locations and observed environment reads. Setup commands, versions and required credentials are unverified |
| API_DOCUMENTATION.md | Registered routes and outgoing HTTP requests listed separately. Included only when either has evidence |
| CODE_EXPLANATION.md | Definition locations, candidate incoming call counts and outgoing links with file and line references |

Generation is deterministic and local. The preview shows raw Markdown for inspection. It does not render repository HTML or load remote images. Repository-derived values are enclosed in code spans and control characters, backticks and angle brackets are neutralized. No documentation is generated when no source files were parsed. The metadata session remains available.

Each list shows up to 150 entries and includes a count when shortened. Long cycle descriptions are shortened after 900 characters. These are report limits. The portable file contains the underlying analysis subject to its size and parser limits.

## Data handling and limitations

- The format identifier is archon.analysis.v1. The session contains repository name, optional commit, visible path and size index, coverage, symbol and parameter names, import and call evidence, HTTP paths, environment names and data model metadata. It omits repository source bodies, README contents, environment values, fallback expressions, original archive, local file handles, raw session caches, credentials entered into other services and storage history.
- Treat downloads as private. Identifiers, route literals and file paths may themselves contain sensitive information. This is an allowlisted metadata export, with no guarantee of detecting a secret manually embedded in an identifier or path. The files are plain text or ordinary ZIP archives. They have no encryption, signature or proof of origin. Clearing a session cannot remove a previously downloaded file or clipboard copy.
- The reader rejects files above 8 MiB before reading, invalid UTF-8, wrong versions, unexpected fields, unsafe paths, unsupported shapes and inconsistent evidence. It reuses the index and graph validators. Imported data is marked unverified. A structurally valid report can still make false claims. ARCHON does not execute its contents or fetch a repository on restore.
- I chose an 8 MiB JSON cap in both directions and a maximum of 64 path components for portability. Large or unusually named repositories may need Markdown or ZIP instead. A failed export keeps the analysis open. Clipboard access depends on browser permissions. Manual selection and downloads remain available.
- No backend, account, database, automatic persistence or AI service was introduced. Explicit exports run in the browser. The existing fflate 0.8.2 package moved from development-only to runtime dependencies in phase1. Its version did not change. The static build now permits the library, and the isolated build copies it. No new package was installed.

## File inventory

All frontend paths below are relative to frontend/.

| New files | Purpose |
| --- | --- |
| src/browser/exports/documents.ts | Local Markdown reports, escaping, coverage and section limits |
| src/browser/exports/ExportPanel.tsx | Accessible dialog, preview, clipboard and downloads |
| src/browser/exports/portable.ts | Versioned metadata format, validation and size checks |
| browser/exports.unit.mjs and browser/exports.check.mjs | Unit and browser coverage |
| docs/PHASE17_EXPORTS.md at repository root | This report |

| Modified files | Purpose |
| --- | --- |
| src/browser/Workspace.tsx and src/browser/main.tsx | Export action, start page session picker and provenance notice |
| src/browser/engine/AnalysisSession.ts and src/browser/engine/types.ts | Portable export, report lifetime and capabilities |
| src/browser/state/AnalysisController.ts | Restore through the cancellable analysis lifecycle |
| browser/style.css | Responsive preview, controls and file picker |
| browser/build.mjs and browser/runtime.check.mjs | Static dependency boundary and isolated build |
| browser/session.check.mjs and package.json | Document capability assertion and test registration |
| phase1/package.json and phase1/package-lock.json at repository root | Existing ZIP library dependency classification |

## Verification

| Check | Result |
| --- | --- |
| Strict TypeScript and static build | Passed |
| Browser unit tests | 72 passed, including seven new tests |
| Existing frontend Node suites | 17 passed across API retry, auth, dashboard, 3D graph layout and password reset |
| Export browser suite | Passed in Chrome 159 and Edge 159, including a 360 px viewport |
| Existing browser suites | 14 checks passed per browser, counting both architecture modes separately |
| Isolated runtime | Chrome passed. Clean and synthetic service builds produced the same ten byte-identical assets |
| Earlier prototype | Passed 11 fixtures, malformed input, cancellation, controlled GitHub failures and synthetic sizes up to 5,000 files |
| Formatting, scoped Git whitespace, ZIP integrity and local preview | Passed |

The export suite compares six extracted Markdown files with their previews and checks the standalone API file. It tests the five-document and zero-source cases, clipboard access and denial, private markers, schema rejection, oversized files, restored workflows and impact, clearing, reload and local-only traffic. A synthetic 50,000-definition unit test verifies the session limit leaves bounded Markdown available. Other tests cover cancellation, duplicate or inconsistent paths, invalid fields, line references, unsupported versions and unsafe formatting.

Two initial test assumptions were corrected. Windows converted clipboard line endings to CRLF, so the clipboard comparison normalizes line endings. The privacy assertion initially matched process.env as though it were a .env file. It now permits the legitimate access citation while checking that the file and private value markers stay out. Downloaded Markdown and ZIP contents were compared without line-ending normalization.

The existing browser runs covered accuracy, inputs, evidence, the main workspace, architecture, 3D, touch, hierarchy, HTTP, environment, data, symbols, workflows and impact. The export tests and unit suites were repeated after the final report wording changes. Live GitHub, physical phones, Firefox and Safari were not verified.

### Reproduce in PowerShell from the project root

```powershell
npm.cmd --prefix frontend run build
npm.cmd run test:browser
npm.cmd run test:runtime
npm.cmd --prefix phase1 test
Set-Location frontend
node --test test/apiRetry.test.js test/authIntegration.test.js test/dashboardIntegration.test.js test/graph3dLayout.test.js test/resetPassword.test.js
Set-Location browser
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  foreach ($suite in 'exports.check.mjs','impact.check.mjs','workflow.check.mjs','symbols.check.mjs','data.check.mjs','http.check.mjs','environment.check.mjs','architecture.check.mjs','orbit.touch.mjs','hierarchy.check.mjs','accuracy.check.mjs','inputs.check.mjs','evidence.check.mjs','check.mjs') {
    node $suite
    if ($LASTEXITCODE) { throw $suite }
  }
  node architecture.check.mjs --3d
  if ($LASTEXITCODE) { throw '3D checks failed' }
}
```

Set ARCHON_CAPTURE to 1 for exports.check.mjs to regenerate the local samples. Run npm.cmd --prefix frontend run preview from the project root for the local site.

## Preservation and phase boundary

The [private recovery archive](../backups/phase17-before/workspace.zip) was byte-checked against 335 tracked and non-ignored files before changes. It excludes ignored files and Git metadata. SHA-256 is `415ccbc3df091fd1efd421e3656f03983afe688447408276d294d2be885005de`. Final comparison found 323 originals identical, 12 intentionally edited, none missing and six additions including this report. Existing uncommitted changes remain in the workspace. The branch stays at codex/browser-migration, commit 036c5ccd63fccce195ee63e0523226ab40461cdd. No staging, commit, deployment or push occurred.

Phase 17 ends here. Phase 18 has not started.
