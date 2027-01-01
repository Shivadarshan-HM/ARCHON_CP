import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, BookOpen, FolderGit2, History, Menu, Plus, Search } from 'lucide-react'
import { UserMenu } from '../auth/UserMenu'
import type {
  AnalysisHistoryItem,
  DocumentationLibraryItem,
  WorkspaceActivityItem,
  WorkspaceRepositoryItem,
} from '../../types/api'

interface DashboardTopbarProps {
  sectionTitle: string
  searchQuery: string
  onSearchChange: (value: string) => void
  repositories: WorkspaceRepositoryItem[]
  historyItems: AnalysisHistoryItem[]
  documentationItems: DocumentationLibraryItem[]
  recentActivity: WorkspaceActivityItem[]
  onEnsureSearchIndex: () => void
  onOpenRepository: (repository: WorkspaceRepositoryItem) => void
  onOpenHistory: (item: AnalysisHistoryItem) => void
  onOpenDocumentation: (item: DocumentationLibraryItem) => void
  onNewAnalysis: () => void
  onOpenMobileSidebar: () => void
  formatRelative: (value: string) => string
}

interface SearchMatch {
  id: string
  kind: 'Repository' | 'Snapshot' | 'Documentation'
  label: string
  meta: string
  onSelect: () => void
}

export function DashboardTopbar({
  sectionTitle,
  searchQuery,
  onSearchChange,
  repositories,
  historyItems,
  documentationItems,
  recentActivity,
  onEnsureSearchIndex,
  onOpenRepository,
  onOpenHistory,
  onOpenDocumentation,
  onNewAnalysis,
  onOpenMobileSidebar,
  formatRelative,
}: DashboardTopbarProps) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onEnsureSearchIndex()
        searchInputRef.current?.focus()
        setSearchOpen(true)
      }
      if (event.key === 'Escape') {
        setSearchOpen(false)
        setNotifOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onEnsureSearchIndex])

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (searchWrapRef.current && !searchWrapRef.current.contains(target)) {
        setSearchOpen(false)
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const matches = useMemo<SearchMatch[]>(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    const items: SearchMatch[] = []

    for (const repo of repositories) {
      if (`${repo.full_name} ${repo.description ?? ''}`.toLowerCase().includes(q)) {
        items.push({
          id: `repo:${repo.id}`,
          kind: 'Repository',
          label: repo.full_name,
          meta: `${repo.snapshot_count} snapshot${repo.snapshot_count === 1 ? '' : 's'}`,
          onSelect: () => onOpenRepository(repo),
        })
      }
    }

    for (const doc of documentationItems) {
      if (
        doc.status === 'completed' &&
        `${doc.repository_name} ${doc.document_names.join(' ')}`.toLowerCase().includes(q)
      ) {
        items.push({
          id: `doc:${doc.id}`,
          kind: 'Documentation',
          label: doc.repository_name,
          meta: `${doc.document_count} docs`,
          onSelect: () => onOpenDocumentation(doc),
        })
      }
    }

    for (const snap of historyItems) {
      if (`${snap.full_name} ${snap.snapshot_id}`.toLowerCase().includes(q)) {
        items.push({
          id: `snap:${snap.snapshot_id}`,
          kind: 'Snapshot',
          label: snap.full_name,
          meta: snap.snapshot_id.slice(0, 8),
          onSelect: () => onOpenHistory(snap),
        })
      }
    }

    return items.slice(0, 8)
  }, [
    searchQuery,
    repositories,
    documentationItems,
    historyItems,
    onOpenRepository,
    onOpenDocumentation,
    onOpenHistory,
  ])

  const openActivityItem = (activity: WorkspaceActivityItem) => {
    setNotifOpen(false)
    const repo = repositories.find((r) => r.id === activity.repository_id)
    if (repo) {
      onOpenRepository(repo)
    }
  }

  return (
    <header className="dash-topbar">
      <div className="dash-topbar-left">
        <button
          type="button"
          className="dash-menu-trigger"
          onClick={onOpenMobileSidebar}
          aria-label="Open workspace navigation"
        >
          <Menu size={17} />
        </button>
        <div className="dash-breadcrumb" aria-label="Breadcrumb">
          <span>ARCHON</span>
          <span>/</span>
          <strong>{sectionTitle}</strong>
        </div>
      </div>

      <div className="dash-topbar-right">
        <div className="dash-search-wrap" ref={searchWrapRef}>
          <div className="dash-search-box">
            <Search size={14} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={() => {
                onEnsureSearchIndex()
                setSearchOpen(true)
              }}
              onChange={(e) => {
                onSearchChange(e.target.value)
                setSearchOpen(true)
              }}
              placeholder="Search repositories, analyses, or documentation…"
              aria-label="Search repositories, analyses, or documentation"
            />
            <kbd className="dash-kbd">Ctrl K</kbd>
          </div>

          {searchOpen && searchQuery.trim().length > 0 && (
            <div className="dash-search-dropdown" role="listbox" aria-label="Search results">
              {matches.length > 0 ? (
                matches.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected="false"
                    className="dash-search-result"
                    onClick={() => {
                      setSearchOpen(false)
                      item.onSelect()
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {item.kind === 'Repository' && <FolderGit2 size={13} />}
                      {item.kind === 'Documentation' && <BookOpen size={13} />}
                      {item.kind === 'Snapshot' && <History size={13} />}
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.label}
                      </span>
                    </span>
                    <span className="dash-search-result-meta">
                      {item.kind} · {item.meta}
                    </span>
                  </button>
                ))
              ) : (
                <div className="dash-search-empty">No matching repositories, snapshots, or docs.</div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className="dash-cta-btn"
          onClick={onNewAnalysis}
        >
          <Plus size={15} aria-hidden="true" />
          <span className="dash-cta-btn-label">New Analysis</span>
        </button>

        <div className="dash-notif-wrap" ref={notifRef}>
          <button
            type="button"
            className="dash-icon-btn"
            aria-label="Workspace notifications"
            aria-expanded={notifOpen}
            onClick={() => setNotifOpen((prev) => !prev)}
          >
            <Bell size={15} aria-hidden="true" />
            {recentActivity.length > 0 && (
              <span className="dash-notif-dot" aria-hidden="true" />
            )}
          </button>

          {notifOpen && (
            <div className="dash-popover" role="dialog" aria-label="Recent workspace events">
              <div className="dash-popover-head">
                <span>Workspace Activity</span>
                <span style={{ color: 'var(--archon-text-muted)', fontWeight: 500 }}>
                  {recentActivity.length}
                </span>
              </div>
              {recentActivity.length > 0 ? (
                <div className="dash-popover-list">
                  {recentActivity.slice(0, 5).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="dash-popover-item"
                      onClick={() => openActivityItem(item)}
                    >
                      <strong>{item.summary}</strong>
                      <span>
                        {item.repository_name} · {formatRelative(item.occurred_at)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="dash-search-empty">No recent workspace notifications.</p>
              )}
            </div>
          )}
        </div>

        <UserMenu />
      </div>
    </header>
  )
}
