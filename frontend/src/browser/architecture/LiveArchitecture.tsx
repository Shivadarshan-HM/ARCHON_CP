import { useState } from 'react'
import type { LiveMap } from '../engine/liveArchitecture'
import { File, FileCode, Folder } from 'lucide-react'
import { LivePlot } from './LivePlot'

const perPage = 6
export function LiveArchitecture({ map }: { map: LiveMap }) {
  const [chosen, choose] = useState(0)
  const [imports, showImports] = useState(false)
  const [page, setPage] = useState(0)
  const group = map.groups[chosen]
  if (!group) return <p>No supported source paths found. Checking repository evidence…</p>
  const name = (i: number) => map.groups[i].path.slice(map.prefix.length)
  const inbound = (i: number) => map.links[i][chosen] ?? 0
  const outbound = (i: number) => map.links[chosen][i] ?? 0
  const ids = map.groups.map((_, i) => i)
  const neighbors = ids.filter((i) => i !== chosen && (inbound(i) || outbound(i)))
  const shown = imports ? neighbors : ids
  const pages = Math.ceil(shown.length / perPage)
  const rows = shown.slice(page * perPage, (page + 1) * perPage)
  function switchView(next: boolean) {
    setPage(next ? 0 : Math.floor(chosen / perPage))
    showImports(next)
  }
  return (
    <section className="live-architecture" aria-label="Architecture preview">
      <div className="live-head">
        <h2>
          Architecture preview <span>Live</span>
        </h2>
        <div className="live-metrics">
          <span>
            <b>
              {map.parsed} / {map.eligible}
            </b>{' '}
            parsed
          </span>
          <span>
            <b>{map.skipped}</b> skipped
          </span>
          <span>
            <b>{map.imports}</b> resolved imports
          </span>
        </div>
      </div>
      <div className="live-body">
        <div className="live-plot">
          <div className="live-controls">
            <button aria-pressed={!imports} onClick={() => switchView(false)}>
              Structure
            </button>
            <button
              aria-pressed={imports}
              disabled={!neighbors.length}
              onClick={() => switchView(true)}
            >
              Linked groups ({neighbors.length})
            </button>
            {pages > 1 && (
              <div className="pages">
                <button disabled={!page} onClick={() => setPage(page - 1)}>
                  Prev
                </button>
                {page + 1} / {pages}
                <button disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>
                  Next
                </button>
              </div>
            )}
          </div>
          <LivePlot
            map={map}
            rows={rows}
            chosen={chosen}
            imports={imports}
            onSelect={(i) => {
              choose(i)
              if (imports) setPage(0)
            }}
          />
        </div>
        <div className="live-detail" aria-label="Selected group" role="region">
          <h3>
            {group.path.endsWith('/') ? <Folder /> : <File />}
            {group.path}
          </h3>
          <p>
            {group.parsed} parsed · {group.skipped} skipped ·{' '}
            {group.eligible - group.parsed - group.skipped} pending
          </p>
          <p>{map.links[chosen][chosen] ?? 0} internal imports</p>
          {!group.sample.length && (
            <p>
              {group.skipped === group.eligible
                ? 'All files skipped.'
                : 'Waiting for parsed files.'}
            </p>
          )}
          {group.sample.length > 0 && (
            <>
              <small>Parsed files</small>
              {group.sample.map((s) => (
                <div className="scan-sample" key={s}>
                  <FileCode aria-hidden="true" />
                  <code>
                    <span>{s.slice(0, s.lastIndexOf('/') + 1)}</span>
                    {s.slice(s.lastIndexOf('/') + 1)}
                  </code>
                </div>
              ))}
            </>
          )}
          {neighbors.length > 0 && (
            <>
              <small>Linked groups</small>
              {neighbors.slice(0, 3).map((i) => (
                <p key={i}>
                  {name(i)} · {outbound(i)} out · {inbound(i)} in
                </p>
              ))}
            </>
          )}
        </div>
      </div>
      <p className="live-note">
        {imports
          ? 'Arrows point from the importing group to its dependency.'
          : 'Dashed lines show structure. Select a group to inspect it.'}{' '}
        Only imports between parsed files appear.{' '}
        {map.totalGroups > map.groups.length &&
          'Showing the ' +
            map.groups.length +
            ' largest groups of ' +
            map.totalGroups +
            '. Counts cover all groups.'}
      </p>
    </section>
  )
}
