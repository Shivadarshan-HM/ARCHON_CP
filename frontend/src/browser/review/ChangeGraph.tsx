import { useMemo, useState } from 'react'
import type { BrowserSnapshot } from '../engine/types'
import { reverse, type Change } from './model'

export function ChangeGraph({
  before,
  after,
  changes,
}: {
  before: BrowserSnapshot
  after: BrowserSnapshot
  changes: Change[]
}) {
  const [choice, choose] = useState('')
  const [page, turn] = useState(0)
  const links = useMemo(() => [reverse(before), reverse(after)], [before, after])
  const path = changes.find((c) => c.path === choice)?.path ?? changes[0]?.path
  if (!path) return null
  const [old, next] = links.map((map) => map.get(path) ?? new Set<string>())
  const files = [...new Set([...old, ...next])]
  const start = page * 3 < files.length ? page * 3 : 0
  return (
    <div className="rv-graph">
      <select
        aria-label="Visualize changed file"
        value={path}
        onChange={(e) => {
          choose(e.target.value)
          turn(0)
        }}
      >
        {changes.map((c) => (
          <option key={c.path} value={c.path}>
            {c.path} · {c.kind}
          </option>
        ))}
      </select>
      {files.length ? (
        <>
          <div className="rv-edges" key={path + start}>
            <strong title={path}>{path.split('/').pop()}</strong>
            <div>
              {files.slice(start, start + 3).map((p) => {
                const kind = old.has(p) ? (next.has(p) ? 'unchanged' : 'removed') : 'added'
                return (
                  <div data-kind={kind} key={p} title={p}>
                    <svg viewBox="0 0 60 12" preserveAspectRatio="none" aria-hidden="true">
                      <path d="M0 6 H60" pathLength={1} />
                    </svg>
                    <span>{p.split('/').pop()}</span>
                    <small>{kind} link</small>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="un-actions">
            <em>Possible dependents · {files.length}</em>
            {files.length > 3 && (
              <>
                <button disabled={!start} onClick={() => turn(page - 1)}>
                  Previous
                </button>
                <button disabled={start + 3 >= files.length} onClick={() => turn(page + 1)}>
                  Next
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <em>No direct dependents found in either version.</em>
      )}
    </div>
  )
}
