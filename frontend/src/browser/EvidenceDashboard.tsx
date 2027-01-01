import { httpLinks, matchReason } from './http/links'
import { useState, useEffect, useMemo, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Copy,
  Database,
  FileText,
  Info,
  KeyRound,
  Layers,
  Maximize,
  Minus,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react'
import type { Session, Finding } from './engine/types'
import { label, type symbolGraph } from './symbols/model'
import { evidenceLabels } from './EvidencePanel'
import { highlight } from './environment/highlight'
import { endpointParts } from './http/model'
import { Pager } from './MapPager'
import { useAnalysis } from './state/AnalysisProvider'

type Props = {
  session: Session
  symbols: ReturnType<typeof symbolGraph>
  protectedPaths: Set<string>
  inspect: (path: string, line?: number) => void
  endpoint: (f: Finding) => void
  advanced: () => void
}
const extra = Object.values(evidenceLabels).filter((v) => v !== 'Route' && v !== 'Technology')
const cite = (f: Finding) => f.path + (f.line ? ':' + f.line : '')
function Title({ f }: { f: Finding }) {
  const api = endpointParts(f)
  if (api)
    return (
      <>
        <span className="api-badge" data-method={api.verb}>
          {api.verb}
        </span>
        <b>{api.path}</b>
      </>
    )
  const Icon =
    f.kind === 'variable'
      ? KeyRound
      : f.kind === 'model'
        ? Database
        : f.kind === 'cycle' || f.kind === 'unresolved'
          ? TriangleAlert
          : Layers
  return (
    <>
      <Icon data-kind={f.kind} />
      <b>{f.label}</b>
    </>
  )
}
export function EvidenceDashboard({ session, advanced, ...actions }: Props) {
  const { repository, coverage, evidence } = session.getRepositorySnapshot()
  const ordered = evidence.findings
  const [query, search] = useState('')
  const [filter, choose] = useState('All')
  const [index, select] = useState(0)
  const [mode, toggle] = useState('Graph')
  const [developer, setDeveloper] = useState(false)

  const [pane, view] = useState('Routes')
  const [closed, hide] = useState(false)

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const exact: Finding[] = [],
      routes: Finding[] = [],
      others: Finding[] = []
    for (const f of ordered) {
      if (filter !== 'All' && filter !== (f.kind === 'route' ? 'Routes' : evidenceLabels[f.kind]))
        continue
      if (
        q &&
        ![cite(f), f.label, f.basis, evidenceLabels[f.kind]].some((t) =>
          t.toLowerCase().includes(q),
        )
      )
        continue
      // Prefer a complete endpoint path over a longer route with the same prefix.
      if (q && (f.label.toLowerCase() === q || endpointParts(f)?.path.toLowerCase() === q))
        exact.push(f)
      else if (f.kind === 'route') routes.push(f)
      else others.push(f)
    }
    return exact.concat(routes, others)
  }, [ordered, query, filter])
  const start = rows[index]
  const first = Math.floor(index / 40) * 40
  function reset(n = 0) {
    select(n)
    view('Routes')
    hide(false)
  }
  function show() {
    hide(false)
    view('Details')
  }
  return (
    <div
      className="api-screen variable-screen schema-screen symbols-screen trace-screen walk-screen impact-screen proof-screen"
      tabIndex={-1}
    >
      <div className="studio-heading">
        <div>
          <h2>Evidence</h2>
          <div className="studio-crumb">
            <span>{repository.name}</span> / Evidence{' '}
            {(coverage.partial || evidence.codeLimited || evidence.limited) &&
              ' - Partial coverage'}
          </div>
        </div>
        <div className="studio-switch walk-mode">
          {['Beginner', 'Developer mode'].map((name, i) => (
            <button key={name} aria-pressed={developer === !!i} onClick={() => setDeveloper(!!i)}>
              {name}
            </button>
          ))}
        </div>
        <div className="studio-switch">
          {['Graph', 'List', 'Focus'].map((v) => (
            <button
              key={v}
              aria-pressed={v === mode}
              onClick={() => {
                toggle(v)
                if (start) view('Map')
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
            aria-label="Search by finding, file or detection rule"
            placeholder="Search by finding, file or detection rule"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {['All', 'Routes', 'Technology'].map((v) => (
            <button
              key={v}
              aria-pressed={filter === v}
              onClick={() => {
                choose(v)
                reset()
              }}
            >
              {v}
            </button>
          ))}
          <select
            aria-label="More categories"
            value={extra.includes(filter) ? filter : ''}
            onChange={(e) => {
              choose(e.target.value || 'All')
              reset()
            }}
          >
            <option value="">More</option>
            {extra.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v) => (
          <button
            key={v}
            disabled={!start && v !== 'Routes'}
            aria-pressed={pane === v}
            onClick={() => {
              view(v)
              hide(false)
            }}
          >
            {v === 'Routes' ? 'Findings' : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane} data-closed={closed}>
        <div className="api-list">
          <div className="api-caption">
            Findings <small>{rows.length}</small>
          </div>
          <div className="api-rows" key={JSON.stringify([filter, query, first])}>
            {rows.slice(first, first + 40).map((s, i) => (
              <button
                key={i}
                aria-pressed={s === start}
                title={cite(s)}
                onClick={() => {
                  select(first + i)
                  hide(false)
                  view('Map')
                }}
              >
                <Title f={s} />
                <small>{cite(s)}</small>
              </button>
            ))}
            {!start && (
              <p>{ordered.length ? 'No matching findings.' : 'No supported evidence found.'}</p>
            )}
          </div>
          <Pager what="findings" index={index} size={40} total={rows.length} move={reset} />
          <button className="api-link" onClick={advanced}>
            Evidence report <ArrowUpRight />
          </button>
        </div>
        {start ? (
          <Proof
            key={JSON.stringify([filter, query, index])}
            f={start}
            session={session}
            {...actions}
            mode={mode}
            developer={developer}
            closed={closed}
            show={show}
            close={() => {
              hide(true)
              view('Map')
            }}
          />
        ) : (
          <div className="api-empty">
            {ordered.length
              ? 'Try another file or clear the filters.'
              : 'No supported evidence was detected.'}
          </div>
        )}
      </div>
    </div>
  )
}
type Detail = Omit<Props, 'advanced'> & {
  f: Finding
  mode: string
  developer: boolean
  closed: boolean
  show: () => void
  close: () => void
}

function Proof({
  f,
  mode,
  developer,
  session,
  symbols,
  protectedPaths,
  inspect,
  endpoint,
  closed,
  show,
  close,
}: Detail) {
  const { evidence, capabilities, repository } = session.getRepositorySnapshot()
  const { state } = useAnalysis()
  const reading = state.status === 'ready' && state.reading
  const [preview, setPreview] = useState<Awaited<ReturnType<Session['getSourceExcerpt']>> | null>()
  const [copy, copied] = useState('')
  const [step, seek] = useState(2)
  const [zoom, scale] = useState(100)
  const [angle, rotate] = useState(0)
  const available =
    capabilities.sourceExcerpts && !!session.getSourceFile(f.path) && f.basis !== 'Example key only'
  const protectedFile = evidence.limited || protectedPaths.has(f.path) || f.kind === 'variable'
  const api = endpointParts(f)
  const match = httpLinks(evidence.findings).requests.get(f)
  const owner = f.owner === undefined ? undefined : symbols.byFile.get(f.path)?.[f.owner]
  const fn = owner ? label(owner) + '()' : undefined
  const location = cite(f)
  const kind = evidenceLabels[f.kind]
  const strength =
    repository.origin === 'portable'
      ? 'Unverified snapshot'
      : f.kind === 'unresolved'
        ? 'Unresolved'
        : f.kind === 'insight' || f.kind === 'cycle'
          ? 'Inferred relationship'
          : f.basis === 'Literal HTTP pattern' || session.getSourceFile(f.path)?.parser === 'text'
            ? 'Possible · text scan'
            : f.line && ['route', 'request', 'variable', 'model'].includes(f.kind)
              ? 'Source evidence'
              : 'Detected declaration'
  useEffect(() => {
    if (!available || protectedFile || reading || preview !== undefined) return
    let live = true
    const timer = setTimeout(() => {
      session.getSourceExcerpt({ path: f.path, line: f.line }).then(
        (result) => {
          if (live) setPreview(result)
        },
        () => {
          if (live) setPreview(null)
        },
      )
    }, 130)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [available, protectedFile, reading, session, preview, f])
  function go(n: number) {
    seek(n)
  }
  function pick(n: number) {
    go(n)
    show()
  }
  const lines = useMemo(() => preview?.content.split('\n') ?? [], [preview])
  const offset = Math.max(0, (f.line ?? 1) - (preview?.line_start ?? 1) - 1)
  const sourceLine = f.line && preview ? lines[f.line - preview.line_start] : undefined
  const registration =
    api?.side === 'route' &&
    sourceLine?.match(/\b\w+\.(get|post|put|patch|delete|head|options)\s*\(/i)
  const method =
    registration && registration[1].toUpperCase() === api?.verb
      ? registration[0].trim() + ')'
      : undefined
  const explanation =
    api?.side === 'route'
      ? (method ? method + ' registers ' : 'ARCHON found ') +
        f.label +
        (fn ? ' with ' + fn + ' as a possible handler.' : '.')
      : api?.side === 'request'
        ? 'The code references ' + f.label + '. This does not confirm a server route.'
        : f.kind === 'variable'
          ? 'ARCHON found the name ' + f.label + '. Values are hidden.'
          : f.kind === 'unresolved'
            ? 'ARCHON could not link this import to a local file. ' + f.basis + '.'
            : f.kind === 'cycle'
              ? 'These files can reach each other through imports.'
              : f.kind === 'tech'
                ? f.label + ' was identified from ' + f.path + ' (' + f.basis + ').'
                : f.label + ' was identified using ' + f.basis + '.'
  const secondary = fn ?? f.schema?.table
  const secondaryLabel = fn ? (f.kind === 'route' ? 'Handler' : 'Enclosing function') : 'Table'
  const sourceLabel = f.line ? 'Line ' + f.line : 'File level'
  const cards = [
    { title: f.label, note: 'Detected ' + kind.toLowerCase() },
    { title: f.basis, note: method ?? 'Detection rule' },
    { title: f.path, note: sourceLabel },
    ...(secondary ? [{ title: secondary, note: secondaryLabel }] : []),
  ]
  return (
    <>
      <div className="api-map walk-map">
        <div className="walk-bar">
          <strong>Evidence map</strong>
          {closed && (
            <button aria-label="Show finding details" onClick={show}>
              <PanelRight />
            </button>
          )}
          {mode !== 'List' && (
            <>
              <button
                aria-label="Reset view"
                onClick={() => {
                  scale(100)
                  rotate(0)
                }}
              >
                <Maximize />
              </button>
              <button aria-label="Zoom out" disabled={zoom <= 60} onClick={() => scale(zoom - 10)}>
                <Minus />
              </button>
              <small>{zoom}%</small>
              <button aria-label="Zoom in" disabled={zoom >= 180} onClick={() => scale(zoom + 10)}>
                <Plus />
              </button>
            </>
          )}
        </div>
        {mode === 'List' ? (
          <div className="schema-list">
            {cards.map((c, i) => (
              <button
                key={i}
                aria-pressed={step === Math.min(i, 2)}
                onClick={() => pick(Math.min(i, 2))}
              >
                <span>
                  {c.title}
                  <small>{c.note}</small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="walk-scroll proof-window">
            <div
              className="proof-map"
              data-mode={mode}
              style={
                {
                  width: zoom + '%',
                  height: zoom + '%',
                  '--turn': angle + 'deg',
                  '--factor': zoom / 100,
                } as CSSProperties
              }
              onPointerMove={(e) => {
                if (e.buttons === 1 && e.pointerType === 'mouse')
                  rotate((a) => a + e.movementX * 1.5)
              }}
            >
              {mode === 'Graph' && (
                <svg
                  className="walk-lines"
                  viewBox="0 0 600 500"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <marker
                      id="proof-tip"
                      markerWidth="6"
                      markerHeight="6"
                      refX="5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M0 0L5 3L0 6Z" fill="#1649f8" />
                    </marker>
                  </defs>
                  {[
                    'M300 123V207',
                    ...(secondary
                      ? [
                          'M300 287V307 Q300 327 280 327H178 Q158 327 158 347V370',
                          'M300 287V307 Q300 327 320 327H422 Q442 327 442 347V370',
                        ]
                      : ['M300 287V370']),
                  ].map((d, i) => {
                    const lit = step >= (i ? 2 : 1)
                    return (
                      <g key={i}>
                        <path
                          className={lit ? 'lit' : 'wire'}
                          d={d}
                          markerEnd={lit ? 'url(#proof-tip)' : undefined}
                        />
                        <path className="spark" d={d} pathLength={100} opacity={lit ? 1 : 0.65} />
                      </g>
                    )
                  })}
                </svg>
              )}
              {cards.map((c, i) => {
                const n = Math.min(i, 2)
                if (mode === 'Focus' && step !== n) return null
                return (
                  <div
                    key={i}
                    className="walk-node"
                    data-card={i}
                    data-pair={!!secondary}
                    data-selected={i === 0 || (step === n && step !== 2)}
                  >
                    <button title={c.title} onClick={() => pick(n)}>
                      <span className="walk-icon" aria-hidden="true">
                        {i === 0 ? (
                          <span className="impact-stack">
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : i === 1 ? (
                          <b>
                            <i />
                            <i />
                            <i />
                            <i />
                            <i />
                            <i />
                          </b>
                        ) : i === 2 ? (
                          <FileText />
                        ) : (
                          <CodeXml />
                        )}
                      </span>
                      <span>
                        {!i ? (
                          <>
                            <small>{c.note}</small>
                            <span className="proof-title">
                              <Title f={f} />
                            </span>
                          </>
                        ) : (
                          <>
                            <b>{c.title}</b>
                            <small>{c.note}</small>
                          </>
                        )}
                      </span>
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <div className="walk-player">
          <strong>Trace evidence</strong>
          <button aria-label="Previous step" disabled={!step} onClick={() => go(step - 1)}>
            <ChevronLeft />
          </button>
          <button aria-label="Next step" disabled={step === 2} onClick={() => go(step + 1)}>
            <ChevronRight />
          </button>
          <button aria-label="Reset trace" onClick={() => go(0)}>
            <RotateCcw />
          </button>
          <span role="status">{step + 1} of 3</span>
        </div>
      </div>
      {!closed && (
        <div className="api-details walk-detail">
          <div className="api-caption">
            Finding details
            <button aria-label="Close finding details" onClick={close}>
              <X />
            </button>
          </div>
          <div className="api-path">
            <Title f={f} />
          </div>
          <div className="walk-explain">
            <Info />
            <div>
              <b>{developer ? kind + ' · ' + location : 'Why was this detected?'}</b>
              {developer
                ? f.basis + (secondary ? ' · ' + secondaryLabel + ' ' + secondary : '')
                : explanation}
            </div>
          </div>
          <h3>Source evidence</h3>
          <button
            className="proof-file"
            aria-label="Copy source location"
            title={location}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(location)
                copied('Copied')
              } catch {
                copied('Copy failed')
              }
            }}
          >
            <FileText />
            <b>{f.path}</b>
            <span role="status">{copy}</span>
            {copy === 'Copied' ? <Check /> : <Copy />}
          </button>
          {preview ? (
            <div className="proof-code studio-code">
              {lines.slice(offset, offset + 5).map((text, i) => {
                const number = preview.line_start + offset + i
                return (
                  <div key={number} data-hit={number === f.line}>
                    <span>{number}</span>
                    <code>{highlight(text, f.path.endsWith('.py'))}</code>
                  </div>
                )
              })}
            </div>
          ) : (
            <p>
              {protectedFile
                ? 'Protected source. Inline preview hidden.'
                : !available || preview === null
                  ? 'Source preview unavailable.'
                  : 'Reading source…'}
            </p>
          )}
          <dl>
            <dt>Evidence type</dt>
            <dd>{strength}</dd>
            <dt>Detection rule</dt>
            <dd>{f.basis}</dd>
            {match && (
              <>
                <dt>Route match</dt>
                <dd>{matchReason(match)}</dd>
              </>
            )}
            <dt>Location</dt>
            <dd>{location}</dd>
          </dl>
          <div className="impact-links">
            {available && (
              <button
                onClick={() => {
                  inspect(f.path, f.line)
                }}
              >
                Open source <ArrowUpRight />
              </button>
            )}
            {match?.route && (
              <button title={cite(match.route)} onClick={() => endpoint(match.route!)}>
                Possible route <ArrowUpRight />
              </button>
            )}
            {api && (
              <button onClick={() => endpoint(f)}>
                View endpoint <ArrowUpRight />
              </button>
            )}
          </div>
          <p>
            <Info />
            {repository.origin === 'portable'
              ? 'Saved analysis · unverified'
              : f.line
                ? 'Detected from source code.'
                : 'File-level evidence. No specific line recorded.'}
          </p>
        </div>
      )}
    </>
  )
}
