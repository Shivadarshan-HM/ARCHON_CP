import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronDown, CodeXml, Search, List } from 'lucide-react'
import { MapFrame } from '../files/FileMap'
import { Pager } from '../MapPager'
import { highlight } from '../environment/highlight'
import { useAnalysis } from '../state/AnalysisProvider'
import type { Session } from '../engine/types'
import { label, type Entry } from './model'
import { describeSymbol, type Excerpt } from './describeSymbol'

const display = (e: Entry) => label(e) + (['function', 'method'].includes(e.kind) ? '()' : '')
const base = (path: string) => path.split('/').at(-1)
type Props = {
  entry: Entry
  session: Session
  protectedPaths: Set<string>
  inspect: (path: string, line: number) => void
  choose: (e: Entry) => void
  details: () => void
  show: () => void
  back?: () => void
}

function Connections({ entry, choose, inspect, show, session, back }: Props) {
  const [incoming, from] = useState(0)
  const [outgoing, to] = useState(0)
  const members = !['function', 'method'].includes(entry.kind) && entry.children.length > 0
  const count = members ? entry.children.length : entry.outgoing.length
  const sources = entry.incoming
    .slice(incoming, incoming + 2)
    .map((l) => ({
      target: l.source,
      name: display(l.source),
      line: l.site.line,
      path: l.source.path,
    }))
  const targets = members
    ? entry.children
        .slice(outgoing, outgoing + 2)
        .map((e) => ({ target: e, name: display(e), line: e.line, path: e.path }))
    : entry.outgoing
        .slice(outgoing, outgoing + 2)
        .map((l) => ({
          target: l.target,
          name: l.target ? display(l.target) : l.site.name + '()',
          line: l.site.line,
          path: entry.path,
        }))
  const nodes = [sources, targets].flatMap((row, d) =>
    row.map((link, i) => ({
      ...link,
      incoming: !d,
      x: row.length === 1 ? 50 : i ? 75 : 25,
      y: d ? 86 : 14,
    })),
  )
  const available = session.getRepositorySnapshot().capabilities.sourceExcerpts
  return (
    <MapFrame
      title={'Who calls this ' + entry.kind + '?'}
      pager={
        <div className="sy-pages">
          {back && (
            <button aria-label="Previous symbol" onClick={back}>
              <ArrowLeft />
              Back
            </button>
          )}
          <Pager
            what="callers"
            index={incoming}
            total={entry.incoming.length}
            size={2}
            move={from}
          />
          <Pager what="dependencies" index={outgoing} total={count} size={2} move={to} />
        </div>
      }
      legend={
        <div className="sy-legend">
          <span>Callers</span>
          <span>Selected</span>
          <span>{members ? 'Members' : 'Dependencies'}</span>
          <small>Calls inferred from source</small>
        </div>
      }
    >
      <svg
        className="walk-lines"
        viewBox="0 0 600 500"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          {['in', 'out'].map((id, i) => (
            <marker
              id={'sy-' + id}
              key={id}
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <path fill={i ? '#1468fe' : '#883ce4'} d="M0 0L6 3L0 6Z" />
            </marker>
          ))}
        </defs>
        {nodes.map((node, i) => {
          const x = node.x * 6
          const d = node.incoming
            ? 'M' + x + ' 110 C' + x + ' 166 300 139 300 190'
            : 'M300 287 C300 358 ' + x + ' 315 ' + x + ' 390'
          return (
            <g key={i}>
              <path
                d={d}
                className="lit"
                style={{
                  stroke: node.incoming ? '#883ce4' : '#1468fe',
                  strokeDasharray: node.target ? '' : '6 4',
                }}
                markerEnd={'url(#sy-' + (node.incoming ? 'in' : 'out') + ')'}
              />
              <path className="spark" d={d} pathLength={100} />
            </g>
          )
        })}
      </svg>
      {!sources.length && (
        <span className="sy-empty" style={{ top: '13%' }}>
          No callers detected
        </span>
      )}
      <button className="sy-node sy-center" onClick={show} title={entry.path + ':' + entry.line}>
        <span className="impact-stack">
          <i />
          <i />
          <i />
        </span>
        <b>
          {display(entry)}
          <small>
            {base(entry.path)} · Line {entry.line}
          </small>
        </b>
      </button>
      <strong className="sy-question">
        <i>5</i>
        {members ? 'What does it contain?' : 'What does it call?'}
      </strong>
      {!targets.length && (
        <span className="sy-empty" style={{ top: '85%' }}>
          No outgoing calls detected
        </span>
      )}
      {nodes.map((node, i) => (
        <button
          key={i}
          className="sy-node"
          style={{ left: node.x + '%', top: node.y + '%' }}
          data-color={node.incoming ? 'purple' : node.x > 50 ? 'green' : 'cyan'}
          title={(node.target ? '' : 'Unresolved · ') + node.path + ':' + node.line}
          disabled={(!node.target || node.target === entry) && !available}
          onClick={() =>
            node.target && node.target !== entry
              ? choose(node.target)
              : inspect(node.path, node.line)
          }
        >
          <span className="walk-icon" aria-hidden="true">
            <b>
              {Array.from({ length: 6 }, (_, face) => (
                <i key={face}>
                  {[0, 1, 3, 4].includes(face) && (node.incoming ? <CodeXml /> : 'ƒ()')}
                </i>
              ))}
            </b>
          </span>
          <b>
            {node.name}
            {(!node.target || node.target === entry) && (
              <small>
                {node.target ? 'Recursive' : 'Unresolved'} · L{node.line}
              </small>
            )}
          </b>
        </button>
      ))}
    </MapFrame>
  )
}

