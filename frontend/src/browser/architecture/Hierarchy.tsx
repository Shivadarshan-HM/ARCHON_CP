import { Feedback } from '../Feedback'
import { useMemo, useRef, useState } from 'react'
import { ChevronRight, ChevronDown, Folder, FileCode2, FolderTree, X, Search } from 'lucide-react'
import { ancestors, hierarchy, outline, parentOf, type MapData } from './model'

export function Hierarchy({
  data,
  current,
  open,
}: {
  data: MapData
  current: string
  open: (path: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, expand] = useState(new Set<string>())
  const [query, search] = useState('')
  const [limit, more] = useState(50)
  const [visible, setVisible] = useState(false)
  const entries = useMemo(() => (visible ? hierarchy(data) : []), [data, visible])
  const rows = useMemo(
    () => (visible ? outline(entries, expanded, query) : []),
    [visible, entries, expanded, query],
  )
  function show() {
    const parents = new Set(ancestors(parentOf(current)))
    expand(parents)
    search('')
    more(50)
    setVisible(true)
    dialog.current?.showModal()
    dialog.current?.querySelector('input')?.focus()
    requestAnimationFrame(() => {
      const list = dialog.current?.querySelector('section')
      if (list) list.scrollTop = 0
      dialog.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
    })
  }
  return (
    <>
      <button onClick={show} aria-haspopup="dialog" aria-label="Browse hierarchy">
        <FolderTree size={16} />
        Hierarchy
      </button>
      <dialog
        onClose={() => setVisible(false)}
        className="hierarchy"
        ref={dialog}
        aria-label="Architecture hierarchy"
      >
        <div>
          <h3>Architecture hierarchy</h3>
          <button aria-label="Close hierarchy" onClick={() => dialog.current?.close()}>
            <X size={16} />
          </button>
        </div>
        <label className="search">
          <Search size={16} />
          <input
            aria-label="Search hierarchy"
            placeholder="Find any parsed folder or file"
            type="text"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              more(50)
            }}
          />
        </label>
        <small aria-live="polite">
          {rows.length}{' '}
          {query.trim()
            ? rows.length === 1
              ? 'match'
              : 'matches'
            : rows.length === 1
              ? 'visible path'
              : 'visible paths'}{' '}
          · {data.nodes.size} parsed {data.nodes.size === 1 ? 'file' : 'files'}
        </small>
        <section>
          {rows.slice(0, limit).map(([path, count]) => {
            const dir = path.endsWith('/'),
              isOpen = expanded.has(path)
            const name = path.slice(parentOf(path).length)
            const depth = parentOf(path).split('/').length - 1
            return (
              <div key={path} title={path}>
                {!query.trim() && (
                  <>
                    <svg width={Math.min(depth, 6) * 14} height="22" aria-hidden="true" />
                    {dir ? (
                      <button
                        aria-label={(isOpen ? 'Collapse ' : 'Expand ') + path}
                        aria-expanded={isOpen}
                        onClick={() => {
                          const next = new Set(expanded)
                          if (isOpen) next.delete(path)
                          else next.add(path)
                          expand(next)
                        }}
                      >
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    ) : (
                      <svg width="29" height="16" aria-hidden="true" />
                    )}
                  </>
                )}
                <button
                  aria-current={current === path ? 'location' : undefined}
                  aria-label={'Open ' + path}
                  onClick={() => {
                    dialog.current?.close()
                    open(path)
                  }}
                >
                  {dir ? <Folder size={16} /> : <FileCode2 size={16} />}
                  <span>{query.trim() || depth > 6 ? path : name}</span>
                  {dir && <b>{count}</b>}
                </button>
              </div>
            )
          })}
          {limit < rows.length && <button onClick={() => more(limit + 50)}>Show more paths</button>}
          {!rows.length && <Feedback tone="search" action={<button onClick={()=>{search('');more(50)}}>Clear filters</button>}>No parsed paths match this search.</Feedback>}
        </section>
      </dialog>
    </>
  )
}
