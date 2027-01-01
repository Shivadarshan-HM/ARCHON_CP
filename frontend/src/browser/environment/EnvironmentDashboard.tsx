import {Pager} from '../MapPager'
import { useMemo, useState } from 'react'
import {
  KeyRound,
  Database,
  LockKeyhole,
  SlidersHorizontal,
  ArrowUpRight,
  Search,
  ShieldCheck,
  ChevronRight,
  PanelRight,
  X,
  FileText,
} from 'lucide-react'
import type { Session } from '../engine/types'
import { categories, variables, filterVariables, type Variable, type Category } from './model'
import { useMapModel } from '../useMapModel'

const icons = {
  'API keys': KeyRound,
  Credentials: LockKeyhole,
  Connections: Database,
  Settings: SlidersHorizontal,
}
const singular = {
  'API keys': 'API key',
  Credentials: 'Credential',
  Connections: 'Connection',
  Settings: 'Setting',
}
function Mark({ category }: { category: Category }) {
  const Icon = icons[category]
  return (
    <span className="variable-icon" data-kind={category}>
      <Icon />
    </span>
  )
}
function Emblem({ category }: { category: Category }) {
  const Icon = icons[category]
  return (
    <>
      {Array.from({ length: 9 }, (_, i) => (
        <span
          key={i}
          style={{ transform: 'translateZ(' + i + 'px) translateY(' + -i * 0.55 + 'px)' }}
        >
          {category === 'API keys' ? (
            <svg viewBox="0 0 120 110" aria-hidden="true">
              {i === 8 && (
                <defs>
                  <linearGradient id="usage-gold" x2="0.4" y2="1">
                    <stop stopColor="#ff9900" />
                    <stop offset=".45" stopColor="#ffdf25" />
                    <stop offset="1" stopColor="#ffa000" />
                  </linearGradient>
                </defs>
              )}
              <path
                style={i === 8 ? { fill: 'url(#usage-gold)' } : undefined}
                fillRule="evenodd"
                d="M65 46 A27 27 0 1 1 78 59 L51 86 L44 79 L38 85 L45 92 L36 101 L29 94 L24 99 Q17 106 10 99 Q4 92 11 85 Z M102 34 A13 13 0 1 0 76 34 A13 13 0 1 0 102 34"
              />
            </svg>
          ) : (
            <Icon />
          )}
        </span>
      ))}
    </>
  )
}
type Props = {
  initial?: string
  session: Session
  inspect: (path: string, line?: number) => void
  advanced: () => void
}
function Usage({
  item,
  inspect,
  available,
  show,
  close,
  closed,
  query,
}: {
  item: Variable
  inspect: Props['inspect']
  available: boolean
  show: () => void
  close: () => void
  closed: boolean
  query: string
}) {
  const { model, controls, zoom } = useMapModel(<Emblem category={item.category} />)
  const { files, sites, reads } = useMemo(() => {
    const term = query.trim().toLowerCase()
    const files = [...item.files.keys()].sort(
      (a, b) =>
        Number(b.toLowerCase().includes(term)) - Number(a.toLowerCase().includes(term)) ||
        a.localeCompare(b),
    )
    const sites = files.flatMap((path) => item.files.get(path)!)
    return { files, sites, reads: sites.filter((f) => f.basis !== 'Example key only').length }
  }, [item, query])
  const [index, move] = useState(0)
  const current = sites[index]
  const fileIndex = files.indexOf(current.path)
  const start = Math.floor(fileIndex / 3) * 3
  const shown = files.slice(start, start + 3)
  const offset = Math.floor(index / 5) * 5
  function selectFile(i: number) {
    move(sites.indexOf(item.files.get(files[i])![0]))
  }
  return (
    <>
      <div className="api-map">
        <div className="api-caption">
          Usage map{' '}
          <Pager what="files" total={files.length} index={fileIndex} size={3} move={selectFile} />
          {closed && (
            <button aria-label="Show variable details" onClick={show}>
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
            {model}
            <button className="api-framework" title={item.name} onClick={show}>
              {item.name}
            </button>
            <svg
              className="usage-branches"
              viewBox="0 0 300 80"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {shown.map((path, i) => {
                const x = ((i + 0.5) * 300) / shown.length
                return (
                  <g key={path}>
                    <path
                      d={'M150 0 C150 54 ' + x + ' 13 ' + x + ' 75'}
                      vectorEffect="non-scaling-stroke"
                    />
                    <circle cx={x} cy="75" r="4" />
                  </g>
                )
              })}
            </svg>
            <div className="usage-files">
              {shown.map((path, i) => {
                const name = path.split('/').pop()!
                return (
                  <button
                    key={path}
                    title={path}
                    aria-label={'View ' + path}
                    aria-pressed={path === current.path}
                    onClick={() => {
                      selectFile(start + i)
                      show()
                    }}
                  >
                    <strong>{name.split('.').pop()?.slice(0, 4).toUpperCase()}</strong>
                    <b>{name}</b>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        {controls}
      </div>
      {!closed && (
        <div className="api-details">
          <div className="api-caption">
            Variable details
            <button aria-label="Close variable details" onClick={close}>
              <X />
            </button>
          </div>
          <div className="api-path">
            <Mark category={item.category} />
            {item.name}
          </div>
          <dl>
            <dt>Category</dt>
            <dd>{singular[item.category]}</dd>
            <dt>Source reads</dt>
            <dd>{reads}</dd>
            <dt>Files</dt>
            <dd>{files.length}</dd>
          </dl>
          {item.clientHint && (
            <small>Possible client exposure. Check the build configuration.</small>
          )}
          <div className="api-caption">Source evidence</div>
          {sites.slice(offset, offset + 5).map((f, i) => (
            <button
              key={offset + i}
              className="usage-site"
              aria-pressed={offset + i === index}
              onClick={() => move(offset + i)}
              title={f.basis}
            >
              <FileText />
              <span>{f.path}</span>
              <small>Line {f.line}</small>
              <ChevronRight />
            </button>
          ))}
          <Pager what="references" index={index} size={5} total={sites.length} move={move} />
          {current.basis === 'Example key only' ? (
            <p>Example key only. Runtime use is unverified.</p>
          ) : available ? (
            <button className="api-link" onClick={() => inspect(current.path, current.line)}>
              Open source <ArrowUpRight />
            </button>
          ) : (
            <p>Source unavailable in this session.</p>
          )}
          <p>
            <ShieldCheck />
            Only variable names are shown.
          </p>
        </div>
      )}
    </>
  )
}
export function EnvironmentDashboard({ initial, session, inspect, advanced }: Props) {
  const { repository, evidence, capabilities, coverage } = session.getRepositorySnapshot()
  const all = useMemo(
    () =>
      variables(evidence.findings, '').sort(
        (a, b) => categories.indexOf(a.category) - categories.indexOf(b.category),
      ),
    [evidence],
  )
  const [query, search] = useState('')
  const [category, filter] = useState<Category>()
  const [index, select] = useState(() => Math.max(0, all.findIndex(item=>item.name===initial)))
  const [pane, view] = useState('Routes')
  const [closed, hide] = useState(false)
  const items = useMemo(
    () => filterVariables(all, query).filter((v) => !category || v.category === category),
    [all, query, category],
  )
  const item = items[index]
  const start = Math.floor(index / 40) * 40
  function reset(i = 0) {
    select(i)
    view('Routes')
    hide(false)
  }
  return (
    <div className="api-screen variable-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>Environment variables &amp; API keys</h2>
          <div className="studio-crumb">
            <span>{repository.name}</span> / Environment{' '}
            {(coverage.partial || evidence.limited) && ' - Partial analysis'}
          </div>
        </div>
        <span>
          <ShieldCheck />
          Names only
        </span>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search variables or files"
            placeholder="Search variables or files"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <div className="api-methods">
          {[undefined, ...categories].map((v) => (
            <button
              key={v ?? 'All'}
              data-kind={v}
              aria-pressed={category === v}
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
            {v === 'Routes' ? 'Variables' : v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane} data-closed={closed}>
        <div className="api-list">
          <div className="api-caption">
            Variables <small>{items.length}</small>
          </div>
          <div className="api-rows" key={JSON.stringify([category, query, start])}>
            {items.slice(start, start + 40).map((v, i) => (
              <button
                key={v.name}
                aria-pressed={v === item}
                aria-label={'Select ' + v.name}
                onClick={() => {
                  select(start + i)
                  hide(false)
                  view('Map')
                }}
              >
                <Mark category={v.category} />
                <b>{v.name}</b>
                <small title="References">{v.reads}</small>
              </button>
            ))}
            {!item && (
              <p>
                {all.length
                  ? 'No matches. Try another name or category.'
                  : 'No environment variables detected in the analyzed files.'}
              </p>
            )}
          </div>
          <Pager what="variables" index={index} total={items.length} size={40} move={reset} />
          <button className="api-link" onClick={advanced}>
            Environment evidence <ArrowUpRight />
          </button>
        </div>
        {item ? (
          <Usage
            key={JSON.stringify([item.name, query])}
            item={item}
            inspect={inspect}
            query={query}
            available={capabilities.sourceExcerpts}
            closed={closed}
            show={() => {
              hide(false)
              view('Details')
            }}
            close={() => {
              hide(true)
              view('Map')
            }}
          />
        ) : (
          <div className="api-empty">Select a variable to see where it is used.</div>
        )}
      </div>
    </div>
  )
}
