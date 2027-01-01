import { useState } from 'react'
import { CodeXml } from 'lucide-react'
import { MapFrame } from '../files/FileMap'
import { Pager } from '../MapPager'
import type { indexFiles, Scope } from './facts'

export function ContextMap({
  path,
  files,
  select,
  show,
  scope,
  busy,
}: {
  path: string
  files: ReturnType<typeof indexFiles>
  select: (p: string) => void
  show: () => void
  scope: Scope
  busy: boolean
}) {
  const [incoming, from] = useState(0)
  const [outgoing, to] = useState(0)
  const file = files.get(path)!
  const sources = Array.from(file.users.keys()).slice(incoming, incoming + 2)
  const targets = Array.from(file.imports).slice(outgoing, outgoing + 2)
  const nodes = [sources, targets].flatMap((row, d) =>
    row.map((link, i) => ({
      path: link,
      incoming: !d,
      x: row.length === 1 ? 50 : i ? 75 : 25,
      y: d ? 86 : 14,
    })),
  )
  return (
    <MapFrame
      title={
        scope === 'Overview'
          ? 'File spotlight'
          : scope === 'Change review'
            ? 'Change context'
            : 'File context'
      }
      pager={
        <div className="sy-pages">
          <Pager what="importers" index={incoming} total={file.users.size} size={2} move={from} />
          <Pager
            what="dependencies"
            index={outgoing}
            total={file.imports.size}
            size={2}
            move={to}
          />
        </div>
      }
      legend={
        <div className="sy-legend">
          <span>
            {file.users.size} importer{file.users.size === 1 ? '' : 's'}
          </span>
          <span>Selected file</span>
          <span>
            {file.imports.size} import{file.imports.size === 1 ? '' : 's'}
          </span>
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
          <marker id="la-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path fill="#1468fe" d="M0 0L6 3L0 6Z" />
          </marker>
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
                style={{ stroke: '#1468fe' }}
                markerEnd="url(#la-arrow)"
              />
              <path className="spark" d={d} pathLength={100} />
            </g>
          )
        })}
      </svg>
      {!sources.length && (
        <span className="sy-empty" style={{ top: '13%' }}>
          No resolved importers
        </span>
      )}

      <button className="sy-node sy-center" onClick={show} title={path}>
        <span className="impact-stack">
          <i />
          <i />
          <i />
        </span>
        <b>{path.split('/').pop()}</b>
      </button>
      {!targets.length && (
        <span className="sy-empty" style={{ top: '85%' }}>
          No resolved imports
        </span>
      )}
      {nodes.map((node, i) => (
        <button
          key={i}
          className="sy-node"
          style={{ left: node.x + '%', top: node.y + '%' }}
          data-color={node.incoming ? 'purple' : node.x > 50 ? 'amber' : 'green'}
          title={node.path}
          disabled={busy || !files.has(node.path)}
          onClick={() => select(node.path)}
        >
          <span className="walk-icon" aria-hidden="true">
            <b>
              {Array.from({ length: 6 }, (_, face) => (
                <i key={face}>
                  {[0, 1, 3, 4].includes(face) &&
                    (node.incoming || node.x > 50 ? <CodeXml /> : 'ƒ()')}
                </i>
              ))}
            </b>
          </span>
          <b>{node.path.split('/').pop()}</b>
        </button>
      ))}
    </MapFrame>
  )
}
