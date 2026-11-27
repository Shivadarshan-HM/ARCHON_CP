import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import {
  ArrowLeft, ArrowRight, Box, Boxes, ChevronRight, Cpu, Database,
  ExternalLink, FileCode2, Filter, Layers, Maximize2, Network,
  RefreshCw, RotateCcw, Route, Search, ShieldCheck, Sparkles, Terminal,
} from 'lucide-react'
import type {
  DependencyEdge, KnowledgeEdge, KnowledgeGraph, KnowledgeNode,
  RepositoryContext, RepositoryMetadata, SourceFileAnalysis,
} from '../types/api'

export type ViewMode = '3d' | '2d' | 'dependency' | 'flow' | 'layers'
export type ZoneType = 'Backend' | 'Frontend' | 'Database' | 'Integrations' | 'Shared / Core' | 'Infrastructure'

export interface ArchitectureZone {
  id: ZoneType
  name: string
  subtitle: string
  color: string
  glowColor: string
  position: [number, number, number]
  nodeCount: number
  filesCount: number
  moduleCount: number
  modules: {
    id: string
    name: string
    path?: string
    filesCount: number
    symbolsCount: number
    files: string[]
  }[]
  nodes: KnowledgeNode[]
}

interface SystemUniverseProps {
  repository: RepositoryMetadata
  context: RepositoryContext | null
  knowledgeGraph: KnowledgeGraph | null
  flows: RepositoryContext['execution_flows']
  source: SourceFileAnalysis[]
  dependencies: DependencyEdge[]
  onOpenFile?: (path: string, line?: number) => void
  onNavigateTab?: (tab: string) => void
}

