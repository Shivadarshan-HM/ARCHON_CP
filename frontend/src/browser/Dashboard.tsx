import { RecoveryButton } from './RecoveryButton'
import { LocalAI } from './localAI/LocalAI'
import { PrivacyButton } from './productivity/Privacy'
import { ExportPanel } from './exports/ExportPanel'
import { Download, Sparkles } from 'lucide-react'
import { IssuesDashboard } from './issues/IssuesDashboard'
import type { Cache as IssueCache } from './issues/model'
import { EvidenceDashboard } from './EvidenceDashboard'
import type { Finding } from './engine/types'
import { BookOpen } from 'lucide-react'
import { GuideDashboard } from './guide/GuideDashboard'
import { FilesDashboard } from './files/FilesDashboard'
import { ImpactDashboard } from './impact/ImpactDashboard'
import type { impactIndex, Target } from './impact/model'
import type { Start, workflows } from './workflow/model'
import { WorkflowDashboard } from './workflow/WorkflowDashboard'
import { SymbolsDashboard } from './symbols/SymbolsDashboard'
import type { symbolGraph } from './symbols/model'
import { DataDashboard } from './data/DataDashboard'
import { EnvironmentDashboard } from './environment/EnvironmentDashboard'
import { ApiDashboard } from './http/ApiDashboard'
import { useMemo, useState, useRef, type ReactNode } from 'react'
import {
  Layers,
  CodeXml,
  Terminal,
  Database,
  Braces,
  Workflow,
  GitBranch,
  CircleDot,
  FileSearch,
  Folder,
  ChevronDown,
  Trash2,
  Plus,
  X,
  Menu,
  ArrowLeft,
  ArrowRight,
  List,
  Network,
  ArrowUpRight,
  ChevronRight,
  File,
  Boxes,
  Search,
  Gauge,
  Minus,
  Maximize,
  PanelRight,
} from 'lucide-react'
import { ancestors, neighborhood, parentOf, type MapData } from './architecture/model'
import { useAnalysis } from './state/AnalysisProvider'
import { highlight } from './environment/highlight'

const sections = [
  ['API endpoints', '.http', CodeXml],
  ['Environment', '.env-map', Terminal],
  ['Data models', '.data-map', Database],
  ['Code symbols', '.symbol-map', Braces],
  ['Workflows', '.workflow', Workflow],
  ['Change impact', '.impact', GitBranch],
  ['Issues', '.issues', CircleDot],
  ['Evidence', '.evidence-toggle', FileSearch],
  ['Repository files', '.inventory-toggle', Folder],
] as const

export type Explorer =
  | 'architecture'
  | 'inventory'
  | 'evidence'
  | 'workflow'
  | 'symbols'
  | 'data'
  | 'environment'
  | 'http'
  | 'impact'
  | 'guide'
  | 'source'

type Tile = { path: string; direction: 'contains' | 'in' | 'out' | 'both' }
const directions = {
  contains: 'Contains',
  in: 'Imported by',
  out: 'Imports',
  both: 'Mutual imports',
}
const basename = (path: string) => path.replace(/\/$/, '').split('/').pop()
const colors = ['#06addb', '#7161ee', '#9055eb', '#0baf81', '#f59b00', '#fa6719']

function Sculpture({ path, i }: { path: string; i: number }) {
  const filename = basename(path) ?? path
  const Icon = path.endsWith('/')
    ? Folder
    : /evidence|search/i.test(filename)
      ? Search
      : /index|database|schema/i.test(filename)
        ? Database
        : /budget|performance/i.test(filename)
          ? Gauge
          : /architecture|module|loader|repository/i.test(filename)
            ? Boxes
            : Braces
  return (
    <span className="sculpture" aria-hidden="true" style={{ color: colors[i] }}>
      {Array.from({ length: 7 }, (_, n) => (
        <Icon
          key={n}
          strokeWidth={2.8}
          fill={Icon === Folder ? 'currentColor' : 'none'}
          style={{
            transform: 'translateZ(' + n * 2 + 'px)',
            filter: 'brightness(' + (0.65 + n * 0.07) + ')',
          }}
        />
      ))}
    </span>
  )
}

