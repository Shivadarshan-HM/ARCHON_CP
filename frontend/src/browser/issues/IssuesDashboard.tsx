import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Activity, ArrowUpRight, CircleDot, GitBranch, Plus, Search } from 'lucide-react'
import { Hierarchy, type Tools } from './Hierarchy'
import type { symbolGraph } from '../symbols/model'
import { codeFindings, githubRepo, issueIndex, loadPage, type Cache, type Issue } from './model'
import { Pager } from '../MapPager'

function Paste({
  manualCount,
  add,
  cancel,
}: {
  manualCount: number
  add: (issue: Issue) => void
  cancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog className="ih-dialog" ref={dialog} onCancel={cancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const title = String(data.get('title')).trim()
          if (title)
            add({
              id: 'manual-' + String(manualCount + 1),
              title,
              body: String(data.get('body')).trim(),
              labels: ['Pasted'],
              state: 'open',
            })
        }}
      >
        <h2>Paste issue</h2>
        <p>
          Include filenames, function names or steps to reproduce. Keep secrets out of the report.
          Pasted text stays in this browser session.
        </p>
        <label>
          Title
          <input autoFocus name="title" required pattern=".*\S.*" autoComplete="off" />
        </label>
        <label>
          Description
          <textarea rows={6} name="body" spellCheck={false} />
        </label>
        <div>
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="ih-primary">Analyze issue</button>
        </div>
      </form>
    </dialog>
  )
}

