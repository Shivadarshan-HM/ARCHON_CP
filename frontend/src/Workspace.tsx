import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, BookOpen, Boxes, Braces, Check, ChevronDown, ChevronRight,
  CircleHelp, Copy, Database, Download, FileCode2, FileText, Folder,
  Github, History, LayoutDashboard, MessageSquare, Network, PanelLeft,
  RefreshCw, Route, Search, Sparkles, Terminal, Upload, X,
} from 'lucide-react'
import {
  analyzeRepository, documentationDownloadUrl, generateDocumentationForSnapshot,
  getDocumentation, getDocumentationForSnapshot, getErrorMessage,
  getRepositoryHistory, getRepositorySnapshot, getSourceExcerpt, askArchon,
} from './services/api'
import type {
  AnalysisHistoryItem, ArchitectureGraph, AskArchonResponse, DependencyEdge,
  DocumentationResponse, RepositoryContext, RepositoryMetadata, SourceExcerpt,
  SourceFileAnalysis,
} from './types/api'
const SystemUniverse = lazy(() => import('./components/SystemUniverse'))
import ModularExplorer from './components/ModularExplorer'
import SourceIntelligence from './components/SourceIntelligence'
import KnowledgeWiki from './components/KnowledgeWiki'
import ExecutionFlow from './components/ExecutionFlow'
import ApiExplorer from './components/ApiExplorer'
import DatabaseExplorer from './components/DatabaseExplorer'
import OverviewView from './components/OverviewView'
import { UserMenu } from './components/auth/UserMenu'

type Tab =
  | 'overview'
  | 'architecture'
  | 'graph'
  | 'modules'
  | 'source'
  | 'flows'
  | 'api'
  | 'database'
  | 'documentation'
  | 'ask'
  | 'history'

type BusyPhase = 'idle' | 'analyzing' | 'generating'

