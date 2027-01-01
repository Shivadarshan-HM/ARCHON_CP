import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  FolderGit2,
  Github,
  Layers,
  MessageSquare,
  MoreHorizontal,
  Network,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import type { WorkspaceRepositoryItem } from '../../types/api'

interface RecentRepositoriesTableProps {
  repositories: WorkspaceRepositoryItem[]
  loading: boolean
  busyRepository: string
  onOpenRepository: (repository: WorkspaceRepositoryItem, tab?: string) => void
  onReanalyze: (repository: WorkspaceRepositoryItem) => void
  onViewAll: () => void
  onStartFirst: () => void
  formatRelative: (value: string) => string
  formatDate: (value: string) => string
}

export function RecentRepositoriesTable({
  repositories,
  loading,
  busyRepository,
  onOpenRepository,
  onReanalyze,
  onViewAll,
  onStartFirst,
  formatRelative,
  formatDate,
}: RecentRepositoriesTableProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpenMenuId(null)
      }
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuId(null)
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [])

  const copyRepoUrl = async (repo: WorkspaceRepositoryItem) => {
    try {
      await navigator.clipboard.writeText(repo.url)
      setCopiedId(repo.id)
      setTimeout(() => setCopiedId((prev) => (prev === repo.id ? null : prev)), 1800)
    } catch {
      // Clipboard API unavailable
    } finally {
      setOpenMenuId(null)
    }
  }

  const visible = repositories.slice(0, 5)

  return (
    <section
      className="dash-panel"
      ref={panelRef}
      aria-labelledby="recent-repos-title"
    >
      <div className="dash-card-header">
        <div className="dash-card-title-group">
          <Layers size={16} aria-hidden="true" />
          <h2 id="recent-repos-title">Recent Repositories</h2>
        </div>

        <button
          type="button"
          className="dash-link-btn"
          onClick={onViewAll}
        >
          <span>View All</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>

      {loading ? (
        <div style={{ padding: '18px 20px', display: 'grid', gap: 14 }}>
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
                <div className="dash-skeleton-line" style={{ width: 32, height: 32, borderRadius: 8 }} />
                <div style={{ flex: 1 }}>
                  <div className="dash-skeleton-line" style={{ width: '42%', height: 13, marginBottom: 6 }} />
                  <div className="dash-skeleton-line" style={{ width: '68%', height: 11 }} />
                </div>
              </div>
              <div className="dash-skeleton-line" style={{ width: 76, height: 22, borderRadius: 999 }} />
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="dash-empty-box">
          <div className="dash-empty-icon" aria-hidden="true">
            <FolderGit2 size={18} />
          </div>
          <strong>No repositories analyzed yet</strong>
          <p>
            Analyze a GitHub repository above to map its architecture, code intelligence, and
            documentation.
          </p>
          <button type="button" className="dash-secondary-btn" onClick={onStartFirst}>
            Analyze first repository
          </button>
        </div>
      ) : (
        <>
          <div className="dash-repo-table-wrap">
            <table className="dash-repo-table">
              <thead>
                <tr>
                  <th scope="col">Repository</th>
                  <th scope="col">Last Analyzed</th>
                  <th scope="col">Status</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((repo) => {
                  const isBusy = busyRepository === repo.url
                  const menuOpen = openMenuId === repo.id
                  const isCompleted = repo.analysis_status === 'completed'
                  return (
                    <tr key={repo.id} className="dash-repo-row">
                      <td>
                        <div className="dash-repo-identity">
                          <div className="dash-repo-avatar" aria-hidden="true">
                            <Github size={16} />
                          </div>
                          <button
                            type="button"
                            className="dash-repo-name-btn"
                            onClick={() => onOpenRepository(repo)}
                          >
                            <strong>{repo.full_name}</strong>
                            <span>
                              {repo.description || 'No repository description provided.'}
                            </span>
                          </button>
                        </div>
                      </td>
                      <td title={formatDate(repo.analyzed_at)}>
                        {formatRelative(repo.analyzed_at)}
                      </td>
                      <td>
                        <span
                          className={`dash-status-badge ${
                            isCompleted ? 'is-completed' : 'is-failed'
                          }`}
                        >
                          {isCompleted ? (
                            <Check size={12} aria-hidden="true" />
                          ) : (
                            <XCircle size={12} aria-hidden="true" />
                          )}
                          <span>{isCompleted ? 'Analyzed' : 'Failed'}</span>
                        </span>
                      </td>
                      <td className="dash-actions-cell">
                        <button
                          type="button"
                          className="dash-kebab-btn"
                          aria-label={`Actions for ${repo.full_name}`}
                          aria-expanded={menuOpen}
                          aria-haspopup="menu"
                          onClick={() =>
                            setOpenMenuId((prev) => (prev === repo.id ? null : repo.id))
                          }
                        >
                          <MoreHorizontal size={16} />
                        </button>

                        {menuOpen && (
                          <div className="dash-row-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                onOpenRepository(repo)
                              }}
                            >
                              <ArrowRight size={13} />
                              <span>Open Workspace</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                onOpenRepository(repo, 'architecture')
                              }}
                            >
                              <Network size={13} />
                              <span>System Universe</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                onOpenRepository(repo, 'documentation')
                              }}
                            >
                              <BookOpen size={13} />
                              <span>Documentation</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                onOpenRepository(repo, 'ask')
                              }}
                            >
                              <MessageSquare size={13} />
                              <span>Ask ARCHON</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={Boolean(busyRepository)}
                              onClick={() => {
                                setOpenMenuId(null)
                                onReanalyze(repo)
                              }}
                            >
                              <RefreshCw size={13} className={isBusy ? 'spin' : ''} />
                              <span>{isBusy ? 'Reanalyzing…' : 'Reanalyze'}</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => void copyRepoUrl(repo)}
                            >
                              <Copy size={13} />
                              <span>
                                {copiedId === repo.id ? 'Copied URL' : 'Copy GitHub URL'}
                              </span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="dash-repo-mobile-list">
            {visible.map((repo) => {
              const isCompleted = repo.analysis_status === 'completed'
              return (
                <div key={repo.id} className="dash-repo-mobile-item">
                  <div className="dash-repo-mobile-top">
                    <div className="dash-repo-identity">
                      <div className="dash-repo-avatar" aria-hidden="true">
                        <Github size={15} />
                      </div>
                      <button
                        type="button"
                        className="dash-repo-name-btn"
                        onClick={() => onOpenRepository(repo)}
                      >
                        <strong>{repo.full_name}</strong>
                        <span>{repo.description || 'No description provided.'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="dash-repo-mobile-meta">
                    <span
                      className={`dash-status-badge ${
                        isCompleted ? 'is-completed' : 'is-failed'
                      }`}
                    >
                      {isCompleted ? <Check size={12} /> : <XCircle size={12} />}
                      <span>{isCompleted ? 'Analyzed' : 'Failed'}</span>
                    </span>
                    <span style={{ color: 'var(--archon-text-muted)', fontSize: 11.5 }}>
                      {formatRelative(repo.analyzed_at)}
                    </span>
                    <button
                      type="button"
                      className="dash-link-btn"
                      onClick={() => onOpenRepository(repo)}
                    >
                      Open <ArrowRight size={12} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