import { Review } from '../review/Review'
type Props = Tools & {
  symbols: ReturnType<typeof symbolGraph>
  cache?: Cache
  save: Dispatch<SetStateAction<Cache | undefined>>
}
export function IssuesDashboard({ symbols, cache, save, ...tools }: Props) {
  const { session } = tools
  const snapshot = session.getRepositorySnapshot()
  const repo = githubRepo(snapshot.repository)
  const tab = cache?.tab ?? 'GitHub Issues'
  const status = cache?.status ?? 'open'
  const findings = tab === 'Code Findings'
  const [query, search] = useState('')
  const [filter, setFilter] = useState('')
  const [pane, view] = useState('Routes')
  const [paste, setPaste] = useState(false)
  const [loading, busy] = useState(false)
  const [error, fail] = useState('')
  const [request, fetchPage] = useState({ page: 1 })
  const remote = cache?.remote[status]
  function update(patch: Partial<Cache>) {
    save((prev) => ({
      ...((prev?.session === session && prev) || { session, manual: [], remote: {} }),
      ...patch,
    }))
  }
  useEffect(() => {
    fail('')
    busy(false)
    if (!repo || findings || status === 'pasted' || (remote && request.page <= remote.page)) return
    const abort = new AbortController()
    busy(true)
    loadPage(repo, status, request.page, abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return
        save((prev) => {
          const state: Cache =
            prev?.session === session ? prev : { session, manual: [], remote: {} }
          const combined = [...(state.remote[status]?.items ?? []), ...data.items]
          const items = Array.from(new Map(combined.map((i) => [i.id, i])).values())
          return { ...state, remote: { ...state.remote, [status]: { ...data, items } } }
        })
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted)
          fail(
            e instanceof Error && e.message.includes('paste an issue')
              ? e.message
              : 'GitHub unavailable. Retry or paste an issue.',
          )
      })
      .finally(() => {
        if (!abort.signal.aborted) busy(false)
      })
    return () => abort.abort()
  }, [session, repo, findings, status, request, remote, save])
  const index = useMemo(() => issueIndex(snapshot, symbols), [snapshot, symbols])
  const records = useMemo(
    () =>
      findings
        ? codeFindings(snapshot)
        : [...(status === 'closed' ? [] : (cache?.manual ?? [])), ...(remote?.items ?? [])],
    [findings, snapshot, status, cache?.manual, remote],
  )
  const labels = useMemo(
    () => Array.from(new Set(records.flatMap((i) => i.labels))).sort(),
    [records],
  )
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return records.filter(
      (i) =>
        (!filter ||
          (filter === '@beginner'
            ? i.labels.some((l) => /good[ -]first|beginner|first[ -]timers|easy|starter/i.test(l))
            : i.labels.includes(filter))) &&
        (!q ||
          [i.title, i.body, i.path, '#' + i.number, ...i.labels].some((s) =>
            s?.toLowerCase().includes(q),
          )),
    )
  }, [records, query, filter])
  const issue = rows.find((i) => i.id === cache?.selected) ?? rows[0]
  const paths = useMemo(() => (issue ? index.matches(issue) : []), [index, issue])
  const first = Math.max(0, Math.floor(rows.indexOf(issue) / 20) * 20)
  function reset(patch: Partial<Cache>) {
    update({ selected: undefined, ...patch })
    view('Routes')
    search('')
    setFilter('')
    fetchPage({ page: 1 })
  }
  const empty = loading
    ? 'Loading GitHub issues…'
    : error ||
      (filter || query
        ? 'No matches in the loaded results.'
        : findings
          ? 'No matching findings in the analyzed files.'
          : !repo || status === 'pasted'
            ? 'Paste an issue to match it against this repository.'
            : remote?.more
              ? 'No issues on this page. Load more to continue.'
              : 'No issues found.')
  return (
    <div className="api-screen files-screen ih-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>Issues</h2>
          <div className="studio-crumb">
            <span>
              {snapshot.repository.name} / Issues {issue?.number && ' / #' + issue.number}
            </span>
            {snapshot.coverage.partial && ' · Partial coverage'}
          </div>
        </div>
        <div className="studio-switch">
          {['GitHub Issues', 'Code Findings'].map((name, i) => (
            <button key={name} aria-pressed={name === tab} onClick={() => reset({ tab: name })}>
              {i ? <Activity /> : <GitBranch />}
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search issues and findings"
            placeholder="Search issues, files or functions"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              view('Routes')
            }}
          />
        </label>
        {!findings && repo && (
          <select
            aria-label="Issue status"
            value={status}
            onChange={(e) => reset({ status: e.target.value })}
          >
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="all">All states</option>
            <option value="pasted">Pasted</option>
          </select>
        )}
        <select
          aria-label="Filter by label"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            view('Routes')
          }}
        >
          <option value="">{findings ? 'All categories' : 'All labels'}</option>
          {!findings && <option value="@beginner">Beginner friendly</option>}
          {labels.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <Review
          session={session}
          inspect={tools.inspect}
          issue={issue}
          paths={paths}
          points={index.points}
        />
        <button className="ih-add" onClick={() => setPaste(true)}>
          <Plus />
          Paste issue
        </button>
      </div>
      {paste && (
        <Paste
          manualCount={cache?.manual.length ?? 0}
          cancel={() => setPaste(false)}
          add={(i) => {
            reset({
              tab: 'GitHub Issues',
              status: 'pasted',
              manual: [i, ...(cache?.manual ?? [])],
              selected: i.id,
            })
            setPaste(false)
            view('Map')
          }}
        />
      )}
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v, i) => (
          <button
            key={v}
            disabled={!issue && !!i}
            aria-pressed={pane === v}
            onClick={() => view(v)}
          >
            {['Results', 'Map', 'Details'][i]}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane}>
        <div className="api-list">
          <div className="api-caption">
            {findings
              ? 'Code findings'
              : status === 'closed'
                ? 'Closed issues'
                : status === 'all'
                  ? 'Issues'
                  : !repo || status === 'pasted'
                    ? 'Pasted issues'
                    : 'Open issues'}
            <small>{rows.length}</small>
          </div>
          <div className="api-rows" key={JSON.stringify([first, filter, query, tab, status])}>
            {rows.slice(first, first + 20).map((i) => (
              <button
                key={i.id}
                className="ih-row"
                aria-pressed={i === issue}
                onClick={() => {
                  update({ selected: i.id })
                  view('Map')
                }}
              >
                {findings ? <Activity /> : <CircleDot />}
                <span>
                  <b>
                    {i.number ? '#' + i.number + '  ' : ''}
                    {i.title}
                  </b>
                  <span>
                    {i.labels.map((l, j) => (
                      <small key={j} data-label={l.toLowerCase()}>
                        {l}
                      </small>
                    ))}
                  </span>
                </span>
              </button>
            ))}
            {!rows.length && <p role="status">{empty}</p>}
          </div>
          <Pager
            what="results"
            index={first}
            size={20}
            total={rows.length}
            move={(i) => update({ selected: rows[i].id })}
          />
          {error && issue && <small role="alert">{error}</small>}
          {!findings && repo && status !== 'pasted' && (error || remote?.more) && (
            <button disabled={loading} onClick={() => fetchPage({ page: (remote?.page ?? 0) + 1 })}>
              {loading ? 'Loading…' : error ? 'Retry' : 'Load more issues'}
            </button>
          )}
          {repo && issue?.number && (
            <a
              className="ih-open"
              target="_blank"
              rel="noopener noreferrer"
              href={'https://github.com/' + repo + '/issues/' + issue.number}
            >
              Open on GitHub <ArrowUpRight />
            </a>
          )}
        </div>
        {issue ? (
          <Hierarchy
            key={issue.id}
            {...tools}
            index={index}
            issue={issue}
            paths={paths}
            show={() => view('Details')}
          />
        ) : (
          <div className="api-empty">
            <CircleDot />
            {empty}
          </div>
        )}
      </div>
    </div>
  )
}
