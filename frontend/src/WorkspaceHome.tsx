import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Activity, ArrowRight, BookOpen, Boxes, Check, Clock3, FileText, FolderGit2,
  Github, History, Plus, RefreshCw, Search, X,
} from 'lucide-react'
import {
  analyzeRepository, getDocumentationLibrary, getErrorMessage,
  getWorkspaceHistory, getWorkspaceSummary,
} from './services/api'
import { UserMenu } from './components/auth/UserMenu'
import type {
  AnalysisHistoryItem, DocumentationLibraryItem, WorkspaceActivityItem,
  WorkspaceRepositoryItem, WorkspaceSummary,
} from './types/api'

type DashboardSection = 'home' | 'repositories' | 'history' | 'documentation' | 'new-analysis'

const navigation: { id: DashboardSection; label: string; icon: typeof Boxes; path: string }[] = [
  { id: 'home', label: 'Overview', icon: Boxes, path: '/dashboard' },
  { id: 'repositories', label: 'Repositories', icon: FolderGit2, path: '/dashboard/repositories' },
  { id: 'history', label: 'Analysis history', icon: History, path: '/dashboard/history' },
  { id: 'documentation', label: 'Documentation', icon: BookOpen, path: '/dashboard/documentation' },
  { id: 'new-analysis', label: 'New analysis', icon: Plus, path: '/dashboard/new-analysis' },
]

