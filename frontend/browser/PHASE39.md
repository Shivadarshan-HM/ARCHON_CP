# Phase 39 — Repository understanding

## Using Explore

Analyze a repository, then select **Explore** in the dashboard header or press **Ctrl + K** or **Cmd + K**. On narrow screens, use the magnifying glass. Escape closes the panel. The architecture dashboard remains the starting view.

| Tool | What it does | Evidence boundary |
| --- | --- | --- |
| Story | Six steps through the project, technologies, folders, a possible execution path, data models and a starting file | Uses the current snapshot. Counts and suggested entry points depend on available evidence. The one-minute label is an estimate. |
| Features | Find a name or file path, inspect linked functions, requests, handlers and models, then open Workflows | An inferred path cannot establish runtime execution. Same-file references and tests that import a file appear separately. |
| Search | Find indexed files, symbols, APIs, configuration names, models, imports, technology and issues | Searches labels and paths. GitHub issues are limited to those already loaded. No background issue fetch occurs. |
| Setup | Inspect declared Node requirements, common tasks, lockfile signals, documented commands, configuration hints and blank variable templates | Commands are suggestions or repository instructions. Review before running. ARCHON never runs them or checks the local machine. |

Beginner mode keeps the path concise and explains steps. Developer mode adds supporting detail and the full set of detected steps. Mode selection is held in memory. The tour uses animated cards with links into the existing visualizations. It does not autoplay or take control of the camera.

Search examples include `api:GET`, `function:load`, `file:client`, `env:URL`, `model:User`, `imports:db`, `issue:login` and `tech:React`. Arrow keys and Enter select results.

## Implementation

Paths below are relative to frontend.

| Files | Change |
| --- | --- |
| src/browser/understand/Understand.tsx | On-demand dialog, search navigation, story controls, feature details and copy actions |
| src/browser/understand/model.ts | Search catalog, ranking, workflow branch selection, related references and story data |
| src/browser/understand/setup.ts | Safe command patterns, common manifest conventions, conflict checks and service hints |
| src/browser/Dashboard.tsx and browser/style.css | Header entry, navigation and responsive styling |
| src/browser/data/DataDashboard.tsx, environment/EnvironmentDashboard.tsx and symbols/SymbolsDashboard.tsx | Open the selected model, environment variable or symbol |
| src/browser/engine/manifests.ts, evidence.ts, worker.ts, types.ts and AnalysisSession.ts | Carry selected setup metadata through the live analysis session |
| src/browser/guide/documents.ts | Reuse already-read README and contribution files to identify supported commands |
| browser/phase39.unit.mjs, phase39.check.mjs and phase39.real.check.mjs | Unit, browser and real-source regression checks |

No dependency installation, deployment, storage, backend, account, API key or external AI service was added. Setup metadata is excluded from portable exports. A saved analysis can have fewer setup details and no source excerpts.

## Verification

- Strict TypeScript and static build passed.
- 117 unit tests passed with zero failures or skips. Seven new cases cover missing data, command filtering, conflicting managers, missing scripts, search, related tests and request branch selection.
- Chrome and Edge passed the interactive ZIP scenario at 320, 390, 768 and 1366 CSS pixels. It covers story navigation, filtering, clipboard output with an in-memory test double, workflow tracing, source access, dashboard transitions, keyboard controls and horizontal overflow checks.
- Chrome analyzed 112 of 112 eligible ARCHON browser TS and TSX files with 558 symbols. The test searched for the real searchHits definition, checked its workflow action and verified the story count.
- The Chrome privacy suite checked local requests, browser storage, repository replacement, session clearing, a second tab, pagehide, reload and explicit anonymous GitHub access.

## Reproduction

From frontend/browser in PowerShell with the existing dependencies installed, run

```powershell
node build.mjs
node --test --test-concurrency=2 --test-reporter=spec (Get-ChildItem -Name *.unit.mjs)
$env:BROWSER_CHANNEL='chrome'
node phase39.check.mjs
node phase39.real.check.mjs
node phase37.check.mjs
node privacy.check.mjs
$env:BROWSER_CHANNEL='msedge'
node phase39.check.mjs
```

## Limits

The walkthrough describes detected structure and relationships. It cannot infer a project's business purpose reliably. Dynamic calls, unsupported frameworks and partial imports can leave gaps. Setup recognizes a restricted set of safe command forms and common manifests. Complex scripts, custom package managers and monorepo inheritance may require manual review. Configuration names suggest possible services. They do not establish that a service is installed or required. No physical mobile devices, Firefox, Safari or live public GitHub retrieval were tested in this phase.
