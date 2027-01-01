import {
  ArrowDown,
  ArrowUp,
  Boxes,
  Braces,
  ChevronRight,
  FileCode2,
  Folder,
  List,
  Orbit,
  Waypoints,
} from 'lucide-react'
import { description, type DiagramProps } from './Diagram'
import type { Level } from './clusters'

export type Display = '2D' | '3D' | 'List'
export function DisplaySwitch({
  display,
  setDisplay,
}: {
  display: Display
  setDisplay: (value: Display) => void
}) {
  return (
    <div className="dimension" role="group" aria-label="Map display">
      {(['2D', '3D', 'List'] as const).map((value) => {
        const Icon = value === '2D' ? Waypoints : value === '3D' ? Orbit : List
        return (
          <button key={value} aria-pressed={display === value} onClick={() => setDisplay(value)}>
            <Icon size={14} aria-hidden="true" />
            {value}
          </button>
        )
      })}
    </div>
  )
}

export function InspectorJump({ back = false }: { back?: boolean }) {
  const Icon = back ? ArrowUp : ArrowDown
  return (
    <button
      className="inspector-jump"
      onClick={(event) => {
        const section = event.currentTarget.closest('.architecture')
        const target = section?.querySelector<HTMLElement>(back ? '.map-bar h3' : '.map-detail')
        target?.focus({ preventScroll: true })
        target?.scrollIntoView({ block: 'start' })
      }}
    >
      <Icon size={15} aria-hidden="true" />
      {back ? 'Back to map' : 'View details'}
    </button>
  )
}

export function BranchList({
  label,
  note,
  rows,
  onOpen,
  graphLabel,
  imports,
  caption = description,
}: DiagramProps) {
  return (
    <div
      className="branch-list"
      role="group"
      aria-label={graphLabel ?? (imports ? 'Directed import map' : 'Repository structure')}
    >
      <div className="branch-heading">
        <Boxes size={17} />
        <strong>{label}</strong>
        <span>{note}</span>
      </div>
      {rows.map((branch) => {
        const { node, annotation } = branch
        const Icon = annotation?.symbol ? Braces : node.kind === 'folder' ? Folder : FileCode2
        return (
          <button
            className="branch-row"
            aria-label={annotation?.accessible}
            key={node.path}
            data-node={node.path}
            onClick={() => onOpen(branch)}
          >
            <Icon size={18} aria-hidden="true" />
            <span>
              <strong>{annotation?.symbol ? node.name : node.path}</strong>
              <span>{caption(branch)}</span>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}
export const colors = ['#c0ec94', '#78dfce', '#c1afff', '#f2bf80', '#9bc9ff', '#f5a9bd']

export function ClusterList({
  level,
  selected,
  select,
}: {
  level: Level
  selected: number
  select: (i: number) => void
}) {
  return (
    <div className="branch-list" role="group" aria-label="Group list">
      {level.groups.map((g, i) => {
        const count = g.end - g.start
        return (
          <button
            key={i}
            className="branch-row"
            data-cluster={i}
            aria-pressed={selected === i}
            onClick={() => select(i)}
          >
            <svg width="14" height="14" aria-hidden="true">
              <circle cx="7" cy="7" r="6" fill={colors[i%colors.length]} />
            </svg>
            <span>
              <strong>{g.name}</strong>
              <span>
                {g.internal} internal · {g.incoming} in · {g.outgoing} out
                {g.outside ? ' · ' + g.outside + ' outside' : ''}
              </span>
            </span>
            <b>
              {count} {count === 1 ? 'file' : 'files'}
            </b>
          </button>
        )
      })}
    </div>
  )
}
