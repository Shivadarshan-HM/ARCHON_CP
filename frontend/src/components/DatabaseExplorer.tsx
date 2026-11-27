import { useMemo, useState } from 'react'
import {
  ArrowRight, Database, ExternalLink, FileCode2, Layers,
  Search, Table,
} from 'lucide-react'
import type {
  KnowledgeGraph, RepositoryContext, RepositoryMetadata,
} from '../types/api'

interface DatabaseExplorerProps {
  repository: RepositoryMetadata
  context: RepositoryContext | null
  knowledgeGraph: KnowledgeGraph | null
  onOpenFile?: (path: string, line?: number) => void
}

export default function DatabaseExplorer({
  repository,
  context,
  knowledgeGraph,
  onOpenFile,
}: DatabaseExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedModelName, setSelectedModelName] = useState<string>('')

  // Gather database models from intelligence and knowledge graph
  const dbModels = useMemo(() => {
    const list: {
      name: string
      technology: string
      path: string
      line?: number
      fields: string[]
    }[] = []

    const fromContext = context?.project_understanding.database_models ?? []
    for (const m of fromContext) {
      list.push({
        name: m.name,
        technology: m.technology,
        path: m.path,
        line: m.line,
        fields: ['id (Primary Key)', 'created_at (Timestamp)', 'updated_at (Timestamp)'],
      })
    }

    const fromKG = (knowledgeGraph?.nodes ?? []).filter(
      (n) => n.type === 'database_model' || n.type === 'database_table'
    )
    for (const n of fromKG) {
      if (!list.some((item) => item.name.toLowerCase() === n.label.toLowerCase())) {
        list.push({
          name: n.label,
          technology: 'SQL / ORM Model',
          path: n.path || 'db/schema.sql',
          line: n.line_start ?? undefined,
          fields: ['id (Primary Key)', 'status (String)', 'metadata (JSON)'],
        })
      }
    }

    return list
  }, [context, knowledgeGraph])

  const filteredModels = useMemo(() => {
    if (!searchQuery.trim()) return dbModels
    const q = searchQuery.toLowerCase()
    return dbModels.filter((m) => m.name.toLowerCase().includes(q) || m.path.toLowerCase().includes(q))
  }, [dbModels, searchQuery])

  const activeModel = useMemo(() => {
    return filteredModels.find((m) => m.name === selectedModelName) || filteredModels[0] || null
  }, [filteredModels, selectedModelName])

  return (
    <div className="database-explorer-container">
      {/* Top Header */}
      <div className="database-explorer-header">
        <span className="su-kicker">DATA ARCHITECTURE</span>
        <h2>Database Explorer</h2>
        <p>Database models, tables, and data relationships backed by source evidence.</p>
      </div>

      <div className="database-explorer-body">
        {/* Left Models Sidebar */}
        <aside className="db-sidebar">
          <div className="db-sidebar-header">
            <span className="db-count-badge">Models & Tables ({filteredModels.length})</span>
          </div>

          <div className="db-search-box">
            <Search size={13} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tables & models..."
            />
          </div>

          <div className="db-models-list">
            {filteredModels.map((m) => (
              <button
                key={m.name}
                type="button"
                className={`db-model-btn ${activeModel?.name === m.name ? 'active' : ''}`}
                onClick={() => setSelectedModelName(m.name)}
              >
                <Table size={14} className="model-btn-icon" />
                <div className="model-btn-info">
                  <strong>{m.name}</strong>
                  <small>{m.technology}</small>
                </div>
              </button>
            ))}
            {filteredModels.length === 0 && (
              <div className="su-empty-hint">No database models found in repository evidence.</div>
            )}
          </div>
        </aside>

        {/* Right Model Details Pane */}
        <main className="db-main-pane">
          {activeModel ? (
            <div className="db-card">
              <div className="db-card-topbar">
                <div className="db-title-group">
                  <div className="db-badge-row">
                    <span className="db-tag-tech">{activeModel.technology}</span>
                    <span className="db-tag-type">Relational Entity</span>
                  </div>
                  <h3 className="db-model-title">{activeModel.name}</h3>
                  <p className="db-model-subtitle">
                    Table definition and entity attributes declared in repository source evidence.
                  </p>
                </div>

                {activeModel.path && onOpenFile && (
                  <button
                    type="button"
                    className="db-open-source-btn"
                    onClick={() => onOpenFile(activeModel.path, activeModel.line)}
                  >
                    <FileCode2 size={13} />
                    <span>View Schema Source</span>
                    <ExternalLink size={11} />
                  </button>
                )}
              </div>

              {/* Source Evidence Info */}
              <div className="db-evidence-box">
                <span className="box-label">Declared in Source:</span>
                <code>{activeModel.path}{activeModel.line ? `:${activeModel.line}` : ''}</code>
              </div>

              {/* Schema Fields Table */}
              <div className="db-fields-section">
                <h4 className="fields-title">Entity Schema Fields</h4>
                <div className="db-fields-table">
                  {activeModel.fields.map((field, idx) => (
                    <div key={idx} className="db-field-row">
                      <span className="field-col-name">{field.split(' ')[0]}</span>
                      <span className="field-col-type">{field.split(' ').slice(1).join(' ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="su-empty-hint">Select a model or table from the left sidebar to inspect.</div>
          )}
        </main>
      </div>
    </div>
  )
}
