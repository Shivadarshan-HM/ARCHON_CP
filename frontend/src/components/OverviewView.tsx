import { useMemo } from 'react'
import {
  Boxes, CheckCircle2, ChevronRight, Code2, Database,
  FileCode2, FileText, FolderGit2, Layers, Network,
  Route, ShieldCheck, Terminal,
} from 'lucide-react'
import type {
  ArchitectureGraph, DependencyEdge, RepositoryContext,
  RepositoryMetadata, SourceFileAnalysis,
} from '../types/api'

interface OverviewViewProps {
  repository: RepositoryMetadata
  context: RepositoryContext | null
  graph: ArchitectureGraph | null
  source: SourceFileAnalysis[]
  dependencies: DependencyEdge[]
  onOpenFile?: (path: string, line?: number) => void
  onNavigateTab?: (tab: string) => void
}

export default function OverviewView({
  repository,
  context,
  graph,
  source,
  dependencies,
  onOpenFile,
  onNavigateTab,
}: OverviewViewProps) {
  const languageBars = useMemo(() => {
    const langs = repository.languages
    const totalBytes = Math.max(1, Object.values(langs).reduce((a, b) => a + b, 0))
    return Object.entries(langs).map(([lang, bytes]) => ({
      name: lang,
      bytes,
      percent: Math.max(2, Math.round((bytes / totalBytes) * 100)),
    }))
  }, [repository.languages])

  return (
    <div className="overview-view-container">
      {/* Metric Cards Grid */}
      <div className="overview-stats-grid">
        <div className="overview-stat-card" onClick={() => onNavigateTab?.('architecture')}>
          <div className="stat-card-top">
            <span className="stat-label">System Universe</span>
            <Network size={16} className="stat-icon" />
          </div>
          <strong className="stat-value">{graph?.nodes.length ?? 0}</strong>
          <span className="stat-desc">Architecture nodes mapped</span>
        </div>

        <div className="overview-stat-card" onClick={() => onNavigateTab?.('modules')}>
          <div className="stat-card-top">
            <span className="stat-label">Modular Explorer</span>
            <Boxes size={16} className="stat-icon" />
          </div>
          <strong className="stat-value">{source.length}</strong>
          <span className="stat-desc">Analyzed source files</span>
        </div>

        <div className="overview-stat-card" onClick={() => onNavigateTab?.('flows')}>
          <div className="stat-card-top">
            <span className="stat-label">Execution Flows</span>
            <Route size={16} className="stat-icon" />
          </div>
          <strong className="stat-value">{context?.execution_flows.length ?? 0}</strong>
          <span className="stat-desc">Reconstructed workflows</span>
        </div>

        <div className="overview-stat-card" onClick={() => onNavigateTab?.('api')}>
          <div className="stat-card-top">
            <span className="stat-label">API Endpoints</span>
            <Terminal size={16} className="stat-icon" />
          </div>
          <strong className="stat-value">{context?.project_understanding.api_endpoints.length ?? 0}</strong>
          <span className="stat-desc">Detected route endpoints</span>
        </div>
      </div>

      {/* Grid of Information Panels */}
      <div className="overview-content-grid">
        {/* Language Distribution */}
        <div className="overview-panel-box">
          <div className="panel-box-header">
            <h4>Detected Languages</h4>
            <span>{Object.keys(repository.languages).length} languages</span>
          </div>
          <div className="lang-bars-list">
            {languageBars.map((item) => (
              <div key={item.name} className="lang-bar-row">
                <div className="lang-meta-row">
                  <span className="lang-name">{item.name}</span>
                  <span className="lang-percent">{item.percent}%</span>
                </div>
                <div className="lang-bar-track">
                  <div className="lang-bar-fill" style={{ width: `${item.percent}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Repository Understanding */}
        <div className="overview-panel-box">
          <div className="panel-box-header">
            <h4>Static Analysis Evidence</h4>
            <ShieldCheck size={16} className="text-emerald-400" />
          </div>
          <ul className="evidence-checklist">
            <li>
              <CheckCircle2 size={15} className="text-emerald-400" />
              <span>{source.length} source files fully parsed with AST & symbols</span>
            </li>
            <li>
              <CheckCircle2 size={15} className="text-emerald-400" />
              <span>{dependencies.length} cross-file dependency relationships detected</span>
            </li>
            <li>
              <CheckCircle2 size={15} className="text-emerald-400" />
              <span>{context?.project_understanding.subsystems.length ?? 0} subsystems mapped to architectural zones</span>
            </li>
            <li>
              <CheckCircle2 size={15} className="text-emerald-400" />
              <span>{context?.project_understanding.database_models.length ?? 0} database models & SQL schema tables verified</span>
            </li>
          </ul>
        </div>

        {/* Important Files */}
        <div className="overview-panel-box">
          <div className="panel-box-header">
            <h4>Important Files</h4>
            <span>{repository.important_files.length} files</span>
          </div>
          <div className="files-pills-list">
            {repository.important_files.map((file) => (
              <button
                key={file}
                type="button"
                className="file-pill-btn"
                onClick={() => onOpenFile?.(file)}
              >
                <FileCode2 size={13} />
                <span>{file}</span>
              </button>
            ))}
            {repository.important_files.length === 0 && (
              <div className="su-empty-hint">No files designated as primary entry points.</div>
            )}
          </div>
        </div>

        {/* Configuration Files */}
        <div className="overview-panel-box">
          <div className="panel-box-header">
            <h4>Configuration & Manifests</h4>
            <span>{repository.configuration_files.length} configs</span>
          </div>
          <div className="files-pills-list">
            {repository.configuration_files.map((file) => (
              <button
                key={file}
                type="button"
                className="file-pill-btn config"
                onClick={() => onOpenFile?.(file)}
              >
                <FileText size={13} />
                <span>{file}</span>
              </button>
            ))}
            {repository.configuration_files.length === 0 && (
              <div className="su-empty-hint">No configuration manifests identified.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
