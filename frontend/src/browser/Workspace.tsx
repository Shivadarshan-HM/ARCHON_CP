import { DependencyNetwork } from './architecture/DependencyNetwork'
import { workflows } from './workflow/model'
import { Dashboard, type Explorer } from './Dashboard'
import { MapFrame } from './architecture/MapFrame'
import { SourceTools } from './SourceTools'
import { Pages as MorePages } from './symbols/Pages'
import { Feedback } from './Feedback'

import { ContributorGuide } from './guide/ContributorGuide'
import { ImpactMap } from './impact/ImpactMap'
import { impactIndex, type Target } from './impact/model'
import { WorkflowMap } from './workflow/WorkflowMap'
import { symbolGraph, type Entry } from './symbols/model'
import { SymbolMap } from './symbols/SymbolMap'
import { DataMap } from './data/DataMap'
import { EnvironmentMap } from './environment/EnvironmentMap'
import { SourcePreview } from './environment/SourcePreview'
import { EndpointMap } from './http/EndpointMap'
import { Architecture } from './architecture/Architecture'
import { EvidencePanel } from './EvidencePanel'
import { RepositoryBrowser } from './RepositoryBrowser'
import { useMemo, useState, useRef, useLayoutEffect } from 'react'
import {
  WrapText,
  ArrowLeft,
  ArrowRight,
  FileCode2,
  FolderTree,
  Network,
  Search,
} from 'lucide-react'
import { useAnalysis } from './state/AnalysisProvider'
import { buildMap, type MapData } from './architecture/model'
import type { SourceFileAnalysis } from '../types/api'

type OpenFile = (path: string, line?: number) => void

function FileList({
  files,
  path,
  open,
}: {
  files: SourceFileAnalysis[]
  path: string
  open: OpenFile
}) {
  const [query, change] = useState('')
  const [language, setLanguage] = useState('')
  const languages = useMemo(() => Array.from(new Set(files.map((f) => f.language))).sort(), [files])
  const [page, move] = useState(0)
  const found = useMemo(() => {
    const needle = query.toLowerCase()
    if (!needle && !language) return files
    return files.filter(
      (f) =>
        (!language || f.language === language) &&
        (!needle || f.path.toLowerCase().includes(needle)),
    )
  }, [files, query, language])
  const size = 60
  return (
    <aside className="parsed-list" aria-label="Parsed files">
      <h3>
        <FolderTree size={16} />
        {files.some((f) => f.parser === 'text') ? 'Source files' : 'Parsed files'}{' '}
        <b>{found.length}</b>
      </h3>
      <label className="search">
        <Search size={15} />
        <input
          aria-label="Filter files"
          type="search"
          placeholder="Search by name or path"
          value={query}
          onChange={(e) => {
            change(e.target.value)
            move(0)
          }}
        />
      </label>
      {languages.length > 1 && (
        <select
          aria-label="Filter by language"
          value={language}
          onChange={(event) => {
            setLanguage(event.target.value)
            move(0)
          }}
        >
          <option value="">All languages</option>
          {languages.map((lang) => (
            <option key={lang} value={lang}>
              {lang}
            </option>
          ))}
        </select>
      )}
      <div className="list" key={JSON.stringify([page, query, language])}>
        {found.slice(page * size, page * size + size).map((f) => (
          <button
            className="file"
            data-path={f.path}
            data-language={f.language.toLowerCase()}
            key={f.path}
            aria-pressed={path === f.path}
            onClick={() => open(f.path)}
          >
            <FileCode2 size={15} />
            <span>
              <span className="file-dir">{f.path.slice(0, f.path.lastIndexOf('/') + 1)}</span>
              {f.path.slice(f.path.lastIndexOf('/') + 1)}
            </span>
          </button>
        ))}
        {!found.length && (
          <>
            <Feedback tone="search">No matching files</Feedback>
            <button
              onClick={() => {
                change('')
                setLanguage('')
                move(0)
              }}
            >
              Clear filters
            </button>
          </>
        )}
      </div>
      {found.length > size && (
        <div className="pages">
          <button disabled={!page} onClick={() => move(page - 1)}>
            Prev
          </button>
          {page + 1} / {Math.ceil(found.length / size)}
          <button disabled={(page + 1) * size >= found.length} onClick={() => move(page + 1)}>
            Next
          </button>
        </div>
      )}
    </aside>
  )
}

