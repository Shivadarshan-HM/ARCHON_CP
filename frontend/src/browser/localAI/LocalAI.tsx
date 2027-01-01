import { ContextMap } from './ContextMap'
import { Pager } from '../MapPager'
import { useMemo, useEffect, useRef, useState } from 'react'
import {
  Search,
  Settings,
  Copy,
  Sparkles,
  MessageSquare,
  X,
  ArrowUpRight,
  ShieldCheck,
  ChevronDown,
  ArrowRight,
  Download,
  ArrowUp,
} from 'lucide-react'
import { device, check, bounded, prepare, explain } from './native'
import { indexFiles, evidence, promptFor, reviewed, scopes, type Scope } from './facts'
import type { BrowserSnapshot } from '../engine/types'
import type { symbolGraph } from '../symbols/model'

type Props = {
  snapshot: BrowserSnapshot
  graph: ReturnType<typeof symbolGraph>
  close: () => void
  path?: string
  reveal: (path: string, line: number) => void
}
type Task = 'check' | 'prepare' | 'generate'
const descriptions: Record<Scope, string> = {
  Overview: 'Explore the repository structure and find a starting point.',
  'Current file': 'Understand this file and identify definitions worth reading.',
  'Change review': 'Find potential dependents and checks to make before editing.',
}

