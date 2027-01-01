import { httpLinks, matchReason } from './links'
import { useMapModel } from '../useMapModel'
import { useAnalysis } from '../state/AnalysisProvider'
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Info, Search, X, PanelRight } from 'lucide-react'
import type { Session, Finding } from '../engine/types'
import { highlight } from '../environment/highlight'
import {
  endpointParts,
  collect,
  methods,
  summarize,
  type Side,
  type Verb,
  type Endpoint,
} from './model'

type Props = {
  trace: (f: Finding) => void
  initial?: Finding
  session: Session
  inspect: (path: string, line?: number) => void
  advanced: () => void
}
const labels = { route: 'Server routes', request: 'Client requests' }
function Badge({ verb }: { verb: Verb }) {
  return (
    <span className="api-badge" data-method={verb}>
      {verb}
    </span>
  )
}

function RouteMap({
  item,
  site,
  framework,
  show,
  closed,
}: {
  item: Endpoint
  site: Finding
  framework: string
  show: () => void
  closed: boolean
}) {
  const { model, controls, zoom } = useMapModel()
  const file = site.path.split('/').pop()!
  const ext = file.includes('.') ? file.split('.').pop()!.slice(0, 4).toUpperCase() : '</>'
  return (
    <div className="api-map">
      <div className="api-caption">
        {site.kind === 'route' ? 'Route map' : 'Request map'}
        {closed && (
          <button aria-label="Show endpoint details" onClick={show}>
            <PanelRight />
          </button>
        )}
      </div>
      <div className="api-stage">
        <div
          className="api-flow"
          style={{
            transform: 'scale(' + zoom / 100 + ')',
            transformOrigin: zoom > 100 ? 'left top' : 'center',
            width: zoom > 100 ? 10000 / zoom + '%' : '100%',
          }}
        >
          <button className="api-node" onClick={show} title={item.path}>
            <i aria-hidden="true">API</i>
            <Badge verb={item.method} />
            <b>{item.path}</b>
          </button>
          <div className="api-wire" />
          {model}
          <button className="api-framework" onClick={show} title={site.basis}>
            {framework}
          </button>
          <div className="api-wire" />
          <button className="api-node" onClick={show} title={site.path}>
            <strong aria-hidden="true">{ext}</strong>
            <span>
              {site.path}
              <small>Line {site.line}</small>
            </span>
          </button>
        </div>
      </div>
      {controls}
    </div>
  )
}