function Scene({
  items,
  title,
  open,
  details,
}: {
  items: Tile[]
  title: string
  open: (path: string) => void
  details: () => void
}) {
  const [zoom, scale] = useState(1)
  const spin = useRef<{ x: number; angle: number } | null>(null)
  const scene = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  function reset() {
    const el = scene.current!
    for (const key of ['--yaw', '--pitch', '--dx', '--dy', '--spin']) el.style.removeProperty(key)
  }
  return (
    <div className="studio-scene">
      <div
        className="studio-space"
        ref={scene}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button') || e.button !== 0) return
          const style = e.currentTarget.style
          drag.current = {
            x: e.clientX - (parseFloat(style.getPropertyValue('--dx')) || 0),
            y: e.clientY - (parseFloat(style.getPropertyValue('--dy')) || 0),
          }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const style = e.currentTarget.style
          if (drag.current) {
            const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value))
            style.setProperty('--dx', clamp(e.clientX - drag.current.x, rect.width * 0.55) + 'px')
            style.setProperty('--dy', clamp(e.clientY - drag.current.y, rect.height * 0.55) + 'px')
          }
          if (e.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches)
            return
          style.setProperty('--yaw', ((e.clientX - rect.left) / rect.width - 0.5) * 36 + 'deg')
          style.setProperty('--pitch', ((e.clientY - rect.top) / rect.height - 0.5) * 24 + 'deg')
        }}
        onPointerLeave={(e) => {
          e.currentTarget.style.removeProperty('--yaw')
          e.currentTarget.style.removeProperty('--pitch')
        }}
      >
        <div className="studio-world" style={{ scale: zoom }}>
          <button
            className="studio-hub"
            onClick={details}
            title="Drag to rotate, or use the arrow keys. Click for details."
            onPointerDown={(e) => {
              spin.current = {
                x: e.clientX,
                angle: parseFloat(scene.current!.style.getPropertyValue('--spin')) || 0,
              }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (spin.current)
                scene.current!.style.setProperty(
                  '--spin',
                  spin.current.angle + e.clientX - spin.current.x + 'deg',
                )
            }}
            onLostPointerCapture={() => {
              spin.current = null
            }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              const s = scene.current!.style
              s.setProperty(
                '--spin',
                (parseFloat(s.getPropertyValue('--spin')) || 0) +
                  (e.key === 'ArrowLeft' ? -15 : 15) +
                  'deg',
              )
            }}
          >
            <span className="studio-stack" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <b>{title}</b>
          </button>
          {items.map(({ path, direction }, i) => {
            const right = i % 2
            const count = Math.ceil((items.length - right) / 2)
            const y = 50 + (Math.floor(i / 2) - (count - 1) / 2) * 33
            const end = right ? 72 : 28
            const start = right ? 60 : 40
            const mid = (start + end) / 2
            const hubY = 47 + (y - 50) * 0.12
            const d = `M${start} ${hubY} C${mid} ${hubY} ${mid} ${y} ${end} ${y}`
            const side = right ? 1 : -1
            const tip = (x: number, y: number, size: number) =>
              `M${x + size} ${y - 1} L${x} ${y} L${x + size} ${y + 1}`
            return (
              <div className="studio-link" key={path}>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <path d={d} />
                  {(direction === 'in' || direction === 'both') && (
                    <path d={tip(start, hubY, side)} />
                  )}
                  {(direction === 'out' || direction === 'both') && <path d={tip(end, y, -side)} />}
                  <path d={d} pathLength="100" className={direction === 'in' ? 'reverse' : ''} />
                </svg>
                <button
                  title={directions[direction] + ' ' + path}
                  data-direction={direction}
                  style={{
                    left: (right ? 84 : 16) + '%',
                    top: y + '%',
                    animationDelay: i * 45 + 'ms',
                  }}
                  onClick={() => open(path)}
                >
                  <Sculpture path={path} i={i} />
                  <b>{basename(path)}</b>
                </button>
              </div>
            )
          })}
        </div>
      </div>
      <div className="studio-zoom">
        <button
          aria-label="Zoom out overview"
          disabled={zoom <= 0.6}
          onClick={() => scale(Math.max(0.6, zoom - 0.2))}
        >
          <Minus />
        </button>
        {Math.round(zoom * 100)}%
        <button
          aria-label="Zoom in overview"
          disabled={zoom >= 2}
          onClick={() => scale(Math.min(2, zoom + 0.2))}
        >
          <Plus />
        </button>
        <button
          aria-label="Fit overview"
          onClick={() => {
            scale(1)
            reset()
          }}
        >
          <Maximize />
        </button>
      </div>
    </div>
  )
}

