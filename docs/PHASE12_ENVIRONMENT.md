# ARCHON Phase 12 — API keys and environment variables

## What changed

The new panel shows environment **names referenced in parsed code**, the files that read them, and cited lines. A bar compares the number of distinct files reading each name with the largest file count in the current results. Repeated references in one file increase the read count only. A read means a statically detected source occurrence. ARCHON cannot tell whether it executes.

Choose **Explore environment** in the architecture inspector to restrict both counts and citations to the current repository, folder or file. **All sources** resets the scope. Search matches names or source paths within that scope. Selecting a name lists all its references within the scope. The panel displays eight names and five references per page. Keyboard buttons and the narrow layout support the same operations.

## Walkthrough

After `npm run build` and `npm run preview` from the root, open http://127.0.0.1:4180/ and load `scratch/phase12/environment-demo.zip`. This synthetic ZIP goes through the browser parser. No real keys or services are needed.

1. Look below API endpoints for eight names and 12 source references. The inferred groups contain two API keys, two credentials, three connections and one setting.
2. Select **PAYMENTS_API_KEY**. Three files reference it. The Python site supplies a fallback expression. Open api/config.py at line 2 to inspect the protected reference, then choose **Return to environment**.
3. Select **VITE_MAP_API_KEY**. Its name and access pattern prompt a client exposure warning. Determine the actual build behavior and provider permissions from the project before using any key.
4. On the architecture map open **api** and choose **Explore environment**. The folder contains five names. Open api/orders.ts to narrow the result to three. **All sources** restores repository coverage.
5. Clear the session to discard the analysis.

## Interpretation and privacy

- Direct supported forms include Python os.getenv, os.environ.get and os.environ with a literal subscript, JavaScript and TypeScript process.env, and import.meta.env with dot or literal bracket access. Python support requires a recognized os import. Detection uses parsed syntax and existing shadowing checks. Names follow the existing uppercase identifier convention with at most 100 characters. Aliases, destructuring, dynamic keys, custom configuration libraries and other languages may be missed.
- A fallback annotation identifies a second Python argument or a direct JS/TS logical OR or nullish coalescing expression. It does not establish whether a name is optional. Runtime values, required status, provider identity and credential validity are unknown.
- Name-based groups and client exposure hints are heuristics. Prefixes such as VITE, NEXT_PUBLIC, REACT_APP and PUBLIC or import.meta.env access prompt review. A warning is not proof of a leaked key. Other names may also be sensitive.
- The explorer uses names and evidence metadata only. It does not inspect the machine environment, request keys, evaluate repository code, call providers or parse .env files. The existing input exclusions also cover .env.example and credential filenames. No storage or external requests were added.
- The existing local source reader can read original code into session memory. For files with detected environment reads, the default preview displays only line numbers and validated environment names. When the evidence limit is reached, all local excerpts use protected mode. **Show original source** deliberately displays original local text, including any hardcoded defaults. **Hide original source** restores protection. Changing the selected location resets that choice. GitHub-only sessions retain the existing source availability limits.
- This feature is not a secret scanner. Files without detected reads may still display ordinary source, including hardcoded strings. Names, paths and other repository metadata can themselves be sensitive. The demo and tests use synthetic values.
- Coverage and evidence limits produce warnings. An empty result means no supported reads were found in the analyzed scope.

## Files

| Path | Work |
| --- | --- |
| frontend/src/browser/environment/model.ts | New grouping, ranking, name classification, client hints and scope filtering |
| frontend/src/browser/environment/EnvironmentMap.tsx | New chart, category filters, search, usage inspector, citations and paging |
| frontend/src/browser/environment/SourcePreview.tsx | New protected source preview and explicit original-source control |
| frontend/src/browser/engine/syntaxEvidence.ts | Detect import.meta.env and annotate direct fallback syntax |
| frontend/src/browser/engine/verifyEvidence.ts | Validate variable names and permitted evidence descriptions |
| frontend/src/browser/architecture/Architecture.tsx | Scope-aware environment shortcuts in both views |
| frontend/src/browser/Workspace.tsx | Integrate panel, preview, return navigation and distinct HTTP and environment identities |
| frontend/browser/style.css | Chart, evidence links, protected preview and narrow-screen styling |
| frontend/browser/environment.unit.mjs | New model and report-validation checks |
| frontend/browser/environment.check.mjs | New browser walkthrough, fixture and screenshot generation |
| frontend/package.json | Add environment tests and include unit checks in the browser suite |
| docs/PHASE12_ENVIRONMENT.md | This report |

No new dependencies or lockfile changes. The backend, account system, database, legacy app and prior map renderers were left intact.

## Verification

| Run | Observed result |
| --- | --- |
| Strict TypeScript and browser build | Passed. The local preview on port 4180 returned HTTP 200 and served the updated bundle |
| npm run test:browser | 45 passed including five new checks covering categories, scope collisions, client hints, report validation and a synthetic 10,000-reference grouping case |
| Legacy frontend Node tests | 17 passed |
| npm --prefix frontend run test:environment | Chrome and Edge passed name counts, fallback markers, repeated reads, source lines, search, folder and file filters, keyboard, narrow layout, partial and empty states, paging and session clearing |
| Privacy checks | Synthetic default absent from the analysis report and protected rendered text. Original local view displayed it only after the explicit reveal in the tested file. Hiding or changing location restored protection. Ignored .env files and credential filenames, comments, shadowed bindings, writes, deletes and dynamic keys were tested. No external traffic or local/session storage entries during this walkthrough |
| npm --prefix frontend run test:http | Both browsers passed. A mixed file test repeatedly scoped both explorers to the same file and reset them, with exactly one of each panel |
| npm --prefix frontend run test:architecture | Both browsers passed 2D, 3D, touch emulation, hierarchy, scope navigation, inspection and session checks |
| Input, accuracy, evidence and workspace checks | Both browsers passed 11 accuracy cases each, evidence fixtures, local input and simulated GitHub conditions, cancellation, replacement and reload |
| npm run test:runtime | Clean and synthetic service settings produced identical sets of ten assets. Isolated Chrome passed service isolation, stale URLs, tab isolation, GitHub opt-in, reload, fallback and clear |

A unit fixture initially omitted the existing unresolved count. It was corrected to supply zero. The HTTP regression caught a React key collision between sibling panels, fixed with separate namespaces. The unchanged isolation test caught a literal client prefix in the bundle. The classifier now matches complete identifier segments. The final build, unit, HTTP, environment and isolation checks passed after these corrections. The broader regressions ran during implementation.

To reproduce screenshots and the ZIP, set `$env:ARCHON_CAPTURE='1'` before the environment test after building. Use `$env:BROWSER_CHANNEL='msedge'` for Edge. Local artifacts are in scratch/phase12. GitHub responses were simulated. Live GitHub availability, Firefox, Safari and physical touch devices were not tested. The large synthetic case tests grouping only.

## Preservation

The pre-edit snapshot at `backups/phase12-before/workspace.zip` was verified byte for byte against 306 tracked and non-ignored files, including existing uncommitted work. SHA-256 is `effe4916b749025f52d7f0ead7cd119ebb7b2a70333cc1d73a51e0d9c9f2c7e7`. Six originals changed and six files were added. None were removed. No staging, commit or deployment.

Phase 13 has not started.
