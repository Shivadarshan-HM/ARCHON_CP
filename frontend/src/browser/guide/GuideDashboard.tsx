import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Search,
  GitPullRequest,
  GitBranch,
  Layers,
  FlaskConical,
  CodeXml,
  FileText,
  Copy,
  ChevronLeft,
  ChevronRight,
  Compass,
} from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { FolderModel, MapFrame } from '../files/FileMap'
import { Pager } from '../MapPager'
import { parseGuide } from './documents'
import { contributorIndex, rationale, testing } from './model'

type Section = ReturnType<typeof parseGuide>[number]
type Item = {
  title: string
  path: string
  section?: Section
  candidate?: ReturnType<typeof contributorIndex>['ranked'][number]
}
const base = (p: string) => p.split('/').at(-1)!
function range(s: Section) {
  return 'Lines ' + (s.start + 1) + '–' + s.end
}
function icon(title: string) {
  if (/test|check/i.test(title)) return FlaskConical
  if (/branch|fork/i.test(title)) return GitBranch
  if (/pull|submit/i.test(title)) return GitPullRequest
  if (/code|style|standard/i.test(title)) return CodeXml
  return Layers
}
function Roadmap({
  items,
  index,
  select,
}: {
  items: Item[]
  index: number
  select: (i: number) => void
}) {
  const first = Math.floor(index / 5) * 5
  const group = items.slice(first, first + 5)
  const docs = new Set(group.map((i) => i.path))
  const label = group[0].candidate
    ? 'Source files'
    : docs.size === 1
      ? base(group[0].path)
      : 'Source documents'
  const rows =
    group.length === 5
      ? [[0], [1, 2], [3], [4]]
      : group.length === 4
        ? [[0], [1, 2], [3]]
        : group.map((_, i) => [i])
  const points = rows.flatMap((row, i) =>
    row.map((n, j) => ({
      n,
      x: row.length === 1 ? 50 : j ? 75 : 25,
      y: 12 + (76 * (i + 1)) / rows.length,
    })),
  )
  return (
    <MapFrame
      title="Contribution roadmap"
      pager={
        <Pager what="roadmap sections" index={index} total={items.length} size={5} move={select} />
      }
    >
      <svg
        className="walk-lines"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {points.flatMap(({ n, x, y }) => {
          const prior = points.filter((p) => p.y < y)
          const parents = prior.length
            ? prior.filter((p) => p.y === prior.at(-1)!.y)
            : [{ x: 50, y: 12 }]
          return parents.map((parent) => {
            const mid = (parent.y + y) / 2
            const d = ['M', parent.x, parent.y, 'C', parent.x, mid, x, mid, x, y].join(' ')
            return (
              <Fragment key={n + '-' + parent.x}>
                <path className="lit" d={d} />
                <path className="spark" pathLength={100} d={d} />
              </Fragment>
            )
          })
        })}
      </svg>
      <div className="gd-root">
        <FolderModel />
        <b>{label}</b>
      </div>
      {points.map(({ x, y, n }) => {
        const item = group[n],
          Icon = icon(item.title)
        return (
          <button
            key={n}
            className="gd-node"
            aria-pressed={first + n === index}
            title={item.path + ' · ' + item.title}
            onClick={() => select(first + n)}
            style={{
              left: x + '%',
              top: y + '%',
              color: ['#099dce', '#7145da', '#dc6817', '#069872', '#174bec'][n],
            }}
          >
            <span>
              <Icon />
              <Icon />
              <Icon />
            </span>
            <b>{item.title}</b>
            {item.section && <small>{range(item.section)}</small>}
          </button>
        )
      })}
    </MapFrame>
  )
}