function Connections({ graph, path, open }: { graph: MapData; path: string; open: OpenFile }) {
  const [linkPage, linkTo] = useState(0)
  const adjacent = graph.adjacency.get(path) ?? []
  const [direction, filter] = useState('all')
  const visible =
    direction === 'all'
      ? adjacent
      : adjacent.filter((edge) =>
          direction === 'out' ? edge.source === path : edge.target === path,
        )
  return (
    <section className="links">
      <h3>
        <Network size={16} /> Internal imports <b>{adjacent.length}</b>
      </h3>
      {!adjacent.length && <p>No resolved file imports for this selection.</p>}
      {adjacent.length > 1 && (
        <div className="import-filter" role="group" aria-label="Filter internal imports">
          {(
            [
              ['all', 'All'],
              ['out', 'Imports'],
              ['in', 'Imported by'],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              aria-pressed={direction === id}
              onClick={() => {
                linkTo(0)
                filter(id)
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      {!!adjacent.length && !visible.length && <p>No imports in this direction.</p>}
      {visible.slice(linkPage * 20, linkPage * 20 + 20).map((e, i) => (
        <div className="edge" key={i}>
          <button
            title="Inspect the import line"
            onClick={() => open(e.source, e.line ?? undefined)}
          >
            {e.source}:{e.line}
          </button>
          <ArrowRight size={15} />
          <button title="Inspect the target" onClick={() => open(e.target)}>
            {e.target}
          </button>
        </div>
      ))}
      <MorePages
        page={linkPage}
        size={20}
        count={visible.length}
        move={linkTo}
        name="import links"
      />
    </section>
  )
}

export function Workspace({ replace }: { replace: React.ReactNode }) {
  const coverageDialog = useRef<HTMLDialogElement>(null)
  const [trail, setTrail] = useState<Explorer[]>([])
  const view = trail.at(-1)
  const title = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  function explore(next: Explorer) {
    if (!view) trigger.current = document.activeElement as HTMLElement
    setTrail((previous) => (previous.at(-1) === next ? previous : [...previous, next]))
  }
  function back() {
    setTrail((previous) => previous.slice(0, -1))
    if (trail.length === 1)
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  useLayoutEffect(() => {
    if (view) title.current?.focus({ preventScroll: true })
  }, [view])
  const [wrap, setWrap] = useState(() => window.matchMedia('(max-width: 600px)').matches)
  const viewer = useRef<HTMLElement>(null)
  const [scopeGuide, setGuide] = useState({ scope: '', id: 0 })
  const [located, locate] = useState({ path: '', id: 0 })
  function showGuide(scope: string) {
    setGuide((old) => ({ scope, id: old.id + 1 }))
    explore('guide')
  }
  function showWorkflow(entry: Entry) {
    setSeed((old) => ({ entry, id: old.id + 1 }))
    explore('workflow')
  }
  const [httpScope, setScope] = useState('')
  const [symbolScope, setSymbolScope] = useState('')
  function showSymbols(scope: string) {
    setSymbolScope(scope)
    explore('symbols')
  }
  const [dataScope, setDataScope] = useState('')
  function showData(scope: string) {
    setDataScope(scope)
    explore('data')
  }
  const [envScope, setEnvScope] = useState('')
  function showEnvironment(scope: string) {
    setEnvScope(scope)
    explore('environment')
  }
  function showHttp(scope: string) {
    setScope(scope)
    explore('http')
  }
  const { state, select } = useAnalysis()
  const snapshot = state.status === 'ready' ? state.session.getRepositorySnapshot() : null
  const graph = useMemo(
    () => (snapshot ? buildMap(snapshot.source_analysis, snapshot.dependencies) : null),
    [snapshot],
  )
  const symbols = useMemo(() => (snapshot ? symbolGraph(snapshot) : null), [snapshot])
  const workflowData = useMemo(
    () =>
      symbols && snapshot
        ? workflows(symbols, snapshot.evidence.findings, snapshot.dataFacts)
        : null,
    [symbols, snapshot],
  )
  const impactData = useMemo(
    () => (symbols && snapshot ? impactIndex(snapshot, symbols, workflowData?.links) : null),
    [symbols, snapshot, workflowData],
  )
  const [definitionSet, pickSet] = useState({ path: '', page: 0 })
  const [changeTarget, setChangeTarget] = useState<{ target?: Target; id: number }>({ id: 0 })
  function showImpact(target: Target) {
    setChangeTarget((old) => ({ target, id: old.id + 1 }))
    explore('impact')
  }
  const [seed, setSeed] = useState<{ entry?: Entry; id: number }>({ id: 0 })
  if (state.status !== 'ready' || !snapshot || !graph || !symbols || !impactData || !workflowData)
    return null
  const { session, selection, reading, excerpt, readError } = state
  const { repository: repo, coverage: c, capabilities } = session.getRepositorySnapshot()
  const source = session.getSourceAnalysis()
  const file = selection ? session.getSourceFile(selection.path) : undefined
  const defPage = definitionSet.path === file?.path ? definitionSet.page : 0
  function inspect(path: string, line?: number, _from?: string) {
    explore('source')
    select(path, line)
    requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('.filehead')
      heading?.focus({ preventScroll: true })
      heading?.scrollIntoView({ block: 'start' })
    })
  }
  const status = c.partial
    ? 'Partial analysis'
    : !c.eligible
      ? 'No eligible files'
      : 'Eligible files parsed'
  const labels: Record<Explorer, string> = {
    architecture: 'Advanced 3D explorer',

    inventory: 'Repository files',
    evidence: 'Source evidence',
    workflow: 'Workflows',
    symbols: 'Code symbols',
    data: 'Data models',
    environment: 'Environment',
    http: 'API endpoints',
    impact: 'Change impact',
    guide: 'Contributor guide',
    source: 'Source code',
  }
  const network = trail.includes('architecture') ? (
    <DependencyNetwork graph={graph} snapshot={snapshot} back={back} inspect={inspect}>
      <MapFrame>
        <Architecture
          browseFiles={() => explore('inventory')}
          data={graph}
          symbols={symbols}
          showGuide={showGuide}
          showImpact={showImpact}
          showSymbols={showSymbols}
          showData={showData}
          showHttp={showHttp}
          showEnvironment={showEnvironment}
          snapshot={session.getRepositorySnapshot()}
          selected={file?.path}
          select={(path) => {
            select(path)
          }}
          reveal={inspect}
        />
      </MapFrame>
    </DependencyNetwork>
  ) : null
  const detail =
    view && view !== 'architecture' ? (
      <section
        key={view}
        className="studio-detail"
        aria-labelledby="detail-heading"
        data-view={view}
      >
        <div className="studio-heading">
          <h2 id="detail-heading" ref={title} tabIndex={-1}>
            {labels[view]}
          </h2>
          <button className="detail-back" onClick={back}>
            <ArrowLeft size={15} /> Back
          </button>
        </div>
        <div className="detail-content">
          {view === 'guide' && (
            <ContributorGuide
              key={'guide:' + scopeGuide.id}
              scope={scopeGuide.scope}
              reset={() => showGuide('')}
              snapshot={snapshot}
              graph={symbols}
              trace={showWorkflow}
              impact={showImpact}
              symbols={showSymbols}
              http={showHttp}
              data={showData}
              environment={showEnvironment}
              locate={(path) => {
                explore('inventory')
                locate((old) => ({ path, id: old.id + 1 }))
                requestAnimationFrame(() => {
                  const row = document.querySelector<HTMLElement>('.inventory .guide-location')
                  row?.focus({ preventScroll: true })
                  row?.scrollIntoView({ block: 'center' })
                })
              }}
              reveal={(path, line) => {
                inspect(path, line, 'guide')
              }}
            />
          )}
          {view === 'http' && (
            <EndpointMap
              key={'http:' + httpScope}
              scope={httpScope}
              partial={c.partial}
              clear={() => showHttp('')}
              evidence={session.getRepositorySnapshot().evidence}
              reveal={(f) => {
                inspect(f.path, f.line, 'http')
              }}
            />
          )}
          {view === 'environment' && (
            <EnvironmentMap
              key={'environment:' + envScope}
              scope={envScope}
              partial={c.partial}
              evidence={session.getRepositorySnapshot().evidence}
              clear={() => showEnvironment('')}
              reveal={(f) => {
                inspect(f.path, f.line, 'environment')
              }}
            />
          )}
          {view === 'data' && (
            <DataMap
              key={'data:' + dataScope}
              scope={dataScope}
              clear={() => showData('')}
              evidence={session.getRepositorySnapshot().evidence}
              partial={c.partial}
              reveal={(path, line) => {
                inspect(path, line, 'data')
              }}
            />
          )}
          {view === 'symbols' && (
            <SymbolMap
              showImpact={showImpact}
              graph={symbols}
              trace={showWorkflow}
              key={'symbols:' + symbolScope}
              scope={symbolScope}
              clear={() => showSymbols('')}
              snapshot={session.getRepositorySnapshot()}
              reveal={(path, line) => {
                inspect(path, line, 'symbols')
              }}
            />
          )}
          {view === 'workflow' && (
            <WorkflowMap
              showImpact={showImpact}
              key={seed.id}
              seed={seed.entry}
              data={workflowData}
              snapshot={snapshot}
              reveal={(path, line) => {
                inspect(path, line, 'workflow')
              }}
            />
          )}
          {view === 'impact' && (
            <ImpactMap
              index={impactData}
              key={'impact:' + changeTarget.id}
              seed={changeTarget.target}
              graph={symbols}
              snapshot={snapshot}
              reveal={(path, line) => {
                inspect(path, line, 'impact')
              }}
            />
          )}
          {view === 'evidence' && (
            <EvidencePanel evidence={session.getRepositorySnapshot().evidence} select={inspect} />
          )}
          {view === 'inventory' && (
            <RepositoryBrowser
              key={'inventory:' + located.id}
              locate={located.path}
              back={back}
              index={session.getRepositorySnapshot().index}
              select={inspect}
              selected={file?.path}
            />
          )}
          {view === 'source' && file && (
            <section
              className="columns source-browser evidence-view"
              aria-label="Source browser"
              ref={viewer}
            >
              <FileList
                files={source}
                path={file.path}
                open={(path) => {
                  select(path)
                  const back = viewer.current?.querySelector<HTMLButtonElement>('.back-files')
                  if (back?.offsetWidth) {
                    back.focus({ preventScroll: true })
                    viewer.current?.querySelector('article')?.scrollIntoView({ block: 'start' })
                  }
                }}
              />
              <article aria-label="Selected source">
                <SourceTools session={session} graph={symbols} open={inspect} />
                <button
                  className="back-files"
                  onClick={() => {
                    const list = viewer.current?.querySelector('.parsed-list')
                    const row =
                      list?.querySelector<HTMLElement>('.file[aria-pressed=true]') ??
                      list?.querySelector('input')
                    row?.focus({ preventScroll: true })
                    row?.scrollIntoView({ block: 'center' })
                  }}
                >
                  <ArrowLeft size={15} /> Back to parsed files
                </button>
                <div className="filehead" tabIndex={-1} role="group" aria-label={file.path}>
                  <h2>
                    <FileCode2 size={18} aria-hidden="true" />
                    {file.path}
                  </h2>
                  <small>
                    {file.language}
                    {file.parse_status === 'partial'
                      ? file.parser === 'text'
                        ? file.symbols.length
                          ? ' · Text scan'
                          : ' · Text only'
                        : ' · Static analysis'
                      : ''}
                  </small>
                </div>
                <div className="definitions">
                  {file.symbols.length ? (
                    <select
                      aria-label="Jump to definition"
                      value=""
                      onChange={(event) => {
                        if (event.target.value) select(file.path, Number(event.target.value))
                      }}
                    >
                      <option value="" disabled>
                        Definitions ({file.symbols.length})
                      </option>
                      {file.symbols.slice(defPage * 60, defPage * 60 + 60).map((symbol, i) => (
                        <option key={i} value={symbol.line}>
                          {symbol.kind} {symbol.name} · L{symbol.line}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <small>No named definitions detected</small>
                  )}
                  <MorePages
                    page={defPage}
                    size={60}
                    count={file.symbols.length}
                    move={(page) => pickSet({ path: file.path, page })}
                    name="definitions"
                  />
                  {capabilities.sourceExcerpts && (
                    <>
                      <form
                        key={file.path}
                        onSubmit={(event) => {
                          event.preventDefault()
                          const field = event.currentTarget.elements.namedItem(
                            'line',
                          ) as HTMLInputElement
                          if (
                            excerpt &&
                            Number.isInteger(field.valueAsNumber) &&
                            field.valueAsNumber >= 1 &&
                            field.valueAsNumber <= excerpt.total_lines
                          ) {
                            select(file.path, field.valueAsNumber)
                            field.value = ''
                          }
                        }}
                      >
                        <input
                          name="line"
                          type="number"
                          inputMode="numeric"
                          required
                          min={1}
                          max={excerpt?.total_lines}
                          aria-label="Go to line"
                          placeholder="Line"
                        />
                        <button
                          type="submit"
                          disabled={!excerpt || reading}
                          aria-label="Jump to line"
                        >
                          Go
                        </button>
                      </form>
                      <button
                        aria-pressed={wrap}
                        onClick={() => setWrap(!wrap)}
                        title="Wrap long lines"
                      >
                        <WrapText size={15} /> Wrap
                      </button>
                    </>
                  )}
                </div>
                {readError ? (
                  <Feedback
                    tone="error"
                    title="Source unavailable"
                    action={
                      <button onClick={() => select(file.path, selection?.line)}>
                        Retry excerpt
                      </button>
                    }
                  >
                    {readError}
                  </Feedback>
                ) : reading ? (
                  <Feedback tone="info">Reading source excerpt…</Feedback>
                ) : excerpt ? (
                  <>
                    <SourcePreview
                      session={session}
                      key={file.path}
                      excerpt={excerpt}
                      wrap={wrap}
                      language={file.language}
                      line={selection?.line}
                      evidence={session.getRepositorySnapshot().evidence}
                    />
                    <div className="pages">
                      <button
                        disabled={excerpt.line_start === 1}
                        onClick={() => select(file.path, Math.max(1, excerpt.line_start - 12))}
                      >
                        Previous
                      </button>
                      {excerpt.line_start}–{excerpt.line_end} of {excerpt.total_lines}
                      <button
                        disabled={excerpt.line_end === excerpt.total_lines}
                        onClick={() => select(file.path, excerpt.line_end + 1)}
                      >
                        Next
                      </button>
                    </div>
                  </>
                ) : (
                  !capabilities.sourceExcerpts && (
                    <Feedback tone="empty">
                      Source text was not retained. Open a local ZIP or folder to inspect lines.
                    </Feedback>
                  )
                )}
                <Connections
                  key={file.path}
                  graph={graph}
                  path={file.path}
                  open={(path, line) => {
                    select(path, line)
                    const head = viewer.current?.querySelector<HTMLElement>('.filehead')
                    head?.focus({ preventScroll: true })
                    head?.scrollIntoView({ block: 'start' })
                  }}
                />
              </article>
            </section>
          )}
        </div>
      </section>
    ) : null
  return (
    <main className="analysis-shell">
      <dialog
        className="coverage-dialog"
        aria-labelledby="coverage-title"
        ref={coverageDialog}
        onClick={(event) => {
          if (event.target === event.currentTarget) coverageDialog.current?.close()
        }}
      >
        <div className="coverage-header">
          <h2 id="coverage-title">Analysis coverage</h2>
          <button onClick={() => coverageDialog.current?.close()}>Close</button>
        </div>
        <div className="detail-coverage">
          <div
            className="eyebrow"
            data-warning={c.partial || !c.eligible || repo.origin === 'portable'}
          >
            <i />
            {repo.origin === 'portable'
              ? 'Saved analysis · unverified'
              : repo.origin === 'folder'
                ? 'Local folder'
                : repo.origin === 'zip'
                  ? 'Local archive'
                  : repo.retrieval === 'tree'
                    ? 'Public GitHub / tree fallback'
                    : repo.retrieval === 'extension'
                      ? 'Public GitHub / extension ZIP'
                      : 'Public GitHub / commit ZIP'}{' '}
            · {status}
          </div>
          {repo.origin === 'portable' && (
            <p className="warning">
              Saved analysis only. Source files are unavailable and findings have not been
              rechecked.
            </p>
          )}
          {repo.commit_sha && <code>Commit {repo.commit_sha}</code>}
          {c.warning && <p className="warning">{c.warning}</p>}
          <div className="stats">
            {[
              ['Listed', c.listed],
              ['Outside scope', c.outsideScope],
              ['Eligible', c.eligible],
              ['Read', c.fetched],
              [c.textScans ? 'Inspected' : 'Parsed', c.parsed],
              ['Skipped', c.skipped],
              ['Import links', graph.links.length],
              ['External / unresolved', c.unknown],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {Object.keys(c.issues).length > 0 && (
            <p className="warning">
              {Object.entries(c.issues)
                .map(([k, v]) => k + ' · ' + v)
                .join(' / ')}
            </p>
          )}
        </div>
      </dialog>
      <Dashboard
        reviewCoverage={() => coverageDialog.current?.showModal()}
        detail={
          network ? (
            <>
              <div className="network-slot" hidden={view !== 'architecture'}>
                {network}
              </div>
              {detail}
            </>
          ) : (
            detail
          )
        }
        dismiss={() => setTrail([])}
        explore={explore}
        impactData={impactData}
        advancedImpact={showImpact}
        jumpWorkflow={(kind, step) => {
          if (kind === 'impact') showImpact(step.entry ?? step.path)
          if (kind === 'symbols') showSymbols(step.path)
          if (kind === 'http') showHttp(step.path)
          if (kind === 'environment') showEnvironment(step.path)
          if (kind === 'data') showData(step.path)
        }}
        symbols={symbols}
        workflowData={workflowData}
        openMapSource={(from, path, line) => inspect(path, line, from)}
        graph={graph}
        inspect={inspect}
        replace={replace}
        aiPath={file?.path}
        guide={() => showGuide('')}
      />
    </main>
  )
}
