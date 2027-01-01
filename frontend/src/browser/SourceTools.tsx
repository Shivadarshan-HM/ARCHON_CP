import { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import type { Session } from './engine/types'
import type { symbolGraph } from './symbols/model'
import { Pages } from './symbols/Pages'
import { highlight } from './environment/highlight'

function createReader() {
  return new Worker(new URL('excerpt.js', import.meta.url), { type: 'module' })
}

export function Reader({
  session,
  path,
  line,
  language,
}: {
  session: Session
  path: string
  line: number
  language: string
}) {
  const [rows, set] = useState<string[]>()
  const [error, fail] = useState(false)
  const [at, move] = useState(0)
  const pane = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const worker = createReader()
    worker.onerror = () => fail(true)
    worker.onmessage = ({ data }) => {
      if (data.rows) set(data.rows)
      else fail(true)
      worker.terminate()
    }
    worker.postMessage({ ...session.sourceHandle(path), mode: 'continuous' })
    return () => worker.terminate()
  }, [session, path])
  useLayoutEffect(() => {
    if (pane.current && rows) {
      pane.current.scrollTop = Math.max(0, (line - 6) * 24)
      move(Math.floor(pane.current.scrollTop / 24))
    }
  }, [rows, line])
  if (error) return <p role="alert">Could not open this file. Return to the excerpt.</p>
  if (!rows) return <p role="status">Opening file…</p>
  const start = Math.max(0, at - 12),
    end = Math.min(rows.length, start + 65)
  return (
    <pre
      className="source-code continuous"
      aria-label="Continuous source"
      tabIndex={0}
      ref={pane}
      onScroll={(event) => move(Math.floor(event.currentTarget.scrollTop / 24))}
    >
      <svg width="1" height={start * 24} aria-hidden="true" />
      {rows.slice(start, end).map((text, i) => (
        <span key={start + i} className={start + i + 1 === line ? 'focus' : ''}>
          <b>{start + i + 1}</b>
          <code>{highlight(text, language === 'Python')}</code>
        </span>
      ))}
      <svg width="1" height={(rows.length - end) * 24} aria-hidden="true" />
    </pre>
  )
}

type Hit = { path: string; line: number; label: string }
type Props = {
  session: Session
  graph: ReturnType<typeof symbolGraph>
  open: (path: string, line: number) => void
}
export function SourceTools({ session, graph, open }: Props) {
  const [query, type] = useState('')
  const [mode, choose] = useState('Definitions')
  const [hits, set] = useState<Hit[]>([])
  const [page, move] = useState(0)
  const [status, note] = useState('')
  const active = useRef<Worker | undefined>(undefined)
  const [busy, mark] = useState(false)
  const canSearch = session.getRepositorySnapshot().capabilities.sourceExcerpts
  useEffect(() => () => active.current?.terminate(), [session])
  function stop() {
    active.current?.terminate()
    active.current = undefined
    mark(false)
  }
  function reset() {
    stop()
    note('')
    set([])
    move(0)
  }
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (mode === 'Source' || !needle) return hits
    const items: Hit[] = []
    for (const e of graph.entries) {
      if (!e.name.toLowerCase().includes(needle)) continue
      if (mode === 'Definitions')
        items.push({ path: e.path, line: e.line, label: e.kind + ' ' + e.name })
      else
        for (const link of e.incoming)
          items.push({
            path: link.source.path,
            line: link.site.line,
            label: link.source.name + ' → ' + e.name,
          })
    }
    return items
  }, [hits, query, mode, graph])
  function run() {
    reset()
    const needle = query.trim().toLowerCase()
    if (!needle || mode !== 'Source') return
    const { evidence, source_analysis } = session.getRepositorySnapshot()
    const protectedFiles = new Set(
      evidence.findings.filter((f) => f.kind === 'variable').map((f) => f.path),
    )
    const files = source_analysis.filter((f) => !protectedFiles.has(f.path) && !evidence.limited)
    const worker = (active.current = createReader())
    let i = 0,
      errors = 0
    const list: Hit[] = []
    function next() {
      if (worker !== active.current) return
      if (i === files.length) {
        stop()
        set(list)
        note(
          list.length +
            ' matching lines · ' +
            i +
            ' files checked · ' +
            (source_analysis.length - i) +
            ' protected · ' +
            errors +
            ' unavailable',
        )
        return
      }
      if (i % 25 === 0) note('Searching ' + i + ' / ' + files.length + ' files')
      worker.postMessage({ ...session.sourceHandle(files[i].path), mode: 'search', query: needle })
    }
    worker.onerror = () => {
      stop()
      note('Search could not finish. Try again.')
    }
    worker.onmessage = ({ data }) => {
      if (worker !== active.current) return
      const path = files[i++].path
      if (!data.hits) errors++
      else for (const line of data.hits) list.push({ path, line, label: 'Line ' + line })
      next()
    }
    mark(true)
    next()
  }
  return (
    <details className="repo-search">
      <summary>Find definitions, references{canSearch ? ' or source text' : ''}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          run()
        }}
      >
        <select
          aria-label="Repository search mode"
          value={mode}
          onChange={(e) => {
            reset()
            choose(e.target.value)
          }}
        >
          <option>Definitions</option>
          <option>References</option>
          {canSearch && <option>Source</option>}
        </select>
        <input
          aria-label="Search across repository"
          type="search"
          placeholder={mode === 'Source' ? 'Literal text in parsed files' : 'Symbol name'}
          value={query}
          onChange={(e) => {
            type(e.target.value)
            reset()
          }}
        />
        {mode === 'Source' &&
          (busy ? (
            <button
              type="button"
              onClick={() => {
                stop()
                note('Search cancelled')
              }}
            >
              Cancel search
            </button>
          ) : (
            <button disabled={!query.trim()}>Search files</button>
          ))}
      </form>
      <small role="status">
        {status ||
          (mode === 'Source'
            ? 'Local search skips protected previews and returns locations only.'
            : mode === 'References'
              ? 'Resolved call sites only.'
              : query.trim()
                ? matches.length + ' matches'
                : 'Search all parsed definitions.')}
      </small>
      {matches.slice(page * 6, page * 6 + 6).map((hit, i) => (
        <button key={i} onClick={() => open(hit.path, hit.line)}>
          <strong>{hit.label}</strong> {hit.path}:{hit.line}
        </button>
      ))}
      <Pages page={page} count={matches.length} move={move} size={6} name="source matches" />
    </details>
  )
}