function Instructions({
  section: s,
  checked,
  toggle,
}: {
  section: Section
  checked: Set<string>
  toggle: (key: string) => void
}) {
  const [full, show] = useState(false)
  const [notice, say] = useState('')
  const start = full ? 0 : s.start
  const lines = s.lines.slice(start, full ? s.lines.length : s.end)
  const tasks = s.lines.slice(s.start, s.end).flatMap((line, i) => {
    const m = line.match(/^\s*[-*+]\s+\[ \]\s+(.+)/)
    return m ? [{ key: JSON.stringify([s.path, s.start + i]), text: m[1] }] : []
  })
  return (
    <>
      <h3>{s.title}</h3>
      <button className="gd-link" onClick={() => show(!full)}>
        {s.path} · {range(s)}
      </button>
      <div
        className="gd-lines"
        key={String(full)}
        ref={(node) => {
          if (node && full) node.scrollTop = (node.children[s.start] as HTMLElement)?.offsetTop || 0
        }}
      >
        {lines.map((line, i) => (
          <div key={i} data-match={start + i >= s.start && start + i < s.end}>
            <small>{start + i + 1}</small>
            <span>{line || ' '}</span>
          </div>
        ))}
      </div>
      <button className="gd-link" onClick={() => show(!full)}>
        <FileText />
        {full ? 'Back to excerpt' : 'View original file'}
      </button>
      {s.commands.length > 0 && (
        <>
          <h4>Commands</h4>
          {s.commands.map(([i, cmd]) => (
            <button
              className="gd-command"
              key={i}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(cmd)
                  say('Copied line ' + (i + 1))
                } catch {
                  say('Select the command in the excerpt to copy it.')
                }
              }}
            >
              <code>{cmd}</code>
              <Copy />
            </button>
          ))}
          <small role="status">{notice}</small>
        </>
      )}
      {tasks.length > 0 && (
        <>
          <h4>Review checklist</h4>
          {tasks.map((t) => (
            <label key={t.key}>
              <input type="checkbox" checked={checked.has(t.key)} onChange={() => toggle(t.key)} />
              {t.text}
            </label>
          ))}
        </>
      )}
    </>
  )
}

