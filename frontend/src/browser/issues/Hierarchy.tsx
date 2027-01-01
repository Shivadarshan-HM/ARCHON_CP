import { useState, useEffect } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  CodeXml,
  FlaskConical,
  Layers,
  PanelsTopLeft,
} from 'lucide-react'
import { MapFrame } from '../files/FileMap'
import { Pager } from '../MapPager'
import { useAnalysis } from '../state/AnalysisProvider'
import { highlight } from '../environment/highlight'
import type { Session } from '../engine/types'
import type { Target } from '../impact/model'
import { base, type Issue, type Point, type issueIndex } from './model'

export type Tools = {
  session: Session
  protectedPaths: Set<string>
  inspect: (path: string, line: number) => void
  impact: (target: Target) => void
}
type Props = Tools & {
  issue: Issue
  index: ReturnType<typeof issueIndex>
  paths: string[]
  show: () => void
}

function Line({ point, session, hidden }: { point: Point; session: Session; hidden: boolean }) {
  const { state } = useAnalysis()
  const busy = state.status === 'ready' && state.reading
  const [line, setLine] = useState<string | null>()
  useEffect(() => {
    if (hidden || busy || line !== undefined) return
    let live = true
    const timer = setTimeout(
      () =>
        session.getSourceExcerpt({ path: point.path, line: point.line }).then(
          (s) => {
            if (live) setLine(s.content.split('\n')[point.line - s.line_start] ?? null)
          },
          () => {
            if (live) setLine(null)
          },
        ),
      100,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [point.path, point.line, session, hidden, busy, line])
  if (hidden || line === null) return <small>Source preview unavailable</small>
  return (
    <div className="sy-code">
      <small>{point.line}</small>
      {line === undefined ? 'Reading…' : highlight(line, point.path.endsWith('.py'))}
    </div>
  )
}
const icons = {
  file: PanelsTopLeft,
  symbol: CodeXml,
  dependency: Layers,
  test: FlaskConical,
  root: CircleAlert,
}
function Cube({ kind }: { kind: keyof typeof icons }) {
  const Icon = icons[kind]
  return (
    <span className="walk-icon" aria-hidden="true">
      <b>
        {Array.from({ length: 6 }, (_, i) => (
          <i key={i}>{[0, 1, 3, 4].includes(i) && <Icon />}</i>
        ))}
      </b>
    </span>
  )
}

export function Hierarchy(props: Props) {
  const [page, move] = useState(0)
  return <Branch {...props} key={page} page={page} move={move} />
}
function Branch({
  issue,
  paths,
  index,
  show,
  inspect,
  impact,
  session,
  protectedPaths,
  page,
  move,
}: Props & { page: number; move: (n: number) => void }) {
  const path = paths[page]
  const nodes = path ? index.points(issue, path) : []
  const [chosen, pick] = useState(nodes.findIndex((n) => n.kind === 'symbol') === -1 ? 0 : 1)
  const selected = nodes[chosen]
  const snapshot = session.getRepositorySnapshot()
  const available = snapshot.capabilities.sourceExcerpts
  const parsed = (p: string) => session.getSourceFile(p) !== undefined
  const test = nodes.find((n) => n.kind === 'test')
  const hasSymbol = nodes.some((n) => n.kind === 'symbol')
  const leaves = nodes.filter((n) => n.kind === 'dependency' || n.kind === 'test')
  const [checked, setChecked] = useState(new Set<string>())
  const tasks = issue.labels.includes('Import cycle')
    ? ['Check the initialization order', 'Review shared dependencies']
    : issue.labels.includes('Import')
      ? ['Verify the import path and spelling', 'Check aliases and installed packages']
      : issue.labels.includes('Model reference')
        ? ['Check the referenced table and column', 'Review migrations and schema names']
        : issue.labels.includes('Coverage')
          ? ['Review why the file was skipped', 'Check the original file locally']
          : [
              'Reproduce the reported behavior',
              selected
                ? 'Inspect ' + selected.title + ' and its inputs'
                : 'Find a matching file or function',
              test ? 'Review ' + test.title : 'Add a regression test for the reported behavior',
            ]
  const title = issue.number ? 'Issue #' + issue.number : issue.path ? 'Finding' : 'Pasted issue'
  const positions = nodes.map((n, i) => {
    const leaf = leaves.includes(n)
    return {
      x: leaf && leaves.length === 2 ? (n === leaves[0] ? 25 : 75) : 50,
      y: leaf ? 86 : n.kind === 'symbol' ? 60 : hasSymbol ? 35 : 48,
      parent: i === 0 ? -1 : leaf && hasSymbol ? 1 : 0,
    }
  })
  return (
    <>
      <MapFrame
        title="Issue hierarchy"
        pager={
          <Pager what="candidate files" total={paths.length} index={page} size={1} move={move} />
        }
        legend={
          <div className="ih-key">
            <span>Source link</span>
            <span>Suggested link</span>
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
            <marker id="ih-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
              <path fill="#164bff" d="M0 0L6 3L0 6Z" />
            </marker>
          </defs>
          {positions.map(({ x, y, parent }, i) => {
            const start = parent < 0 ? 12 : positions[parent].y
            const mid = (start + y) * 2.5
            const d = ['M', 300, start * 5, 'C', 300, mid, x * 6, mid, x * 6, y * 5 - 35].join(' ')
            return (
              <g key={i}>
                <path
                  className="lit"
                  d={d}
                  strokeDasharray={nodes[i].solid ? '' : '6 5'}
                  markerEnd="url(#ih-arrow)"
                />
                <path className="spark" pathLength={100} d={d} />
              </g>
            )
          })}
        </svg>
        <button
          className="ih-node"
          data-kind="root"
          style={{ left: '50%', top: '12%' }}
          onClick={show}
        >
          <Cube kind="root" />
          <b>{title}</b>
        </button>
        {nodes.map((n, i) => (
          <button
            className="ih-node"
            key={i}
            data-kind={n.kind}
            style={{ left: positions[i].x + '%', top: positions[i].y + '%' }}
            title={n.path + ':' + n.line + ' · ' + n.note}
            aria-pressed={chosen === i}
            onClick={() => {
              pick(i)
              show()
            }}
          >
            <Cube kind={n.kind} />
            <b>
              {n.title}
              {n.entry && ['method', 'function'].includes(n.entry.kind) ? '()' : ''}
            </b>
          </button>
        ))}
        {!nodes.length && (
          <p className="ih-missing">
            No matching code found. Try including a filename or function in the issue.
          </p>
        )}
      </MapFrame>
      <div className="api-details ih-details">
        <div className="api-caption">Investigation</div>
        <div className="ih-scroll">
          <h3>{issue.path ? 'Finding' : 'Reported behavior'}</h3>
          <div className="ih-body">{issue.body || issue.title}</div>
          {selected && (
            <>
              <h3>Selected {selected.kind}</h3>
              <b>{selected.title}</b>
              <button
                className="ih-link"
                title={selected.path}
                disabled={!available || !parsed(selected.path)}
                onClick={() => inspect(selected.path, selected.line)}
              >
                {base(selected.path)}:{selected.line}
                <ArrowUpRight />
              </button>
              <Line
                key={JSON.stringify([selected.path, selected.line])}
                point={selected}
                session={session}
                hidden={
                  !available ||
                  !parsed(selected.path) ||
                  protectedPaths.has(selected.path) ||
                  snapshot.evidence.limited
                }
              />
              <p>
                <strong>
                  {selected.solid && (issue.path || selected.kind !== 'symbol')
                    ? 'Source evidence'
                    : 'Suggested match'}
                </strong>{' '}
                {selected.note}
              </p>
            </>
          )}
          <h3>What to check</h3>
          {tasks.map((task) => (
            <label key={task}>
              <input
                type="checkbox"
                checked={checked.has(task)}
                onChange={() => {
                  const next = new Set(checked)
                  if (next.has(task)) next.delete(task)
                  else next.add(task)
                  setChecked(next)
                }}
              />
              {task}
            </label>
          ))}
          {test && (
            <button
              className="ih-link"
              disabled={!available}
              onClick={() => inspect(test.path, test.line)}
            >
              <FlaskConical />
              {test.title}
              <ArrowUpRight />
            </button>
          )}
        </div>
        {selected && parsed(selected.path) && (
          <button
            className="ih-primary"
            onClick={() =>
              impact(
                selected.entry && selected.entry.kind !== 'interface'
                  ? selected.entry
                  : selected.path,
              )
            }
          >
            Explore change impact
            <ArrowRight />
          </button>
        )}
      </div>
    </>
  )
}