function Facts({ entry, session, inspect, protectedPaths, details }: Props) {
  const [source, set] = useState<Excerpt | null>()
  const { state } = useAnalysis()
  const busy = state.status === 'ready' && state.reading
  const { capabilities, evidence } = session.getRepositorySnapshot()
  const hidden = protectedPaths.has(entry.path) || evidence.limited
  const available = capabilities.sourceExcerpts
  useEffect(() => {
    if (!available || hidden || busy || source !== undefined) return
    let live = true
    const timer = setTimeout(
      () =>
        session.getSourceExcerpt({ path: entry.path, line: entry.line }).then(
          (s) => {
            if (live) set(s)
          },
          () => {
            if (live) set(null)
          },
        ),
      100,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [available, hidden, busy, source, session, entry])
  const info = describeSymbol(entry, hidden ? null : source)
  return (
    <div className="api-details ri-details">
      <section>
        <h3>
          <i>1</i>What does this {entry.kind} do?
        </h3>
        <div className="ri-body">
          <div className="ri-actions">
            <button
              disabled={!available}
              title={entry.path}
              onClick={() => inspect(entry.path, entry.line)}
            >
              {base(entry.path)}:{entry.line}
              <ArrowUpRight />
            </button>
            <button onClick={details}>
              <List />
              Symbol details
            </button>
          </div>
          <p className="ri-why">{info.purpose}</p>
          {info.code.length ? (
            <div className="sy-code">
              {info.code.map((line, i) => (
                <div key={i}>
                  <small>{entry.line + i}</small>
                  {highlight(line, entry.path.endsWith('.py'))}
                </div>
              ))}
            </div>
          ) : (
            <small>
              {hidden
                ? 'Preview hidden for protected source.'
                : available && source === undefined
                  ? 'Reading source…'
                  : 'Source unavailable in this session.'}
            </small>
          )}
        </div>
      </section>
      <section>
        <h3>
          <i>2</i>What inputs does it accept?
        </h3>
        <div className="ri-body">
          {info.params.length ? (
            <table>
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Type</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                {info.params.map((p, i) => (
                  <tr key={i}>
                    <td>
                      <code>{p.name}</code>
                    </td>
                    <td>{p.type ? <em>{p.type}</em> : 'Unknown'}</td>
                    <td>{p.description || 'Not documented'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>
              {info.callable
                ? 'No named parameters detected.'
                : 'Select a method to inspect its parameters.'}
            </p>
          )}
        </div>
      </section>
      <section>
        <h3>
          <i>3</i>What does it return?
        </h3>
        <div className="ri-body">
          {info.callable ? (
            <>
              {info.type ? <em>{info.type}</em> : <small>Return type unknown</small>}
              <p>{info.result || 'No return description or expression found in this excerpt.'}</p>
              {info.example && (
                <div className="sy-example">
                  <b>Example</b> <code>{info.example}</code>
                </div>
              )}
            </>
          ) : (
            <p>Return values apply to functions and methods.</p>
          )}
        </div>
      </section>
    </div>
  )
}

export function SymbolOverview({
  entries,
  selected,
  query,
  search,
  choose,
  details,
  back,
  ...rest
}: Omit<Props, 'entry' | 'show'> & {
  entries: Entry[]
  selected?: Entry
  query: string
  search: (value: string) => void
}) {
  const picker = useRef<HTMLDivElement>(null)
  const [open, toggle] = useState(false)
  const [offset, move] = useState(0)
  const [pane, view] = useState('Map')
  const { repository, coverage, evidence } = rest.session.getRepositorySnapshot()
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Node)) toggle(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  function select(e: Entry) {
    choose(e)
    toggle(false)
    view('Map')
  }
  const props = { ...rest, choose: select, details, back, show: () => view('Details') }
  return (
    <div
      className="api-screen symbols-screen impact-screen walk-screen review-screen sy-screen"
      tabIndex={-1}
    >
      <div className="studio-heading">
        <div>
          <h2>Code symbols</h2>
          <div className="studio-crumb">
            <span>
              {repository.name} / {selected?.path}
            </span>
            {(coverage.partial || evidence.codeLimited) && ' · Partial coverage'}
          </div>
        </div>
        <div
          className="review-picker"
          ref={picker}
          onKeyDown={(e) => {
            if (e.key === 'Escape') toggle(false)
          }}
        >
          <button
            className="review-trigger"
            aria-label="Choose symbol"
            aria-expanded={open}
            onClick={() => {
              toggle(!open)
              move(0)
            }}
          >
            <Search />
            <b>{selected ? display(selected) : 'Search symbols or files'}</b>
            <ChevronDown />
          </button>
          {open && (
            <div className="review-menu">
              <div className="api-tools">
                <label>
                  <Search />
                  <input
                    autoFocus
                    type="search"
                    value={query}
                    aria-label="Search symbols or files"
                    placeholder="Search symbols or files"
                    onChange={(e) => {
                      search(e.target.value)
                      move(0)
                    }}
                  />
                </label>
              </div>
              <div className="api-list">
                <div className="api-rows">
                  {entries.slice(offset, offset + 40).map((e, i) => (
                    <button key={i} aria-pressed={selected === e} onClick={() => select(e)}>
                      <b>{display(e)}</b>
                      <small>
                        {e.path}:{e.line}
                      </small>
                    </button>
                  ))}
                  {!entries.length && <p>No matching symbols.</p>}
                </div>
              </div>
              <Pager what="symbols" index={offset} total={entries.length} size={40} move={move} />
              <button className="api-link" onClick={details}>
                All symbols and filters <ArrowUpRight />
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="api-tabs">
        {['Map', 'Details'].map((v) => (
          <button key={v} aria-pressed={v === pane} onClick={() => view(v)}>
            {v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane}>
        {selected ? (
          <Both
            entry={selected}
            {...props}
            key={JSON.stringify([
              selected.path,
              selected.line,
              selected.name,
              selected.info.parent,
            ])}
          />
        ) : (
          <div className="api-empty">
            No matching symbols. <button onClick={details}>Browse symbols</button>
          </div>
        )}
      </div>
    </div>
  )
}
function Both(props: Props) {
  return (
    <>
      <Connections {...props} />
      <Facts {...props} />
    </>
  )
}
