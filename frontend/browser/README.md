# ARCHON static browser workspace

## Run locally

On a fresh checkout run `npm run setup:browser` at the repository root. This runs npm ci in phase1 and frontend, replacing any existing installs in those directories. Skip it if already installed. There is no need for an environment file, Gemini key, database, account, API process or queue.

The following commands work from the root or frontend directory.

| Command | Purpose |
| --- | --- |
| npm run dev | Build, serve on http://127.0.0.1:5173/ and watch browser source changes. Refresh to see rebuilt files. |
| npm run build | Type-check and bundle the browser client and workers into frontend/browser/dist. |
| npm run preview | Serve the last browser build on http://127.0.0.1:4180/. |
| npm run test:browser | Run the loader and session unit tests. |
| npm run test:runtime | Assemble an isolated build from the installed browser dependencies and exercise service independence in headless Chrome. |

Stop a foreground server with Ctrl+C. The earlier commands `node build.mjs` and `node serve.mjs` in frontend/browser still work on port 4179. Use a newly started server to test old workspace links.

## Static hosting

Publish only frontend/browser/dist at the origin root. The separate frontend/dist is the legacy Vite output. Do not publish the source checkout, .env files, backups, node_modules or prior legacy output alongside the ten browser assets. Serve .wasm as application/wasm, .js as JavaScript and configure HTML rewrites for the older page URLs listed in ../vercel.json. Keep the browser policy in static.mjs aligned with those headers. The preview serves only the listed files and page routes and listens on loopback. No API proxy is required.

For a Vercel project rooted at frontend, the checkout must also expose the sibling phase1 directory at build time. The checked-in config installs both dependency trees and selects browser/dist. Hosting settings, caches and deployed legacy services were not changed by this migration. Test cloud routing separately before switching a public domain.

## Sessions and old links

Open a local ZIP or use the folder picker. No local files are sent to GitHub. GitHub mode accepts public HTTPS repository roots, revisions and tree directories and makes anonymous requests only after submission. API limits and CORS can reduce coverage. GitHub, ZIP and folder analyses allow source previews during the current session. Choose Replace ZIP to discard the active session immediately, even if the next ZIP is invalid. Clear session, page exit and reload discard the active analysis.

An old workspace link opens the launcher with a message and the input choices. Login, recovery, dashboard and callback routes also return to the launcher. The client removes the previous URL and does not exchange credentials or retrieve a snapshot. A hosting server can receive the original path and query on the initial navigation. Avoid putting secrets in links.

## Architecture preview during analysis

After indexing, the preview groups supported source paths under their common folder. Select a node with a click, Enter or Space to see its parsed, skipped and pending counts. Once the worker verifies an import between two displayed groups, use Linked groups to see its direction. Both ends must parse successfully. Preview pages cover all groups, with up to three example paths per group. Sparse import counts avoid reserving a matrix for every possible pair.

Fast scans may go straight to the final workspace before the browser paints intermediate frames. The completed workspace retains the existing 2D and 3D views. Preview selections are temporary. No preview is saved or added to exports. Run `node progressive.check.mjs` from frontend/browser to step through captured analysis messages in a browser test.

## Explore a module on demand

After analysis, select **Explore module** on the Architecture toolbar at the root, inside a folder or on a file. Use a diagram node or its matching list entry to drill down. Switch between 2D and 3D without leaving the current level.

- **Contents** lists direct children. **Definitions** on a folder searches parsed definitions below that folder. On a file it starts with top-level definitions.
- **Imports** shows the selected file's resolved file dependencies. **Members** opens nested definitions. **Calls** follows recorded callers and callees. Repeated and recursive calls keep their individual citations. Unresolved targets have no arrow.
- Filter a level by path, name or displayed detail. Page size responds to available width and display mode. Use the breadcrumb, Up, Back and Forward to navigate. Close explorer returns to the original architecture selection.
- Choose **Inspect definition** or an evidence line to open the file panel. GitHub, ZIP and folder sessions support source excerpts. Portable sessions contain analysis metadata only. **Return to architecture** returns to the explorer.

The explorer uses existing static evidence. It builds a view when you open it and does not fetch skipped files or run repository code. Initial parsing is unchanged. Clearing the tab's session discards navigation state. Run `node modules.check.mjs` from frontend/browser to exercise the explorer in a real browser.

## Phase 34 navigation

Focus view expands the map inside the tab. Escape leaves focus. Fullscreen uses the browser fullscreen API when available. More nodes increases density on wider screens. In 3D, zoom in to reveal additional metadata or select a branch to inspect the next level. Save SVG downloads the visible diagram with labels and is disabled in list mode. Treat saved diagrams as repository information.

Use All reachable in Change impact for incremental reverse traversal. A matching HTTP method and path can open a possible route in Workflow. Return to request restores the original steps. These links are static candidates. Review the change brief in Contributor guide before editing.