export default function WorkspaceHome() {
  const location = useLocation()
  const navigate = useNavigate()
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null)
  const [history, setHistory] = useState<AnalysisHistoryItem[]>([])
  const [documentation, setDocumentation] = useState<DocumentationLibraryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [pageLoading, setPageLoading] = useState(false)
  const [busyRepository, setBusyRepository] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const section = sectionForPath(location.pathname)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void getWorkspaceSummary()
      .then((result) => { if (active) setSummary(result) })
      .catch((requestError: unknown) => { if (active) setError(getErrorMessage(requestError, 'Workspace data could not be loaded.')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (section !== 'history' && section !== 'documentation') return
    let active = true
    setPageLoading(true)
    setError('')
    const handleError = (requestError: unknown) => {
      if (active) setError(getErrorMessage(requestError, 'Workspace records could not be loaded.'))
    }
    if (section === 'history') {
      void getWorkspaceHistory()
        .then((items) => { if (active) setHistory(items) })
        .catch(handleError)
        .finally(() => { if (active) setPageLoading(false) })
    } else {
      void getDocumentationLibrary()
        .then((items) => { if (active) setDocumentation(items) })
        .catch(handleError)
        .finally(() => { if (active) setPageLoading(false) })
    }
    return () => { active = false }
  }, [section])

  const runAnalysis = async (url: string) => {
    if (!url.trim() || busyRepository) return
    setBusyRepository(url.trim())
    setError('')
    try {
      const { repository } = await analyzeRepository(url.trim())
      if (!repository.snapshot_id) throw new Error('The analysis completed without a saved snapshot ID.')
      navigate(`/workspace/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/${repository.snapshot_id}`)
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError, 'Repository analysis failed. Check the public GitHub URL and try again.'))
    } finally {
      setBusyRepository('')
    }
  }

  const runReanalysis = (repository: WorkspaceRepositoryItem) => runAnalysis(repository.url)
  const openRepository = (repository: WorkspaceRepositoryItem, snapshotId = repository.latest_snapshot_id) => {
    navigate(`/workspace/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/${snapshotId}`)
  }
  const openHistorySnapshot = (item: AnalysisHistoryItem) => {
    const [owner, name] = item.repository_id.split('/', 2)
    navigate(`/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${item.snapshot_id}`)
  }
  const openDocumentation = (item: DocumentationLibraryItem) => {
    const repo = summary?.repositories.find((entry) => entry.id === item.repository_id)
    const snapshotId = item.snapshot_id || repo?.latest_snapshot_id
    if (!snapshotId) {
      setError('This saved document has no associated analyzed snapshot to open.')
      return
    }
    const [owner, name] = item.repository_id.split('/', 2)
    const params = new URLSearchParams({ document_id: item.id, tab: 'documentation' })
    navigate(`/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${snapshotId}?${params.toString()}`)
  }

  const repos = (summary?.repositories ?? []).filter((repo) =>
    `${repo.full_name} ${repo.description ?? ''}`.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="home-shell">
      <aside className="home-sidebar">
        <button className="home-brand" type="button" onClick={() => navigate('/dashboard')} aria-label="ARCHON workspace home">
          <span className="brand-mark">A</span><span>ARCHON</span>
        </button>
        <div className="home-nav-label">WORKSPACE</div>
        <nav className="home-navigation" aria-label="Workspace pages">
          {navigation.map(({ id, label, icon: Icon, path }) => (
            <button key={id} type="button" className={section === id ? 'active' : ''} onClick={() => navigate(path)}>
              <Icon size={16} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="home-sidebar-footer">
          <span>LOCAL WORKSPACE</span>
          <small>Saved in this ARCHON instance</small>
        </div>
      </aside>

      <main className="home-main">
        <header className="home-topbar">
          <div className="home-crumb"><span>ARCHON</span><span>/</span><strong>{sectionTitle(section)}</strong></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button className="home-header-action" type="button" onClick={() => navigate('/dashboard/new-analysis')}>
              <Plus size={15} /> New analysis
            </button>
            <UserMenu />
          </div>
        </header>

        <div className="home-content">
          {error && <div className="home-error" role="alert"><X size={15} />{error}<button type="button" onClick={() => setError('')} aria-label="Dismiss error"><X size={13} /></button></div>}
          {loading && <div className="home-loading"><RefreshCw size={15} className="spin" /> Loading saved workspace…</div>}
          {!loading && section === 'home' && (summary ? <HomeSection summary={summary} busyRepository={busyRepository} onAnalyze={runAnalysis} onOpenRepository={openRepository} onReanalyze={runReanalysis} onOpenHistory={() => navigate('/dashboard/history')} onOpenDocumentation={() => navigate('/dashboard/documentation')} /> : <WorkspaceUnavailable />)}
          {!loading && section === 'repositories' && (summary ? <RepositoriesSection repositories={repos} search={search} setSearch={setSearch} busyRepository={busyRepository} onOpen={openRepository} onReanalyze={runReanalysis} /> : <WorkspaceUnavailable />)}
          {!loading && section === 'new-analysis' && <NewAnalysisSection busyRepository={busyRepository} onAnalyze={runAnalysis} />}
          {!loading && section === 'history' && <HistorySection items={history} loading={pageLoading} onOpen={openHistorySnapshot} />}
          {!loading && section === 'documentation' && <DocumentationSection items={documentation} loading={pageLoading} onOpen={openDocumentation} />}
          {!loading && section !== 'home' && section !== 'repositories' && section !== 'new-analysis' && section !== 'history' && section !== 'documentation' && <HomeSection summary={summary} busyRepository={busyRepository} onAnalyze={runAnalysis} onOpenRepository={openRepository} onReanalyze={runReanalysis} onOpenHistory={() => navigate('/dashboard/history')} onOpenDocumentation={() => navigate('/dashboard/documentation')} />}
        </div>
      </main>
    </div>
  )
}

function HomeSection({ summary, busyRepository, onAnalyze, onOpenRepository, onReanalyze, onOpenHistory, onOpenDocumentation }: {
  summary: WorkspaceSummary | null
  busyRepository: string
  onAnalyze: (url: string) => void
  onOpenRepository: (repository: WorkspaceRepositoryItem) => void
  onReanalyze: (repository: WorkspaceRepositoryItem) => void
  onOpenHistory: () => void
  onOpenDocumentation: () => void
}) {
  if (!summary) return <WorkspaceUnavailable />
  const repositories = summary?.repositories ?? []
  return <>
    <section className="home-welcome">
      <div><span className="home-eyebrow">{summary?.workspace_name?.toUpperCase() || 'DEVELOPER WORKSPACE'}</span><h1>Welcome to ARCHON</h1><p>Your analyzed repositories, saved snapshots, and generated documentation live here.</p></div>
      <div className="home-welcome-mark" aria-hidden="true"><Boxes size={27} /><span>REPOSITORY<br />INTELLIGENCE</span></div>
    </section>

    <section className="home-analyze-panel" aria-labelledby="home-analyze-title">
      <div className="home-panel-heading"><div><span className="home-eyebrow">START SOMETHING NEW</span><h2 id="home-analyze-title">Analyze a repository</h2><p>Connect a public GitHub repository to create a saved analysis snapshot.</p></div><Github size={20} /></div>
      <AnalysisForm busyRepository={busyRepository} onAnalyze={onAnalyze} />
    </section>

    <section className="home-stats" aria-label="Persisted workspace totals">
      <StatBlock icon={<FolderGit2 size={16} />} label="Repositories" value={summary?.unique_repository_count ?? 0} />
      <StatBlock icon={<History size={16} />} label="Analysis snapshots" value={summary?.analysis_snapshot_count ?? 0} />
      <StatBlock icon={<BookOpen size={16} />} label="Documentation projects" value={summary?.documentation_project_count ?? 0} />
    </section>

    {repositories.length === 0 && (
      <section className="home-onboarding-card" aria-label="Onboarding guidance">
        <div className="onboarding-header">
          <span className="home-eyebrow">PERSONAL WORKSPACE ONBOARDING</span>
          <h3>Getting Started with ARCHON</h3>
          <p>Your private, isolated personal workspace is provisioned. Follow these 3 steps to build your first repository intelligence map:</p>
        </div>
        <div className="onboarding-steps">
          <div className="onboarding-step">
            <div className="step-num">1</div>
            <div className="step-content">
              <strong>Connect a GitHub Repository</strong>
              <p>Enter any public repository URL in the form above or click one of the quick-start suggestions.</p>
            </div>
          </div>
          <div className="onboarding-step">
            <div className="step-num">2</div>
            <div className="step-content">
              <strong>Inspect Architecture & AST</strong>
              <p>Explore AST call trees, source file roles, imports, and interactive modular architecture graphs.</p>
            </div>
          </div>
          <div className="onboarding-step">
            <div className="step-num">3</div>
            <div className="step-content">
              <strong>Generate Verifiable Docs</strong>
              <p>Produce living Markdown documentation, export ZIP archives, and query Ask ARCHON with exact source line citations.</p>
            </div>
          </div>
        </div>
      </section>
    )}

    <section className="home-section-block">
      <div className="home-section-heading"><div><span className="home-eyebrow">YOUR CODEBASES</span><h2>Recent repositories</h2></div><button type="button" className="home-text-action" onClick={onOpenHistory}>Analysis history <ArrowRight size={14} /></button></div>
      {repositories.length ? <div className="repository-grid">{repositories.slice(0, 6).map((repository) => <RepositoryCard key={repository.id} repository={repository} onOpen={onOpenRepository} onReanalyze={onReanalyze} />)}</div> : <EmptyState icon={<FolderGit2 size={20} />} title="No repositories yet" description="Analyze a public GitHub repository to add the first project to this workspace." action="Start an analysis" onAction={() => document.getElementById('repository-url')?.focus()} />}
    </section>

    <section className="home-section-block activity-block">
      <div className="home-section-heading"><div><span className="home-eyebrow">PERSISTED EVENTS</span><h2>Recent activity</h2></div><button type="button" className="home-text-action" onClick={onOpenDocumentation}>Documentation library <ArrowRight size={14} /></button></div>
      {(summary?.recent_activity ?? []).length ? <ActivityList items={summary!.recent_activity.slice(0, 6)} /> : <EmptyState icon={<Activity size={20} />} title="No activity recorded" description="Completed analyses and generated documentation will appear here." />}
    </section>
  </>
}

function RepositoriesSection({ repositories, search, setSearch, busyRepository, onOpen, onReanalyze }: {
  repositories: WorkspaceRepositoryItem[]
  search: string
  setSearch: (value: string) => void
  busyRepository: string
  onOpen: (repository: WorkspaceRepositoryItem) => void
  onReanalyze: (repository: WorkspaceRepositoryItem) => void
}) {
  return <>
    <PageHeading eyebrow="REPOSITORY LIBRARY" title="Repositories" description="Open a saved analysis or explicitly create a new snapshot." />
    <label className="home-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search repositories" aria-label="Search repositories" /></label>
    {repositories.length ? <div className="repository-grid">{repositories.map((repository) => <RepositoryCard key={repository.id} repository={repository} onOpen={onOpen} onReanalyze={onReanalyze} busyRepository={busyRepository} />)}</div> : <EmptyState icon={<FolderGit2 size={20} />} title={search ? 'No matching repositories' : 'Your repository library is empty'} description={search ? 'Try a shorter name or owner.' : 'Repositories appear here after a successful analysis.'} />}
  </>
}

function NewAnalysisSection({ busyRepository, onAnalyze }: { busyRepository: string; onAnalyze: (url: string) => void }) {
  return <>
    <PageHeading eyebrow="NEW ANALYSIS" title="Add a repository" description="Start an explicit analysis of a public GitHub repository. Opening a saved project never triggers analysis." />
    <section className="home-analyze-panel new-analysis-panel"><div className="home-panel-heading"><div><span className="home-eyebrow">GITHUB SOURCE</span><h2>Repository URL</h2><p>Use the canonical public GitHub repository link.</p></div><Github size={20} /></div><AnalysisForm busyRepository={busyRepository} onAnalyze={onAnalyze} /></section>
  </>
}

function HistorySection({ items, loading, onOpen }: { items: AnalysisHistoryItem[]; loading: boolean; onOpen: (item: AnalysisHistoryItem) => void }) {
  return <>
    <PageHeading eyebrow="ANALYSIS HISTORY" title="Saved snapshots" description="Each row is a persisted analysis run. Repeated content can share cached work while retaining a separate snapshot identity." />
    {loading ? <InlineLoading text="Loading saved snapshots…" /> : items.length ? <div className="history-table-wrap"><table className="workspace-table"><thead><tr><th>Repository</th><th>Analyzed</th><th>Snapshot</th><th>Commit</th><th>Status</th><th>Parser</th><th>Docs</th><th /></tr></thead><tbody>{items.map((item) => <tr key={item.snapshot_id}><td><strong>{item.full_name}</strong><small>{item.total_file_count} files · {item.source_file_count} source</small></td><td>{formatDate(item.analyzed_at)}</td><td><code title={item.fingerprint}>{item.snapshot_id.slice(0, 12)}</code></td><td><code>{item.commit_sha ? item.commit_sha.slice(0, 12) : 'Unavailable'}</code></td><td><StatusPill status={item.status} /></td><td><code>{item.parser_version}</code></td><td>{item.documentation_available ? <span className="doc-available"><Check size={13} /> v{item.documentation_version}</span> : <span className="status-muted">Not generated</span>}</td><td><button className="home-row-action" type="button" onClick={() => onOpen(item)}>Open snapshot <ArrowRight size={13} /></button></td></tr>)}</tbody></table></div> : <EmptyState icon={<History size={20} />} title="No analysis snapshots" description="A successful repository analysis creates a snapshot that can be reopened here." />}
  </>
}

function DocumentationSection({ items, loading, onOpen }: { items: DocumentationLibraryItem[]; loading: boolean; onOpen: (item: DocumentationLibraryItem) => void }) {
  const completed = items.filter((item) => item.status === 'completed' && item.document_count > 0)
  return <>
    <PageHeading eyebrow="DOCUMENTATION LIBRARY" title="Generated documentation" description="Reopen persisted documentation and the Knowledge Wiki for its analyzed repository." />
    {loading ? <InlineLoading text="Loading persisted documentation…" /> : completed.length ? <div className="documentation-library">{completed.map((item) => <article className="documentation-card" key={item.id}><div className="documentation-card-icon"><BookOpen size={18} /></div><div className="documentation-card-content"><div className="documentation-card-title"><strong>{item.repository_name}</strong><StatusPill status="completed" /></div><p>{item.document_count} documents · updated {formatDate(item.updated_at)}</p><div className="document-name-list">{item.document_names.slice(0, 4).map((name) => <code key={name}>{name}</code>)}{item.document_names.length > 4 && <small>+{item.document_names.length - 4} more</small>}</div><small className="documentation-version">Documentation pipeline {item.documentation_version || 'unknown'}{item.snapshot_id ? ` · snapshot ${item.snapshot_id.slice(0, 12)}` : ' · legacy snapshot association unavailable'}</small></div><button className="button button-accent" type="button" onClick={() => onOpen(item)}>Open Wiki <ArrowRight size={14} /></button></article>)}</div> : <EmptyState icon={<BookOpen size={20} />} title="No generated documentation" description="Documentation projects appear here after they have been generated and saved for a repository snapshot." />}
  </>
}

function AnalysisForm({ busyRepository, onAnalyze }: { busyRepository: string; onAnalyze: (url: string) => void }) {
  const [url, setUrl] = useState('')
  const [validation, setValidation] = useState('')
  const busy = Boolean(busyRepository)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = url.trim()
    if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(value)) {
      setValidation('Enter a public repository URL in the form https://github.com/owner/repository.')
      return
    }
    setValidation('')
    onAnalyze(value)
  }
  return <form className="home-analysis-form" onSubmit={submit} aria-busy={busy}>
    <div className="home-url-field"><Github size={16} /><input id="repository-url" type="url" value={url} onChange={(event) => { setUrl(event.target.value); if (validation) setValidation('') }} placeholder="https://github.com/owner/repository" aria-label="Public GitHub repository URL" aria-invalid={Boolean(validation)} disabled={busy} /><button className="button button-accent" type="submit" disabled={busy || !url.trim()}>{busy ? <><RefreshCw className="spin" size={14} /> Analyzing</> : <>Analyze repository <ArrowRight size={14} /></>}</button></div>
    <div className="home-suggestions">
      <span className="home-suggestions-label">Quick examples:</span>
      <button type="button" className="home-suggestion-pill" onClick={() => { setUrl('https://github.com/octocat/Hello-World'); setValidation('') }}>octocat/Hello-World</button>
      <button type="button" className="home-suggestion-pill" onClick={() => { setUrl('https://github.com/pallets/flask'); setValidation('') }}>pallets/flask</button>
      <button type="button" className="home-suggestion-pill" onClick={() => { setUrl('https://github.com/fastapi/fastapi'); setValidation('') }}>fastapi/fastapi</button>
    </div>
    {validation && <p className="form-validation" role="alert">{validation}</p>}
    {busy && <p className="form-status" role="status">Analyzing and saving a repository snapshot. This may take a little while.</p>}
  </form>
}