export function LocalAI({ snapshot, graph, path: initial, reveal, close }: Props) {
  const files = useMemo(() => indexFiles(snapshot), [snapshot])
  const [path, setPath] = useState(() =>
    initial && files.has(initial) ? initial : files.keys().next().value,
  )
  const [query, search] = useState('')
  const [open, toggle] = useState(false)
  const [offset, move] = useState(0)
  const [pane, view] = useState('Details')
  const [copied, copyStatus] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const matches = useMemo(
    () =>
      open
        ? Array.from(files.keys()).filter((p) => p.toLowerCase().includes(query.toLowerCase()))
        : [],
    [files, open, query],
  )
  function select(p: string) {
    setPath(p)
    if (scope === 'Overview') choose('Current file')
    toggle(false)
    expand(new Set())
    show('')
    tell('')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key !== 'Escape' || document.querySelector('dialog[open], .xp-screen')) return
      if (open) toggle(false)
      else close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open, close])

  const [scope, choose] = useState<Scope>('Overview')
  const [state, setState] = useState<'off' | Awaited<ReturnType<typeof check>>>('off')
  const [busy, setBusy] = useState<Task>()
  const [message, tell] = useState('')
  const [answer, show] = useState('')
  const [progress, update] = useState<number>()
  const job = useRef<AbortController | undefined>(undefined)
  const facts = useMemo(
    () => evidence(snapshot, graph, scope, path, files),
    [snapshot, graph, scope, path, files],
  )
  useEffect(
    () => () => {
      job.current?.abort()
      job.current = undefined
    },
    [],
  )
  function cancel() {
    job.current?.abort()
    job.current = undefined
    setBusy(undefined)
    update(undefined)
    tell('Stopped. Your analysis is still available.')
  }
  async function run(task: Task) {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    setBusy(task)
    show('')
    tell('')
    try {
      const api = device()
      if (task === 'check') {
        const value = await bounded(controller, 10000, () => check(api))
        if (job.current === controller) setState(value)
      } else if (api && task === 'prepare') {
        await bounded(controller, 600000, (signal) =>
          prepare(api, signal, (n) => {
            if (job.current === controller) update(n)
          }),
        )
        if (job.current === controller) setState('available')
      } else if (api && task === 'generate' && facts.length) {
        const text = await bounded(controller, 60000, (signal) =>
          explain(api, signal, promptFor(scope, facts)),
        )
        if (job.current !== controller) return
        const valid = reviewed(text, facts.length)
        if (valid) show(valid)
        else
          tell(
            'The response was empty, too long or missing valid evidence references. Review the observations or try again.',
          )
      } else setState('unavailable')
    } catch (error) {
      if (job.current !== controller) return
      setState('off')
      tell(
        error instanceof DOMException && error.name === 'TimeoutError'
          ? 'The device took too long. Try again or continue with static analysis.'
          : 'Local AI could not start or finish. Check browser permissions and device resources, then retry.',
      )
    } finally {
      if (job.current === controller) {
        job.current = undefined
        setBusy(undefined)
        update(undefined)
      }
    }
  }
  const [expanded, expand] = useState<Set<number>>(new Set())
  const observations = useRef<HTMLDivElement>(null)
  const answerHeading = useRef<HTMLHeadingElement>(null)
  const allOpen = facts.slice(1).every((_, i) => expanded.has(i + 1))
  function showReference(index: number) {
    expand((previous) => new Set(previous).add(index))
    requestAnimationFrame(() => {
      const row = observations.current?.querySelector<HTMLElement>(`[data-observation="${index}"]`)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }

  const focus = scope === 'Overview' ? facts[1]?.path : path
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    copyStatus('')
    scroll.current?.scrollTo(0, 0)
  }, [scope, path, answer])
  async function copy() {
    try {
      await navigator.clipboard.writeText(answer)
      copyStatus('Copied')
    } catch {
      copyStatus('Copy failed. Select text to copy.')
    }
  }
  return (
    <div
      className="api-screen impact-screen walk-screen review-screen sy-screen la-screen"
      tabIndex={-1}
    >
      <div className="studio-heading">
        <div>
          <h2>Local AI</h2>
          <div className="studio-crumb">
            <span>
              {snapshot.repository.name}
              {scope !== 'Overview' && ' / ' + path}
            </span>
          </div>
        </div>
        <div className="studio-switch" role="group" aria-label="Explanation focus">
          {scopes.map((s) => (
            <button
              key={s}
              disabled={!!busy || (s !== 'Overview' && !path)}
              aria-pressed={scope === s}
              onClick={() => {
                toggle(false)
                choose(s)
                expand(new Set())
                show('')
                tell('')
              }}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="la-tools">
        <div
          className="review-picker"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
          }}
        >
          <button
            className="review-trigger"
            disabled={!!busy || !files.size}
            aria-expanded={open}
            aria-label="Choose file"
            onClick={() => {
              search('')
              move(0)
              toggle(!open)
            }}
          >
            <Search />
            <b>{scope === 'Overview' ? 'Explore a parsed file' : path}</b>
            <ChevronDown />
          </button>
          {open && (
            <div className="review-menu">
              <div className="api-tools">
                <label>
                  <Search />
                  <input
                    type="search"
                    autoFocus
                    aria-label="Search parsed files"
                    placeholder="Search parsed files"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value)
                      move(0)
                    }}
                  />
                </label>
              </div>
              <div className="api-list">
                <div className="api-rows">
                  {matches.slice(offset, offset + 40).map((p) => (
                    <button key={p} onClick={() => select(p)}>
                      {p}
                    </button>
                  ))}
                  {!matches.length && <p>No matching files</p>}
                </div>
              </div>
              <Pager
                what="parsed files"
                index={offset}
                size={40}
                total={matches.length}
                move={move}
              />
            </div>
          )}
        </div>
        <div className="la-state" data-state={busy || state} role="status">
          <strong>
            {busy === 'check'
              ? 'Checking device…'
              : busy === 'prepare'
                ? 'Preparing model… ' + (progress === undefined ? '' : progress + '%')
                : busy === 'generate'
                  ? 'Generating on this device…'
                  : state === 'off'
                    ? 'Local AI is off'
                    : state === 'available'
                      ? 'On-device model ready'
                      : state === 'downloadable'
                        ? 'Model download required'
                        : state === 'downloading'
                          ? 'Browser model download in progress'
                          : 'On-device model unavailable'}
          </strong>
        </div>
        <button aria-label="Local AI settings" onClick={() => dialog.current?.showModal()}>
          <Settings />
        </button>
      </div>
      <div className="api-tabs">
        {['Map', 'Details'].map((v) => (
          <button key={v} aria-pressed={pane === v} onClick={() => view(v)}>
            {v}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane}>
        <div className="la-context">
          {focus ? (
            <ContextMap
              key={focus}
              files={files}
              path={focus}
              select={select}
              busy={!!busy}
              scope={scope}
              show={() => {
                view('Details')
                showReference(1)
              }}
            />
          ) : (
            <div className="api-empty">No file context available</div>
          )}
          <div className="la-private">
            <ShieldCheck />
            <div>
              <strong>Private by design</strong>
              <br />
              Only analysis counts and fixed instructions go to the local model.
            </div>
          </div>
        </div>
        <section className="la-detail">
          <header>
            <Sparkles />
            <strong>Local explanation</strong>
            <small aria-live="polite">{copied}</small>
            <button aria-label="Copy explanation" onClick={copy} disabled={!answer}>
              <Copy />
            </button>
          </header>
          <div className="la-scroll" ref={scroll}>
            {snapshot.repository.origin === 'portable' && (
              <p className="ai-warning">
                Saved observations are unverified. Check the original repository.
              </p>
            )}

            {!facts.length ? (
              <p>No parsed source available. Analyze a supported project first.</p>
            ) : (
              <>
                {!answer && <h3>{descriptions[scope]}</h3>}
                {message && (
                  <p className="ai-warning" role="alert">
                    {message}
                  </p>
                )}
                {busy && (
                  <progress
                    aria-label="Local model task"
                    max={100}
                    value={busy === 'prepare' ? progress : undefined}
                  />
                )}
                {!busy && state === 'off' && !message && (
                  <p>Check browser support before generating an explanation.</p>
                )}
                {!busy && state === 'available' && !message && !answer && (
                  <p>Generate a short English explanation from the evidence below.</p>
                )}
                {!busy && state === 'unavailable' && (
                  <p>
                    Use a secure browser that supports the built-in Prompt API on this device. All
                    standard tools remain available.
                  </p>
                )}
                {!busy && (state === 'downloadable' || state === 'downloading') && (
                  <p>
                    The browser may download and retain several GB of model data. Use an unmetered
                    connection. Stopping ARCHON may leave browser-managed downloads in progress. No
                    analysis is sent for setup.
                  </p>
                )}
                {answer && (
                  <div className="ai-answer">
                    <h3 ref={answerHeading} tabIndex={-1}>
                      What stands out
                    </h3>
                    <p>
                      {answer.split(/(\[\d+\])/g).map((part, i) => {
                        if (i % 2 === 0) return part
                        const number = Number(part.slice(1, -1))
                        return (
                          <button
                            key={i}
                            aria-label={'Show observation ' + number}
                            onClick={() => showReference(number - 1)}
                          >
                            {part}
                          </button>
                        )
                      })}
                    </p>
                    <h3>Where to start</h3>
                    <ol className="la-steps">
                      {facts.slice(1, 3).map((fact, i) => (
                        <li key={i}>
                          {scope === 'Overview'
                            ? i
                              ? 'Compare the next file’s dependencies'
                              : 'Inspect the highlighted file'
                            : !i
                              ? 'Review the selected file'
                              : fact.path !== path
                                ? 'Check this importer before editing'
                                : 'Inspect this definition'}{' '}
                          <button
                            aria-label={'Review evidence ' + (i + 2)}
                            onClick={() => showReference(i + 1)}
                          >
                            [{i + 2}]
                          </button>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                <div className="ai-fact-head">
                  <h3>Source evidence</h3>
                  {facts.length > 1 && (
                    <button
                      aria-controls="ai-observations"
                      aria-expanded={allOpen}
                      onClick={() => expand(allOpen ? new Set() : new Set(facts.map((_, i) => i)))}
                    >
                      {allOpen ? 'Collapse all' : 'Expand all'}
                    </button>
                  )}
                </div>
                <div id="ai-observations" className="ai-facts" ref={observations}>
                  {facts.map((f, i) => (
                    <div key={i} data-observation={i} tabIndex={-1}>
                      <b>[{i + 1}]</b>
                      <div>
                        {f.path && f.line ? (
                          <button className="ai-source" onClick={() => reveal(f.path!, f.line!)}>
                            {f.caption} · Line {f.line}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        ) : (
                          <strong>Repository overview</strong>
                        )}
                        {(i === 0 || expanded.has(i)) && <p id={'ai-fact-' + i}>{f.text}</p>}
                      </div>
                      {i > 0 && (
                        <button
                          className="ai-disclose"
                          aria-label={'Observation ' + (i + 1) + ' details'}
                          aria-expanded={expanded.has(i)}
                          onClick={() =>
                            expand((previous) => {
                              const next = new Set(previous)
                              if (next.has(i)) next.delete(i)
                              else next.add(i)
                              return next
                            })
                          }
                        >
                          <ChevronDown size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {answer && (
                  <button className="ai-return" onClick={() => answerHeading.current?.focus()}>
                    <ArrowUp size={14} /> Back to explanation
                  </button>
                )}
              </>
            )}
          </div>
          {facts.length > 0 && (
            <footer>
              <div className="ai-actions">
                <button onClick={() => dialog.current?.showModal()}>
                  <MessageSquare />
                  Review prompt
                </button>
                {busy ? (
                  <button onClick={cancel}>Cancel request</button>
                ) : (
                  <>
                    {state === 'available' ? (
                      <button className="ai-primary" onClick={() => run('generate')}>
                        {answer ? 'Regenerate explanation' : 'Generate locally'} <Sparkles />
                      </button>
                    ) : (
                      <>
                        {(state === 'downloadable' || state === 'downloading') && (
                          <button className="ai-primary" onClick={() => run('prepare')}>
                            <Download size={15} aria-hidden="true" />
                            {state === 'downloadable' ? 'Download model' : 'Wait for model'}
                          </button>
                        )}
                        <button
                          className={
                            state === 'off' || state === 'unavailable' ? 'ai-primary' : undefined
                          }
                          onClick={() => run('check')}
                        >
                          {state === 'off' ? 'Check device' : 'Check again'}{' '}
                          <ArrowRight size={15} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
              <small>AI explanations can be wrong. Verify against the source.</small>
            </footer>
          )}
        </section>
      </div>
      <dialog className="la-dialog" aria-label="Local AI settings" ref={dialog}>
        <header>
          <strong>What the model sees</strong>
          <button aria-label="Close settings" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </header>
        <p>
          Only numbered observations and a fixed instruction go to the browser’s model. File links,
          identifiers, source text and environment values stay out of the prompt. No API key or
          cloud fallback is used.
        </p>

        {facts.length > 0 && <pre>{promptFor(scope, facts)}</pre>}
        <p>Leaving Local AI stops the request and clears the response.</p>
        <div className="ai-actions">
          {state !== 'off' && (
            <button
              disabled={!!busy}
              onClick={() => {
                setState('off')
                tell('')
                show('')
                dialog.current?.close()
              }}
            >
              Turn off
            </button>
          )}
          <button onClick={close}>Close local AI</button>
        </div>
      </dialog>
    </div>
  )
}