Open repository search above the selected source to find definitions or callers across files. Source search reads parsed sources in a dedicated worker and returns line locations only. Protected previews and portable sessions do not participate in text search. Continuous view uses unwrapped lines. The default excerpt retains wrapping and line jumps. Full Markdown sections and portable exports can use significant memory.

Run node phase34.check.mjs after building to exercise interactive controls and local-only search in Chrome.

## Reading the architecture views

Use **2D**, **3D** or **List** in the standard map, cluster view or module explorer. List uses the same current level and pagination as the graph. Open a file or folder row to navigate. In the cluster list, select a row and use **Expand group** or **Open file**. The display choice lasts for the current workspace.

In cluster diagrams, **Incoming** shows other groups importing from the selection. **Outgoing** shows the groups it imports from. **All links** restores every visible connection. These controls filter the drawing only. Counts, source evidence and the list still describe the complete level. Select a group with Enter or Space. Use Left, Right, Home or End on a focused cluster node to change selection. When the inspector stacks below the map, use **View details** and **Back to map** to move between them.

## Large architecture graphs

After analysis, open **Clusters** from the architecture toolbar. This view opens automatically at 500 parsed files or 2,000 resolved import citations. Use **Standard map** to return. These thresholds only change the initial view.

- **Folders** groups adjacent paths, combining wide directories into ranges. **Import proximity** follows resolved imports in either direction, then divides that traversal into groups. These groups are navigation aids, not detected services. Switching grouping starts at the repository root.
- Select a group in 2D or 3D. Use **Expand group** to drill down, **Collapse** or a breadcrumb to return, and **Open file** for the module explorer. Search covers the current level. Page through all matching paths five at a time.
- The group count adapts to the available width and density setting. Connectors represent observed imports between visible groups. Arrows show import direction. Select an internal, incoming, outgoing or outside count to page through the underlying source references. Outside counts include imports crossing the current level in either direction.
- Counts cover the parsed graph only. Skipped files and unresolved imports can leave gaps. Clustering uses the current analysis in memory and requires no further downloads, keys or saved state.

## GitHub coverage and local recovery

ARCHON tries the ZIP for the selected commit first. If the browser cannot download it, ARCHON obtains the file tree and reads eligible sources from raw.githubusercontent.com at that same commit. The first request probes access. After a successful read, files larger than 1 MiB are fetched individually. Small file batches contain up to four files, or two if the browser reports at most 4 GiB of memory or two logical processors. The browser compares each raw file with its expected length and Git blob ID. No repository code is executed.

If GitHub truncates its recursive tree, ARCHON tries the individual directories at the same commit. Inaccessible directories can still leave partial coverage. REST fallback uses the remaining reported quota. Repeated raw failures switch retrieval to REST. Denial or throttling stops further raw requests. There is no ARCHON wall-clock deadline. Use Cancel to stop a slow or stalled scan.

The notice above the map counts files successfully read via raw and REST requests. Some may still be skipped during parsing. When coverage is partial, inspect the file list or switch to a local ZIP or folder. Anonymous requests disclose the IP, repository and requested paths to GitHub. Local inputs do not contact GitHub. ARCHON does not save a repository cache, history, credentials or analysis in browser storage.

### Phase 33 analysis

The browser worker checks supported manifests before resolving imports. Local ZIP, folder and GitHub archive inputs support package.json, requirements.txt, pyproject.toml, pom.xml, Gradle, Cargo, Go modules, Composer, Gemfile, pubspec.yaml, .csproj, Package.swift and CMakeLists.txt. The technology catalog recognizes selected dependencies. This is static declaration matching, not package installation or build evaluation. Strict JSON tsconfig/jsconfig paths and unique local package entry files can resolve aliases. GitHub tree fallback skips extra manifest downloads and example files.

Project structure evidence includes entry-point candidates, inheritance, middleware arguments, typed FastAPI handler hints, protocol declarations and exact method/path matches. Unique literal Express mounts and same-file FastAPI prefixes can qualify routes. Runtime configuration, generated routers and custom loaders can leave gaps. Check source references before relying on a relationship.

The data map reads supported patterns from SQLAlchemy, SQL CREATE TABLE, Prisma, Django, JPA, Mongoose, Sequelize, TypeORM and .NET table annotations. Non-SQL model names may be logical identifiers. Foreign keys require an explicit recognized target. The worker does not connect to a database.

Run node polyglot.check.mjs for a local Chrome worker regression covering mixed languages, large manifests, schemas, privacy and export/restore.

### Capacity and coverage

There are no application cutoffs for archive size, expanded size, folder size, entry count or eligible source count. This does not guarantee completion. The browser must hold the index, graph and evidence. GitHub downloads also require space for the commit archive or verified file snapshots. Raw responses and verification buffers can be large. A very large or malicious project can exhaust memory or take a long time. Prefer a trusted local folder for large projects.