function RepositoryCard({ repository, onOpen, onReanalyze, busyRepository = '' }: {
  repository: WorkspaceRepositoryItem
  onOpen: (repository: WorkspaceRepositoryItem) => void
  onReanalyze: (repository: WorkspaceRepositoryItem) => void
  busyRepository?: string
}) {
  const busy = busyRepository === repository.url
  return <article className="repository-card">
    <div className="repository-card-top"><div className="repository-icon"><FolderGit2 size={17} /></div><StatusPill status={repository.analysis_status} /></div>
    <div className="repository-card-title"><strong>{repository.name}</strong><span>{repository.owner}</span></div>
    <p className="repository-description">{repository.description || 'No repository description provided.'}</p>
    <div className="repository-meta"><span><Clock3 size={12} /> {formatDate(repository.analyzed_at)}</span><code>{repository.latest_commit_sha ? repository.latest_commit_sha.slice(0, 10) : `snapshot ${repository.latest_snapshot_id.slice(0, 8)}`}</code></div>
    <div className="repository-card-status"><span>{repository.snapshot_count} saved {repository.snapshot_count === 1 ? 'snapshot' : 'snapshots'}</span><span className={repository.documentation_available ? 'doc-available' : 'status-muted'}>{repository.documentation_available ? 'Documentation available' : 'No documentation'}</span></div>
    <div className="repository-card-actions"><button className="button button-accent" type="button" onClick={() => onOpen(repository)}>Open workspace <ArrowRight size={14} /></button><button className="icon-button" type="button" disabled={Boolean(busyRepository)} onClick={() => onReanalyze(repository)} aria-label={`Reanalyze ${repository.full_name}`} title={busy ? 'Analyzing…' : 'Create a new analysis snapshot'}>{busy ? <RefreshCw className="spin" size={14} /> : <RefreshCw size={14} />}</button></div>
  </article>
}

