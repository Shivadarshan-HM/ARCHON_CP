import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight, Braces, ChevronRight, Code2, ExternalLink,
  FileCode2, Filter, Hash, Network, Search, Terminal, X,
} from 'lucide-react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { getErrorMessage, getSourceExcerpt } from '../services/api'
import type {
  DependencyEdge, RepositoryFile, SourceExcerpt,
  SourceFileAnalysis, SourceSymbol,
} from '../types/api'

interface SourceIntelligenceProps {
  repositoryId: string
  snapshotId: string
  files: RepositoryFile[]
  source: SourceFileAnalysis[]
  dependencies: DependencyEdge[]
  initialSelectedFile: string | null
  initialSelectedLine: number | null
  onOpenFile?: (path: string, line?: number) => void
}

export default function SourceIntelligence({
  repositoryId,
  snapshotId,
  files,
  source,
  dependencies,
  initialSelectedFile,
  initialSelectedLine,
  onOpenFile,
}: SourceIntelligenceProps) {
  const [searchQuery, setSearchQuery] = useState('')

  const sourceFiles = useMemo(() => {
    return files.filter((f) => f.category === 'source' || f.category === 'configuration')
  }, [files])

  // Select a meaningful source file by default (e.g. main.py or app.py instead of an empty __init__.py)
  const defaultFile = useMemo(() => {
    if (initialSelectedFile) return initialSelectedFile
    const sourceOnly = files.filter((f) => f.category === 'source')
    const preferred =
      sourceOnly.find((f) => f.path.includes('main.') || f.path.includes('app.')) ||
      sourceOnly.find((f) => f.path.endsWith('.py') && !f.path.includes('__init__')) ||
      sourceOnly.find((f) => f.path.endsWith('.ts') || f.path.endsWith('.tsx') || f.path.endsWith('.js')) ||
      sourceOnly[0]
    return preferred?.path || files[0]?.path || ''
  }, [files, initialSelectedFile])

  const [selectedFilePath, setSelectedFilePath] = useState<string>(defaultFile)
  const [selectedLine, setSelectedLine] = useState<number | null>(initialSelectedLine)
  const [activeTab, setActiveTab] = useState<'overview' | 'symbols' | 'dependencies' | 'usage'>('overview')
  const [excerpt, setExcerpt] = useState<SourceExcerpt | null>(null)
  const [loadingExcerpt, setLoadingExcerpt] = useState(false)
  const [excerptError, setExcerptError] = useState('')

  // Sync props changes
  useEffect(() => {
    if (initialSelectedFile) {
      setSelectedFilePath(initialSelectedFile)
    }
  }, [initialSelectedFile])

  useEffect(() => {
    if (initialSelectedLine !== null && initialSelectedLine !== undefined) {
      setSelectedLine(initialSelectedLine)
    }
  }, [initialSelectedLine])

  const filteredFiles = useMemo(() => {
    if (!searchQuery.trim()) return sourceFiles
    const q = searchQuery.toLowerCase()
    return sourceFiles.filter((f) => f.path.toLowerCase().includes(q))
  }, [sourceFiles, searchQuery])

  const activeFile = useMemo(() => {
    return sourceFiles.find((f) => f.path === selectedFilePath) || sourceFiles[0] || null
  }, [sourceFiles, selectedFilePath])

  const activeAnalysis = useMemo(() => {
    if (!activeFile) return null
    return source.find((s) => s.path === activeFile.path) || null
  }, [source, activeFile])

  // Fetch real source excerpt from snapshot
  useEffect(() => {
    if (!activeFile) {
      setExcerpt(null)
      return
    }
    let current = true
    setLoadingExcerpt(true)
    setExcerptError('')

    const start = selectedLine ? Math.max(1, selectedLine - 10) : 1
    const end = selectedLine ? selectedLine + 35 : 85

    getSourceExcerpt(repositoryId, activeFile.path, start, end, snapshotId)
      .then((res) => {
        if (current) setExcerpt(res)
      })
      .catch((err) => {
        if (current) {
          setExcerptError(getErrorMessage(err, 'Source code could not be loaded from this snapshot.'))
        }
      })
      .finally(() => {
        if (current) setLoadingExcerpt(false)
      })

    return () => {
      current = false
    }
  }, [repositoryId, snapshotId, activeFile?.path, selectedLine])

  // Language mapping for Prism Syntax Highlighter
  const activeLanguage = activeAnalysis?.language || activeFile?.language || 'text'
  const prismLanguage = useMemo(() => {
    const lang = activeLanguage.toLowerCase()
    if (lang.includes('python')) return 'python'
    if (lang.includes('typescript') || lang.includes('tsx')) return 'typescript'
    if (lang.includes('javascript') || lang.includes('jsx')) return 'javascript'
    if (lang.includes('sql')) return 'sql'
    if (lang.includes('json')) return 'json'
    if (lang.includes('yaml') || lang.includes('yml')) return 'yaml'
    if (lang.includes('html')) return 'html'
    if (lang.includes('css')) return 'css'
    if (lang.includes('bash') || lang.includes('shell')) return 'bash'
    return 'text'
  }, [activeLanguage])

  // Outgoing and inbound dependencies for active file
  const activeFileDeps = useMemo(() => {
    if (!activeFile) return { outgoing: [], incoming: [] }
    const p = activeFile.path
    const outgoing = dependencies.filter((d) => d.source === p || p.includes(d.source))
    const incoming = dependencies.filter((d) => d.target === p || p.includes(d.target))
    return { outgoing, incoming }
  }, [activeFile, dependencies])

  // Jump to specific source line
  const jumpToLine = (line: number) => {
    setSelectedLine(line)
  }

  return (
    <div className="source-intel-container">
      {/* Top Header */}
      <div className="source-intel-header">
        <span className="su-kicker">SOURCE INTELLIGENCE</span>
        <h2>Source Intelligence</h2>
        <p>Deep, context-aware analysis of any file, with symbols, dependencies, and explanations.</p>
      </div>

      <div className="source-intel-body">
        {/* Left Source Files Sidebar */}
        <aside className="source-sidebar">
          <div className="source-sidebar-header">
            <span className="source-count-badge">Files ({filteredFiles.length})</span>
          </div>

          <div className="source-search-box">
            <Search size={13} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search source files..."
            />
          </div>

          <div className="source-files-list">
            {filteredFiles.map((file) => (
              <button
                key={file.path}
                type="button"
                className={`source-file-btn ${activeFile?.path === file.path ? 'active' : ''}`}
                onClick={() => {
                  setSelectedFilePath(file.path)
                  setSelectedLine(null)
                }}
              >
                <FileCode2 size={13} className="file-btn-icon" />
                <div className="file-btn-info">
                  <strong>{file.path.split('/').pop()}</strong>
                  <small>{file.path}</small>
                </div>
                <span className="file-btn-lang">{file.language || file.category}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Source Analysis Pane */}
        <main className="source-main-pane">
          {activeFile ? (
            <div className="source-card">
              {/* Card Header & File Badges */}
              <div className="source-card-topbar">
                <div className="source-title-group">
                  <div className="source-breadcrumbs">
                    {activeFile.path.split('/').map((seg, idx, arr) => (
                      <span key={`${seg}-${idx}`}>
                        {idx > 0 && <span className="crumb-slash">/</span>}
                        <span className={idx === arr.length - 1 ? 'crumb-active' : ''}>{seg}</span>
                      </span>
                    ))}
                  </div>
                  <div className="source-name-row">
                    <h3 className="source-file-title">{activeFile.path.split('/').pop()}</h3>
                    <span className="source-badge-lang">{activeLanguage}</span>
                    <span className="source-badge-lines">
                      {excerpt ? `${excerpt.total_lines} lines` : `${activeFile.size_bytes} bytes`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tab Pills */}
              <div className="source-tab-row" role="tablist">
                <button
                  type="button"
                  className={`source-tab-pill ${activeTab === 'overview' ? 'active' : ''}`}
                  onClick={() => setActiveTab('overview')}
                >
                  Overview
                </button>
                <button
                  type="button"
                  className={`source-tab-pill ${activeTab === 'symbols' ? 'active' : ''}`}
                  onClick={() => setActiveTab('symbols')}
                >
                  Symbols ({activeAnalysis?.symbols.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`source-tab-pill ${activeTab === 'dependencies' ? 'active' : ''}`}
                  onClick={() => setActiveTab('dependencies')}
                >
                  Dependencies ({activeAnalysis?.imports.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`source-tab-pill ${activeTab === 'usage' ? 'active' : ''}`}
                  onClick={() => setActiveTab('usage')}
                >
                  Usage ({activeFileDeps.incoming.length})
                </button>
              </div>

              {/* Tab: Overview (Summary + Key Symbols + Source Excerpt) */}
              {activeTab === 'overview' && (
                <div className="source-tab-body">
                  {/* File Summary */}
                  <div className="source-section-box">
                    <h4 className="source-box-title">File Summary</h4>
                    <p className="source-summary-text">
                      {activeAnalysis?.summary ||
                        `Source code module in ${activeLanguage} implementing core functions and definitions for ${activeFile.path}.`}
                    </p>
                  </div>

                  {/* Key Symbols Table */}
                  {activeAnalysis && activeAnalysis.symbols.length > 0 && (
                    <div className="source-section-box">
                      <h4 className="source-box-title">Key Symbols ({activeAnalysis.symbols.length})</h4>
                      <div className="source-symbols-table">
                        {activeAnalysis.symbols.slice(0, 8).map((sym) => (
                          <div
                            key={`${sym.name}-${sym.line}`}
                            className="source-symbol-row"
                            onClick={() => jumpToLine(sym.line)}
                          >
                            <div className="sym-name-col">
                              <span className="sym-dot" />
                              <strong>{sym.name}</strong>
                            </div>
                            <span className="sym-kind-badge">{sym.kind}</span>
                            <span className="sym-line-jump">
                              line {sym.line} <ArrowRight size={11} />
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Source Code Excerpt Viewer */}
                  <div className="source-code-viewer-section">
                    <div className="viewer-header">
                      <div className="viewer-title">
                        <Terminal size={13} />
                        <span>Analyzed Source Excerpt</span>
                        {excerpt && (
                          <small>
                            (lines {excerpt.line_start}–{excerpt.line_end} of {excerpt.total_lines})
                          </small>
                        )}
                      </div>
                      {selectedLine && (
                        <span className="viewer-focus-chip">
                          Focus: line {selectedLine}
                        </span>
                      )}
                    </div>

                    <div className="viewer-content">
                      {loadingExcerpt ? (
                        <div className="su-empty-hint">Loading analyzed source code…</div>
                      ) : excerptError ? (
                        <div className="source-error-banner">{excerptError}</div>
                      ) : excerpt ? (
                        <SyntaxHighlighter
                          language={prismLanguage}
                          style={oneDark}
                          showLineNumbers
                          startingLineNumber={excerpt.line_start}
                          wrapLongLines
                          customStyle={{
                            background: '#090d0b',
                            padding: '16px 20px',
                            fontSize: '13px',
                            lineHeight: '1.65',
                            margin: 0,
                            borderRadius: '0 0 8px 8px',
                          }}
                        >
                          {excerpt.content}
                        </SyntaxHighlighter>
                      ) : (
                        <div className="su-empty-hint">No source excerpt available for this file.</div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab: Symbols */}
              {activeTab === 'symbols' && (
                <div className="source-tab-body">
                  <div className="source-symbols-full-grid">
                    {activeAnalysis?.symbols.map((sym) => (
                      <div
                        key={`${sym.name}-${sym.line}`}
                        className="source-sym-card"
                        onClick={() => jumpToLine(sym.line)}
                      >
                        <div className="sym-card-header">
                          <span className="sym-kind-badge">{sym.kind}</span>
                          <span className="sym-line-pill">line {sym.line}</span>
                        </div>
                        <h5 className="sym-card-name">{sym.name}</h5>
                        {sym.signature && <code className="sym-card-sig">{sym.signature}</code>}
                        {sym.docstring && <p className="sym-card-doc">{sym.docstring}</p>}
                      </div>
                    ))}
                    {(!activeAnalysis || activeAnalysis.symbols.length === 0) && (
                      <div className="su-empty-hint">No symbols extracted from this file.</div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab: Dependencies / Imports */}
              {activeTab === 'dependencies' && (
                <div className="source-tab-body">
                  <div className="source-imports-list">
                    {activeAnalysis?.imports.map((imp, idx) => (
                      <div key={idx} className="source-import-row">
                        <Code2 size={13} className="import-icon" />
                        <div className="import-info">
                          <strong>{imp.name}</strong>
                          {imp.imported_name && <small>imported: {imp.imported_name}</small>}
                        </div>
                        <span className={`import-kind-badge ${imp.kind}`}>{imp.kind}</span>
                        {imp.line && <span className="import-line">line {imp.line}</span>}
                      </div>
                    ))}
                    {(!activeAnalysis || activeAnalysis.imports.length === 0) && (
                      <div className="su-empty-hint">No imports detected in this source file.</div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab: Usage / Dependents */}
              {activeTab === 'usage' && (
                <div className="source-tab-body">
                  <div className="source-usage-list">
                    {activeFileDeps.incoming.map((dep, idx) => (
                      <div key={idx} className="source-usage-row">
                        <Network size={14} className="usage-icon" />
                        <div className="usage-info">
                          <strong>{dep.source}</strong>
                          <small>{dep.relation} from {dep.source}</small>
                        </div>
                        <span className="usage-badge">{dep.kind}</span>
                      </div>
                    ))}
                    {activeFileDeps.incoming.length === 0 && (
                      <div className="su-empty-hint">No files directly referencing this file were found.</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="su-empty-hint">Select a source file from the left sidebar to inspect.</div>
          )}
        </main>
      </div>
    </div>
  )
}