export default function Workspace() {
  const { owner = '', repository: repositoryName = '', snapshotId = '' } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const repositoryId = `${owner}/${repositoryName}`
  const documentId = searchParams.get('document_id') || ''
  const routeTab = searchParams.get('tab') as Tab | null

  const [repository, setRepository] = useState<RepositoryMetadata | null>(null)
  const [context, setContext] = useState<RepositoryContext | null>(null)
  const [graph, setGraph] = useState<ArchitectureGraph | null>(null)
  const [source, setSource] = useState<SourceFileAnalysis[]>([])
  const [dependencies, setDependencies] = useState<DependencyEdge[]>([])
  const [documentation, setDocumentation] = useState<DocumentationResponse | null>(null)
  const [tab, setTab] = useState<Tab>(routeTab || 'architecture')
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [selectedSourceLine, setSelectedSourceLine] = useState<number | null>(null)
  const [globalSearch, setGlobalSearch] = useState('')
  const [busyPhase, setBusyPhase] = useState<BusyPhase>('idle')
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let active = true
    setLoadState('loading')
    setError('')
    setRepository(null)
    setContext(null)
    setGraph(null)
    setSource([])
    setDependencies([])
    setDocumentation(null)
    setTab(routeTab || 'architecture')

    if (!owner || !repositoryName || !snapshotId) {
      setLoadState('error')
      setError('The repository or analysis snapshot is missing from this link.')
      return () => {
        active = false
      }
    }

    // Load documentation safely without breaking the snapshot if 404
    const documentationPromise = (documentId
      ? getDocumentation(documentId)
      : getDocumentationForSnapshot(snapshotId)
    ).catch(() => null)

    void Promise.all([
      getRepositorySnapshot(repositoryId, snapshotId),
      documentationPromise,
    ])
      .then(([analysis, generated]) => {
        if (!active) return
        const metadata = analysis.repository
        setRepository(metadata)
        const nextContext = metadata.intelligence ?? null
        setContext(nextContext)
        setGraph(nextContext?.architecture ?? null)
        setSource(nextContext?.source_analysis ?? [])
        setDependencies(nextContext?.dependencies ?? [])
        setDocumentation(generated)
        setLoadState('ready')
      })
      .catch((requestError: unknown) => {
        if (!active) return
        setError(getErrorMessage(requestError, 'This saved repository snapshot could not be loaded.'))
        setLoadState('error')
      })

    return () => {
      active = false
    }
  }, [documentId, owner, repositoryId, repositoryName, routeTab, snapshotId])

  const reset = () => navigate('/dashboard')

  const reanalyze = async () => {
    if (!repository || busyPhase !== 'idle') return
    setBusyPhase('analyzing')
    setError('')
    try {
      const result = await analyzeRepository(repository.url)
      const next = result.repository
      if (!next.snapshot_id) throw new Error('The backend did not return the new analysis snapshot ID.')
      navigate(`/workspace/${next.owner}/${next.name}/${next.snapshot_id}`)
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'The repository could not be reanalyzed.'))
    } finally {
      setBusyPhase('idle')
    }
  }

  const generateDocs = async () => {
    if (!snapshotId || busyPhase !== 'idle') return
    setBusyPhase('generating')
    setError('')
    try {
      const generated = await generateDocumentationForSnapshot(snapshotId)
      setDocumentation(generated)
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Documentation could not be generated for this snapshot.'))
    } finally {
      setBusyPhase('idle')
    }
  }

  const openSourceFile = (path: string, line?: number) => {
    setSelectedFile(path)
    setSelectedSourceLine(line ?? null)
    setTab('source')
  }

  if (loadState === 'loading' || !repository) {
    return (
      <main className="workspace-empty">
        <div className="empty-brand">
          <span>A</span>
          <b>ARCHON</b>
        </div>
        <div className="empty-inner">
          <span className="workspace-kicker">Saved repository snapshot</span>
          <h1>{loadState === 'loading' ? 'Opening workspace…' : 'Workspace unavailable'}</h1>
          {loadState === 'loading' ? (
            <p>Loading persisted repository and documentation data.</p>
          ) : (
            <>
              <p>{error || 'This repository snapshot could not be opened.'}</p>
              <button className="button button-accent" type="button" onClick={reset}>
                Return to workspace home
              </button>
            </>
          )}
        </div>
      </main>
    )
  }

  const navigation: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'architecture', label: 'System Universe', icon: Network },
    { id: 'modules', label: 'Modular Explorer', icon: Boxes },
    { id: 'source', label: 'Source Intelligence', icon: Braces },
    { id: 'flows', label: 'Execution Flow', icon: Route },
    { id: 'api', label: 'API Explorer', icon: Terminal },
    { id: 'database', label: 'Database Explorer', icon: Database },
    { id: 'documentation', label: 'Knowledge Wiki', icon: BookOpen },
    { id: 'ask', label: 'Ask ARCHON', icon: MessageSquare },
  ]

  return (
    <div className="archon-workspace">
      {/* Sleek Dark Left Sidebar matching reference image */}
      <aside className={`archon-sidebar ${collapsed ? 'is-collapsed' : ''}`}>
        {/* Brand Header */}
        <div className="archon-sidebar-head">
          <button className="archon-logo" type="button" onClick={reset}>
            <span>A</span>
            {!collapsed && <b>ARCHON</b>}
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label="Toggle sidebar"
          >
            <PanelLeft size={16} />
          </button>
        </div>

        {/* Workspace Dropdown Switcher */}
        {!collapsed && (
          <div className="archon-workspace-selector">
            <span className="ws-selector-kicker">WORKSPACE</span>
            <div className="ws-selector-box" onClick={reset} title="Click to switch workspace repository">
              <span className="ws-selector-dot" />
              <strong className="ws-selector-name">{repository.name}</strong>
              <ChevronDown size={14} className="ws-selector-chevron" />
            </div>
          </div>
        )}

        {/* Main Navigation List */}
        <nav className="archon-nav" aria-label="Workspace navigation">
          {navigation.map(({ id, label, icon: Icon }) => {
            const isActive = tab === id || (id === 'architecture' && tab === 'graph')
            return (
              <button
                key={id}
                type="button"
                className={isActive ? 'active' : ''}
                onClick={() => setTab(id)}
                title={label}
              >
                <Icon size={16} />
                {!collapsed && <span>{label}</span>}
              </button>
            )
          })}
        </nav>

        {/* Sidebar Footer Repository Meta */}
        {!collapsed && (
          <div className="archon-sidebar-repo">
            <span className="nav-label">CURRENT ANALYSIS</span>
            <strong>{repository.full_name}</strong>
            <span>{repository.source_file_count} source files · {graph?.nodes.length ?? 0} nodes</span>
          </div>
        )}
      </aside>

      {/* Main App Content Area */}
      <main className="archon-main">
        {/* Sleek Top Navigation Bar */}
        <header className="archon-topbar">
          {/* Breadcrumb Navigation */}
          <div className="topbar-breadcrumb">
            <button type="button" onClick={reset} className="breadcrumb-root">
              Workspace
            </button>
            <ChevronRight size={14} className="breadcrumb-separator" />
            <strong className="breadcrumb-repo">{repository.name}</strong>
            <span className="snapshot-chip">{snapshotId.slice(0, 8)}</span>
          </div>

          {/* Repository Search Box */}
          <div className="topbar-search-box">
            <Search size={14} />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search in repository...  Ctrl K"
            />
          </div>

          {/* Status & Action Buttons */}
          <div className="topbar-actions">
            <span className="analysis-status">
              <Check size={13} /> Snapshot complete
            </span>
            <button
              className="button button-muted"
              type="button"
              disabled={busyPhase !== 'idle'}
              onClick={() => void reanalyze()}
            >
              <RefreshCw className={busyPhase === 'analyzing' ? 'spin' : ''} size={14} />
              <span>Reanalyze</span>
            </button>
            <button
              className="button button-accent"
              type="button"
              onClick={() => setTab('documentation')}
            >
              <BookOpen size={14} />
              <span>Knowledge Wiki</span>
            </button>
            <a
              className="topbar-github-link"
              href={repository.url}
              target="_blank"
              rel="noreferrer"
              title="View on GitHub"
            >
              <Github size={16} />
            </a>
            <UserMenu />
          </div>
        </header>

        {/* Workspace Feature Screens View Area */}
        <section className="archon-viewport-content">
          {tab === 'overview' && (
            <OverviewView
              repository={repository}
              context={context}
              graph={graph}
              source={source}
              dependencies={dependencies}
              onOpenFile={openSourceFile}
              onNavigateTab={(targetTab) => setTab(targetTab as Tab)}
            />
          )}

          {(tab === 'architecture' || tab === 'graph') && (
            <Suspense fallback={<div className="su-empty-hint">Loading 3D System Universe…</div>}>
              <SystemUniverse
                repository={repository}
                context={context}
                knowledgeGraph={context?.knowledge_graph ?? null}
                flows={context?.execution_flows ?? []}
                source={source}
                dependencies={dependencies}
                onOpenFile={openSourceFile}
                onNavigateTab={(targetTab) => setTab(targetTab as Tab)}
              />
            </Suspense>
          )}

          {tab === 'modules' && (
            <ModularExplorer
              repository={repository}
              knowledgeGraph={context?.knowledge_graph ?? null}
              source={source}
              dependencies={dependencies}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'source' && (
            <SourceIntelligence
              repositoryId={repository.id}
              snapshotId={snapshotId}
              files={repository.structure.files}
              source={source}
              dependencies={dependencies}
              initialSelectedFile={selectedFile}
              initialSelectedLine={selectedSourceLine}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'flows' && (
            <ExecutionFlow
              repository={repository}
              context={context}
              flows={context?.execution_flows ?? []}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'api' && (
            <ApiExplorer
              repository={repository}
              context={context}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'database' && (
            <DatabaseExplorer
              repository={repository}
              context={context}
              knowledgeGraph={context?.knowledge_graph ?? null}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'documentation' && (
            <KnowledgeWiki
              repository={repository}
              context={context}
              documentation={documentation}
              busyPhase={busyPhase}
              onGenerateDocs={() => void generateDocs()}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'ask' && (
            <AskArchonView
              repositoryId={repository.full_name || repository.id}
              snapshotId={snapshotId}
              onOpenFile={openSourceFile}
            />
          )}

          {tab === 'history' && (
            <HistoryView repository={repository} />
          )}
        </section>
      </main>
    </div>
  )
}

/* =========================================================================
   Ask ARCHON Q&A Component
   ========================================================================= */

function AskArchonView({
  repositoryId,
  snapshotId,
  onOpenFile,
}: {
  repositoryId: string
  snapshotId: string
  onOpenFile: (path: string, line?: number) => void
}) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<AskArchonResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    if (!question.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      setAnswer(await askArchon(repositoryId, question.trim(), snapshotId))
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Ask ARCHON could not retrieve repository evidence.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ask-archon-container">
      <div className="ask-header">
        <span className="su-kicker">SEMANTIC CODE REASONING</span>
        <h2>Ask ARCHON</h2>
        <p>Answers strictly grounded in analyzed source, symbols, and architectural relationships.</p>
      </div>

      <div className="ask-prompts-bar">
        {[
          'Explain the complete architecture and tech stack.',
          'How does the frontend communicate with backend APIs?',
          'What are the primary database models and schema relationships?',
          'Walk through the request execution flow.',
        ].map((prompt) => (
          <button key={prompt} type="button" className="prompt-pill" onClick={() => setQuestion(prompt)}>
            <span>{prompt}</span>
          </button>
        ))}
      </div>

      <div className="ask-input-row">
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask any technical question about this codebase..."
          rows={3}
        />
        <button
          type="button"
          className="ask-submit-btn"
          disabled={busy || question.trim().length < 3}
          onClick={() => void submit()}
        >
          {busy ? <RefreshCw className="spin" size={14} /> : <MessageSquare size={14} />}
          <span>Ask ARCHON</span>
        </button>
      </div>

      {error && <div className="workspace-error">{error}</div>}

      {answer && (
        <div className="ask-response-card">
          <div className="ask-response-header">
            <span className="su-kicker">EVIDENCE-GROUNDED RESPONSE</span>
            <span className={`confidence-tag ${answer.evidence_sufficient ? 'verified' : 'inferred'}`}>
              {answer.evidence_sufficient ? 'Evidence Verified' : 'Inferred'} · {Math.round(answer.confidence * 100)}%
            </span>
          </div>

          <div className="ask-markdown-body">
            <p>{answer.answer}</p>
          </div>

          {answer.citations.length > 0 && (
            <div className="ask-citations-box">
              <strong>Source Citations:</strong>
              <div className="citations-list">
                {answer.citations.map((c, i) => (
                  <button
                    key={i}
                    type="button"
                    className="citation-btn"
                    onClick={() => onOpenFile(c.path, c.line_start)}
                  >
                    <FileCode2 size={12} />
                    <span>
                      {c.path}:{c.line_start}-{c.line_end}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function HistoryView({ repository }: { repository: RepositoryMetadata }) {
  const [history, setHistory] = useState<AnalysisHistoryItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let current = true
    setLoading(true)
    getRepositoryHistory(repository.id)
      .then((items) => {
        if (current) setHistory(items)
      })
      .catch(() => {})
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [repository.id])

  return (
    <div className="history-view-container">
      <div className="history-header">
        <span className="su-kicker">SNAPSHOT VERSIONS</span>
        <h2>Analysis History</h2>
        <p>The recent repository analysis snapshots stored in ARCHON.</p>
      </div>

      <div className="history-list-box">
        {history.map((item) => (
          <div key={item.fingerprint} className="history-row">
            <History size={18} className="history-icon" />
            <div className="history-info">
              <strong>{repository.full_name}</strong>
              <small>
                {new Date(item.analyzed_at).toLocaleString()} · Snapshot: {item.snapshot_id.slice(0, 8)}
              </small>
            </div>
            <div className="history-stats">
              <span>{item.source_file_count} source files</span>
            </div>
          </div>
        ))}
        {loading && <div className="su-empty-hint">Loading history snapshots…</div>}
        {!loading && history.length === 0 && (
          <div className="su-empty-hint">No previous snapshots recorded.</div>
        )}
      </div>
    </div>
  )
}