import { Understand } from './understand/Understand'
import type { Hit } from './understand/model'

type Props = {
  reviewCoverage: () => void
  detail: ReactNode
  dismiss: () => void
  explore: (view: Explorer) => void
  graph: MapData
  impactData: ReturnType<typeof impactIndex>
  advancedImpact: (target: Target) => void
  jumpWorkflow: import('./workflow/Walkthrough').Jump
  workflowData: ReturnType<typeof workflows>
  symbols: ReturnType<typeof symbolGraph>
  openMapSource: (
    origin:
      | 'aiDashboard'
      | 'issuesDashboard'
      | 'filesDashboard'
      | 'evidenceDashboard'
      | 'impactDashboard'
      | 'api'
      | 'envDashboard'
      | 'dataDashboard'
      | 'symbolDashboard'
      | 'workflowDashboard',
    path: string,
    line?: number,
  ) => void
  inspect: (path: string, line?: number) => void
  aiPath?: string
  guide: () => void
  replace: ReactNode
}
export function Dashboard({
  reviewCoverage,
  detail,
  dismiss,
  explore,
  graph,
  symbols,
  workflowData,
  jumpWorkflow,
  impactData,
  advancedImpact,
  inspect,
  aiPath,
  guide,
  replace,
  openMapSource,
}: Props) {
  const [focusHit, setFocusHit] = useState<Hit>()
  const [navigation, navigate] = useState(0)
  const [issues, setIssues] = useState<IssueCache>()
  const [workflowStart, setWorkflowStart] = useState<Start>()
  const [impactStart, setImpactStart] = useState<Target>()
  const [endpoint, setEndpoint] = useState<Finding>()
  const [exporting, setExporting] = useState(false)
  const exportButton = useRef<HTMLButtonElement>(null)
  function closeExport() {
    setExporting(false)
    exportButton.current?.focus()
  }
  const [toolView, setToolView] = useState<
    | '.http'
    | '.env-map'
    | '.data-map'
    | '.symbol-map'
    | '.workflow'
    | '.impact'
    | '.issues'
    | '.ai'
    | '.guide'
    | '.inventory-toggle'
    | '.evidence-toggle'
  >()
  const { state, select, clear } = useAnalysis()
  const [history, track] = useState<string[]>([''])
  const path = history.at(-1)!
  const file = graph.nodes.get(path)
  const folder = file ? parentOf(path) : path
  const [page, turn] = useState(0)
  const [list, toggle] = useState(false)
  const [panel, show] = useState(true)
  const [menu, expand] = useState(false)
  const [filter, mode] = useState('all')
  const findings =
    state.status === 'ready' ? state.session.getRepositorySnapshot().evidence.findings : undefined
  const protectedPaths = useMemo(() => {
    const paths = new Set<string>()
    if (findings) {
      for (const f of findings) {
        if (f.kind === 'variable') paths.add(f.path)
      }
    }
    return paths
  }, [findings])
  const items = useMemo<Tile[]>(() => {
    if (file)
      return neighborhood(graph, path).branches.map((b) => ({
        path: b.node.path,
        direction: b.direction,
      }))
    return Array.from(graph.childrenOf(path), (item) => ({
      path: item.path,
      direction: 'contains' as const,
    })).sort((a, b) => Number(b.path.endsWith('/')) - Number(a.path.endsWith('/')))
  }, [graph, file, path])
  const visible = useMemo(
    () =>
      filter === 'all'
        ? items
        : items.filter((t) => t.direction === filter || t.direction === 'both'),
    [items, filter],
  )
  const imports = useMemo(
    () => items.filter((t) => t.direction === 'out' || t.direction === 'both'),
    [items],
  )
  if (state.status !== 'ready') return null
  const { session, excerpt, selection } = state
  const { repository, coverage, capabilities, evidence } = session.getRepositorySnapshot()
  const name = basename(path) || repository.name
  const line = graph.adjacency.get(path)?.find((e) => e.source === path)?.line
  const protectedFile = file && (evidence.limited || protectedPaths.has(path))
  const source = excerpt?.path === path && !protectedFile ? excerpt : null
  const offset = source ? Math.max(0, (selection?.line || 1) - source.line_start - 1) : 0
  const size = list ? 20 : 6
  const shown = visible.slice(page * size, (page + 1) * size)
  const related = file ? imports : items
  function open(next: string, back = false) {
    track((prev) =>
      back ? prev.slice(0, -1) : !next ? [''] : prev.at(-1) === next ? prev : [...prev, next],
    )
    turn(0)
    mode('all')
    show(true)
    expand(false)
    if (graph.nodes.has(next))
      void select(next, graph.adjacency.get(next)?.find((e) => e.source === next)?.line)
  }
  function go(view: Explorer) {
    setExporting(false)
    expand(false)
    explore(view)
  }
  return (
    <section
      className="studio"
      data-detail={detail ? true : undefined}
      aria-label="Repository dashboard"
    >
      <div className="studio-top">
        <button
          className="studio-menu"
          aria-label="Dashboard navigation"
          aria-expanded={menu}
          onClick={() => expand(!menu)}
        >
          {menu ? <X /> : <Menu />}
        </button>
        <a href="landing.html" aria-label="ARCHON home">
          <img src="/archon.svg" alt="" />
          ARCHON
        </a>
        <h1 className="title" tabIndex={-1}>
          <button onClick={() => go('inventory')} title="Browse repository files">
            <Folder />
            <span>{repository.name}</span>
            <ChevronDown />
          </button>
        </h1>
        <Understand
          s={session.getRepositorySnapshot()}
          graph={symbols}
          flow={workflowData}
          cache={issues?.session === session ? issues : undefined}
          visit={(target, hit) => {
            dismiss()
            expand(false)
            setExporting(false)
            if (target === 'source') {
              if (hit) inspect(hit.path, hit.line)
              return
            }
            if (target === 'architecture') {
              setToolView(undefined)
              toggle(false)
              open(hit?.path ?? '')
              return
            }
            navigate((n) => n + 1)
            setFocusHit(hit)
            if (target === '.workflow') setWorkflowStart(hit?.start)
            if (target === '.http') setEndpoint(hit?.site)
            if (target === '.issues' && hit?.issue)
              setIssues((prev) => ({
                ...(prev?.session === session ? prev : { session, manual: [], remote: {} }),
                selected: hit.issue,
                tab: hit.status ? 'GitHub Issues' : 'Code Findings',
                status: hit.status ?? 'open',
              }))
            setToolView(target)
          }}
        />
        <PrivacyButton s={session.getRepositorySnapshot()} />
        <button
          ref={exportButton}
          aria-expanded={exporting}
          onClick={() => {
            expand(false)
            dismiss()
            setExporting(!exporting)
          }}
        >
          <Download />
          Export analysis
        </button>
      </div>
      <nav
        onClickCapture={() => {
          dismiss()
          setExporting(false)
        }}
        className="studio-side"
        data-open={menu}
        aria-label="Analysis tools"
      >
        <small>Explore</small>
        <button
          className={toolView || exporting ? undefined : 'active'}
          onClick={() => {
            if (toolView) {
              setToolView(undefined)
              expand(false)
            } else open('')
          }}
        >
          <Layers />
          Architecture
        </button>
        {sections.map(([label, selector, Icon], i) => (
          <div key={label}>
            {i === 7 && <small>Source</small>}
            <button
              className={selector === toolView ? 'active' : undefined}
              onClick={() => {
                setImpactStart(undefined)
                setEndpoint(undefined)
                setWorkflowStart(undefined)
                setFocusHit(undefined)
                setToolView(selector)
                expand(false)
              }}
            >
              <Icon />
              {label}
            </button>
          </div>
        ))}
        <button
          className={toolView === '.guide' ? 'active' : undefined}
          onClick={() => {
            setToolView('.guide')
            expand(false)
          }}
        >
          <BookOpen />
          Contributor guide
        </button>
        <button
          className={toolView === '.ai' ? 'active' : undefined}
          onClick={() => {
            setToolView('.ai')
            expand(false)
          }}
        >
          <Sparkles />
          Local AI
        </button>
        <div className="studio-session">
          {replace}
          <button onClick={clear}>
            <Trash2 />
            Clear session
          </button>
          <button onClick={clear}>
            <Plus />
            New analysis
          </button>
        </div>
      </nav>
      {detail}
      {exporting && (
        <ExportPanel
          session={session}
          snapshot={session.getRepositorySnapshot()}
          graph={symbols}
          close={closeExport}
          architecture={() => {
            closeExport()
            setToolView(undefined)
            open('')
          }}
        />
      )}
      {toolView === '.issues' && (
        <IssuesDashboard
          key={navigation}
          cache={issues?.session === session ? issues : undefined}
          save={setIssues}
          session={session}
          symbols={symbols}
          protectedPaths={protectedPaths}
          inspect={(path, line) => openMapSource('issuesDashboard', path, line)}
          impact={(target) => {
            setImpactStart(target)
            setToolView('.impact')
          }}
        />
      )}
      {toolView === '.ai' && (
        <LocalAI
          snapshot={session.getRepositorySnapshot()}
          graph={symbols}
          path={aiPath}
          reveal={(path, line) => openMapSource('aiDashboard', path, line)}
          close={() => setToolView(undefined)}
        />
      )}
      {toolView === '.guide' && (
        <GuideDashboard
          snapshot={session.getRepositorySnapshot()}
          advanced={guide}
          impact={(path) => {
            setImpactStart(path)
            setToolView('.impact')
          }}
        />
      )}
      {toolView === '.inventory-toggle' && (
        <FilesDashboard
          session={session}
          symbols={symbols}
          workflow={workflowData.starts}
          protectedPaths={protectedPaths}
          advanced={() => go('inventory')}
          inspect={(path, line) => openMapSource('filesDashboard', path, line)}
          trace={(start) => {
            setWorkflowStart(start)
            setToolView('.workflow')
          }}
          impact={(start) => {
            setImpactStart(start)
            setToolView('.impact')
          }}
        />
      )}
      {toolView === '.evidence-toggle' && (
        <EvidenceDashboard
          session={session}
          symbols={symbols}
          protectedPaths={protectedPaths}
          inspect={(path, line) => openMapSource('evidenceDashboard', path, line)}
          endpoint={(finding) => {
            setEndpoint(finding)
            setToolView('.http')
          }}
          advanced={() => go('evidence')}
        />
      )}
      {toolView === '.impact' && (
        <ImpactDashboard
          protectedPaths={protectedPaths}
          initial={impactStart}
          index={impactData}
          session={session}
          advanced={advancedImpact}
          inspect={(path, line) => openMapSource('impactDashboard', path, line)}
          workflow={workflowData.starts}
          trace={(start) => {
            setWorkflowStart(start)
            setToolView('.workflow')
          }}
        />
      )}
      {toolView === '.workflow' && (
        <WorkflowDashboard
          key={navigation}
          initial={workflowStart}
          jump={jumpWorkflow}
          session={session}
          data={workflowData}
          inspect={(path, line) => openMapSource('workflowDashboard', path, line)}
          advanced={() => go('workflow')}
        />
      )}
      {toolView === '.symbol-map' && (
        <SymbolsDashboard
          key={navigation}
          initial={focusHit?.entry}
          protectedPaths={protectedPaths}
          graph={symbols}
          session={session}
          inspect={(path, line) => openMapSource('symbolDashboard', path, line)}
          advanced={() => go('symbols')}
        />
      )}
      {toolView === '.data-map' && (
        <DataDashboard
          key={navigation}
          initial={focusHit?.site}
          symbols={symbols}
          impact={(target) => {
            setImpactStart(target)
            setToolView('.impact')
          }}
          session={session}
          inspect={(path, line) => openMapSource('dataDashboard', path, line)}
          advanced={() => go('data')}
        />
      )}
      {toolView === '.env-map' && (
        <EnvironmentDashboard
          key={navigation}
          initial={focusHit?.site?.kind === 'variable' ? focusHit.title : undefined}
          session={session}
          inspect={(path, line) => openMapSource('envDashboard', path, line)}
          advanced={() => go('environment')}
        />
      )}
      {toolView === '.http' && (
        <ApiDashboard
          key={navigation}
          trace={(site) => {
            const entry =
              site.owner === undefined ? undefined : symbols.byFile.get(site.path)?.[site.owner]
            const next = workflowData.starts.find((start) =>
              site.kind === 'route' ? start.route === site : !start.route && start.entry === entry,
            )
            if (next) {
              setWorkflowStart(next)
              setToolView('.workflow')
            }
          }}
          initial={endpoint}
          session={session}
          inspect={(path, line) => openMapSource('api', path, line)}
          advanced={() => go('http')}
        />
      )}
      <div className="studio-main" hidden={!!toolView}>
        <div className="studio-heading">
          <div>
            <h2>Repository architecture</h2>
            <div className="studio-crumb">
              <button title={repository.name} onClick={() => open('')}>
                {repository.name}
              </button>
              {ancestors(folder).map((p) => (
                <button title={p} key={p} onClick={() => open(p)}>
                  {basename(p)}
                </button>
              ))}
            </div>
          </div>
          {(coverage.partial || repository.origin === 'portable') && (
            <p className="studio-warning">
              {coverage.partial ? 'Partial analysis' : ''}
              {repository.origin === 'portable'
                ? 'Saved analysis · unverified. Source unavailable.'
                : ''}
              <button onClick={reviewCoverage}>Review coverage</button>
              <RecoveryButton coverage={coverage} session={session} />
            </p>
          )}
          <div className="studio-switch">
            <button
              aria-pressed={!list}
              onClick={() => {
                toggle(false)
                turn(0)
              }}
            >
              <Network />
              Graph
            </button>
            <button
              aria-pressed={list}
              onClick={() => {
                toggle(true)
                turn(0)
              }}
            >
              <List />
              List
            </button>
          </div>
        </div>
        <div className="studio-board">
          <div className="studio-canvas">
            <div className="studio-bar">
              <button disabled={history.length === 1} onClick={() => open(history.at(-2)!, true)}>
                <ArrowLeft />
                Back
              </button>
              <select
                aria-label="Dashboard view"
                value={filter}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === 'advanced') go('architecture')
                  else if (v === 'selected') open(selection!.path)
                  else {
                    mode(v)
                    turn(0)
                  }
                }}
              >
                <option value="all">{file ? 'Module dependencies' : 'Repository structure'}</option>
                {file && (
                  <>
                    <option value="out">Imports</option>
                    <option value="in">Imported by</option>
                  </>
                )}
                {selection && selection.path !== path && (
                  <option value="selected">Selected file: {selection.path}</option>
                )}
                <option value="advanced">Advanced 3D explorer</option>
              </select>
              {!panel && (
                <button aria-label="Show inspector" onClick={() => show(true)}>
                  <PanelRight />
                </button>
              )}
            </div>
            {!shown.length ? (
              <div className="studio-empty">
                {file ? 'No matching resolved imports.' : 'No analyzed files in this folder.'}
                <button onClick={() => go('inventory')}>Browse repository files</button>
              </div>
            ) : list ? (
              <div className="studio-rows">
                {shown.map((t) => (
                  <button key={t.path} onClick={() => open(t.path)}>
                    {t.path.endsWith('/') ? <Folder /> : <File />}
                    <span>{t.path}</span>
                    <em>{directions[t.direction]}</em>
                    <ChevronRight />
                  </button>
                ))}
              </div>
            ) : (
              <Scene
                key={path + ':' + page + filter}
                items={shown}
                title={name}
                open={open}
                details={() => show(true)}
              />
            )}
            {visible.length > size && (
              <div className="studio-pager">
                <button
                  aria-label="Previous modules"
                  disabled={!page}
                  onClick={() => turn(page - 1)}
                >
                  <ArrowLeft />
                </button>
                {page + 1} / {Math.ceil(visible.length / size)}
                <button
                  aria-label="Next modules"
                  disabled={(page + 1) * size >= visible.length}
                  onClick={() => turn(page + 1)}
                >
                  <ArrowRight />
                </button>
              </div>
            )}
          </div>
          {panel && (
            <aside key={path} className="studio-inspector">
              <div>
                <strong>{file ? 'File' : path ? 'Folder' : 'Repository'} details</strong>
                <button aria-label="Close inspector" onClick={() => show(false)}>
                  <X />
                </button>
              </div>
              <section>
                <div className="studio-identity">
                  {file ? <File /> : <Folder />}
                  <div>
                    <strong title={name}>{name}</strong>
                    <p title={path || repository.origin}>{path || repository.origin}</p>
                    <span>{file ? file.languages.join(', ') : items.length + ' items'}</span>
                  </div>
                </div>
              </section>
              {file ? (
                <section>
                  <strong>Source evidence</strong>
                  {source ? (
                    <div className="studio-code">
                      {source.content
                        .split('\n')
                        .slice(offset, offset + 3)
                        .map((s, i) => (
                          <div key={i}>
                            <span>{source.line_start + offset + i}</span>
                            <code>
                              {highlight(s, file.languages[0]?.toLowerCase() === 'python')}
                            </code>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p>
                      {!capabilities.sourceExcerpts
                        ? 'Source unavailable in this session.'
                        : protectedFile
                          ? 'Protected source. Review in the source viewer.'
                          : state.reading
                            ? 'Reading source…'
                            : 'Open the viewer to inspect this file.'}
                    </p>
                  )}
                  {capabilities.sourceExcerpts && (
                    <button className="studio-action" onClick={() => inspect(path, line)}>
                      Open source <ArrowUpRight />
                    </button>
                  )}
                </section>
              ) : (
                <section>
                  <strong>
                    <button className="coverage-trigger" onClick={reviewCoverage}>
                      Analysis coverage
                    </button>
                  </strong>
                  <p>{coverage.parsed} files analyzed</p>
                  <p>{graph.links.length} resolved import links</p>
                  <button className="studio-action" onClick={() => go('architecture')}>
                    Advanced explorer <ArrowUpRight />
                  </button>
                </section>
              )}
              <section>
                <strong>{file ? 'Imports' : 'Contents'}</strong>
                {!related.length && <p>No resolved imports.</p>}
                {related.slice(0, file ? 3 : 6).map((t) => (
                  <button
                    key={t.path}
                    className="studio-item"
                    title={t.path}
                    onClick={() => open(t.path)}
                  >
                    {t.path.endsWith('/') ? <Folder /> : <File />}
                    <span>{basename(t.path)}</span>
                    <ChevronRight />
                  </button>
                ))}
                {!!related.length && (
                  <button
                    className="studio-action"
                    onClick={() => {
                      mode(file ? 'out' : 'all')
                      turn(0)
                      toggle(true)
                    }}
                  >
                    View all {file ? 'imports' : related.length + ' items'} <ArrowRight />
                  </button>
                )}
              </section>
            </aside>
          )}
        </div>
      </div>
    </section>
  )
}
