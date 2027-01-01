# ARCHON Phase 13 — Data models and relationships

## Scope decision

The revised browser migration plan groups Phases 11–15 under deeper exploration. It does not give Phase 13 an individual title. After HTTP and configuration exploration, this implementation covers data relationships using the SQLAlchemy model evidence already emitted by the browser. The original Phase 0 database fixture provided an independent check for a foreign key. ARCHON itself still requires no database, backend, account or external service.

## Walkthrough

Run `npm run build` and `npm run preview` from the root and open http://127.0.0.1:4180/. Load `scratch/phase13/models-demo.zip`. This synthetic example is analyzed through the regular browser ZIP path. It contains three model declarations, two matched foreign keys and one intentionally missing target. The app does not execute any sample code.

1. Select **Explore data models** on the map or scroll to **Data models** below the environment explorer. The inspector shortcut appears only for a scope containing supported tables.
2. Select **orders**. The center card shows four columns. The id column has an explicit primary key and user_id is a foreign key. The right card shows orders.user_id → users.id and order_items.order_id → orders.id.
3. Open **shop/models.py:9** to inspect the actual foreign key, then choose **Return to data models**. Click the column itself for the start of its declaration. The class and table declaration are independently cited.
4. Choose **Explore users**, then **Back to orders**. Explore order_items to see why products.id remains unresolved. No product model is fabricated.
5. On the 2D or 3D architecture map, open shop/ and choose **Explore data models**. Search for user_id. Following the users reference can take you outside the current list filters. Back restores the previous table. **All model sources** returns the table list to repository scope.
6. Clear the session to discard the analysis.

The local screenshots are in scratch/phase13. They show the normal desktop and 375-pixel layouts. No sample schema is built into the UI.

## What the results mean

- The existing browser parser recognizes direct Python SQLAlchemy declarations. Supported cases include locally constructed declarative_base, local subclasses of DeclarativeBase, imported Column and mapped_column, aliased imports, direct literal table names and explicit column names. Standard imported SQLAlchemy types and literal primary_key=True flags are shown when detected.
- The parser collects source identifiers and line numbers. It does not evaluate Python, inspect a live schema, connect to a database, run migrations, or include column defaults and constructor arguments in the new schema metadata. The existing source viewer can show original local text, subject to Phase 12's protected preview.
- Matching requires exactly one detected target table and one detected column with the exact literal name. Filtering the list never changes this lookup. Distinct databases can still use the same identifiers. A static match is a candidate relationship and makes no assertion about live constraints or runtime data.
- Missing and duplicate targets, unsupported or dynamic expressions and self-references are labeled. Incoming and outgoing keys share one list. Self-references appear once. Repository totals count supported table declarations and foreign-key matches, even when the current list is filtered. Unknown types remain unknown. Absence of a badge does not exclude an implicit or inherited constraint.
- The view supports seven tables, eight fields and four relationships per page with up to 32 table navigation entries. Source metadata is bounded to 200 columns per table and 10,000 columns across the report. Partial input, evidence limits and recognized but incomplete schemas produce a warning.
- Imported bases from other files, arbitrary module aliases, implicit annotation-only mappings, schema-qualified names, reflected tables, composite constraints, relationship() calls and alternate ORMs are outside the implemented subset. Unsupported declarations can be absent from the diagram. The analyzer does not infer cardinality or generate migrations.

## File inventory

| File | Change |
| --- | --- |
| frontend/src/browser/engine/sqlalchemy.ts | New bounded column and foreign-key extraction |
| frontend/src/browser/engine/syntaxEvidence.ts | Recognize supported imports, aliases and modern declarative bases |
| frontend/src/browser/engine/types.ts | Typed optional schema metadata on existing model findings |
| frontend/src/browser/engine/evidence.ts | Enforce aggregate column limit |
| frontend/src/browser/engine/verifyEvidence.ts | Validate locations, identifiers, target shapes, known types and bounds |
| frontend/src/browser/data/model.ts | New table index, relationship matching, reverse links and filtering |
| frontend/src/browser/data/DataMap.tsx | New interactive table, field and relationship view |
| frontend/src/browser/architecture/Architecture.tsx | Add relevant repository, folder and file shortcuts |
| frontend/src/browser/Workspace.tsx | Scope coordination, source selection and return navigation |
| frontend/browser/style.css | Responsive diagram and evidence controls |
| frontend/browser/data.unit.mjs | New graph and validation tests |
| frontend/browser/data.check.mjs | New browser walkthrough, original fixture check and optional demo artifacts |
| frontend/package.json | Include graph tests in test:browser and add test:data |
| docs/PHASE13_DATA_MODELS.md | This report |

No package or lockfile changes beyond the two test script edits in the existing frontend manifest.

## Verification

| Check | Observed result |
| --- | --- |
| Browser TypeScript and static build | Passed. Port 4180 returned HTTP 200 and served the updated bundle |
| npm run test:browser | 50 passed, including five new tests covering matching, duplicate targets, scope boundaries, invalid schema reports and a 5,000-table synthetic cycle |
| Existing frontend Node suites | 17 passed across legacy layout, retry, account, dashboard and password reset |
| npm --prefix frontend run test:data | Passed in Chrome and Edge. Verified the original Phase 0 orders.user_id → users.id citation at models.py line 10, multiline citations, mapped columns, aliases, explicit database names, redefined bases, missing and ambiguous targets, unknown expressions, self-references, folder scope, search, back, paging, partial limits, empty states, 375-pixel layout and session cleanup |
| Local privacy checks | Synthetic default absent from the analysis report. No off-origin requests or page exceptions recorded in the walkthrough |
| Existing architecture, HTTP and environment suites | Both browsers passed 2D, 3D, keyboard and touch emulation, hierarchy, source navigation, endpoint and environment cases |
| Input, accuracy, evidence and workspace regressions | Both browsers passed 11 accuracy cases each plus the evidence, loading, cancellation, simulated GitHub and workspace checks |
| npm run test:runtime | Clean build and synthetic service environment produced identical sets of ten assets. Chrome passed service and tab isolation, stale links, opt-in GitHub access, reload, fallback and clear |

The final parser refinements added explicit name and type keyword support and handling for redefined bindings. The strict build, both data walkthroughs, browser unit tests and Chrome accuracy and evidence checks passed after those changes. Wider regressions ran during implementation.

For Edge, set `$env:BROWSER_CHANNEL='msedge'`. To regenerate the sample ZIP and captures after building, set `$env:ARCHON_CAPTURE='1'` before the data walkthrough. Other script names are test:architecture, test:http and test:environment in frontend. The additional browser scripts are accuracy.check.mjs, inputs.check.mjs, evidence.check.mjs and check.mjs in frontend/browser.

Testing used local fixtures, Chromium-based browsers and simulated GitHub responses. No live database, live GitHub availability, Firefox, Safari or physical phone tests were performed. The large synthetic cycle exercises the graph model only.

## Preservation

The recovery archive `backups/phase13-before/workspace.zip` was compared byte for byte against 312 tracked and non-ignored files including prior edits. SHA-256 is `e6c5619be743ff2e990ae8fac2a2b6051df3ed2c6cfbb63c98e8345b09320dc3`. Eight originals changed, six files were added and no originals were removed. The legacy application, backend, storage and credentials were left untouched. No staging, commit or deployment.

Phase 14 has not started.
