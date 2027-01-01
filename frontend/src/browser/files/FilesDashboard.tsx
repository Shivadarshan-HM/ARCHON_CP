import { useMemo, useState, useEffect, useRef } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  ChevronDown,
  ChevronsDownUp,
  Copy,
  FileText,
  Folder,
  Info,
  Maximize,
  Search,
  Package,
  TriangleAlert,
  Box,
} from 'lucide-react'
import type { Session } from '../engine/types'
import type { Start } from '../workflow/model'
import type { Target } from '../impact/model'
import type { symbolGraph } from '../symbols/model'
import { Pager } from '../MapPager'
import { highlight } from '../environment/highlight'
import { useAnalysis } from '../state/AnalysisProvider'
import { FileMap } from './FileMap'
import { base, parents, treeRows, type Dependency } from './model'
type Props = {
  session: Session
  symbols: ReturnType<typeof symbolGraph>
  workflow: Start[]
  protectedPaths: Set<string>
  advanced: () => void
  inspect: (path: string, line?: number) => void
  trace: (s: Start) => void
  impact: (t: Target) => void
}
const status = { parsed: 'Analyzed', unsupported: 'Unsupported', skipped: 'Skipped' }
export function FilesDashboard({
  session,
  symbols,
  workflow,
  protectedPaths,
  advanced,
  inspect,
  trace,
  impact,
}: Props) {
  const { index, repository, evidence, coverage } = session.getRepositorySnapshot()
  const [mode, setMode] = useState('Split')
  const [pane, view] = useState('Routes')
  const [query, search] = useState('')
  const [filter, change] = useState('All')
  const [choice, pick] = useState<{ path: string; line?: number }>()

  const [treePage, treeTurn] = useState<number>()
  const [depPage, turn] = useState(0)
  const [symbolPage, more] = useState(0)
  const [focusFolder, focus] = useState<string>()
  const q = query.trim().toLowerCase()
  const matches = useMemo(
    () =>
      index.files.filter(
        (f) =>
          (filter === 'All' || filter === status[f.status]) &&
          (!q ||
            f.path.toLowerCase().includes(q) ||
            session.getSourceFile(f.path)?.symbols.some((s) => s.name.toLowerCase().includes(q))),
      ),
    [q, filter, index, session],
  )
  const preferred = useMemo(
    () => evidence.findings.find((f) => f.kind === 'route')?.path,
    [evidence],
  )
  const file = useMemo(
    () =>
      matches.find((f) => f.path === choice?.path) ??
      matches.find((f) => f.path === preferred) ??
      matches.find((f) => f.status === 'parsed') ??
      matches[0],
    [matches, choice, preferred],
  )
  const path = file?.path ?? ''
  const source = session.getSourceFile(path)
  const tree = useMemo(() => treeRows(matches), [matches])
  const chain = useMemo(() => parents(path), [path])
  const [open, expand] = useState<Set<string>>()
  const expanded = useMemo(() => open ?? new Set(q ? tree.folders : chain), [open, q, tree, chain])
  const rows = useMemo(() => tree.visible(expanded), [tree, expanded])
  const first =
    treePage ??
    Math.floor(
      Math.max(
        0,
        rows.findIndex((r) => r.path === (focusFolder ?? path)),
      ) / 60,
    ) * 60
  const facts = useMemo(() => evidence.findings.filter((f) => f.path === path), [path, evidence])
  const route = facts.find((f) => f.kind === 'route')
  const definitions = symbols.byFile.get(path) ?? []
  const handler = route?.owner === undefined ? undefined : definitions[route.owner]
  const matched = q && definitions.find((s) => s.name.toLowerCase().includes(q))
  const line =
    (choice?.path === path && choice.line) ||
    (matched && matched.line) ||
    handler?.line ||
    definitions[0]?.line ||
    1
  const symbol = definitions.find((s) => s.line === line)
  const start = useMemo(
    () =>
      workflow.find((s) => s.path === path && s.entry === symbol && !!symbol) ??
      workflow.find((s) => s.path === path),
    [workflow, path, symbol],
  )
  const deps = useMemo(() => {
    const items: Dependency[] =
      source?.imports.map((i) => ({ kind: 'Local import', name: i.name, line: i.line ?? 1 })) ?? []
    if (source)
      evidence.findings.forEach((f, i) => {
        if (f.path !== path || f.kind !== 'unresolved' || !f.line) return
        const pkg = evidence.packages?.get(i)
        items.push({
          kind: pkg ? 'External package' : 'Unresolved',
          name: pkg ?? f.label,
          line: f.line,
        })
      })
    return items
  }, [path, source, evidence])
  const purpose = !source
    ? file?.status === 'skipped'
      ? 'Skipped · ' + file.reason
      : 'This file type is outside the source analyzer.'
    : route
      ? 'Registers ' +
        route.label +
        (handler ? ' with ' + handler.name + '() as a possible handler.' : '.')
      : facts.some((f) => f.kind === 'request')
        ? 'References ' + facts.find((f) => f.kind === 'request')!.label + ' in a client request.'
        : facts.some((f) => f.kind === 'model')
          ? 'Defines the data model ' + facts.find((f) => f.kind === 'model')!.label + '.'
          : definitions.length
            ? 'Defines ' +
              definitions
                .slice(0, 3)
                .map((d) => d.name)
                .join(', ') +
              (definitions.length > 3 ? ' and ' + (definitions.length - 3) + ' more symbols.' : '.')
            : source.summary
  function reset() {
    pick(undefined)
    expand(undefined)
    treeTurn(undefined)
    turn(0)
    more(0)
    focus(undefined)
    view('Routes')
  }
  function choose(next: string, n?: number) {
    const reveal = !matches.some((f) => f.path === next)
    if (reveal) {
      search('')
      change('All')
    }
    pick({ path: next, line: n })
    turn(0)
    more(0)
    focus(undefined)
    expand(new Set([...(reveal ? [] : expanded), ...parents(next)]))
    treeTurn(undefined)
    view('Details')
  }
  function jump(n: number) {
    pick({ path, line: n })
    if (mode === 'Map') setMode('Split')
    view('Details')
  }
  function folder(dir: string) {
    const next = new Set(expanded)
    if (!next.delete(dir)) next.add(dir)
    expand(next)
    treeTurn(undefined)
  }
  function revealFolder(dir: string) {
    expand(new Set([...expanded, ...parents(dir), dir]))
    focus(dir)
    treeTurn(undefined)
    view('Routes')
  }
  const treeRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = treeRef.current?.querySelector<HTMLElement>('[data-reveal=true]')
    if (row)
      row.parentElement!.scrollTop = Math.max(
        0,
        row.offsetTop - row.parentElement!.clientHeight / 2,
      )
  }, [first, path, focusFolder, pane])
  const related = deps.slice(depPage, depPage + 2)

  return (
    <div className="api-screen files-screen" tabIndex={-1} data-layout={mode}>
      <div className="studio-heading">
        <div>
          <h2>Repository files</h2>
          <div className="studio-crumb">
            <span title={path}>
              {repository.name}
              {path && ' / ' + path.split('/').join(' / ')}
            </span>
            {coverage.partial && ' · Partial coverage'}
          </div>
        </div>
        <div className="studio-switch">
          {['Split', 'Map', 'Code'].map((v) => (
            <button
              key={v}
              aria-pressed={v === mode}
              onClick={() => {
                setMode(v)
                view(v === 'Map' ? 'Map' : 'Details')
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search files, folders or symbols"
            placeholder="Search files, folders or symbols"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {['All', 'Analyzed', 'Skipped', 'Unsupported'].map((v) => (
            <button
              key={v}
              aria-pressed={v === filter}
              onClick={() => {
                change(v)
                reset()
              }}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v, i) => (
          <button key={v} disabled={!file && !!i} aria-pressed={pane === v} onClick={() => view(v)}>
            {['Files', 'Map', 'Code'][i]}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane}>
        <div className="api-list">
          <div className="api-caption">
            File explorer
            <button
              aria-label="Collapse folders"
              onClick={() => {
                expand(new Set(['']))
                treeTurn(0)
              }}
            >
              <ChevronsDownUp />
            </button>
          </div>
          <div className="file-tree" ref={treeRef}>
            {rows.slice(first, first + 60).map((r) => {
              const dir = !r.file
              const Icon = expanded.has(r.path) ? ChevronDown : ChevronRight
              return (
                <button
                  key={r.path}
                  title={r.path || repository.name}
                  data-reveal={r.path === (focusFolder ?? path)}
                  aria-expanded={dir ? expanded.has(r.path) : undefined}
                  aria-pressed={!dir ? path === r.path : undefined}
                  style={{ paddingLeft: 0.35 + Math.min(6, r.depth) * 1.05 + 'em' }}
                  onClick={() => (dir ? folder(r.path) : choose(r.path))}
                >
                  {dir ? (
                    <>
                      <Icon />
                      <Folder className="folder-icon" />
                    </>
                  ) : (
                    <Glyph path={r.path} />
                  )}
                  <span>{r.path ? base(r.path) : repository.name}</span>
                  {r.file && <i data-status={r.file.status} aria-label={status[r.file.status]} />}
                </button>
              )
            })}
            {!file && <p>No matching files.</p>}
          </div>
          <Pager what="tree rows" index={first} size={60} total={rows.length} move={treeTurn} />
          <div className="api-caption">Symbols</div>
          <div className="file-symbols">
            {definitions.slice(symbolPage, symbolPage + 12).map((s, i) => (
              <button
                key={i}
                title={s.kind + ' ' + s.name}
                aria-pressed={s === symbol}
                onClick={() => jump(s.line)}
              >
                {s.kind === 'class' ? <Box /> : <em>ƒx</em>}
                <span>{s.name}</span>
                <small>L{s.line}</small>
              </button>
            ))}
            {!definitions.length && <p>No named symbols detected.</p>}
          </div>
          <Pager
            what="symbols"
            index={symbolPage}
            size={12}
            total={definitions.length}
            move={more}
          />
          <button className="api-link" onClick={advanced}>
            File inventory <ArrowUpRight />
          </button>
        </div>
        {file ? (
          <>
            <FileMap
              key={path}
              path={path}
              name={repository.name}
              deps={related}
              page={depPage}
              total={deps.length}
              turn={turn}
              folder={revealFolder}
              select={(d) => {
                if (d.kind === 'Local import') choose(d.name)
                else {
                  if (mode === 'Map') setMode('Split')
                  jump(d.line)
                }
              }}
              show={() => {
                if (mode === 'Map') setMode('Split')
                view('Details')
              }}
            />
            <div className="api-details file-detail">
              <div className="api-caption">
                <Glyph path={path} />
                <b title={path}>{base(path)}</b>
                <small data-status={file.status}>
                  {source && <Check />}
                  {status[file.status]}
                </small>
              </div>
              <div className="walk-explain">
                <Info />
                <div>
                  <b>File purpose</b>
                  {purpose}
                </div>
              </div>
              {source && (
                <Preview
                  key={path + ':' + line}
                  path={path}
                  line={line}
                  session={session}
                  inspect={inspect}
                  jump={jump}
                  hidden={protectedPaths.has(path) || evidence.limited}
                />
              )}
              {source && (
                <>
                  <div className="file-heading">
                    Dependencies
                    <Pager
                      what="imports"
                      index={depPage}
                      size={2}
                      total={deps.length}
                      move={turn}
                    />
                  </div>
                  <div className="file-deps">
                    {related.map((d, i) => (
                      <button
                        key={i}
                        title={d.name + ' · line ' + d.line}
                        onClick={() => (d.kind === 'Local import' ? choose(d.name) : jump(d.line))}
                      >
                        {d.kind === 'Local import' ? (
                          <Glyph path={d.name} />
                        ) : d.kind === 'External package' ? (
                          <Package />
                        ) : (
                          <TriangleAlert />
                        )}
                        <b>{d.kind === 'Local import' ? base(d.name) : d.name}</b>
                        <small>{d.kind}</small>
                        <ChevronRight />
                      </button>
                    ))}
                    {!deps.length && <p>No imports detected.</p>}
                  </div>
                  <div className="impact-links">
                    {start && (
                      <button onClick={() => trace(start)}>
                        Workflows <ArrowUpRight />
                      </button>
                    )}
                    <button
                      onClick={() => impact(symbol && symbol.kind !== 'interface' ? symbol : path)}
                    >
                      Change impact <ArrowUpRight />
                    </button>
                  </div>
                </>
              )}
              {!source && <p>{file.size.toLocaleString()} bytes · Source unavailable</p>}
            </div>
          </>
        ) : (
          <div className="api-empty">Try a different search or file status.</div>
        )}
      </div>
    </div>
  )
}
function Glyph({ path }: { path: string }) {
  const ext = base(path).split('.').at(-1)!
  return ext.length <= 3 ? <span className="file-glyph">{ext.toUpperCase()}</span> : <FileText />
}
function Preview({
  session,
  path,
  line,
  inspect,
  jump,
  hidden,
}: {
  session: Session
  path: string
  line: number
  inspect: Props['inspect']
  jump: (n: number) => void
  hidden: boolean
}) {
  const [source, setSource] = useState<Awaited<ReturnType<Session['getSourceExcerpt']>> | null>()
  const [message, report] = useState('')
  const { state } = useAnalysis()
  const busy = state.status === 'ready' && state.reading
  const available = session.getRepositorySnapshot().capabilities.sourceExcerpts
  useEffect(() => {
    if (!available || hidden || busy || source !== undefined) return
    let live = true
    const timer = setTimeout(
      () =>
        session.getSourceExcerpt({ path, line }).then(
          (s) => {
            if (live) setSource(s)
          },
          () => {
            if (live) setSource(null)
          },
        ),
      100,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [busy, available, path, line, session, hidden, source])
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const e = ref.current
    if (e) {
      const row = e.querySelector<HTMLElement>('[data-hit=true]')
      if (row) e.scrollTop = Math.max(0, row.offsetTop - e.clientHeight / 2)
    }
  }, [source, line])
  return (
    <>
      <div className="file-heading">
        Source code<small role="status">{message}</small>
        {source && (
          <button
            aria-label="Copy source excerpt"
            title="Copy source excerpt"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(source.content)
                report('Copied')
              } catch {
                report('Copy failed')
              }
            }}
          >
            <Copy />
          </button>
        )}
        {available && (
          <button
            aria-label="Open full source"
            title="Open full source"
            onClick={() => inspect(path, line)}
          >
            <Maximize />
          </button>
        )}
      </div>
      {source ? (
        <>
          <div ref={ref} className="studio-code file-code">
            {source.content.split('\n').map((s, i) => {
              const n = source.line_start + i
              return (
                <div key={n} data-hit={n === line}>
                  <span>{n}</span>
                  {highlight(s, path.endsWith('.py'))}
                </div>
              )
            })}
          </div>
          {source.total_lines > source.line_end - source.line_start + 1 && (
            <div className="api-controls">
              <button
                disabled={source.line_start === 1}
                onClick={() => jump(Math.max(1, source.line_start - 7))}
              >
                Previous
              </button>
              {source.line_start}–{source.line_end} / {source.total_lines}
              <button
                disabled={source.line_end === source.total_lines}
                onClick={() => jump(source.line_end + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      ) : (
        <p>
          {!available
            ? 'Source unavailable in this session.'
            : hidden
              ? 'Protected file. Open full source to review.'
              : source === null
                ? 'Could not read this excerpt.'
                : 'Reading source…'}
        </p>
      )}
    </>
  )
}