function ActivityList({ items }: { items: WorkspaceActivityItem[] }) {
  return <div className="activity-list">{items.map((item) => <div className="activity-row" key={item.id}><span className={`activity-icon ${item.kind}`} aria-hidden="true">{item.kind === 'analysis_completed' ? <Check size={14} /> : <FileText size={14} />}</span><div><strong>{item.summary}</strong><span>{item.repository_name}{item.snapshot_id ? ` · snapshot ${item.snapshot_id.slice(0, 8)}` : ''}</span></div><time dateTime={item.occurred_at}>{formatRelative(item.occurred_at)}</time></div>)}</div>
}

function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <header className="workspace-page-heading"><span className="home-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></header>
}

function StatBlock({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return <div className="home-stat"><span className="home-stat-icon">{icon}</span><span className="home-stat-label">{label}</span><strong>{value.toLocaleString()}</strong></div>
}

function StatusPill({ status }: { status: string }) {
  return <span className={`status-pill ${status === 'completed' ? 'complete' : 'failed'}`}><i />{status === 'completed' ? 'Completed' : 'Failed'}</span>
}

function EmptyState({ icon, title, description, action, onAction }: { icon: ReactNode; title: string; description: string; action?: string; onAction?: () => void }) {
  return <div className="home-empty-state"><span>{icon}</span><strong>{title}</strong><p>{description}</p>{action && onAction && <button className="button button-muted" type="button" onClick={onAction}>{action} <ArrowRight size={13} /></button>}</div>
}

function InlineLoading({ text }: { text: string }) {
  return <div className="home-loading"><RefreshCw size={15} className="spin" />{text}</div>
}

function WorkspaceUnavailable() {
  return <div className="home-unavailable"><span className="home-eyebrow">PERSISTED WORKSPACE</span><h1>Workspace data is unavailable</h1><p>ARCHON could not load persisted repository records. Check that the backend is running and try again.</p></div>
}

function sectionForPath(path: string): DashboardSection {
  if (path.endsWith('/repositories')) return 'repositories'
  if (path.endsWith('/history')) return 'history'
  if (path.endsWith('/documentation')) return 'documentation'
  if (path.endsWith('/new-analysis')) return 'new-analysis'
  return 'home'
}

function sectionTitle(section: DashboardSection) {
  return navigation.find((item) => item.id === section)?.label ?? 'Overview'
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function formatRelative(value: string) {
  const timestamp = new Date(value).getTime()
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000))
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 30) return `${days} days ago`
  return formatDate(value)
}
