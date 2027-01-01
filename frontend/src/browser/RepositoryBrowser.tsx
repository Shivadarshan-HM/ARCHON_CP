import { Feedback } from './Feedback'
import { useMemo, useState } from 'react'
import {
  Search,
  ChevronDown,
  ChevronRight,
  Folder,
  Files,
  FileCode2,
  File,
  ArrowUp,
} from 'lucide-react'
import { children } from './engine/repositoryIndex'
import type { RepositoryIndex } from './engine/types'

const size = 40
export function RepositoryBrowser({
  index,
  locate = '',
  back,
  select,
  selected,
}: {
  locate?: string
  back?: () => void
  index: RepositoryIndex
  select: (path: string) => void
  selected?: string
}) {
  const [expanded, show] = useState(true)
  const [prefix, setPrefix] = useState(() => locate.slice(0, locate.lastIndexOf('/') + 1))
  const [page, move] = useState(() =>
    locate
      ? Math.max(
          0,
          Math.floor(children(index, prefix).findIndex((row) => row.path === locate) / size),
        )
      : 0,
  )
  const [query, search] = useState('')
  const [status, filter] = useState('all')
  const needle = query.trim().toLowerCase()
  const searching = !!needle || status !== 'all'
  const rows = useMemo(() => {
    if (!expanded) return []
    if (!searching) return children(index, prefix)
    // Only search visible index entries, never the raw archive or source text.
    return index.files.filter(
      (file) =>
        file.path.startsWith(prefix) &&
        (status === 'all' || file.status === status) &&
        (!needle || file.path.slice(prefix.length).toLowerCase().includes(needle)),
    )
  }, [index, prefix, expanded, searching, status, needle])
  const parts = prefix.split('/').filter(Boolean)
  const navigate = (path: string) => {
    search('')
    filter('all')
    setPrefix(path)
    move(0)
  }
  const Arrow = expanded ? ChevronDown : ChevronRight
  return (
    <section className="inventory evidence-view audit-view" aria-label="Repository files">
      <button className="inventory-toggle" aria-expanded={expanded} onClick={() => show(!expanded)}>
        <Files size={20} />
        <span>Repository files</span>
        <small>
          {index.files.length} visible · {index.hidden} filtered
        </small>
        <Arrow size={16} />
      </button>
      {expanded && (
        <div className="directory">
          {locate && <button onClick={back}>Back to contributor guide</button>}
          <nav aria-label="Folder navigation">
            <button disabled={!prefix && !searching} onClick={() => navigate('')}>
              <Folder size={15} aria-hidden="true" /> Root
            </button>
            {prefix && (
              <>
                <button
                  aria-label="Parent folder"
                  onClick={() =>
                    navigate(prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1))
                  }
                >
                  <ArrowUp size={16} />
                </button>
                {parts.map((part, i) => (
                  <span key={i}>
                    <ChevronRight size={14} aria-hidden="true" />
                    <button
                      disabled={i === parts.length - 1 && !searching}
                      onClick={() => navigate(parts.slice(0, i + 1).join('/') + '/')}
                    >
                      {part}
                    </button>
                  </span>
                ))}
              </>
            )}
          </nav>
          <div className="audit-tools">
            <label className="search">
              <Search size={15} />
              <input
                type="search"
                aria-label="Search repository files"
                placeholder={
                  prefix ? 'Search this folder and subfolders' : 'Search all visible files'
                }
                value={query}
                onChange={(event) => {
                  search(event.target.value)
                  move(0)
                }}
              />
            </label>
            <select
              aria-label="File status"
              value={status}
              onChange={(event) => {
                filter(event.target.value)
                move(0)
              }}
            >
              <option value="all">All statuses</option>
              <option value="parsed">Parsed</option>
              <option value="skipped">Skipped</option>
              <option value="unsupported">Outside parser scope</option>
            </select>
            {searching && <button onClick={() => navigate(prefix)}>Clear filters</button>}
          </div>
          {searching && (
            <p role="status" className={rows.length ? undefined : "feedback-filter"}>
              {rows.length
                ? rows.length + (rows.length === 1 ? ' matching file' : ' matching files')
                : 'No matching files.'}
            </p>
          )}
          {!searching && !rows.length && <Feedback tone="empty">No visible files in this project.</Feedback>}
          {rows.length > 0 && (
            <div className="audit-head" aria-hidden="true">
              <span>{searching ? 'Path' : 'Name'}</span>
              <span>{searching ? 'Size' : 'Size or contents'}</span>
              <span>Status</span>
            </div>
          )}
          <ul key={JSON.stringify([prefix, query, status, page])}>
            {rows.slice(page * size, (page + 1) * size).map((row) => {
              const name = row.path.slice(prefix.length)
              if (row.status === 'folder')
                return (
                  <li key={name} data-status="folder">
                    <button onClick={() => navigate(row.path)}>
                      <Folder size={16} />
                      <span>{name}</span>
                      <small>
                        {row.count} {row.count === 1 ? 'file' : 'files'}
                      </small>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </li>
                )
              const meta = (
                <>
                  <small>{row.size.toLocaleString()} B</small>
                  <small>
                    {row.status === 'skipped'
                      ? 'Skipped — ' + row.reason
                      : row.status === 'unsupported'
                        ? 'Outside parser scope'
                        : 'Parsed'}
                  </small>
                </>
              )
              return (
                <li
                  key={name}
                  data-status={row.status}
                  className={row.path === locate ? 'guide-location' : undefined}
                  tabIndex={row.path === locate ? -1 : undefined}
                >
                  {row.status === 'parsed' ? (
                    <button
                      aria-pressed={selected === row.path}
                      onClick={() => {
                        select(row.path)
                        show(false)
                      }}
                    >
                      <FileCode2 size={16} />
                      <span>{name}</span>
                      {meta}
                    </button>
                  ) : (
                    <div>
                      <File size={16} />
                      <span>{name}</span>
                      {meta}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {rows.length > size && (
            <div className="pages">
              <button disabled={page === 0} onClick={() => move(page - 1)}>
                Previous
              </button>
              {page + 1} / {Math.ceil(rows.length / size)}
              <button disabled={(page + 1) * size >= rows.length} onClick={() => move(page + 1)}>
                Next
              </button>
            </div>
          )}
          {index.hidden > 0 && (
            <p className="audit-help">Ignored and sensitive paths are hidden.</p>
          )}
        </div>
      )}
    </section>
  )
}