function Details({
  follow,
  trace,
  session,
  inspect,
  site,
  item,
  framework,
  close,
  move,
  position,
  protectedFile,
}: Pick<Props, 'session' | 'inspect'> & {
  trace: Props['trace']
  follow: (site: Finding) => void
  site: Finding
  item: Endpoint
  framework: string
  close: () => void
  move: (i: number) => void
  position: number
  protectedFile: boolean
}) {
  const { capabilities } = session.getRepositorySnapshot()
  const available = capabilities.sourceExcerpts
  const { state } = useAnalysis()
  const reading = state.status === 'ready' && state.reading
  const [line, setLine] = useState<string>()
  useEffect(() => {
    if (!available || protectedFile || reading || line !== undefined) return
    let active = true
    const timer = setTimeout(() => {
      session.getSourceExcerpt({ path: site.path, line: site.line }).then(
        (result) => {
          if (active) setLine(result.content.split('\n')[site.line! - result.line_start] ?? '')
        },
        () => {
          if (active) setLine('')
        },
      )
    }, 100)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [session, site, available, protectedFile, reading, line])
  const owner =
    site.owner === undefined
      ? undefined
      : session.getSourceFile(site.path)?.symbols[site.owner]?.name
  const direct =
    framework === 'Express' &&
    line?.match(/^\s*[\w$]+\.(\w+)\(\s*['"]([^'"]+)['"]\s*,\s*([$\w]+)\s*\)\s*;?\s*$/)
  const handler =
    direct && direct[1].toUpperCase() === item.method && direct[2] === item.path ? direct[3] : owner
  const links = httpLinks(session.getRepositorySnapshot().evidence.findings)
  const match = links.requests.get(site)
  const peers = match
    ? match.route
      ? [match.route]
      : (match.alternatives ?? [])
    : (links.clients.get(site) ?? [])
  const [peerIndex, setPeer] = useState(0)
  const peer = peers[peerIndex]
  const route = site.kind === 'route'
  return (
    <div className="api-details">
      <div className="api-caption">
        Endpoint details
        <button aria-label="Close endpoint details" onClick={close}>
          <X />
        </button>
      </div>
      <div className="api-path">
        <Badge verb={item.method} />
        {item.path}
      </div>
      <dl>
        <dt>{route ? 'Framework' : 'Client'}</dt>
        <dd title={site.basis}>{framework}</dd>
        <dt>{route ? 'Handler' : 'Caller'}</dt>
        <dd>{handler || 'Not detected'}</dd>
        <dt>Source locations</dt>
        <dd>{item.sites.length}</dd>
      </dl>
      {peer && (
        <div className="api-controls">
          {peers.length > 1 && (
            <button
              aria-label="Previous related site"
              disabled={!peerIndex}
              onClick={() => setPeer(peerIndex - 1)}
            >
              ←
            </button>
          )}
          <button
            className="api-link"
            title={peer.label + ' · ' + peer.path + ':' + peer.line}
            onClick={() => follow(peer)}
          >
            {route ? 'Possible client' : match?.route ? 'Possible route' : 'Check route'} ·{' '}
            {peer.path.split('/').pop()}:{peer.line}
            <ArrowUpRight />
          </button>
          {peers.length > 1 && (
            <button
              aria-label="Next related site"
              disabled={peerIndex === peers.length - 1}
              onClick={() => setPeer(peerIndex + 1)}
            >
              →
            </button>
          )}
        </div>
      )}
      <div className="api-caption">Source evidence</div>
      {item.sites.length > 1 && (
        <div className="api-controls">
          <button
            aria-label="Previous location"
            disabled={!position}
            onClick={() => move(position - 1)}
          >
            <ChevronLeft />
          </button>
          {position + 1} / {item.sites.length}
          <button
            aria-label="Next location"
            disabled={position === item.sites.length - 1}
            onClick={() => move(position + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      <small>{site.path}</small>
      <div className="api-code">
        <span>{site.line}</span>
        <div>
          {!available
            ? 'Source unavailable in this session.'
            : protectedFile
              ? 'Protected source'
              : line === undefined
                ? 'Reading source\u2026'
                : line
                  ? highlight(
                      line.trim().slice(0, 500) + (line.trim().length > 500 ? '\u2026' : ''),
                      site.path.endsWith('.py'),
                    )
                  : 'Source unavailable'}
        </div>
      </div>
      {(route || site.owner !== undefined || match?.route) && (
        <button
          className="api-link"
          onClick={() => trace(!route && site.owner === undefined ? match!.route! : site)}
        >
          {!route && site.owner === undefined ? 'Trace possible route' : 'Trace workflow'}{' '}
          <ArrowUpRight />
        </button>
      )}
      {available && (
        <button className="api-link" onClick={() => inspect(site.path, site.line)}>
          Open source <ArrowUpRight />
        </button>
      )}
      <p>
        <Info />
        {match ? matchReason(match) : 'Detected from source code. Runtime behavior is unverified.'}
      </p>
    </div>
  )
}

export function ApiDashboard({ initial, session, inspect, advanced, trace }: Props) {
  const { repository, evidence, coverage } = session.getRepositorySnapshot()
  const index = useMemo(() => collect(evidence.findings, ''), [evidence])
  const protectedPaths = useMemo(
    () => new Set(evidence.findings.filter((f) => f.kind === 'variable').map((f) => f.path)),
    [evidence],
  )
  const parts = initial && endpointParts(initial)
  const first = parts && index[parts.side].get(parts.path)?.get(parts.verb)
  const [side, choose] = useState<Side>(parts?.side ?? (index.route.size ? 'route' : 'request'))
  const [query, search] = useState(first?.path ?? '')
  const [method, filter] = useState<Verb>()
  const [selected, select] = useState<Endpoint | undefined>(first)
  const [position, move] = useState(
    first && initial ? Math.max(0, first.sites.indexOf(initial)) : 0,
  )
  const [page, turn] = useState(0)
  const [closed, hide] = useState(false)
  const [pane, view] = useState(first ? 'Map' : 'Routes')
  const items = useMemo(
    () =>
      summarize(index[side], query)
        .rows.flatMap((r) => r.entries)
        .filter((e) => !method || e.method === method),
    [index, side, query, method],
  )
  const start = page * 40
  const item = selected ?? items[start]
  const locations = useMemo(() => {
    if (!item) return []
    const term = query.trim().toLowerCase()
    if (!term || item.sites[0].label.toLowerCase().includes(term)) return item.sites
    const matches = (f: Finding) =>
      f.path.toLowerCase().includes(term) || f.basis.toLowerCase().includes(term)
    return [...item.sites.filter(matches), ...item.sites.filter((f) => !matches(f))]
  }, [item, query])
  const site = locations[position]
  const framework = site?.basis.match(/\b(Express|Flask|FastAPI|fetch)\b/i)?.[0] ?? site?.basis
  function reset(next = 0) {
    turn(next)
    select(undefined)
    move(0)
    view('Routes')
  }
  function show() {
    hide(false)
    view('Details')
  }
  return (
    <div className="api-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>API endpoints</h2>
          <div className="studio-crumb">
            <span>{repository.name}</span> / HTTP {coverage.partial && ' - Partial analysis'}
          </div>
        </div>
        <div className="studio-switch">
          {(['route', 'request'] as const).map((v) => (
            <button
              key={v}
              aria-pressed={side === v}
              onClick={() => {
                choose(v)
                filter(undefined)
                search('')
                reset()
              }}
            >
              {labels[v]}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search endpoints"
            placeholder="Search paths, methods or files"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {[undefined, ...methods].map((v) => (
            <button
              key={v ?? 'all'}
              data-method={v}
              aria-pressed={method === v}
              onClick={() => {
                filter(v)
                reset()
              }}
            >
              {v ?? 'All'}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v) => (
          <button
            key={v}
            disabled={!item && v !== 'Routes'}
            aria-pressed={pane === v}
            onClick={() => {
              view(v)
              hide(false)
            }}
          >
            {v === 'Routes' ? labels[side] : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={item ? pane : 'Routes'} data-closed={closed}>
        <div className="api-list">
          <div className="api-caption">{labels[side]}</div>
          <div className="api-rows" key={side + query + method + page}>
            {items.slice(start, start + 40).map((e) => (
              <button
                key={e.method + e.path}
                aria-pressed={e === item}
                title={e.path}
                onClick={() => {
                  select(e)
                  move(0)
                  hide(false)
                  view('Map')
                }}
              >
                <Badge verb={e.method} />
                <b>{e.path}</b>
              </button>
            ))}
            {!item && (
              <p>
                {query || method
                  ? 'No matches. Try another method or path.'
                  : 'No ' + labels[side].toLowerCase() + ' detected in the analyzed files.'}
              </p>
            )}
          </div>
          {items.length > 40 && (
            <div className="api-controls">
              <button
                aria-label="Previous endpoints"
                disabled={!page}
                onClick={() => reset(page - 1)}
              >
                <ChevronLeft />
              </button>
              {start + 1}&ndash;{Math.min(items.length, start + 40)} / {items.length}
              <button
                aria-label="Next endpoints"
                disabled={start + 40 >= items.length}
                onClick={() => reset(page + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
          <button className="api-link" onClick={advanced}>
            HTTP evidence <ArrowUpRight />
          </button>
        </div>
        {site ? (
          <>
            <RouteMap item={item} site={site} framework={framework} closed={closed} show={show} />
            {!closed && (
              <Details
                trace={trace}
                follow={(f) => {
                  const ep = endpointParts(f)!
                  const next = index[ep.side].get(ep.path)?.get(ep.verb)
                  if (!next) return
                  choose(ep.side)
                  filter(undefined)
                  search(ep.path)
                  turn(0)
                  select(next)
                  move(next.sites.indexOf(f))
                  show()
                }}
                key={JSON.stringify([side, item.method, item.path, site.path, site.line, position])}
                session={session}
                inspect={inspect}
                item={item}
                site={site}
                position={position}
                move={move}
                framework={framework}
                protectedFile={evidence.limited || protectedPaths.has(site.path)}
                close={() => {
                  hide(true)
                  view('Map')
                }}
              />
            )}
          </>
        ) : (
          <div className="api-empty">Select a detected endpoint to see its source map.</div>
        )}
      </div>
    </div>
  )
}
