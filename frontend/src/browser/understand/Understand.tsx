import { useEffect, useMemo, useState, useRef, useDeferredValue } from 'react'
import { createPortal } from 'react-dom'
import {
  Search,
  Sparkles,
  X,
  ChevronRight,
  Layers,
  ArrowRight,
  Copy,
  Check,
  Waypoints,
  Terminal,
  BookOpen,
} from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import type { symbolGraph } from '../symbols/model'
import type { Cache } from '../issues/model'
import { explanation } from '../workflow/walk'
import {
  catalog,
  featurePath,
  related,
  searchHits,
  story,
  type Destination,
  type Flow,
  type Hit,
} from './model'
import { setupRows } from './setup'

type Props = {
  s: BrowserSnapshot
  graph: ReturnType<typeof symbolGraph>
  flow: Flow
  cache?: Cache
  visit: (target: Destination, hit?: Hit) => void
}
const tabs = ['Search', 'Story', 'Features', 'Setup'] as const
type Tab = (typeof tabs)[number]
const icons = [Search, BookOpen, Waypoints, Terminal]
const location = (h: Hit) => h.path + (h.line ? ':' + h.line : '')
function action(h: Hit): [Destination, string] | undefined {
  if (h.issue) return ['.issues', 'Open issue']
  if (h.site?.kind === 'variable') return ['.env-map', 'Open environment']
  if (h.site?.schema) return ['.data-map', 'Open model']
  if (h.site?.kind === 'route' || h.site?.kind === 'request') return ['.http', 'Open API']
  if (h.entry) return ['.symbol-map', 'Open symbol']
  if (h.kind === 'file' && h.why === 'parsed') return ['architecture', 'Show on map']
}
// Page memory only. Replacing a repository must not replay the introduction.
let introduced = false
const actions = [
  ['Story', 'Repository Story', 'Take a 1-minute tour'],
  ['Features', 'Explore a Feature', 'Trace a code path'],
  ['Setup', 'Setup Assistant', 'Run it locally'],
] as const
function ActionIcon({ tab }: { tab: Tab }) {
  const id = 'quick-' + tab
  const colors =
    tab === 'Story'
      ? ['#8df5ff', '#2a9bff', '#003fd3']
      : tab === 'Features'
        ? ['#dfb2ff', '#9047ff', '#4716ba']
        : ['#66ffdc', '#01be91', '#006c57']
  return (
    <svg aria-hidden="true" viewBox="0 0 52 48">
      <defs>
        <linearGradient id={id} x2="0.35" y2="1">
          {colors.map((c, i) => (
            <stop key={c} offset={i / 2} stopColor={c} />
          ))}
        </linearGradient>
        <radialGradient id={id + '-ball'} cx=".32" cy=".25" r=".76">
          {colors.map((c, i) => (
            <stop key={c} offset={i / 2} stopColor={c} />
          ))}
        </radialGradient>
      </defs>
      {tab === 'Story' ? (
        <g strokeLinejoin="round">
          <path
            d="M26 44Q17 39 4 41V9Q15 6 26 11Q37 6 48 9V41Q35 39 26 44Z"
            fill="#0757dd"
            stroke="#0051bb"
            strokeWidth="2"
          />
          <path
            d="M26 40Q19 34 7 36V5Q19 3 26 10Q33 3 45 5V36Q33 34 26 40Z"
            fill={'url(#' + id + ')'}
            stroke="#138af2"
            strokeWidth="2"
          />
          <path
            d="M25 37Q18 32 10 33V8Q20 8 25 13M27 37Q34 32 42 33V8Q32 8 27 13"
            fill="#fff"
            opacity=".43"
          />
          <path d="M26 11V40" stroke="#075edd" strokeWidth="2" />
        </g>
      ) : tab === 'Features' ? (
        <g>
          <path d="M10 34L26 13L42 34" fill="none" stroke="#7130e0" strokeWidth="5" />
          {[10, 26, 42].map((x) => (
            <circle key={x} cx={x} cy={x === 26 ? 13 : 34} r="9" fill={'url(#' + id + '-ball)'} />
          ))}
        </g>
      ) : (
        <g>
          <rect x="6" y="5" width="40" height="39" rx="9" fill="#007a60" />
          <rect
            x="7"
            y="4"
            width="38"
            height="37"
            rx="8"
            fill={'url(#' + id + ')'}
            stroke="#09b58a"
          />
          <path
            d="M16 15L23 22L16 29M26 29H35"
            stroke="white"
            strokeWidth="3.5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
    </svg>
  )
}
type Launch = { tab: Tab; query?: string; hit?: Hit }
export function Understand(props: Props) {
  const [launch, setLaunch] = useState<Launch>()
  const [detail, mode] = useState(false)
  const [popup, setPopup] = useState<'intro' | 'open' | 'closed'>(() =>
    introduced ? 'closed' : 'intro',
  )
  const [query, type] = useState('')
  const [active, point] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const term = useDeferredValue(query.trim())
  const searching = !!query.trim()
  const index = useMemo(
    () => (searching ? catalog(props.s, props.graph, props.flow, props.cache) : []),
    [searching, props.s, props.graph, props.flow, props.cache],
  )
  const results = useMemo(() => (term ? searchHits(index, term) : []), [index, term])
  const shown = results.slice(0, 5)
  const open = popup !== 'closed'
  function dismiss() {
    setPopup('closed')
    type('')
    point(0)
  }
  function start(tab: Tab, hit?: Hit) {
    setLaunch({ tab, hit, query: tab === 'Search' ? query : '' })
    dismiss()
  }
  useEffect(() => {
    introduced = true
    if (popup !== 'intro') return
    const timer = window.setTimeout(() => setPopup('closed'), 8500)
    return () => window.clearTimeout(timer)
  }, [popup])
  useEffect(() => {
    function outside(e: Event) {
      // Let a graph click finish before collapsing the popover moves its target.
      if (
        e.type === 'focusin' &&
        e.target instanceof Element &&
        (e.target.matches('.studio .title') || !e.target.matches(':focus-visible'))
      )
        return
      if (!root.current?.contains(e.target as Node)) dismiss()
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) {
        dismiss()
        field.current?.blur()
        return
      }
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.repeat) return
      if (!launch && document.querySelector('dialog[open]')) return
      e.preventDefault()
      if (launch) setLaunch(undefined)
      else {
        setLaunch({ tab: 'Search', query })
        dismiss()
      }
    }
    window.addEventListener('keydown', key)
    if (open) {
      document.addEventListener('click', outside, true)
      document.addEventListener('focusin', outside)
    }
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [open, launch, query])
  return (
    <div className="understand-trigger" ref={root} data-display={popup}>
      <div className="quick-field">
        <button
          aria-label="Search and explore"
          title="Open full search"
          onClick={() => start('Search')}
        >
          <Search />
        </button>
        <input
          type="text"
          role="combobox"
          ref={field}
          aria-label="Search or explore"
          aria-expanded={open}
          aria-controls={open ? 'quick-options' : undefined}
          aria-haspopup={searching ? 'listbox' : 'dialog'}
          aria-activedescendant={searching && shown[active] ? 'quick-' + active : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder="Search or explore..."
          onClick={() => setPopup('open')}
          onFocus={() => {
            if (!launch) setPopup('open')
          }}
          onChange={(e) => {
            type(e.target.value)
            point(0)
            setPopup('open')
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              start('Search', term === query.trim() ? shown[active] : undefined)
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!searching) {
                root.current?.querySelector<HTMLButtonElement>('.quick-card')?.focus()
                return
              }
              point(
                Math.max(0, Math.min(shown.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))),
              )
            }
          }}
        />
        <kbd onClick={() => field.current?.focus()}>
          {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}
        </kbd>
      </div>
      {open && (
        <div
          id="quick-options"
          className="quick-options"
          role={searching ? 'listbox' : 'dialog'}
          aria-label={searching ? 'Search results' : 'Quick actions'}
          onPointerEnter={() => setPopup('open')}
        >
          {searching ? (
            <>
              {term !== query.trim() ? (
                <p>Searching…</p>
              ) : shown.length ? (
                shown.map((h, i) => (
                  <button
                    key={i}
                    role="option"
                    id={'quick-' + i}
                    aria-selected={active === i}
                    className="quick-match"
                    onClick={() => start('Search', h)}
                  >
                    <span>
                      {h.title}
                      <small>{location(h)}</small>
                    </span>
                    {h.kind}
                  </button>
                ))
              ) : (
                <p>No matches</p>
              )}
              <button
                className="quick-all"
                role="option"
                aria-selected={false}
                onClick={() => start('Search')}
              >
                Open full search <ArrowRight />
              </button>
            </>
          ) : (
            <>
              <div className="quick-hint">
                <Sparkles />
                New here? Take a repository tour.
                <button aria-label="Dismiss quick actions" onClick={dismiss}>
                  <X />
                </button>
              </div>
              <div className="quick-cards">
                {actions.map(([tab, title, desc]) => (
                  <button className="quick-card" key={tab} onClick={() => start(tab)}>
                    <ActionIcon tab={tab} />
                    <strong>{title}</strong>
                    <span>{desc}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {launch &&
        createPortal(
          <Panel
            {...props}
            initial={launch}
            detail={detail}
            mode={mode}
            close={() => setLaunch(undefined)}
          />,
          document.body,
        )}
    </div>
  )
}
function Panel({
  initial,
  s,
  graph,
  flow,
  cache,
  visit,
  detail,
  mode,
  close,
}: Props & { initial: Launch; detail: boolean; mode: (v: boolean) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [tab, change] = useState<Tab>(initial.tab)
  const [query, type] = useState(initial.query ?? '')
  const term = useDeferredValue(query)
  const [hit, pick] = useState<Hit | undefined>(initial.hit)
  const [cursor, point] = useState(0)
  const [stage, move] = useState(0)
  const [limit, more] = useState(30)
  const hits = useMemo(() => catalog(s, graph, flow, cache), [s, graph, flow, cache])
  const paths = useMemo(() => new Set(s.source_analysis.map((f) => f.path)), [s])
  const results = useMemo(
    () => (tab === 'Features' || term.trim() ? searchHits(hits, term, tab === 'Features') : []),
    [hits, term, tab],
  )
  const frames = useMemo(() => (tab === 'Story' ? story(s, hits, flow) : []), [tab, s, hits, flow])
  const frame = frames[stage]
  const trace = useMemo(
    () => (hit?.start ? featurePath(hit.start, flow, hit.site) : undefined),
    [flow, hit],
  )
  const links = useMemo(() => (hit ? related(s, hit, trace?.steps ?? []) : []), [s, hit, trace])
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    input.current?.focus()
    return () => el.close()
  }, [])
  useEffect(() => {
    dialog.current?.querySelector('.un-body')?.scrollTo(0, 0)
    more(30)
    point(0)
    if (!hit) input.current?.focus()
    else dialog.current?.querySelector<HTMLButtonElement>('.un-back')?.focus()
  }, [tab, hit, term, stage])
  function go(target: Destination, h?: Hit) {
    dialog.current?.close()
    close()
    visit(target, h)
  }
  function switchTo(t: Tab) {
    change(t)
    type('')
    pick(undefined)
    move(0)
  }
  function source(h: Hit) {
    return s.capabilities.sourceExcerpts && paths.has(h.path)
  }
  function row(h: Hit, i: number) {
    const open = source(h)
    return (
      <button
        className="un-row"
        key={i}
        disabled={!open && !action(h)}
        onClick={() => go(open ? 'source' : action(h)![0], h)}
      >
        <small>{h.kind}</small>
        <span>
          <strong>{h.title}</strong>
          <em>{location(h)}</em>
          {h.why && <em>{h.why}</em>}
        </span>
        {(open || action(h)) && <ChevronRight />}
      </button>
    )
  }
  const launch = hit && action(hit)
  const home = tab === 'Search' && !query.trim()
  return (
    <dialog
      className="un-panel"
      ref={dialog}
      aria-label="Explore repository"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="un-shell">
        <header>
          <strong>Explore</strong>
          <div>
            {['Beginner', 'Developer'].map((m, i) => (
              <button key={m} aria-pressed={detail === !!i} onClick={() => mode(!!i)}>
                {m}
              </button>
            ))}
          </div>
          <button aria-label="Close explorer" onClick={close}>
            <X />
          </button>
        </header>
        <nav aria-label="Exploration tools">
          {tabs.map((t, i) => {
            const Icon = icons[i]
            return (
              <button key={t} aria-pressed={tab === t} onClick={() => switchTo(t)}>
                <Icon />
                {t}
              </button>
            )
          })}
        </nav>
        {s.repository.origin === 'portable' && (
          <p>Saved analysis · unverified · source unavailable</p>
        )}
        {(tab === 'Search' || tab === 'Features') && !hit && (
          <label>
            <Search />
            <input
              ref={input}
              type="search"
              aria-label="Search repository"
              autoComplete="off"
              spellCheck={false}
              value={query}
              placeholder={
                tab === 'Features'
                  ? 'Find a feature by name or path'
                  : 'Files, symbols, endpoints, variables…'
              }
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (!results.length || term !== query) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  pick(results[cursor])
                  return
                }
                if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
                e.preventDefault()
                const next = Math.max(
                  0,
                  Math.min(results.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)),
                )
                point(next)
                more(Math.max(next + 1, limit))
                requestAnimationFrame(() =>
                  dialog.current
                    ?.querySelector('[data-current=true]')
                    ?.scrollIntoView({ block: 'nearest' }),
                )
              }}
            />
          </label>
        )}
        <div className="un-body">
          {frame ? (
            <div key={stage} className="un-story">
              <small>
                Repository story · {stage + 1} / {frames.length} {stage === 0 && ' · ~1 min'}
              </small>
              <h2>{frame.title}</h2>
              <p>{frame.body}</p>
              {frame.rows.length > 0 && (
                <div className="un-scene">
                  <Layers />
                  {frame.rows.slice(0, 3).map((h, i) => (
                    <button
                      key={i}
                      title={location(h)}
                      onClick={() =>
                        source(h) ? go('source', h) : go(frame.target, { ...h, start: frame.start })
                      }
                    >
                      <span>
                        {h.title}
                        {!detail && <em>{location(h)}</em>}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {frame.rows.slice(detail ? 0 : 3, limit).map(row)}
              {frame.rows.length > limit && (
                <button onClick={() => more(limit + 30)}>Show more</button>
              )}
              <button
                className="un-link"
                onClick={() =>
                  go(
                    frame.target,
                    frame.start
                      ? { ...frame.start, kind: 'function', start: frame.start }
                      : undefined,
                  )
                }
              >
                {frame.action}
                <ArrowRight />
              </button>
            </div>
          ) : tab === 'Setup' ? (
            <Setup s={s} detail={detail} hits={hits} go={go} />
          ) : hit ? (
            <>
              <button className="un-back" onClick={() => pick(undefined)}>
                ← Results
              </button>
              <h2>{hit.title}</h2>
              <p>
                {location(hit)} {hit.why && ' · ' + hit.why}
              </p>
              <div className="un-actions">
                {hit.start && (
                  <button className="un-primary" onClick={() => go('.workflow', hit)}>
                    Trace workflow
                  </button>
                )}
                {launch && <button onClick={() => go(launch[0], hit)}>{launch[1]}</button>}
                {source(hit) && <button onClick={() => go('source', hit)}>View source</button>}
              </div>
              {trace && (
                <>
                  <h3>Possible path</h3>
                  <div className="un-path">
                    {trace.path
                      .slice(0, limit)
                      .map((step, i) =>
                        row({ ...step, why: detail ? step.reason : explanation(step) }, i),
                      )}
                  </div>
                  {trace.steps.some((n) => n.schema) && <h3>Schema</h3>}
                  {trace.steps
                    .filter((n) => n.schema)
                    .slice(0, limit)
                    .map((step, i) =>
                      row({ ...step.schema!, kind: 'schema', title: step.title }, i),
                    )}
                  {detail && (
                    <>
                      <h3>All steps · {trace.steps.length}</h3>
                      {trace.steps
                        .slice(0, limit)
                        .map((n, i) => row({ ...n, why: n.parent?.title }, i))}
                    </>
                  )}
                </>
              )}
              {links.length > 0 && (
                <>
                  <h3>Related files and references</h3>
                  {links.slice(0, limit).map(row)}
                </>
              )}
              {!trace && !links.length && <p>No linked path detected.</p>}
              {Math.max(
                links.length,
                (detail ? trace?.steps.length : trace?.path.length) ?? 0,
                trace?.steps.filter((n) => n.schema).length ?? 0,
              ) > limit && <button onClick={() => more(limit + 30)}>Show more</button>}
            </>
          ) : home ? (
            <>
              {tabs.slice(1).map((t, i) => {
                const Icon = icons[i + 1]
                return (
                  <button key={t} className="un-row" onClick={() => switchTo(t)}>
                    <Icon />
                    <span>
                      {['Take a repository tour', 'Trace a feature', 'Set up locally'][i]}
                    </span>
                    <ChevronRight />
                  </button>
                )
              })}
            </>
          ) : (
            <>
              <p role="status">
                {term !== query
                  ? 'Searching…'
                  : results.length
                    ? results.length + ' matches'
                    : 'No matches. Try a file or symbol name.'}
              </p>
              {results.slice(0, limit).map((h, i) => (
                <button
                  className="un-row"
                  data-current={cursor === i}
                  key={i}
                  onClick={() => pick(h)}
                >
                  <small>{h.kind}</small>
                  <span>
                    <strong>{h.title}</strong>
                    <em>
                      {location(h)}
                      {detail && ' · ' + (h.why ?? '')}
                    </em>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {results.length > limit && (
                <button onClick={() => more(limit + 30)}>Show more</button>
              )}
            </>
          )}
        </div>
        {frame ? (
          <footer>
            <button onClick={close}>Skip</button>
            <progress value={stage + 1} max={frames.length} />
            <button disabled={!stage} onClick={() => move(stage - 1)}>
              Previous
            </button>
            <button
              className="un-primary"
              onClick={() => (stage === frames.length - 1 ? close() : move(stage + 1))}
            >
              {stage === frames.length - 1 ? 'Done' : 'Next'}
            </button>
          </footer>
        ) : (
          tab === 'Search' &&
          !hit && (
            <footer>
              {['api', 'function', 'file', 'model', 'env', 'imports', 'issue', 'tech'].map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    type(k + ':')
                    input.current?.focus()
                  }}
                >
                  {k}:
                </button>
              ))}
            </footer>
          )
        )}
      </div>
    </dialog>
  )
}

function Setup({
  s,
  detail,
  hits,
  go,
}: {
  s: BrowserSnapshot
  detail: boolean
  hits: Hit[]
  go: Props['visit']
}) {
  const rows = useMemo(() => setupRows(s), [s])
  const vars = useMemo(
    () =>
      Array.from(new Map(hits.filter((h) => h.kind === 'env').map((h) => [h.title, h])).values()),
    [hits],
  )
  const [copied, mark] = useState('')
  const [limit, more] = useState(30)
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      mark(key)
    } catch {
      mark('failed')
    }
  }
  return (
    <>
      <div className="un-actions">
        <button onClick={() => go('.guide')}>
          Repository guidelines <ArrowRight />
        </button>
      </div>
      <p>
        {rows.length
          ? 'Review scripts before running commands in each manifest folder.'
          : 'No setup commands identified.'}
      </p>
      {rows.slice(0, limit).map((r, i) => (
        <div className="un-row" key={i}>
          <Terminal />
          <span>
            <strong>{r.command || r.label}</strong>
            <em>
              {r.path} · {r.note}
            </em>
            {r.command && detail && <em>{r.label}</em>}
          </span>
          {r.command && (
            <button aria-label={'Copy ' + r.command} onClick={() => copy(String(i), r.command!)}>
              {copied === String(i) ? <Check /> : <Copy />}
            </button>
          )}
        </div>
      ))}
      {rows.length > limit && <button onClick={() => more(limit + 30)}>Show more</button>}
      {vars.length > 0 && (
        <>
          <h3>Environment · {vars.length}</h3>
          <div className="un-actions">
            <button onClick={() => go('.env-map')}>Explore references</button>
            {vars.every((h) => /^[A-Za-z_]\w*$/.test(h.title)) && (
              <button onClick={() => copy('template', vars.map((h) => h.title + '=').join('\n'))}>
                {copied === 'template' ? 'Copied' : 'Copy blank template'}
              </button>
            )}
          </div>
          {vars.slice(0, 10).map((h) => (
            <button className="un-row" key={h.title} onClick={() => go('.env-map', h)}>
              <span>
                {h.title}
                <em>{location(h)}</em>
              </span>
              <ChevronRight />
            </button>
          ))}
        </>
      )}
      {copied === 'failed' && (
        <p role="alert">Clipboard unavailable. Select the text to copy it.</p>
      )}
    </>
  )
}
