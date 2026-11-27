# ARCHON Workspace Dashboard UX Plan

## Audit summary

### Current frontend

- `/` renders the existing landing page. Its Launch Dashboard actions navigate to `/dashboard`.
- `/dashboard` currently renders `Workspace`. With no in-memory repository selected, it shows only the GitHub URL submission screen. It is not a persistent workspace home.
- `Workspace` analyzes a repository and then immediately requests documentation. Opening a repository cannot restore it from persistence, and the “re-analyze” action is tied to the current form flow.
- The active repository, selected page, and current documentation live only in React state. A page reload loses that context.
- The landing page contains a separate illustrative dashboard with sample repositories and simulated analysis. It is presentation content, not the persisted product workspace; it must not populate the new dashboard.

### Current backend and SQLite

- `repository_analyses` stores one latest metadata JSON row per repository identity.
- `repository_snapshots` stores source and metadata by `(repository_id, fingerprint)`. `INSERT OR REPLACE` means analyzing identical archive bytes updates the existing row, so there is no independent analysis-event identity.
- The per-repository history endpoint returns a content fingerprint and cache metrics, but there is no repository library endpoint, global history endpoint, or snapshot detail endpoint.
- `documentation` persists generated files and wiki JSON, but has no list/library API and no explicit snapshot association.
- Source and Q&A routes select the latest repository snapshot implicitly. A user cannot request evidence from a selected older snapshot.
- Existing persisted fields do not include Git commit SHA. It will remain unknown unless supplied by a repository API response; an archive fingerprint will be labeled as a snapshot identifier, never as a commit SHA.

## Architecture and behavior decisions

1. Preserve `/` as the current landing page and preserve its Launch Dashboard CTA. Make `/dashboard` the workspace home, with subroutes for repository library, history, documentation, and new analysis.
2. Use `/workspace/{owner}/{repository}/{snapshot_id}` for repository-specific workspaces. The snapshot ID stays in the route so refreshes, links, and back/forward navigation preserve the selected context.
3. Keep repository identity canonicalized by GitHub's `full_name`. Give each successful explicit analysis run a new UUID snapshot ID, even when its content fingerprint matches a previous run. The existing content fingerprint still allows parser results and generated documentation to be reused; it does not replace snapshot identity.
4. Add a new `analysis_snapshots` table and migrate existing `repository_snapshots` rows into it once. Retain old routes and response fields where possible; add new nullable fields and endpoints rather than breaking current clients.
5. Derive dashboard counts, repository cards, documentation availability, and activity only from persisted analysis snapshots and completed documentation rows. Failed requests show an in-session error; they are not presented later as persisted failures because there is no durable failure record today.
6. Add nullable documentation-to-snapshot association and source fingerprint fields. Existing documentation rows remain available with unknown snapshot association; the interface will not assign them to a specific historical analysis without matching evidence.
7. Opening a repository or snapshot only reads persisted data. Analysis and documentation generation occur only after an explicit user action. “Reanalyze” creates a new snapshot; it does not silently replace or delete the selected historical snapshot.
8. Keep the existing advanced repository intelligence views, while making Overview, System Universe, Knowledge Wiki, Ask ARCHON, and Deep Research the primary workspace navigation.

## Implementation phases

### Phase A — Persistence and API

- Migrate legacy snapshot rows to stable snapshot IDs without removing existing source or metadata.
- Save one new snapshot row for each successful analysis request; retain content-addressed parser cache behavior.
- Add workspace summary, repository list, global history, snapshot detail, and documentation library APIs.
- Associate newly generated documentation with its source fingerprint and selected snapshot. Keep legacy documentation addressable.
- Thread optional `snapshot_id` through repository context, source excerpts, and Q&A so historic pages use the selected analysis.
- Add backend tests for migration, duplicate-content analysis events, repository deduplication, activity/library accuracy, snapshot reads, and legacy API compatibility.

### Phase B — Workspace routes and screens

- Add a dashboard shell with persisted Home, Repositories, History, Documentation, and New Analysis views.
- Add a searchable repository library with explicit Open and Reanalyze actions.
- Add a snapshot history screen with timestamp, ID, status, parser version, documentation availability, and commit SHA only when present.
- Add a real documentation library that opens the persisted wiki for its repository/snapshot.
- Convert the existing repository workspace to load by route and snapshot. Provide explicit analysis/documentation actions; opening a route must not call GitHub or generate documentation.
- Keep existing advanced intelligence tabs reachable and bind them to the route-selected snapshot.
- Add loading, empty, unavailable, and error states, including a visible wiki fallback when no generated wiki exists.

### Phase C — Verification and delivery

- Run backend tests, frontend lint, graph tests, and production build.
- Exercise the persisted API with synthetic repositories and multiple snapshots, including two explicit analyses of identical archive bytes.
- Use the running app to check desktop, laptop, tablet, and mobile layouts and the previously blank wiki state.
- Capture workspace home and global history screenshots under `docs/screenshots/`.
- Record implemented behavior, actual test outputs, and limitations in `docs/WORKSPACE_DASHBOARD_IMPLEMENTATION_REPORT.md`.

## Acceptance checklist

- [ ] Dashboard opens as a workspace home without submitting a repository URL.
- [ ] Existing landing page and Launch Dashboard CTA remain available.
- [ ] New repository analysis is available from Home and New Analysis.
- [ ] Repository identity is unique; repeated analysis creates a distinct immutable snapshot identity.
- [ ] Repository library, history, and documentation library are backed by persisted data.
- [ ] Opening a repository/snapshot does not reanalyze it.
- [ ] Reanalyze explicitly creates a new snapshot without replacing history.
- [ ] Historic source and Q&A use the selected snapshot.
- [ ] Workspace primary navigation includes Overview, System Universe, Knowledge Wiki, Ask ARCHON, and Deep Research.
- [ ] Wiki has useful loading, error, and empty states instead of a blank page.
- [ ] 1440, 1024, 768, and 390 pixel layouts are inspected; screenshots are saved.
- [ ] Backend tests, frontend lint, graph tests, and build results are recorded truthfully.

## Known risks to resolve during implementation

- Existing local databases may contain only one row per repository/content fingerprint. Migration can preserve those rows, but analyses overwritten before this feature cannot be recovered.
- The configured GitHub integration does not currently provide a commit SHA, so SHA display is optional and may be unavailable.
- Documentation can be reused by content fingerprint. For legacy rows without a snapshot link, the library can identify the repository but cannot claim an exact historical snapshot association.
- The workspace has no authentication or per-user boundary. The dashboard represents the local SQLite workspace shared by this installation.