export function GuideDashboard({
  snapshot,
  advanced,
  impact,
}: {
  snapshot: BrowserSnapshot
  advanced: () => void
  impact: (path: string) => void
}) {
  const [docs, setDocs] = useState<Section[]>()
  const [secondary, switchMode] = useState(false)
  const [query, search] = useState('')
  const [documentPath, filter] = useState('')
  const [index, pick] = useState(0)
  const [pane, view] = useState('Routes')
  const [checked, check] = useState(new Set<string>())
  useEffect(() => {
    let active = true
    async function load() {
      const sections: Section[] = []
      for (const [path, file] of snapshot.guideFiles ?? []) {
        if (!active) return
        if (file) sections.push(...parseGuide(path, await file.text()))
      }
      if (active) setDocs(sections)
    }
    void load()
    return () => {
      active = false
    }
  }, [snapshot])
  const paths = useMemo(() => Array.from(new Set(docs?.map((d) => d.path))), [docs])
  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase()
    if (secondary)
      return contributorIndex(snapshot)
        .ranked.filter((c) => c.path.toLowerCase().includes(q))
        .map((candidate) => ({ candidate, title: base(candidate.path), path: candidate.path }))
    return (docs ?? [])
      .filter(
        (s) =>
          (!documentPath || s.path === documentPath) &&
          (!q ||
            s.path.toLowerCase().includes(q) ||
            s.lines.slice(s.start, s.end).some((l) => l.toLowerCase().includes(q))),
      )
      .map((section) => ({ section, title: section.title, path: section.path }))
  }, [docs, query, documentPath, secondary, snapshot])
  const item = items[index],
    c = item?.candidate
  function reset() {
    pick(0)
    view('Routes')
    search('')
    filter('')
  }
  function select(i: number) {
    pick(i)
    view('Details')
  }
  const first = Math.floor(index / 10) * 10
  const incomplete = Array.from(snapshot.guideFiles?.values() ?? []).includes(null)
  return (
    <div className="api-screen files-screen gd-screen" tabIndex={-1}>
      <div className="studio-heading">
        <div>
          <h2>Contributor guide</h2>
          <div className="studio-crumb">
            <span>
              {snapshot.repository.name}
              {item && ' / ' + item.path}
            </span>
            {snapshot.coverage.partial && ' · Partial coverage'}
          </div>
        </div>
        <div className="studio-switch">
          {['Official Guidelines', 'ARCHON Recommendations'].map((label, i) => (
            <button
              key={label}
              aria-pressed={secondary === !!i}
              onClick={() => {
                switchMode(!!i)
                reset()
              }}
            >
              {i ? <Compass /> : <BookOpen />}
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="api-tools">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search guide"
            placeholder={
              secondary ? 'Search source files' : 'Search guidelines, commands or source files'
            }
            value={query}
            onChange={(e) => {
              search(e.target.value)
              pick(0)
            }}
          />
        </label>
        {secondary ? (
          <button className="gd-link" onClick={advanced}>
            Detailed recommendations ↗
          </button>
        ) : (
          <select
            aria-label="Source document"
            value={documentPath}
            onChange={(e) => {
              filter(e.target.value)
              pick(0)
            }}
          >
            <option value="">All documents</option>
            {paths.map((path) => (
              <option key={path}>{path}</option>
            ))}
          </select>
        )}
      </div>
      <div className="api-tabs">
        {['Routes', 'Map', 'Details'].map((v, i) => (
          <button key={v} disabled={!item && !!i} aria-pressed={pane === v} onClick={() => view(v)}>
            {['Sections', 'Map', 'Details'][i]}
          </button>
        ))}
      </div>
      <div className="api-board" data-pane={pane}>
        {!item ? (
          <div className="api-empty">
            <BookOpen />
            <h3>
              {query
                ? 'No matches'
                : secondary
                  ? 'No parsed source files'
                  : !docs
                    ? 'Reading repository documents…'
                    : snapshot.repository.origin === 'portable'
                      ? 'Source documents are unavailable in portable sessions'
                      : 'No official guidelines found'}
            </h3>
            {incomplete && <p>Some documents could not be read.</p>}
            {query ? (
              <button onClick={reset}>Clear search</button>
            ) : (
              !secondary && (
                <button
                  onClick={() => {
                    reset()
                    switchMode(true)
                  }}
                >
                  Explore ARCHON Recommendations
                </button>
              )
            )}
          </div>
        ) : (
          <>
            <div className="api-list">
              <div className="api-caption">
                {secondary ? 'Suggested starting points' : 'Guideline sections'}
              </div>
              <Pager
                what="guide sections"
                index={index}
                size={10}
                total={items.length}
                move={pick}
              />
              <div className="api-rows" key={first}>
                {items.slice(first, first + 10).map((v, i) => (
                  <button
                    className="gd-row"
                    key={i}
                    aria-pressed={first + i === index}
                    onClick={() => select(first + i)}
                    title={v.path}
                  >
                    <span>{first + i + 1}</span>
                    <b>{v.title}</b>
                    <small>
                      {v.section
                        ? base(v.path) + ' · ' + (v.section.start + 1) + '–' + v.section.end
                        : v.path}
                    </small>
                  </button>
                ))}
              </div>
              {!secondary && (
                <div className="gd-docs">
                  <h4>Source documents</h4>
                  {paths.map((p) => (
                    <button
                      key={p}
                      className="gd-link"
                      onClick={() => {
                        reset()
                        filter(p)
                      }}
                    >
                      <FileText />
                      {p}
                    </button>
                  ))}
                  {incomplete && <small>Some documents could not be read.</small>}
                </div>
              )}
            </div>
            <Roadmap items={items} index={index} select={select} />
            <div className="api-details">
              <div className="api-caption">
                <BookOpen />
                {secondary ? 'ARCHON suggestion' : 'Official instructions'}
              </div>
              <div className="gd-body" key={JSON.stringify([item.path, item.section?.start])}>
                {item.section && (
                  <Instructions
                    section={item.section}
                    checked={checked}
                    toggle={(key) => {
                      const next = new Set(checked)
                      if (next.has(key)) next.delete(key)
                      else next.add(key)
                      check(next)
                    }}
                  />
                )}
                {c && (
                  <>
                    <h3>{item.title}</h3>
                    <code>{c.path}</code>
                    <h4>Why start here?</h4>
                    <p>{rationale(c)}</p>
                    <h4>What to verify</h4>
                    <p>{testing(c)}</p>
                    {c.tests.map((t) => (
                      <p key={t.path + ':' + t.line}>
                        {t.path} · {t.line}
                      </p>
                    ))}
                    <button className="gd-link" onClick={() => impact(c.path)}>
                      Explore change impact ↗
                    </button>
                  </>
                )}
              </div>
              <div className="gd-footer">
                <button disabled={!index} onClick={() => select(index - 1)}>
                  <ChevronLeft />
                  Previous
                </button>
                <button disabled={index === items.length - 1} onClick={() => select(index + 1)}>
                  Next {secondary ? 'file' : 'section'}
                  <ChevronRight />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