ARCHON handles unencrypted, single-volume stored or deflated ZIP archives with UTF-8 paths, including ZIP64 offsets. The worker checks paths, overlapping ranges and the integrity of source entries. It reads the directory in windows. Sensitive paths, generated dependencies, known binary formats and non-source assets are filtered. Only assignment names from .env.example are used as setup hints. Its contents cannot be previewed. Source readers accept UTF-8 and BOM-marked UTF-16 (little or big endian). Paths are checked for unsafe components and limited to 4096 UTF-16 code units. Portable imports additionally validate directory depth.

Public GitHub inputs accept repository roots, /commit/<sha> and /tree/<branch-or-tag>[/directory]. Slash-containing refs are tried longest first. Missing candidates can consume additional GitHub API requests. Directory selection scopes the analysis to that directory, so links outside it may be unresolved. GitHub may transfer the full archive. Private projects should be opened as a local folder or ZIP.

For JavaScript and TypeScript files with syntax errors, ARCHON can recover explicit exported declaration headers as text scans. These files have incomplete call and dependency information. Review the original source before relying on recovered findings.

Run node phase35.check.mjs for local encoding checks. The optional --live argument exercises one public GitHub URL. Run node phase35.live.mjs for a separate opt-in sample benchmark. It downloads two public files per project into the test harness in memory and checks for a known declaration at a specific path in Chrome. Branches can change over time. These are smoke tests and do not measure overall accuracy.

- Python, JavaScript, JSX, TypeScript and TSX use AST-based import, code and HTTP analysis. Direct Flask decorators now include literal method lists.
- For the other named languages, the browser worker combines available Tree-sitter declarations with language-specific rules for imports, definitions and possible calls. Text rules also run for known formats without a grammar. Static path matches are estimates. External packages, aliases, overloads, generated code, dynamic dispatch and conditional imports can yield missing or incorrect links.
- The endpoint view includes literal patterns such as Spring mappings, ASP.NET attributes, Go handlers, Rust routes, PHP registrations, OpenAPI YAML operations and HTML forms. Documented routes can appear without handlers. Mounted prefixes and runtime configuration are not inferred.
- Workflows follow possible calls from definitions and linked routes. Change impact follows these edges backwards and tracks file imports separately. Declarative formats like CSS provide file references where available. A file reference alone does not imply a function call.
- Named languages are analyzed regardless of file size. Larger local files are decoded in chunks. Unknown text receives encoding and line checks plus source browsing. Findings and calls have no fixed count cutoff. The current file, syntax tree and accumulated report must fit in browser memory. Review partial coverage warnings.
- Run `node polyglot.check.mjs` from frontend/browser after building to test mixed-language ZIP analysis, portable reports, workflows and reverse impact.
- The default preview reads up to 19 lines per request, shortening very long lines after 16,384 characters. Continuous view loads one selected file in memory and renders a sliding window of lines. GitHub previews reuse the analyzed commit in the current session without another request. Clearing releases the source references and cached excerpt. Portable sessions exclude source code. Import and export have no fixed file-size cutoff. The JSON text and analysis must fit in browser memory.

Run node capacity.check.mjs and node streaming.check.mjs after building. Set ARCHON_STRESS=1 to include the 30,001-file capacity fixture.

Use Enter to submit the URL. While scanning, focus moves to Cancel. Press Enter to stop. Results focus the repository heading. Clearing returns focus to the URL input. A failed GitHub request leaves the validated URL available for a manual retry.

## Identifying the GitHub loading method

The workspace identifies a commit ZIP or tree fallback. An unreadable archive can result from browser cross-origin restrictions or network failure. For local analysis, open a ZIP or folder. GitHub requests are anonymous but reveal the requested repository and your IP address to GitHub.

After building, run `npm --prefix frontend run test:retrieval` from the root for isolated browser checks. The optional `npm --prefix frontend run test:retrieval:live` checks two fixed public files against GitHub and consumes anonymous quota. See the [Phase 23 findings](../../docs/PHASE23_RETRIEVAL.md).

## Regression checks

Run in frontend/browser after building. The browser suites use the installed Chrome or Edge executable and a temporary static server. The explicit live check uses GitHub and may hit anonymous rate limits.

```powershell
node --test session.check.mjs loaders.check.mjs
foreach ($channel in 'chrome','msedge') {
  $env:BROWSER_CHANNEL = $channel
  node runtime.check.mjs
  node hybrid.check.mjs
  node release.check.mjs
  node launcher.check.mjs
  node accuracy.check.mjs
  node inputs.check.mjs
  node evidence.check.mjs
  node check.mjs
}
Remove-Item Env:BROWSER_CHANNEL
node check.mjs --live
```

See [the Phase 7 report](../../docs/PHASE7_STATIC_RUNTIME.md) for results, constraints and recovery details.