export default function SystemUniverse({
  repository,
  context,
  knowledgeGraph,
  flows,
  source,
  dependencies,
  onOpenFile,
  onNavigateTab,
}: SystemUniverseProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('3d')
  const [searchQuery, setSearchQuery] = useState('')
  const [isolateMode, setIsolateMode] = useState(false)
  const [selectedZoneId, setSelectedZoneId] = useState<ZoneType | null>(null)
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)

  const nodes = useMemo(() => knowledgeGraph?.nodes ?? [], [knowledgeGraph])
  const edges = useMemo(() => knowledgeGraph?.edges ?? [], [knowledgeGraph])

  // Classify codebase into deterministic architecture zones based on repository evidence
  const zones: ArchitectureZone[] = useMemo(() => {
    const rawFiles = repository.structure.files.filter((f) => f.category === 'source' || f.category === 'configuration')

    function classifyPath(path: string | undefined, nodeType: string, label: string): ZoneType {
      const p = (path || '').toLowerCase()
      const lbl = (label || '').toLowerCase()

      if (
        p.includes('db/') || p.includes('database') || p.includes('schema') ||
        p.includes('migration') || p.includes('models.py') || p.endsWith('.sql') ||
        nodeType === 'database_model' || nodeType === 'database_table'
      ) {
        return 'Database'
      }
      if (
        p.includes('frontend/') || p.includes('client/') || p.includes('src/pages') ||
        p.includes('src/components') || p.includes('src/app') || p.endsWith('.jsx') ||
        p.endsWith('.tsx') || p.endsWith('.vue') || nodeType === 'component'
      ) {
        return 'Frontend'
      }
      if (
        p.includes('backend/') || p.includes('server/') || p.includes('api/') ||
        p.includes('codetwin/') || p.includes('similarity') || nodeType === 'api_endpoint' ||
        nodeType === 'http_operation'
      ) {
        return 'Backend'
      }
      if (
        nodeType === 'external_service' ||
        (lbl.includes('fastapi') || lbl.includes('react') || lbl.includes('jwt') || lbl.includes('postgres') || lbl.includes('sqlite') || lbl.includes('axios'))
      ) {
        return 'Integrations'
      }
      if (
        p.includes('infra/') || p.includes('docker') || p.includes('.github') ||
        p.includes('compose') || p.includes('terraform') || p.includes('.tf') ||
        nodeType === 'deployment_resource'
      ) {
        return 'Infrastructure'
      }
      return 'Shared / Core'
    }

    const zoneBuckets: Record<ZoneType, { files: string[]; nodes: KnowledgeNode[] }> = {
      Backend: { files: [], nodes: [] },
      Frontend: { files: [], nodes: [] },
      Database: { files: [], nodes: [] },
      Integrations: { files: [], nodes: [] },
      'Shared / Core': { files: [], nodes: [] },
      Infrastructure: { files: [], nodes: [] },
    }

    // Place files into zone buckets
    for (const f of rawFiles) {
      const z = classifyPath(f.path, 'file', f.path)
      zoneBuckets[z].files.push(f.path)
    }

    // Place nodes into zone buckets
    for (const n of nodes) {
      if (n.type === 'repository' || n.type === 'application') continue
      const z = classifyPath(n.path, n.type, n.label)
      zoneBuckets[z].nodes.push(n)
    }

    // Build modules for each zone
    function extractModules(filePaths: string[], zoneNodes: KnowledgeNode[]) {
      const moduleMap = new Map<string, { files: string[]; symbols: Set<string> }>()
      for (const p of filePaths) {
        const parts = p.split('/')
        let modName = 'root'
        if (parts.length > 2) {
          modName = parts.slice(0, 2).join('/')
        } else if (parts.length > 1) {
          modName = parts[0]
        }
        if (!moduleMap.has(modName)) {
          moduleMap.set(modName, { files: [], symbols: new Set() })
        }
        moduleMap.get(modName)!.files.push(p)
      }

      for (const n of zoneNodes) {
        if (n.path) {
          const parts = n.path.split('/')
          const modName = parts.length > 2 ? parts.slice(0, 2).join('/') : parts[0] || 'core'
          if (moduleMap.has(modName)) {
            moduleMap.get(modName)!.symbols.add(n.label)
          }
        }
      }

      return Array.from(moduleMap.entries()).map(([modName, data]) => ({
        id: `mod:${modName}`,
        name: modName,
        path: modName,
        filesCount: data.files.length,
        symbolsCount: data.symbols.size,
        files: data.files,
      }))
    }

    const zoneList: ArchitectureZone[] = [
      {
        id: 'Backend',
        name: 'Backend',
        subtitle: 'API, Services & Business Logic',
        color: '#b4c985',
        glowColor: '#a3e635',
        position: [0, 4.4, 0],
        filesCount: zoneBuckets.Backend.files.length,
        nodeCount: zoneBuckets.Backend.nodes.length,
        moduleCount: Math.max(1, extractModules(zoneBuckets.Backend.files, zoneBuckets.Backend.nodes).length),
        modules: extractModules(zoneBuckets.Backend.files, zoneBuckets.Backend.nodes),
        nodes: zoneBuckets.Backend.nodes,
      },
      {
        id: 'Database',
        name: 'Database',
        subtitle: 'Models, Tables & SQL Schemas',
        color: '#73b9a2',
        glowColor: '#34d399',
        position: [5.2, 1.4, 0],
        filesCount: zoneBuckets.Database.files.length,
        nodeCount: zoneBuckets.Database.nodes.length,
        moduleCount: Math.max(1, zoneBuckets.Database.nodes.filter((n) => n.type === 'database_model').length),
        modules: extractModules(zoneBuckets.Database.files, zoneBuckets.Database.nodes),
        nodes: zoneBuckets.Database.nodes,
      },
      {
        id: 'Shared / Core',
        name: 'Shared / Core',
        subtitle: 'Configurations, Utils & Common Libs',
        color: '#87974f',
        glowColor: '#bef264',
        position: [3.8, -3.8, 0],
        filesCount: zoneBuckets['Shared / Core'].files.length,
        nodeCount: zoneBuckets['Shared / Core'].nodes.length,
        moduleCount: Math.max(1, extractModules(zoneBuckets['Shared / Core'].files, zoneBuckets['Shared / Core'].nodes).length),
        modules: extractModules(zoneBuckets['Shared / Core'].files, zoneBuckets['Shared / Core'].nodes),
        nodes: zoneBuckets['Shared / Core'].nodes,
      },
      {
        id: 'Integrations',
        name: 'Integrations',
        subtitle: 'External APIs, Libraries & Third-Party',
        color: '#d3b77b',
        glowColor: '#facc15',
        position: [-3.8, -3.8, 0],
        filesCount: zoneBuckets.Integrations.files.length,
        nodeCount: zoneBuckets.Integrations.nodes.length,
        moduleCount: Math.max(1, Math.min(24, zoneBuckets.Integrations.nodes.length)),
        modules: extractModules(zoneBuckets.Integrations.files, zoneBuckets.Integrations.nodes),
        nodes: zoneBuckets.Integrations.nodes,
      },
      {
        id: 'Frontend',
        name: 'Frontend',
        subtitle: 'UI, Pages & Client Components',
        color: '#79a9c4',
        glowColor: '#38bdf8',
        position: [-5.2, 1.4, 0],
        filesCount: zoneBuckets.Frontend.files.length,
        nodeCount: zoneBuckets.Frontend.nodes.length,
        moduleCount: Math.max(1, extractModules(zoneBuckets.Frontend.files, zoneBuckets.Frontend.nodes).length),
        modules: extractModules(zoneBuckets.Frontend.files, zoneBuckets.Frontend.nodes),
        nodes: zoneBuckets.Frontend.nodes,
      },
    ]

    // Only include Infrastructure if supported by repository evidence
    if (zoneBuckets.Infrastructure.files.length > 0 || zoneBuckets.Infrastructure.nodes.length > 0) {
      zoneList.push({
        id: 'Infrastructure',
        name: 'Infrastructure',
        subtitle: 'Containers, CI/CD & Deployments',
        color: '#a78bfa',
        glowColor: '#c084fc',
        position: [0, -5.4, 0],
        filesCount: zoneBuckets.Infrastructure.files.length,
        nodeCount: zoneBuckets.Infrastructure.nodes.length,
        moduleCount: Math.max(1, extractModules(zoneBuckets.Infrastructure.files, zoneBuckets.Infrastructure.nodes).length),
        modules: extractModules(zoneBuckets.Infrastructure.files, zoneBuckets.Infrastructure.nodes),
        nodes: zoneBuckets.Infrastructure.nodes,
      })
    }

    return zoneList
  }, [nodes, repository.structure.files])

  // Compute layer percentages for Architecture Layers card
  const layerBreakdown = useMemo(() => {
    const totalFiles = Math.max(1, zones.reduce((acc, z) => acc + z.filesCount, 0))
    return zones.map((z) => ({
      name: z.name,
      subtitle: z.id === 'Backend' ? '(API, Services)'
        : z.id === 'Frontend' ? '(UI, Components)'
          : z.id === 'Database' ? '(Models, Schema)'
            : z.id === 'Integrations' ? '(External APIs)'
              : z.id === 'Infrastructure' ? '(Containers, CI/CD)'
                : '(Utils, Config)',
      percent: Math.max(4, Math.round((z.filesCount / totalFiles) * 100)),
      color: z.glowColor,
    }))
  }, [zones])

  // Drilldown hierarchy state
  const activeZone = useMemo(() => zones.find((z) => z.id === selectedZoneId) || null, [zones, selectedZoneId])
  const activeModule = useMemo(() => {
    if (!activeZone || !selectedModuleId) return null
    return activeZone.modules.find((m) => m.id === selectedModuleId) || null
  }, [activeZone, selectedModuleId])

  // Selected node details for right inspector
  const activeNode = useMemo(() => {
    if (!selectedNodeId) return null
    return nodes.find((n) => n.id === selectedNodeId) || null
  }, [nodes, selectedNodeId])

  const activeNodeEdges = useMemo(() => {
    if (!selectedNodeId) return { incoming: [], outgoing: [] }
    const incoming = edges.filter((e) => e.target === selectedNodeId)
    const outgoing = edges.filter((e) => e.source === selectedNodeId)
    return { incoming, outgoing }
  }, [edges, selectedNodeId])

  // Reset drill-down to root
  const resetToOverview = () => {
    setSelectedZoneId(null)
    setSelectedModuleId(null)
    setSelectedNodeId(null)
  }

  return (
    <div className="system-universe-container">
      {/* Top Header & View Mode Switcher */}
      <div className="system-universe-header">
        <div className="su-title-block">
          <span className="su-kicker">REPOSITORY INTELLIGENCE</span>
          <h2>System Universe</h2>
          <p>A living map of your codebase — architecture, modules and their relationships.</p>
        </div>

        <div className="su-controls-bar">
          <div className="su-mode-pills" role="tablist">
            {(
              [
                { id: '3d', label: '3D View', icon: Sparkles },
                { id: '2d', label: '2D Map', icon: Network },
                { id: 'dependency', label: 'Dependency', icon: Box },
                { id: 'flow', label: 'Flow', icon: Route },
                { id: 'layers', label: 'Layers', icon: Layers },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`su-mode-pill ${viewMode === id ? 'active' : ''}`}
                onClick={() => setViewMode(id)}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="su-filter-actions">
            <div className="su-search-box">
              <Search size={13} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter universe..."
              />
            </div>
            <button
              type="button"
              className={`su-tool-button ${isolateMode ? 'active' : ''}`}
              onClick={() => setIsolateMode(!isolateMode)}
              title="Isolate selected connections"
            >
              <Filter size={13} />
              <span>Isolate</span>
            </button>
            <button
              type="button"
              className="su-tool-button"
              onClick={resetToOverview}
              title="Reset camera and selection"
            >
              <RotateCcw size={13} />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>

      {/* Breadcrumbs / Drill-Down Bar */}
      <div className="su-breadcrumb-bar">
        <button type="button" className="su-crumb-root" onClick={resetToOverview}>
          <Boxes size={13} />
          <span>{repository.name} (Application)</span>
        </button>

        {activeZone && (
          <>
            <ChevronRight size={13} className="su-crumb-separator" />
            <button
              type="button"
              className={`su-crumb-item ${!activeModule && !activeNode ? 'active' : ''}`}
              onClick={() => {
                setSelectedModuleId(null)
                setSelectedNodeId(null)
              }}
            >
              <span className="su-crumb-dot" style={{ backgroundColor: activeZone.glowColor }} />
              <span>{activeZone.name}</span>
            </button>
          </>
        )}

        {activeModule && (
          <>
            <ChevronRight size={13} className="su-crumb-separator" />
            <button
              type="button"
              className={`su-crumb-item ${!activeNode ? 'active' : ''}`}
              onClick={() => setSelectedNodeId(null)}
            >
              <FileCode2 size={12} />
              <span>{activeModule.name}</span>
            </button>
          </>
        )}

        {activeNode && (
          <>
            <ChevronRight size={13} className="su-crumb-separator" />
            <span className="su-crumb-item active">
              <span className="su-node-badge">{activeNode.type}</span>
              <span>{activeNode.label}</span>
            </span>
          </>
        )}

        {(selectedZoneId || selectedModuleId || selectedNodeId) && (
          <button type="button" className="su-back-overview-button" onClick={resetToOverview}>
            <ArrowLeft size={12} /> Back to System Overview
          </button>
        )}
      </div>

      {/* Main 3-Part Architecture Canvas Workspace */}
      <div className="system-universe-body">
        {/* Central Visualization Area */}
        <div className="system-universe-stage">
          {viewMode === '2d' ? (
            <SystemUniverse2D
              repository={repository}
              zones={zones}
              activeZone={activeZone}
              selectedZoneId={selectedZoneId}
              selectedModuleId={selectedModuleId}
              onSelectZone={(id) => {
                setSelectedZoneId(id)
                setSelectedModuleId(null)
                setSelectedNodeId(null)
              }}
              onSelectModule={(id) => setSelectedModuleId(id)}
              onSelectNode={(id) => setSelectedNodeId(id)}
            />
          ) : (
            <SystemUniverse3D
              repository={repository}
              zones={zones}
              activeZone={activeZone}
              selectedZoneId={selectedZoneId}
              selectedModuleId={selectedModuleId}
              selectedNodeId={selectedNodeId}
              viewMode={viewMode}
              onSelectZone={(id) => {
                setSelectedZoneId(id)
                setSelectedModuleId(null)
                setSelectedNodeId(null)
              }}
              onSelectModule={(id) => setSelectedModuleId(id)}
              onSelectNode={(id) => setSelectedNodeId(id)}
            />
          )}

          {/* Visual Legend Overlay */}
          <div className="su-stage-legend">
            <div className="su-legend-item">
              <span className="su-legend-dot" style={{ background: '#a3e635' }} />
              <span>Backend</span>
            </div>
            <div className="su-legend-item">
              <span className="su-legend-dot" style={{ background: '#38bdf8' }} />
              <span>Frontend</span>
            </div>
            <div className="su-legend-item">
              <span className="su-legend-dot" style={{ background: '#34d399' }} />
              <span>Database</span>
            </div>
            <div className="su-legend-item">
              <span className="su-legend-dot" style={{ background: '#facc15' }} />
              <span>Integrations</span>
            </div>
            <div className="su-legend-item">
              <span className="su-legend-dot" style={{ background: '#bef264' }} />
              <span>Shared/Core</span>
            </div>
          </div>
        </div>

        {/* Right Contextual Details Panel */}
        <aside className="system-universe-inspector">
          {activeNode ? (
            /* Selected Node Detail View */
            <div className="su-inspector-card">
              <div className="su-card-header">
                <span className="su-kicker">SELECTED NODE</span>
                <span className={`su-badge-tag type-${activeNode.type}`}>{activeNode.type}</span>
              </div>
              <h3 className="su-card-title">{activeNode.label}</h3>
              {activeNode.path && <p className="su-card-path">{activeNode.path}</p>}

              {activeNode.path && onOpenFile && (
                <button
                  type="button"
                  className="su-open-source-btn"
                  onClick={() => onOpenFile(activeNode.path!, activeNode.line_start ?? undefined)}
                >
                  <FileCode2 size={13} />
                  <span>Open in Source Intelligence</span>
                  <ExternalLink size={11} />
                </button>
              )}

              <div className="su-inspector-section">
                <h4>Dependencies & References</h4>
                <div className="su-stat-mini-grid">
                  <div className="su-mini-stat">
                    <span>Incoming</span>
                    <strong>{activeNodeEdges.incoming.length}</strong>
                  </div>
                  <div className="su-mini-stat">
                    <span>Outgoing</span>
                    <strong>{activeNodeEdges.outgoing.length}</strong>
                  </div>
                </div>

                <div className="su-edge-list">
                  {activeNodeEdges.outgoing.map((edge) => (
                    <div key={edge.id} className="su-edge-item outgoing">
                      <span className="su-edge-type">{edge.type}</span>
                      <span className="su-edge-target">
                        {nodes.find((n) => n.id === edge.target)?.label || edge.target}
                      </span>
                    </div>
                  ))}
                  {activeNodeEdges.incoming.map((edge) => (
                    <div key={edge.id} className="su-edge-item incoming">
                      <span className="su-edge-type">← {edge.type}</span>
                      <span className="su-edge-target">
                        {nodes.find((n) => n.id === edge.source)?.label || edge.source}
                      </span>
                    </div>
                  ))}
                  {activeNodeEdges.incoming.length === 0 && activeNodeEdges.outgoing.length === 0 && (
                    <div className="su-empty-hint">No direct dependency edges recorded.</div>
                  )}
                </div>
              </div>
            </div>
          ) : activeZone ? (
            /* Selected Zone Detail View */
            <div className="su-inspector-card">
              <div className="su-card-header">
                <span className="su-kicker">SYSTEM ZONE</span>
                <span className="su-badge-tag" style={{ borderColor: activeZone.glowColor, color: activeZone.glowColor }}>
                  {activeZone.name}
                </span>
              </div>
              <h3 className="su-card-title">{activeZone.name} Zone</h3>
              <p className="su-card-subtitle">{activeZone.subtitle}</p>

              <div className="su-stat-mini-grid">
                <div className="su-mini-stat">
                  <span>Modules</span>
                  <strong>{activeZone.moduleCount}</strong>
                </div>
                <div className="su-mini-stat">
                  <span>Files</span>
                  <strong>{activeZone.filesCount}</strong>
                </div>
                <div className="su-mini-stat">
                  <span>Knowledge Nodes</span>
                  <strong>{activeZone.nodeCount}</strong>
                </div>
              </div>

              <div className="su-inspector-section">
                <h4>Zone Modules ({activeZone.modules.length})</h4>
                <div className="su-zone-module-list">
                  {activeZone.modules.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`su-zone-mod-btn ${selectedModuleId === m.id ? 'active' : ''}`}
                      onClick={() => setSelectedModuleId(m.id)}
                    >
                      <Box size={13} />
                      <div className="su-mod-info">
                        <strong>{m.name}</strong>
                        <small>{m.filesCount} files · {m.symbolsCount} symbols</small>
                      </div>
                      <ChevronRight size={13} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="su-quick-actions">
                <button
                  type="button"
                  className="su-action-btn accent"
                  onClick={() => onNavigateTab?.('modules')}
                >
                  <Boxes size={13} /> Explore in Modular Explorer
                </button>
              </div>
            </div>
          ) : (
            /* System Overview Default Panel */
            <div className="su-inspector-card">
              <div className="su-card-header">
                <span className="su-kicker">ARCHITECTURE OVERVIEW</span>
              </div>
              <h3 className="su-card-title">{repository.name}</h3>
              <p className="su-card-subtitle">
                {repository.description || 'Public GitHub application analyzed by ARCHON.'}
              </p>

              {/* Repository Overview Stats */}
              <div className="su-overview-stats">
                <div className="su-stat-row">
                  <span>Languages</span>
                  <strong>{repository.detected_languages.slice(0, 3).join(', ') || 'Python, TS'}</strong>
                </div>
                <div className="su-stat-row">
                  <span>Files Analyzed</span>
                  <strong>{repository.total_file_count.toLocaleString()}</strong>
                </div>
                <div className="su-stat-row">
                  <span>Source Files</span>
                  <strong>{repository.source_file_count.toLocaleString()}</strong>
                </div>
                <div className="su-stat-row">
                  <span>Architecture Modules</span>
                  <strong>{zones.reduce((acc, z) => acc + z.moduleCount, 0)}</strong>
                </div>
                <div className="su-stat-row">
                  <span>Relationships</span>
                  <strong>{edges.length.toLocaleString()}</strong>
                </div>
              </div>

              {/* Architecture Layers Breakdown */}
              <div className="su-inspector-section">
                <h4>Architecture Layers</h4>
                <div className="su-layers-list">
                  {layerBreakdown.map((layer) => (
                    <div key={layer.name} className="su-layer-row">
                      <div className="su-layer-info">
                        <span className="su-layer-name">
                          <i className="su-layer-dot" style={{ backgroundColor: layer.color }} />
                          {layer.name} <small>{layer.subtitle}</small>
                        </span>
                        <span className="su-layer-val">{layer.percent}%</span>
                      </div>
                      <div className="su-progress-bar">
                        <div
                          className="su-progress-fill"
                          style={{ width: `${layer.percent}%`, backgroundColor: layer.color }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick Actions */}
              <div className="su-quick-actions">
                <button
                  type="button"
                  className="su-action-btn accent"
                  onClick={() => onNavigateTab?.('modules')}
                >
                  <Boxes size={13} /> Explore Modules
                </button>
                <button
                  type="button"
                  className="su-action-btn"
                  onClick={() => setViewMode('dependency')}
                >
                  <Network size={13} /> View Dependencies
                </button>
                <button
                  type="button"
                  className="su-action-btn"
                  onClick={() => onNavigateTab?.('documentation')}
                >
                  <Cpu size={13} /> Generate Wiki
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

/* =========================================================================
   3D System Universe WebGL Canvas Implementation
   ========================================================================= */

function SystemUniverse3D({
  repository,
  zones,
  activeZone,
  selectedZoneId,
  selectedModuleId,
  selectedNodeId,
  viewMode,
  onSelectZone,
  onSelectModule,
  onSelectNode,
}: {
  repository: RepositoryMetadata
  zones: ArchitectureZone[]
  activeZone: ArchitectureZone | null
  selectedZoneId: ZoneType | null
  selectedModuleId: string | null
  selectedNodeId: string | null
  viewMode: ViewMode
  onSelectZone: (id: ZoneType) => void
  onSelectModule: (id: string) => void
  onSelectNode: (id: string) => void
}) {
  return (
    <Canvas
      camera={{ position: [0, -3.5, 14], fov: 46 }}
      style={{ width: '100%', height: '100%', background: '#080c0a' }}
    >
      <ambientLight intensity={1.4} />
      <directionalLight position={[10, 15, 10]} intensity={1.8} />
      <directionalLight position={[-10, -10, 5]} intensity={0.6} color="#34d399" />
      <pointLight position={[0, 0, 4]} intensity={2.2} color="#a3e635" distance={16} />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.06}
        minDistance={5}
        maxDistance={28}
        maxPolarAngle={Math.PI / 2 + 0.1}
      />

      {/* Camera transition controller */}
      <CameraController activeZone={activeZone} />

      {/* Cybernetic Starfield Grid */}
      <gridHelper
        args={[36, 36, '#1a2e22', '#0d1813']}
        position={[0, 0, -1.2]}
        rotation={[Math.PI / 2, 0, 0]}
      />

      {/* Central Application Platform */}
      <CenterApplicationPlatform
        name={repository.name}
        isSelected={!selectedZoneId}
        onClick={() => onSelectZone(zones[0].id)}
      />

      {/* Orbital Zone Platforms */}
      {zones.map((zone) => (
        <ZonePlatform3D
          key={zone.id}
          zone={zone}
          isSelected={selectedZoneId === zone.id}
          isDrilledDown={activeZone?.id === zone.id}
          selectedModuleId={selectedModuleId}
          onSelect={() => onSelectZone(zone.id)}
          onSelectModule={onSelectModule}
        />
      ))}

      {/* Glowing Energy Beams between Center & Zones */}
      {zones.map((zone) => (
        <EnergyBeam3D
          key={`beam-center-${zone.id}`}
          start={[0, 0, 0]}
          end={zone.position}
          color={zone.glowColor}
          active={selectedZoneId === zone.id || !selectedZoneId}
        />
      ))}

      {/* Inter-zone communication lines */}
      <EnergyBeam3D start={zones[0].position} end={zones[1].position} color="#73b9a2" active={!selectedZoneId || selectedZoneId === 'Backend' || selectedZoneId === 'Database'} />
      <EnergyBeam3D start={zones[0].position} end={zones[4].position} color="#79a9c4" active={!selectedZoneId || selectedZoneId === 'Backend' || selectedZoneId === 'Frontend'} />
      <EnergyBeam3D start={zones[0].position} end={zones[3].position} color="#d3b77b" active={!selectedZoneId || selectedZoneId === 'Backend' || selectedZoneId === 'Integrations'} />
      <EnergyBeam3D start={zones[0].position} end={zones[2].position} color="#bef264" active={!selectedZoneId || selectedZoneId === 'Backend' || selectedZoneId === 'Shared / Core'} />
    </Canvas>
  )
}

function CameraController({ activeZone }: { activeZone: ArchitectureZone | null }) {
  const { camera, controls } = useThree()
  const targetPos = useRef<THREE.Vector3>(new THREE.Vector3(0, -3.5, 14))
  const lookAtPos = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0))

  useEffect(() => {
    if (activeZone) {
      targetPos.current.set(activeZone.position[0], activeZone.position[1] - 1.5, 7.5)
      lookAtPos.current.set(activeZone.position[0], activeZone.position[1], activeZone.position[2])
    } else {
      targetPos.current.set(0, -3.5, 14)
      lookAtPos.current.set(0, 0, 0)
    }
  }, [activeZone])

  useFrame(() => {
    camera.position.lerp(targetPos.current, 0.05)
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null
    if (orbit?.target) {
      orbit.target.lerp(lookAtPos.current, 0.05)
      orbit.update()
    }
  })

  return null
}

function CenterApplicationPlatform({
  name,
  isSelected,
  onClick,
}: {
  name: string
  isSelected: boolean
  onClick: () => void
}) {
  const ringRef = useRef<THREE.Mesh>(null)

  useFrame((_, delta) => {
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 0.3
    }
  })

  return (
    <group position={[0, 0, 0]} onClick={(e) => { e.stopPropagation(); onClick() }}>
      {/* Platform Cylinder Base */}
      <mesh position={[0, 0, -0.15]}>
        <cylinderGeometry args={[1.5, 1.6, 0.3, 32]} />
        <meshStandardMaterial
          color="#0f1f17"
          emissive="#12281c"
          roughness={0.4}
          metalness={0.8}
        />
      </mesh>

      {/* Glowing Neon Edge Ring */}
      <mesh ref={ringRef} position={[0, 0, 0.02]}>
        <ringGeometry args={[1.45, 1.58, 32]} />
        <meshBasicMaterial color="#a3e635" side={THREE.DoubleSide} />
      </mesh>

      {/* Hexagonal Platform Center */}
      <mesh position={[0, 0, 0.04]}>
        <cylinderGeometry args={[1.2, 1.2, 0.08, 6]} />
        <meshStandardMaterial
          color="#163824"
          emissive="#22c55e"
          emissiveIntensity={0.35}
          roughness={0.3}
          metalness={0.9}
        />
      </mesh>

      {/* 3D Floating HTML Label */}
      <Html position={[0, 0, 0.4]} center distanceFactor={14} style={{ pointerEvents: 'none' }}>
        <div className="su-3d-center-label">
          <div className="su-3d-kicker">APPLICATION</div>
          <strong>{name}</strong>
        </div>
      </Html>
    </group>
  )
}

function ZonePlatform3D({
  zone,
  isSelected,
  isDrilledDown,
  selectedModuleId,
  onSelect,
  onSelectModule,
}: {
  zone: ArchitectureZone
  isSelected: boolean
  isDrilledDown: boolean
  selectedModuleId: string | null
  onSelect: () => void
  onSelectModule: (id: string) => void
}) {
  const ringRef = useRef<THREE.Mesh>(null)

  useFrame((_, delta) => {
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * (isSelected ? 0.4 : 0.15)
    }
  })

  return (
    <group position={zone.position} onClick={(e) => { e.stopPropagation(); onSelect() }}>
      {/* Outer Disc Platform */}
      <mesh position={[0, 0, -0.1]}>
        <cylinderGeometry args={[1.15, 1.25, 0.22, 32]} />
        <meshStandardMaterial
          color="#0d1814"
          emissive={isSelected ? zone.glowColor : '#091510'}
          emissiveIntensity={isSelected ? 0.5 : 0.15}
          roughness={0.5}
          metalness={0.7}
        />
      </mesh>

      {/* Concentric Glowing Halo Ring */}
      <mesh ref={ringRef} position={[0, 0, 0.02]}>
        <ringGeometry args={[1.12, 1.22, 32]} />
        <meshBasicMaterial color={zone.glowColor} side={THREE.DoubleSide} />
      </mesh>

      {/* Inner Pedestal Surface */}
      <mesh position={[0, 0, 0.04]}>
        <cylinderGeometry args={[0.95, 0.95, 0.06, 28]} />
        <meshStandardMaterial
          color="#14261d"
          emissive={zone.color}
          emissiveIntensity={0.25}
          roughness={0.3}
        />
      </mesh>

      {/* 3D Label Badge */}
      <Html position={[0, 0, 0.4]} center distanceFactor={13} style={{ pointerEvents: 'none' }}>
        <div className={`su-3d-zone-badge ${isSelected ? 'active' : ''}`} style={{ borderColor: zone.glowColor }}>
          <strong>{zone.name}</strong>
          <span>{zone.moduleCount} {zone.id === 'Database' ? 'models' : zone.id === 'Integrations' ? 'services' : 'modules'}</span>
        </div>
      </Html>

      {/* If drilled down into this zone, render orbiting child modules */}
      {isDrilledDown && zone.modules.slice(0, 10).map((mod, index) => {
        const count = Math.min(zone.modules.length, 10)
        const angle = (index / count) * Math.PI * 2
        const radius = 2.4
        const mx = Math.cos(angle) * radius
        const my = Math.sin(angle) * radius
        const isModActive = selectedModuleId === mod.id

        return (
          <group
            key={mod.id}
            position={[mx, my, 0.1]}
            onClick={(e) => {
              e.stopPropagation()
              onSelectModule(mod.id)
            }}
          >
            <mesh>
              <sphereGeometry args={[isModActive ? 0.28 : 0.2, 16, 16]} />
              <meshStandardMaterial
                color={isModActive ? '#e5f58c' : zone.glowColor}
                emissive={isModActive ? '#a3e635' : zone.color}
                emissiveIntensity={isModActive ? 0.8 : 0.3}
              />
            </mesh>

            {/* Connecting line to zone center */}
            <line>
              <bufferGeometry
                attach="geometry"
                onUpdate={(self) => {
                  self.setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(-mx, -my, -0.1)])
                }}
              />
              <lineBasicMaterial attach="material" color={zone.glowColor} transparent opacity={0.35} />
            </line>

            <Html position={[0, 0.38, 0]} center distanceFactor={12} style={{ pointerEvents: 'none' }}>
              <div className={`su-3d-submodule-tag ${isModActive ? 'active' : ''}`}>
                {mod.name.split('/').pop()}
              </div>
            </Html>
          </group>
        )
      })}
    </group>
  )
}

function EnergyBeam3D({
  start,
  end,
  color,
  active,
}: {
  start: [number, number, number]
  end: [number, number, number]
  color: string
  active: boolean
}) {
  const points = useMemo(() => [
    new THREE.Vector3(...start),
    new THREE.Vector3(...end),
  ], [start, end])

  return (
    <line>
      <bufferGeometry
        attach="geometry"
        onUpdate={(self) => self.setFromPoints(points)}
      />
      <lineBasicMaterial
        attach="material"
        color={color}
        transparent
        opacity={active ? 0.65 : 0.15}
        linewidth={active ? 2 : 1}
      />
    </line>
  )
}

/* =========================================================================
   2D System Universe Interactive Map Alternative
   ========================================================================= */

function SystemUniverse2D({
  repository,
  zones,
  activeZone,
  selectedZoneId,
  selectedModuleId,
  onSelectZone,
  onSelectModule,
  onSelectNode,
}: {
  repository: RepositoryMetadata
  zones: ArchitectureZone[]
  activeZone: ArchitectureZone | null
  selectedZoneId: ZoneType | null
  selectedModuleId: string | null
  onSelectZone: (id: ZoneType) => void
  onSelectModule: (id: string) => void
  onSelectNode: (id: string) => void
}) {
  // Center is (50, 50) in SVG percentage space
  const svgPositions: Record<ZoneType, { x: number; y: number }> = {
    Backend: { x: 50, y: 16 },
    Database: { x: 82, y: 40 },
    'Shared / Core': { x: 74, y: 80 },
    Integrations: { x: 26, y: 80 },
    Frontend: { x: 18, y: 40 },
    Infrastructure: { x: 50, y: 88 },
  }

  return (
    <div className="su-2d-canvas-wrapper">
      <svg viewBox="0 0 100 100" className="su-2d-svg" preserveAspectRatio="xMidYMid meet">
        {/* Glow Filters */}
        <defs>
          <filter id="neon-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Inter-zone connection paths */}
        {zones.map((z) => {
          const pos = svgPositions[z.id]
          if (!pos) return null
          return (
            <line
              key={`line-center-${z.id}`}
              x1="50"
              y1="50"
              x2={pos.x}
              y2={pos.y}
              stroke={z.glowColor}
              strokeWidth="0.8"
              strokeOpacity="0.4"
              strokeDasharray="2,2"
            />
          )
        })}

        {/* Circular Perimeter Orbit */}
        <circle cx="50" cy="50" r="34" fill="none" stroke="#162c20" strokeWidth="0.5" strokeDasharray="3,3" />

        {/* Center Application Platform Node */}
        <g className="su-2d-node center-app" transform="translate(50 50)" onClick={() => onSelectZone(zones[0].id)}>
          <circle r="7.5" fill="#0d1f15" stroke="#a3e635" strokeWidth="1.2" filter="url(#neon-glow)" />
          <polygon points="0,-4.5 4,2 -4,2" fill="#22c55e" opacity="0.8" />
          <text y="9.5" textAnchor="middle" className="su-svg-label app-title">{repository.name}</text>
          <text y="12" textAnchor="middle" className="su-svg-sublabel">Application</text>
        </g>

        {/* Zones Nodes */}
        {zones.map((zone) => {
          const pos = svgPositions[zone.id]
          if (!pos) return null
          const isSelected = selectedZoneId === zone.id

          return (
            <g
              key={zone.id}
              className={`su-2d-node zone-node ${isSelected ? 'selected' : ''}`}
              transform={`translate(${pos.x} ${pos.y})`}
              onClick={() => onSelectZone(zone.id)}
            >
              <circle
                r="6.8"
                fill="#0b1712"
                stroke={zone.glowColor}
                strokeWidth={isSelected ? '1.8' : '1'}
                filter="url(#neon-glow)"
              />
              <circle r="5.2" fill="#14261d" opacity="0.6" />
              <text y="-0.5" textAnchor="middle" className="su-svg-label" fill="#e6ebe3">
                {zone.name}
              </text>
              <text y="3.5" textAnchor="middle" className="su-svg-count" fill={zone.glowColor}>
                {zone.moduleCount} {zone.id === 'Database' ? 'models' : zone.id === 'Integrations' ? 'services' : 'modules'}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
