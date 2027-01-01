import { useMemo, useState, type CSSProperties } from 'react'
import { FileCode, ArrowDown, ArrowUpRight, FileText } from 'lucide-react'
import { Pager } from '../MapPager'
import type { BrowserSnapshot } from '../engine/types'

export function ArchiveModel({
  names,
  selected,
  pick,
  portable,
}: {
  names: string[]
  selected: number
  pick: (i: number) => void
  portable: boolean
}) {
  const [rotation, turn] = useState({ x: 0, y: 0 })
  if (!names.length) return null
  function next() {
    pick((selected + 1) % names.length)
  }
  return (
    <button
      className="xp-model"
      aria-label={portable ? 'Rotate portable session' : 'Next document'}
      title={names[selected]}
      onClick={() => (portable ? turn({ x: 0, y: rotation.y ? 0 : 40 }) : next())}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        turn({
          x: 12 - (24 * (e.clientY - box.top)) / box.height,
          y: (60 * (e.clientX - box.left)) / box.width - 30,
        })
      }}
      onPointerLeave={() => turn({ x: 0, y: 0 })}
    >
      <span
        className="xp-object"
        style={{
          transform:
            'rotateX(' + (-15 + rotation.x) + 'deg) rotateY(' + (-30 + rotation.y) + 'deg)',
        }}
      >
        {names.map((n, i) => (
          <i
            key={n}
            style={{ '--depth': (i - selected + names.length) % names.length } as CSSProperties}
          >
            {portable ? '{}' : 'M↓'}
            <em />
            <em />
          </i>
        ))}
        <ArrowDown />
        <b>{portable ? 'JSON' : 'ZIP'}</b>
        <b />
        <b />
        <b />
        <b />
      </span>
    </button>
  )
}

function connections(snapshot: BrowserSnapshot) {
  const files = new Map<string, { from: Set<string>; to: Set<string> }>()
  function row(path: string) {
    let node = files.get(path)
    if (!node) {
      node = { from: new Set(), to: new Set() }
      files.set(path, node)
    }
    return node
  }
  for (const edge of snapshot.dependencies) {
    if (
      edge.source === edge.target ||
      edge.kind !== 'internal' ||
      edge.relation !== 'imports' ||
      edge.resolution_status !== 'resolved'
    )
      continue
    row(edge.source).to.add(edge.target)
    row(edge.target).from.add(edge.source)
  }
  let root = '',
    best = -1
  for (const [path, node] of files) {
    const score =
      Math.min(2, node.from.size) +
      Math.min(3, node.to.size) +
      (node.from.size && node.to.size ? 5 : 0)
    if (score > best) {
      root = path
      best = score
    }
  }
  return { files, root }
}
const base = (s: string) => s.split('/').pop()
export function ImportPreview({
  snapshot,
  architecture,
}: {
  snapshot: BrowserSnapshot
  architecture: () => void
}) {
  const { files, root } = useMemo(() => connections(snapshot), [snapshot])
  const [path, focus] = useState(root)
  const [left, setLeft] = useState(0),
    [right, setRight] = useState(0)
  const node = files.get(path)
  function change(next: string) {
    focus(next)
    setLeft(0)
    setRight(0)
  }
  const nodes = node
    ? [
        Array.from(node.from).slice(left, left + 2),
        Array.from(node.to).slice(right, right + 3),
      ].flatMap((row, side) =>
        row.map((name, i) => ({
          name,
          side,
          y: 50 + (i - (row.length - 1) / 2) * (row.length === 2 ? 44 : 32),
        })),
      )
    : []
  return (
    <div className="xp-imports">
      <h3>Repository architecture</h3>
      <p>
        {snapshot.repository.name}
        {snapshot.coverage.partial ? ' · Partial coverage' : ''}
        {snapshot.repository.origin === 'portable' ? ' · Saved analysis' : ''}
      </p>
      <h4>Import relationships</h4>
      {node ? (
        <>
          <div className="xp-diagram">
            <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <marker
                  id="xp-tip"
                  markerWidth="5"
                  markerHeight="6"
                  refX="4"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0 0L5 3L0 6Z" fill="#1044fa" />
                </marker>
              </defs>
              {nodes.map(({ y, side }, i) => {
                const d = side
                  ? 'M369 100 C417 100 390 ' + y * 2 + ' 432 ' + y * 2
                  : 'M168 ' + y * 2 + ' C210 ' + y * 2 + ' 190 100 231 100'
                return (
                  <g key={i}>
                    <path
                      d={d}
                      fill="none"
                      stroke="#1044fa"
                      strokeWidth="2"
                      markerEnd="url(#xp-tip)"
                    />
                    <path className="xp-flow" d={d} pathLength={100} />
                  </g>
                )
              })}
            </svg>
            {nodes.map(({ name, y, side }, i) => (
              <button
                key={i}
                data-side={side}
                title={name}
                aria-label={'Focus ' + name}
                onClick={() => change(name)}
                style={{ top: y + '%' }}
              >
                <FileCode />
                <span>{base(name)}</span>
              </button>
            ))}
            <button title={path} aria-label="Reset import map" onClick={() => change(root)}>
              <FileText />
              <span>{base(path)}</span>
            </button>
          </div>
          <div className="xp-pages">
            <Pager what="importers" total={node.from.size} index={left} size={2} move={setLeft} />
            <Pager what="imports" total={node.to.size} index={right} size={3} move={setRight} />
          </div>
          <p>
            {path} · {node.from.size} importing {node.from.size === 1 ? 'file' : 'files'} ·{' '}
            {node.to.size} internal {node.to.size === 1 ? 'import' : 'imports'}
          </p>
        </>
      ) : (
        <p>No resolved internal imports in this analysis.</p>
      )}
      <button className="xp-link" onClick={architecture}>
        View architecture <ArrowUpRight />
      </button>
    </div>
  )
}
