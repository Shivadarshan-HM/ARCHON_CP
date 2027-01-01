import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Check,
  Clock3,
  FolderGit2,
  History,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import {
  analyzeRepository,
  getDocumentationLibrary,
  getErrorMessage,
  getUsageSummary,
  getWorkspaceHistory,
  getWorkspaceSummary,
} from './services/api'
import { useAuth } from './contexts/AuthContext'
import {
  DashboardSidebar,
  type DashboardSection,
} from './components/dashboard/DashboardSidebar'
import { DashboardTopbar } from './components/dashboard/DashboardTopbar'
import { HeroSection } from './components/dashboard/HeroSection'
import { AnalyzeRepositoryPanel } from './components/dashboard/AnalyzeRepositoryPanel'
import { MetricsGrid } from './components/dashboard/MetricsGrid'
import { RecentRepositoriesTable } from './components/dashboard/RecentRepositoriesTable'
import { RecentActivityTimeline } from './components/dashboard/RecentActivityTimeline'
import { QuickActionsRow } from './components/dashboard/QuickActionsRow'
import {
  WorkspaceModals,
  type ActiveModalType,
} from './components/dashboard/WorkspaceModals'
import type {
  AnalysisHistoryItem,
  DocumentationLibraryItem,
  UsageSummaryResponse,
  WorkspaceActivityItem,
  WorkspaceRepositoryItem,
  WorkspaceSummary,
} from './types/api'

const SECTION_TITLES: Record<DashboardSection, string> = {
  home: 'OVERVIEW',
  repositories: 'REPOSITORIES',
  history: 'ANALYSIS HISTORY',
  documentation: 'DOCUMENTATION',
  'new-analysis': 'NEW ANALYSIS',
}

