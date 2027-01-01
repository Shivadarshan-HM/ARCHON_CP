# ARCHON Phase 9 — Interactive 3D architecture

## Contributor walkthrough

Open the local preview at http://127.0.0.1:4180/ after running `npm run build` and `npm run preview`. Load `scratch/phase9/architecture-demo.zip` using the ZIP input. This synthetic example is analyzed through the ordinary browser pipeline. No demo findings are embedded in the application.

1. The repository sits at the center. Teal folders and violet files surround it. Dashed lines indicate containment. Open **web**, then **App.tsx**.
2. The focus changes to the file. Solid arrows point from App.tsx to client.ts and format.ts. Hover or focus a neighbor to highlight its connection. Click the second evidence entry to inspect the client import on line 2.
3. Select **shared/format.ts** to see incoming imports from App.tsx and orders.ts. Two arrowheads indicate mutual imports. Up opens the containing directory, Back retraces navigation, and Root restores the repository.
4. Toggle **2D** and **3D** without changing the active folder, file, filter, page or evidence. Clearing the session removes the analysis.

## Interaction and design choices

| Input | Behavior |
| --- | --- |
| Horizontal or vertical drag | Rotate around the center or change camera tilt |
| Left and right arrows with the scene focused | Rotate by 20 degrees |
| Up and down arrows | Change tilt |
| Plus, minus or zoom controls | Zoom within 82–115% |
| Home or camera reset | Restore the initial orientation and scale |
| Tab, Enter or Space | Reach and open individual nodes |

The workspace starts in 3D at 720 CSS pixels and wider. Smaller screens start in 2D. The choice is local to the current workspace. Both renderers share the Phase 8 graph, filtering, history, navigation and evidence inspector. Camera position resets on scene changes, paging and switching renderers. Folder exploration replaces the current level with its children. The view shows up to six neighbors at once.

The renderer projects a 3D circular layout through a perspective camera into SVG. Depth controls apparent size and draw order. The scene fits horizontally and vertically, and moves overlapping labels to nearby free space. Camera tilt is bounded to keep the orbit readable. The view uses no WebGL context or remote assets. Screen-facing icons and captions remain upright. An entry animation respects the operating system's reduced-motion preference. The renderer does not run a continuous animation loop.

Grouping reflects parsed paths. A folder does not automatically imply a deployable service. Arrows reflect static, resolved internal imports. A relationship omitted by the analyzer remains absent in both views. This phase does not infer live HTTP traffic or runtime call order.

## Files

| Path | Work |
| --- | --- |
| frontend/src/browser/architecture/orbit.ts | New camera math, projection and collision handling |
| frontend/src/browser/architecture/OrbitView.tsx | New interactive SVG scene, controls, labels and import arrows |
| frontend/src/browser/architecture/Architecture.tsx | Initial view and 2D/3D selector |
| frontend/src/browser/architecture/Diagram.tsx | Expose shared view props, text shortening and descriptions |
| frontend/browser/style.css | Scene, camera controls, responsive styling and reduced motion |
| frontend/browser/orbit.unit.mjs | New camera, depth and geometry regression tests |
| frontend/browser/orbit.touch.mjs | New touch emulation and reduced-motion regression test |
| frontend/browser/architecture.check.mjs | Extend shared interaction tests to exercise both views |
| frontend/package.json | Include the new unit tests and both architecture walkthroughs |
| docs/PHASE9_ARCHITECTURE.md | This report |

No packages or lockfiles changed. Existing React, Lucide, SVG and browser APIs supply the rendering and interactions. No new database, backend, authentication, storage, analytics or upload path was introduced.

## Verification

| Run | Observed result |
| --- | --- |
| Strict TypeScript and static build | Passed. Local preview served the 3D bundle on port 4180 |
| npm run test:browser | 34 passed, including three camera and geometry tests |
| Legacy frontend Node tests | 17 passed across API retries, auth, dashboard, legacy 3D layout and password reset |
| architecture.check.mjs in 2D and with --3d | Chrome and Edge passed camera controls, pointer drag, keyboard navigation, hover highlighting, filter retention, directed links, citations, mobile resize, pagination, cycles, missing links, empty input, session clearing and request isolation |
| orbit.touch.mjs | Chrome and Edge passed touch emulation with six nodes, swipe, immediate reset, one rotation per tap, drill-down, reduced motion and clear |
| accuracy.check.mjs and evidence.check.mjs | Chrome and Edge each passed 11 accuracy cases plus the evidence suite across 11 repository categories |
| inputs.check.mjs and check.mjs | Both browsers passed ZIP and folder loading, worker cancellation, malformed inputs, replacement, 65-file navigation, privacy, simulated GitHub limits and partial fallback |
| npm run test:runtime | Clean and synthetic service environments produced identical sets of ten assets. The isolated Chrome run passed service checks, stale URLs, tab isolation and reload |

The geometry sweep checked 11,664 combinations of nine widths (255–1,140 pixels), six page sizes, three tilt values, three zoom levels and 24 angles. It checks projected bounds and label separation. This is a sampled test, not an exhaustive proof of all camera positions. No frame-rate benchmark was performed.

Visual inspection caught a vertical arrow obscured by a caption. The fix clips spokes around captions and uses a diagonal initial angle for two neighbors. Touch emulation also exposed a suppressed browser click immediately after a swipe. The camera buttons now handle primary touch release and ignore the duplicate touch click. The strict build and 3D walkthroughs were repeated after that adjustment. The wider regression and runtime isolation checks ran before the final touch-only change.

To repeat the interaction suites, run `npm --prefix frontend run test:architecture` after building. Use `$env:BROWSER_CHANNEL='msedge'` for Edge. For 3D captures, set `$env:ARCHON_CAPTURE='1'` and run `node architecture.check.mjs --3d` from frontend/browser. Local evidence is in scratch/phase9. GitHub behavior was exercised with controlled responses. Live GitHub, Safari, Firefox and physical touch hardware were not tested.

## Preservation and scope

The pre-edit archive at `backups/phase9-before/workspace.zip` was compared byte for byte with 292 tracked and non-ignored files. SHA-256 is `19f96b6973d73392bdb05bb55241eb974551718e6c72c1fe5750c9026a5ec510`. Five original files were edited, five were added and none were removed. The legacy 3D renderer, backend, authentication, storage and analysis engine remain untouched. No staging, commit or deployment.

Phase 10 has not started. A future review can evaluate additional hierarchy and inspector refinements with larger real repositories.
