# Phase 16 · Change impact

## Contributor workflow

The [migration plan](BROWSER_MIGRATION_PLAN.md) groups phases 16–18. This phase covers its first item, bounded impact traversal. The explorer answers “If I edit this, what should I review?” Phase 17 has not started.

1. Open [ARCHON locally](http://127.0.0.1:4180/) and choose the [demo ZIP](../scratch/phase16/impact-demo.zip). The ZIP contains six small TypeScript files from the browser tests. It goes through the ordinary browser worker.
2. Under **Change impact**, choose **Files** and select **lib/prices.ts**. Two files import it directly. Two others import those files. Select **app/routes.ts** to see both import lines. A single hop limits the view to immediate importers.
3. Choose **Symbols** and select **total** in **lib/prices.ts**. It has two candidate direct callers, checkout and display. Three indirect results are createOrder, testOrder and the registered POST /orders route. The unrelated total in spare/other.ts has no matched callers.
4. Select **POST /orders**. The evidence chain leads from registration at app/routes.ts line 4 through createOrder at line 6 to checkout in service/orders.ts, which calls the imported alias calculate at line 3. Open a source citation, then choose **Return to impact** to keep your selection.
5. Other entry points are **Check change impact** in the architecture file or folder inspector, **Check symbol impact** under Code symbols and **Check step impact** in the workflow view. Select a folder to review external importers of its parsed files as a group.

Local screenshots show the [file view](../scratch/phase16/imports.png), [symbol and route view](../scratch/phase16/callers.png) and [360 px layout](../scratch/phase16/mobile.png). The sample, screenshots and recovery ZIP are local ignored artifacts.

## How results are computed

- File mode reverses resolved internal import edges with source lines. All files inside a selected module start at distance zero. References within that module are excluded. Directory boundaries keep similarly named sibling folders separate.
- Symbol mode uses the existing candidate call graph and supported route registrations linked to handler definitions. Each registration counts as a separate result. Symbols are identified by definition identity, including when names coincide across files. Interfaces are excluded. A file import alone supplies no call evidence.
- Breadth-first traversal visits each dependent once, avoids cycles and retains one shortest explanation. Equal-length alternatives can exist. The right panel follows the evidence from the dependent back to the change. A direct dependent is one link away.
- I chose a default depth of three, adjustable from one to five. Each query examines at most 5,000 incoming edges and returns at most 250 results. A warning distinguishes deeper matches from a result or scan cap. These limits bound the traversal. Index construction still reads the analyzed graph. Five targets and five results are shown per page.
- Partial coverage and repository-wide unresolved counts are visible when applicable. A missing link cannot establish that a change is safe. Dynamic imports, runtime dispatch, unsupported languages, anonymous handlers, reflection, external consumers and unparsed code can hide dependencies. Importing a module does not guarantee execution of a particular function. This tool does not calculate a risk score or run a test suite from the analyzed repository.
- No new dependencies, account logic, storage, API clients, database or backend changes. The graph is derived in memory from the session snapshot. Changing repositories or clearing the session discards the view. Source previews retain the existing input and privacy restrictions.

## Changed files

| File | Purpose |
| --- | --- |
| [impact/model.ts](../frontend/src/browser/impact/model.ts) | New reverse indexes, scoped roots, traversal and evidence paths |
| [impact/ImpactMap.tsx](../frontend/src/browser/impact/ImpactMap.tsx) | New search, depth control, results and explanation view |
| [impact.unit.mjs](../frontend/browser/impact.unit.mjs) | Six new graph tests |
| [impact.check.mjs](../frontend/browser/impact.check.mjs) | End-to-end browser suite and reproducible demo |
| [Workspace.tsx](../frontend/src/browser/Workspace.tsx) | Session integration and return navigation |
| [Architecture.tsx](../frontend/src/browser/architecture/Architecture.tsx), [SymbolMap.tsx](../frontend/src/browser/symbols/SymbolMap.tsx), [WorkflowMap.tsx](../frontend/src/browser/workflow/WorkflowMap.tsx) | Contextual entry points |
| [style.css](../frontend/browser/style.css) | Responsive layout and evidence connectors |
| [package.json](../frontend/package.json) | Unit test registration and test:impact script |
| docs/PHASE16_IMPACT.md | This report |

## Verification

| Check | Final result |
| --- | --- |
| Strict TypeScript and browser build | Passed |
| Browser unit suite | 65 passed, including six impact tests |
| Existing frontend Node tests | 17 passed, zero skipped across API retry, auth, dashboard, graph layout and password reset |
| Impact end-to-end | Passed in Chrome 159 and Edge 159 |
| Existing browser suites | 13 runs passed in each browser |
| Isolated static runtime | Chrome passed. Clean and synthetic service builds produced ten byte-identical assets |
| Local verification | Preview served the impact bundle. Scoped Git whitespace and recovery comparisons passed |

The new unit tests cover direction, duplicate and self imports, diamonds, folder boundaries, unresolved edges, invalid depth, cycles, edge and result caps, same-name symbols and known route ownership. Browser tests cover import and caller chains, linked routes, source lines, keyboard activation, return navigation, both pagers, shortcuts, partial and empty results, session reset, 360 px width, network isolation, a seven-function chain and 255 direct callers.

The existing browser checks ran accuracy, inputs, evidence, the main session suite, workflow, symbols, data, HTTP, environment, both architecture modes, orbit touch and hierarchy. They exercise fixtures and controlled GitHub requests. Physical phones, Safari, Firefox and live public GitHub availability were outside the verified coverage.

During testing, the workflow and impact sections initially shared a React key. Source navigation could duplicate the workflow section. A distinct key fixed it and the end-to-end suite checks section counts. The module test initially expected two equally distant results in reverse discovery order. Its expectation now follows the fixture's source order. I also corrected wrapping of the depth label and singular counts.

To repeat from the root in PowerShell, run these commands with the existing dependencies installed.

```powershell
npm.cmd --prefix frontend run build
npm.cmd run test:browser
npm.cmd run test:runtime
npm.cmd --prefix frontend run preview
```

In another PowerShell terminal at the repository root, run the browser checks. Set ARCHON_CAPTURE to 1 for the impact test to regenerate demo files under scratch/phase16.

```powershell
Set-Location frontend
node --test test/apiRetry.test.js test/authIntegration.test.js test/dashboardIntegration.test.js test/graph3dLayout.test.js test/resetPassword.test.js
Set-Location browser
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  foreach ($suite in 'impact.check.mjs','workflow.check.mjs','symbols.check.mjs','data.check.mjs','http.check.mjs','environment.check.mjs','architecture.check.mjs','orbit.touch.mjs','hierarchy.check.mjs','accuracy.check.mjs','inputs.check.mjs','evidence.check.mjs','check.mjs') {
    node $suite
    if ($LASTEXITCODE) { throw $suite }
  }
  node architecture.check.mjs --3d
  if ($LASTEXITCODE) { throw '3D checks failed' }
}
```

## Preservation

The [private recovery ZIP](../backups/phase16-before/workspace.zip) holds 330 tracked or non-ignored files verified byte-for-byte before edits. It excludes ignored files and Git metadata. SHA-256 is `a19830a6ea5fab77c99ceaaf96a2330d4bfc114a054b08895689b0d0199873d8`. Final comparison found 324 originals identical, six intentionally edited, none missing and five new files including this report. Existing uncommitted work remains in place. No staging, commit, push or deployment occurred. Branch codex/browser-migration remains at 036c5ccd63fccce195ee63e0523226ab40461cdd.

Markdown and ZIP exports, portable sessions and contributor guidance remain in the later contributor-tool work.