export default function WorkspaceHome() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [summary, setSummary] = useState<WorkspaceSummary | null>(null)
  const [usage, setUsage] = useState<UsageSummaryResponse | null>(null)
  const [usageLoading, setUsageLoading] = useState(true)
  const [usageError, setUsageError] = useState(false)

  const [history, setHistory] = useState<AnalysisHistoryItem[]>([])
  const [documentation, setDocumentation] = useState<DocumentationLibraryItem[]>([])
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [docsLoaded, setDocsLoaded] = useState(false)

  const [loading, setLoading] = useState(true)
  const [pageLoading, setPageLoading] = useState(false)
  const [busyRepository, setBusyRepository] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null)

  const section = sectionForPath(location.pathname)

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    setUsageLoading(true)
    setUsageError(false)
    setError('')

    const [summaryResult, usageResult] = await Promise.allSettled([
      getWorkspaceSummary(),
      getUsageSummary(20),
    ])

    if (summaryResult.status === 'fulfilled') {
      setSummary(summaryResult.value)
    } else {
      setError(
        getErrorMessage(
          summaryResult.reason,
          'Workspace data could not be loaded.',
        ),
      )
    }

    if (usageResult.status === 'fulfilled') {
      setUsage(usageResult.value)
    } else {
      setUsageError(true)
    }

    setLoading(false)
    setUsageLoading(false)
  }, [])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  useEffect(() => {
    if (section !== 'history' && section !== 'documentation') return
    let active = true
    setPageLoading(true)
    setError('')
    const handleError = (requestError: unknown) => {
      if (active) {
        setError(
          getErrorMessage(requestError, 'Workspace records could not be loaded.'),
        )
      }
    }

    if (section === 'history') {
      void getWorkspaceHistory()
        .then((items) => {
          if (active) {
            setHistory(items)
            setHistoryLoaded(true)
          }
        })
        .catch(handleError)
        .finally(() => {
          if (active) setPageLoading(false)
        })
    } else {
      void getDocumentationLibrary()
        .then((items) => {
          if (active) {
            setDocumentation(items)
            setDocsLoaded(true)
          }
        })
        .catch(handleError)
        .finally(() => {
          if (active) setPageLoading(false)
        })
    }

    return () => {
      active = false
    }
  }, [section])

  const ensureSearchIndex = useCallback(() => {
    if (!historyLoaded) {
      void getWorkspaceHistory()
        .then((items) => {
          setHistory(items)
          setHistoryLoaded(true)
        })
        .catch(() => {})
    }
    if (!docsLoaded) {
      void getDocumentationLibrary()
        .then((items) => {
          setDocumentation(items)
          setDocsLoaded(true)
        })
        .catch(() => {})
    }
  }, [historyLoaded, docsLoaded])

  const runAnalysis = async (url: string) => {
    if (!url.trim() || busyRepository) return
    setBusyRepository(url.trim())
    setError('')
    try {
      const { repository } = await analyzeRepository(url.trim())
      if (!repository.snapshot_id) {
        throw new Error('The analysis completed without a saved snapshot ID.')
      }
      navigate(
        `/workspace/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/${repository.snapshot_id}`,
      )
    } catch (requestError: unknown) {
      setError(
        getErrorMessage(
          requestError,
          'Repository analysis failed. Check the GitHub URL and try again.',
        ),
      )
    } finally {
      setBusyRepository('')
    }
  }

  const openRepository = (
    repository: WorkspaceRepositoryItem,
    tab?: string,
    snapshotId = repository.latest_snapshot_id,
  ) => {
    const query = tab ? `?tab=${encodeURIComponent(tab)}` : ''
    navigate(
      `/workspace/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/${snapshotId}${query}`,
    )
  }

  const openHistorySnapshot = (item: AnalysisHistoryItem) => {
    const [owner, name] = item.repository_id.split('/', 2)
    navigate(
      `/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${item.snapshot_id}`,
    )
  }

  const openDocumentation = (item: DocumentationLibraryItem) => {
    const repo = summary?.repositories.find(
      (entry) => entry.id === item.repository_id,
    )
    const snapshotId = item.snapshot_id || repo?.latest_snapshot_id
    if (!snapshotId) {
      setError('This saved document has no associated analyzed snapshot to open.')
      return
    }
    const [owner, name] = item.repository_id.split('/', 2)
    const params = new URLSearchParams({
      document_id: item.id,
      tab: 'documentation',
    })
    navigate(
      `/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${snapshotId}?${params.toString()}`,
    )
  }

  const openActivityItem = (activity: WorkspaceActivityItem) => {
    const repo = summary?.repositories.find(
      (entry) => entry.id === activity.repository_id,
    )
    const snapshotId = activity.snapshot_id || repo?.latest_snapshot_id
    if (!snapshotId) {
      navigate('/dashboard/history')
      return
    }
    const [owner, name] = activity.repository_id.split('/', 2)
    const tabParam =
      activity.kind === 'documentation_generated' ? '?tab=documentation' : ''
    navigate(
      `/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${snapshotId}${tabParam}`,
    )
  }

  const launchLatestTab = (
    tab: 'architecture' | 'ask' | 'documentation',
    emptyFallbackPath = '/dashboard/new-analysis',
  ) => {
    const latestRepo = summary?.repositories?.[0]
    if (latestRepo) {
      openRepository(latestRepo, tab)
      return
    }
    if (tab === 'documentation') {
      navigate('/dashboard/documentation')
      return
    }
    navigate(emptyFallbackPath)
  }

  const repos = (summary?.repositories ?? []).filter((repo) =>
    `${repo.full_name} ${repo.description ?? ''}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  )

  return (
    <div className="dash-shell">
      <DashboardSidebar
        section={section}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNavigateSection={(path) => navigate(path)}
        onLaunchSystemUniverse={() => launchLatestTab('architecture')}
        onLaunchAskArchon={() => launchLatestTab('ask')}
        usage={usage}
        usageLoading={usageLoading}
        usageError={usageError}
        onOpenUpgrade={() => setActiveModal('upgrade')}
        onOpenSettings={() => setActiveModal('settings')}
        onOpenHelp={() => setActiveModal('help')}
      />

      <main className="dash-main">
        <DashboardTopbar
          sectionTitle={SECTION_TITLES[section]}
          searchQuery={search}
          onSearchChange={setSearch}
          repositories={summary?.repositories ?? []}
          historyItems={history}
          documentationItems={documentation}
          recentActivity={summary?.recent_activity ?? []}
          onEnsureSearchIndex={ensureSearchIndex}
          onOpenRepository={(repo) => openRepository(repo)}
          onOpenHistory={openHistorySnapshot}
          onOpenDocumentation={openDocumentation}
          onNewAnalysis={() => navigate('/dashboard/new-analysis')}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          formatRelative={formatRelative}
        />

        <div className="dash-content">
          {error && (
            <div className="dash-error-banner" role="alert">
              <X size={15} aria-hidden="true" />
              <span>{error}</span>
              <button
                type="button"
                className="dash-error-dismiss"
                onClick={() => setError('')}
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {section === 'home' && (
            <>
              <HeroSection workspaceName={summary?.workspace_name} />

              <AnalyzeRepositoryPanel
                busyRepository={busyRepository}
                onAnalyze={runAnalysis}
              />

              {!loading && !summary ? (
                <WorkspaceUnavailable onRetry={() => void loadDashboard()} />
              ) : (
                <>
                  <MetricsGrid summary={summary} loading={loading} />

                  <div className="dash-split-grid">
                    <RecentRepositoriesTable
                      repositories={summary?.repositories ?? []}
                      loading={loading}
                      busyRepository={busyRepository}
                      onOpenRepository={openRepository}
                      onReanalyze={(repo) => void runAnalysis(repo.url)}
                      onViewAll={() => navigate('/dashboard/repositories')}
                      onStartFirst={() =>
                        document.getElementById('repository-url')?.focus()
                      }
                      formatRelative={formatRelative}
                      formatDate={formatDate}
                    />

                    <RecentActivityTimeline
                      items={summary?.recent_activity ?? []}
                      loading={loading}
                      onOpenActivity={openActivityItem}
                      onViewHistory={() => navigate('/dashboard/history')}
                      formatRelative={formatRelative}
                      formatDate={formatDate}
                    />
                  </div>
                </>
              )}

              <QuickActionsRow
                onAnalyze={() => navigate('/dashboard/new-analysis')}
                onGenerateDocs={() => launchLatestTab('documentation')}
                onAskArchon={() => launchLatestTab('ask')}
                onExploreUniverse={() => launchLatestTab('architecture')}
              />
            </>
          )}

          {section === 'repositories' &&
            (loading ? (
              <InlineLoading text="Loading workspace repositories…" />
            ) : summary ? (
              <RepositoriesSection
                repositories={repos}
                search={search}
                setSearch={setSearch}
                busyRepository={busyRepository}
                onOpen={(repo) => openRepository(repo)}
                onReanalyze={(repo) => void runAnalysis(repo.url)}
              />
            ) : (
              <WorkspaceUnavailable onRetry={() => void loadDashboard()} />
            ))}

          {section === 'new-analysis' && (
            <NewAnalysisSection
              busyRepository={busyRepository}
              onAnalyze={runAnalysis}
            />
          )}

          {section === 'history' && (
            <HistorySection
              items={history}
              loading={pageLoading}
              onOpen={openHistorySnapshot}
            />
          )}

          {section === 'documentation' && (
            <DocumentationSection
              items={documentation}
              loading={pageLoading}
              onOpen={openDocumentation}
            />
          )}
        </div>
      </main>

      <WorkspaceModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        userEmail={user?.email || 'developer@archon'}
        workspaceName={summary?.workspace_name || 'Personal Workspace'}
        usage={usage}
      />
    </div>
  )
}

function RepositoriesSection({
  repositories,
  search,
  setSearch,
  busyRepository,
  onOpen,
  onReanalyze,
}: {
  repositories: WorkspaceRepositoryItem[]
  search: string
  setSearch: (value: string) => void
  busyRepository: string
  onOpen: (repository: WorkspaceRepositoryItem) => void
  onReanalyze: (repository: WorkspaceRepositoryItem) => void
}) {
  return (
    <>
      <header className="workspace-page-heading">
        <span className="dash-eyebrow">REPOSITORY LIBRARY</span>
        <h1>Repositories</h1>
        <p>Open a saved analysis or explicitly create a new snapshot.</p>
      </header>
      <label className="home-search">
        <Search size={15} />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search repositories"
          aria-label="Search repositories"
        />
      </label>
      {repositories.length ? (
        <div className="repository-grid">
          {repositories.map((repository) => (
            <RepositoryCard
              key={repository.id}
              repository={repository}
              onOpen={onOpen}
              onReanalyze={onReanalyze}
              busyRepository={busyRepository}
            />
          ))}
        </div>
      ) : (
        <div className="home-empty-state">
          <span>
            <FolderGit2 size={20} />
          </span>
          <strong>
            {search ? 'No matching repositories' : 'Your repository library is empty'}
          </strong>
          <p>
            {search
              ? 'Try a shorter repository name or owner.'
              : 'Repositories appear here after a successful analysis.'}
          </p>
        </div>
      )}
    </>
  )
}

function NewAnalysisSection({
  busyRepository,
  onAnalyze,
}: {
  busyRepository: string
  onAnalyze: (url: string) => void
}) {
  return (
    <>
      <header className="workspace-page-heading">
        <span className="dash-eyebrow">NEW ANALYSIS</span>
        <h1>Add a repository</h1>
        <p>
          Start an explicit analysis of a public or private GitHub repository. Opening a
          saved project never triggers analysis.
        </p>
      </header>
      <div style={{ maxWidth: 860 }}>
        <AnalyzeRepositoryPanel
          busyRepository={busyRepository}
          onAnalyze={onAnalyze}
          title="GitHub Repository URL"
          description="Use the canonical GitHub repository link."
          inputId="new-analysis-repository-url"
        />
      </div>
    </>
  )
}

function HistorySection({
  items,
  loading,
  onOpen,
}: {
  items: AnalysisHistoryItem[]
  loading: boolean
  onOpen: (item: AnalysisHistoryItem) => void
}) {
  return (
    <>
      <header className="workspace-page-heading">
        <span className="dash-eyebrow">ANALYSIS HISTORY</span>
        <h1>Saved snapshots</h1>
        <p>
          Each row is a persisted analysis run. Repeated content can share cached work
          while retaining a separate snapshot identity.
        </p>
      </header>
      {loading ? (
        <InlineLoading text="Loading saved snapshots…" />
      ) : items.length ? (
        <div className="history-table-wrap">
          <table className="workspace-table">
            <thead>
              <tr>
                <th>Repository</th>
                <th>Analyzed</th>
                <th>Snapshot</th>
                <th>Commit</th>
                <th>Status</th>
                <th>Parser</th>
                <th>Docs</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.snapshot_id}>
                  <td>
                    <strong>{item.full_name}</strong>
                    <small>
                      {item.total_file_count} files · {item.source_file_count} source
                    </small>
                  </td>
                  <td>{formatDate(item.analyzed_at)}</td>
                  <td>
                    <code title={item.fingerprint}>
                      {item.snapshot_id.slice(0, 12)}
                    </code>
                  </td>
                  <td>
                    <code>
                      {item.commit_sha ? item.commit_sha.slice(0, 12) : 'Unavailable'}
                    </code>
                  </td>
                  <td>
                    <span
                      className={`dash-status-badge ${
                        item.status === 'completed' ? 'is-completed' : 'is-failed'
                      }`}
                    >
                      {item.status === 'completed' ? 'Completed' : 'Failed'}
                    </span>
                  </td>
                  <td>
                    <code>{item.parser_version}</code>
                  </td>
                  <td>
                    {item.documentation_available ? (
                      <span className="doc-available">
                        <Check size={13} /> v{item.documentation_version}
                      </span>
                    ) : (
                      <span className="status-muted">Not generated</span>
                    )}
                  </td>
                  <td>
                    <button
                      className="home-row-action"
                      type="button"
                      onClick={() => onOpen(item)}
                    >
                      Open snapshot <ArrowRight size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="home-empty-state">
          <span>
            <History size={20} />
          </span>
          <strong>No analysis snapshots</strong>
          <p>
            A successful repository analysis creates a snapshot that can be reopened here.
          </p>
        </div>
      )}
    </>
  )
}

function DocumentationSection({
  items,
  loading,
  onOpen,
}: {
  items: DocumentationLibraryItem[]
  loading: boolean
  onOpen: (item: DocumentationLibraryItem) => void
}) {
  const completed = items.filter(
    (item) => item.status === 'completed' && item.document_count > 0,
  )
  return (
    <>
      <header className="workspace-page-heading">
        <span className="dash-eyebrow">DOCUMENTATION LIBRARY</span>
        <h1>Generated documentation</h1>
        <p>
          Reopen persisted documentation and the Knowledge Wiki for its analyzed
          repository.
        </p>
      </header>
      {loading ? (
        <InlineLoading text="Loading persisted documentation…" />
      ) : completed.length ? (
        <div className="documentation-library">
          {completed.map((item) => (
            <article className="documentation-card" key={item.id}>
              <div className="documentation-card-icon">
                <BookOpen size={18} />
              </div>
              <div className="documentation-card-content">
                <div className="documentation-card-title">
                  <strong>{item.repository_name}</strong>
                  <span className="dash-status-badge is-completed">Completed</span>
                </div>
                <p>
                  {item.document_count} documents · updated {formatDate(item.updated_at)}
                </p>
                <div className="document-name-list">
                  {item.document_names.slice(0, 4).map((name) => (
                    <code key={name}>{name}</code>
                  ))}
                  {item.document_names.length > 4 && (
                    <small>+{item.document_names.length - 4} more</small>
                  )}
                </div>
                <small className="documentation-version">
                  Documentation pipeline {item.documentation_version || 'unknown'}
                  {item.snapshot_id
                    ? ` · snapshot ${item.snapshot_id.slice(0, 12)}`
                    : ' · legacy snapshot association unavailable'}
                </small>
              </div>
              <button
                className="dash-cta-btn"
                type="button"
                onClick={() => onOpen(item)}
              >
                Open Wiki <ArrowRight size={14} />
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="home-empty-state">
          <span>
            <BookOpen size={20} />
          </span>
          <strong>No generated documentation</strong>
          <p>
            Documentation projects appear here after they have been generated and saved
            for a repository snapshot.
          </p>
        </div>
      )}
    </>
  )
}

function RepositoryCard({
  repository,
  onOpen,
  onReanalyze,
  busyRepository = '',
}: {
  repository: WorkspaceRepositoryItem
  onOpen: (repository: WorkspaceRepositoryItem) => void
  onReanalyze: (repository: WorkspaceRepositoryItem) => void
  busyRepository?: string
}) {
  const busy = busyRepository === repository.url
  return (
    <article className="repository-card">
      <div className="repository-card-top">
        <div className="repository-icon">
          <FolderGit2 size={17} />
        </div>
        <span
          className={`dash-status-badge ${
            repository.analysis_status === 'completed' ? 'is-completed' : 'is-failed'
          }`}
        >
          {repository.analysis_status === 'completed' ? 'Analyzed' : 'Failed'}
        </span>
      </div>
      <div className="repository-card-title">
        <strong>{repository.name}</strong>
        <span>{repository.owner}</span>
      </div>
      <p className="repository-description">
        {repository.description || 'No repository description provided.'}
      </p>
      <div className="repository-meta">
        <span>
          <Clock3 size={12} /> {formatDate(repository.analyzed_at)}
        </span>
        <code>
          {repository.latest_commit_sha
            ? repository.latest_commit_sha.slice(0, 10)
            : `snapshot ${repository.latest_snapshot_id.slice(0, 8)}`}
        </code>
      </div>
      <div className="repository-card-status">
        <span>
          {repository.snapshot_count} saved{' '}
          {repository.snapshot_count === 1 ? 'snapshot' : 'snapshots'}
        </span>
        <span
          className={
            repository.documentation_available ? 'doc-available' : 'status-muted'
          }
        >
          {repository.documentation_available
            ? 'Documentation available'
            : 'No documentation'}
        </span>
      </div>
      <div className="repository-card-actions">
        <button
          className="dash-cta-btn"
          style={{ flex: 1 }}
          type="button"
          onClick={() => onOpen(repository)}
        >
          Open workspace <ArrowRight size={14} />
        </button>
        <button
          className="dash-icon-btn"
          type="button"
          disabled={Boolean(busyRepository)}
          onClick={() => onReanalyze(repository)}
          aria-label={`Reanalyze ${repository.full_name}`}
          title={busy ? 'Analyzing…' : 'Create a new analysis snapshot'}
        >
          <RefreshCw className={busy ? 'spin' : ''} size={14} />
        </button>
      </div>
    </article>
  )
}

function InlineLoading({ text }: { text: string }) {
  return (
    <div className="home-loading">
      <RefreshCw size={15} className="spin" />
      <span>{text}</span>
    </div>
  )
}

function WorkspaceUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dash-panel dash-empty-box">
      <span className="dash-eyebrow">PERSISTED WORKSPACE</span>
      <strong>Workspace data is unavailable</strong>
      <p>
        ARCHON could not load persisted repository records. Check that the backend is
        running and try again.
      </p>
      <button type="button" className="dash-secondary-btn" onClick={onRetry}>
        <RefreshCw size={13} />
        <span>Retry</span>
      </button>
    </div>
  )
}

function sectionForPath(path: string): DashboardSection {
  if (path.endsWith('/repositories')) return 'repositories'
  if (path.endsWith('/history')) return 'history'
  if (path.endsWith('/documentation')) return 'documentation'
  if (path.endsWith('/new-analysis')) return 'new-analysis'
  return 'home'
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function formatRelative(value: string) {
  const timestamp = new Date(value).getTime()
  if (Number.isNaN(timestamp)) return value
  const diffMs = Math.max(0, Date.now() - timestamp)
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  return formatDate(value)
}
