import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, Copy, Cpu, Database,
  Download, Edit3, ExternalLink, FileCode2, FileText, Globe, Layers,
  Monitor, Network, RefreshCw, Search, Server, Sparkles, Terminal,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { documentationDownloadUrl } from '../services/api'
import type {
  DocumentationResponse, RepositoryContext, RepositoryMetadata,
} from '../types/api'

interface KnowledgeWikiProps {
  repository: RepositoryMetadata
  context: RepositoryContext | null
  documentation: DocumentationResponse | null
  busyPhase: 'idle' | 'analyzing' | 'generating'
  onGenerateDocs: () => void
  onOpenFile?: (path: string, line?: number) => void
}

export default function KnowledgeWiki({
  repository,
  context,
  documentation,
  busyPhase,
  onGenerateDocs,
  onOpenFile,
}: KnowledgeWikiProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPageId, setSelectedPageId] = useState<string>('architecture')
  const [readerMode, setReaderMode] = useState<'wiki' | 'document'>('wiki')
  const [selectedDocName, setSelectedDocName] = useState<string>('README.md')
  const [copied, setCopied] = useState(false)
  const contentRef = useRef<HTMLDivElement | null>(null)

  // Real wiki pages from generated documentation or derived from intelligence
  const wikiPages = useMemo(() => {
    if (documentation?.wiki?.pages && documentation.wiki.pages.length > 0) {
      return documentation.wiki.pages
    }
    // If AI documentation hasn't been generated yet, provide structured architectural wiki outline from repository intelligence!
    return [
      {
        id: 'overview',
        title: 'Overview',
        type: 'overview',
        summary: `${repository.name} is a software project comprising ${repository.source_file_count} source files across ${repository.detected_languages.join(', ') || 'multiple languages'}.`,
        breadcrumbs: [repository.name, 'Overview'],
        sections: {
          'System Summary': [
            `Total files analyzed: ${repository.total_file_count}`,
            `Source code files: ${repository.source_file_count}`,
            `Primary languages: ${repository.detected_languages.join(', ')}`,
          ],
          'Important Files': repository.important_files.slice(0, 8),
          'Configuration': repository.configuration_files.slice(0, 6),
        },
        source_references: repository.important_files,
        evidence_references: [],
        related_page_ids: ['architecture', 'modules'],
        backlink_page_ids: [],
      },
      {
        id: 'architecture',
        title: 'Architecture',
        type: 'architecture',
        summary: 'High-level architecture, core components, and how they work together.',
        breadcrumbs: [repository.name, 'Architecture'],
        sections: {
          'Architecture Overview': [
            'The application follows a modular, service-oriented architecture with clear boundaries between frontend, backend API services, and relational database persistence.',
            'Client requests are routed through API endpoints to services and processed using underlying models.',
          ],
          'Subsystems Detected': (context?.project_understanding.subsystems ?? []).map(
            (s) => `${s.name} (${s.kind}): rooted at ${s.root_path}`
          ),
          'Key Boundaries': [
            'Frontend UI layer decoupled from backend API',
            'Database schemas defined via SQL tables and ORM models',
          ],
        },
        source_references: repository.important_files,
        evidence_references: [],
        related_page_ids: ['modules', 'database'],
        backlink_page_ids: ['overview'],
      },
      {
        id: 'modules',
        title: 'Modules',
        type: 'modules',
        summary: 'Component breakdown of application modules and packages.',
        breadcrumbs: [repository.name, 'Modules'],
        sections: {
          'Detected Subsystems': (context?.project_understanding.subsystems ?? []).map(
            (s) => `${s.name} (${s.kind})`
          ),
        },
        source_references: [],
        evidence_references: [],
        related_page_ids: ['architecture'],
        backlink_page_ids: ['architecture'],
      },
      {
        id: 'api-reference',
        title: 'API Reference',
        type: 'api',
        summary: 'Detected HTTP endpoints and routing interface definitions.',
        breadcrumbs: [repository.name, 'API Reference'],
        sections: {
          'Endpoints': (context?.project_understanding.api_endpoints ?? []).map((e) => `Route: ${e}`),
        },
        source_references: [],
        evidence_references: [],
        related_page_ids: ['architecture'],
        backlink_page_ids: [],
      },
      {
        id: 'database',
        title: 'Database',
        type: 'database',
        summary: 'Relational database schema, tables, and ORM entity models.',
        breadcrumbs: [repository.name, 'Database'],
        sections: {
          'Database Models': (context?.project_understanding.database_models ?? []).map(
            (m) => `${m.name} (${m.technology}) - ${m.path}`
          ),
        },
        source_references: [],
        evidence_references: [],
        related_page_ids: ['architecture'],
        backlink_page_ids: [],
      },
      {
        id: 'deployment',
        title: 'Deployment',
        type: 'deployment',
        summary: 'Container resources, CI/CD pipelines, and configuration specifications.',
        breadcrumbs: [repository.name, 'Deployment'],
        sections: {
          'Deployment Resources': (context?.project_understanding.deployment_resources ?? []).map(
            (r) => `${r.name} (${r.kind})`
          ),
        },
        source_references: [],
        evidence_references: [],
        related_page_ids: ['configuration'],
        backlink_page_ids: [],
      },
      {
        id: 'configuration',
        title: 'Configuration',
        type: 'configuration',
        summary: 'Environment configuration and application dependency specifications.',
        breadcrumbs: [repository.name, 'Configuration'],
        sections: {
          'Configuration Files': repository.configuration_files,
        },
        source_references: repository.configuration_files,
        evidence_references: [],
        related_page_ids: ['deployment'],
        backlink_page_ids: [],
      },
    ]
  }, [documentation, repository, context])

  const filteredWikiPages = useMemo(() => {
    if (!searchQuery.trim()) return wikiPages
    const q = searchQuery.toLowerCase()
    return wikiPages.filter(
      (p) => p.title.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q)
    )
  }, [wikiPages, searchQuery])

  const activeWikiPage = useMemo(() => {
    return wikiPages.find((p) => p.id === selectedPageId) || wikiPages[0] || null
  }, [wikiPages, selectedPageId])

  const activeDocument = useMemo(() => {
    return documentation?.documents.find((d) => d.name === selectedDocName) || documentation?.documents[0] || null
  }, [documentation, selectedDocName])

  // Copy active text to clipboard
  const handleCopy = async () => {
    const textToCopy =
      readerMode === 'document' && activeDocument
        ? activeDocument.content
        : activeWikiPage
          ? `${activeWikiPage.title}\n\n${activeWikiPage.summary}\n\n` +
            Object.entries(activeWikiPage.sections)
              .map(([sec, items]) => `## ${sec}\n` + items.map((i) => `- ${i}`).join('\n'))
              .join('\n\n')
          : ''

    if (!textToCopy) return
    try {
      await navigator.clipboard.writeText(textToCopy)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  // Download markdown file
  const handleDownloadMarkdown = () => {
    const content =
      readerMode === 'document' && activeDocument
        ? activeDocument.content
        : `# ${activeWikiPage?.title || 'Wiki'}\n\n${activeWikiPage?.summary || ''}\n`
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = readerMode === 'document' && activeDocument ? activeDocument.name : `${selectedPageId}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Detect tech stack for Architecture diagram
  const techStack = useMemo(() => {
    const langs = repository.detected_languages
    const isPython = langs.includes('Python')
    const isTS = langs.includes('TypeScript') || langs.includes('JavaScript')
    return {
      frontend: isTS ? 'React / Vite' : 'Client UI',
      backend: isPython ? 'FastAPI Backend (Services + Routes)' : 'API Server Backend',
      db: 'Database (SQLite/Postgres)',
    }
  }, [repository.detected_languages])

  return (
    <div className="knowledge-wiki-container">
      {/* Top Header */}
      <div className="knowledge-wiki-header">
        <span className="su-kicker">KNOWLEDGE WIKI</span>
        <h2>Knowledge Wiki</h2>
        <p>Auto-generated, structured documentation of your entire codebase.</p>
      </div>

      <div className="knowledge-wiki-body">
        {/* Left Wiki Contents Sidebar */}
        <aside className="wiki-sidebar">
          <div className="wiki-sidebar-header">
            <span className="wiki-count-badge">Wiki Contents</span>
          </div>

          <div className="wiki-search-box">
            <Search size={13} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search wiki..."
            />
          </div>

          <div className="wiki-tree-list">
            <div className="wiki-tree-root">
              <BookOpen size={14} className="wiki-root-icon" />
              <strong>{repository.name} Wiki</strong>
            </div>

            <div className="wiki-page-items">
              {filteredWikiPages.map((page) => (
                <button
                  key={page.id}
                  type="button"
                  className={`wiki-page-btn ${readerMode === 'wiki' && activeWikiPage?.id === page.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedPageId(page.id)
                    setReaderMode('wiki')
                  }}
                >
                  <FileText size={13} />
                  <span>{page.title}</span>
                </button>
              ))}
            </div>

            {/* Generated Documents Section */}
            {documentation && documentation.documents.length > 0 && (
              <div className="wiki-artifacts-group">
                <span className="wiki-group-title">MARKDOWN ARTIFACTS</span>
                {documentation.documents.map((doc) => (
                  <button
                    key={doc.name}
                    type="button"
                    className={`wiki-page-btn ${readerMode === 'document' && selectedDocName === doc.name ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedDocName(doc.name)
                      setReaderMode('document')
                    }}
                  >
                    <Terminal size={13} />
                    <span>{doc.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Reader Main Pane */}
        <main className="wiki-main-pane" ref={contentRef}>
          {/* Reader Topbar */}
          <div className="wiki-reader-topbar">
            <div className="wiki-title-group">
              <h3 className="wiki-reader-title">
                {readerMode === 'document' ? activeDocument?.name : activeWikiPage?.title}
              </h3>
              <p className="wiki-reader-subtitle">
                {readerMode === 'document'
                  ? 'Markdown documentation generated from repository analysis.'
                  : activeWikiPage?.summary}
              </p>
            </div>

            <div className="wiki-reader-actions">
              <button
                type="button"
                className="wiki-btn-muted"
                onClick={() => void handleCopy()}
                title="Copy documentation"
              >
                {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                className="wiki-btn-muted"
                onClick={handleDownloadMarkdown}
                title="Download as Markdown"
              >
                <Download size={13} />
                <span>Markdown</span>
              </button>
              {documentation && (
                <a
                  className="wiki-btn-accent"
                  href={documentationDownloadUrl(documentation.id)}
                  title="Download all documents as ZIP"
                >
                  <Download size={13} />
                  <span>ZIP</span>
                </a>
              )}
            </div>
          </div>

          {/* If on Architecture Wiki Page: Show Approved Visual Block Diagram Card! */}
          {readerMode === 'wiki' && activeWikiPage?.id === 'architecture' && (
            <div className="wiki-arch-diagram-card">
              <div className="arch-diagram-header">
                <span className="diagram-kicker">SYSTEM ARCHITECTURE</span>
                <h4>High-Level Component Interaction</h4>
              </div>

              {/* 3 Connected Architecture Blocks */}
              <div className="arch-flow-diagram">
                {/* Client Block */}
                <div className="arch-block client-block">
                  <div className="block-icon-circle">
                    <Monitor size={18} />
                  </div>
                  <strong>Client (Frontend)</strong>
                  <small>{techStack.frontend}</small>
                </div>

                {/* Bidirectional Connector Beam */}
                <div className="arch-connector">
                  <div className="connector-line" />
                  <span className="connector-label">HTTP / REST</span>
                </div>

                {/* Backend Block */}
                <div className="arch-block backend-block">
                  <div className="block-icon-circle">
                    <Server size={18} />
                  </div>
                  <strong>FastAPI Backend</strong>
                  <small>Services + Routes</small>
                </div>

                {/* Bidirectional Connector Beam */}
                <div className="arch-connector">
                  <div className="connector-line" />
                  <span className="connector-label">SQL / ORM</span>
                </div>

                {/* Database Block */}
                <div className="arch-block db-block">
                  <div className="block-icon-circle">
                    <Database size={18} />
                  </div>
                  <strong>Database</strong>
                  <small>SQLite / Postgres</small>
                </div>
              </div>
            </div>
          )}

          {/* AI Generation Banner if not yet synthesized */}
          {!documentation && (
            <div className="wiki-ai-banner">
              <div className="banner-info">
                <Sparkles size={18} className="sparkle-icon" />
                <div>
                  <strong>Complete Technical Wiki Available</strong>
                  <p>Synthesize 6 complete Markdown documents and verified citations using Gemini AI.</p>
                </div>
              </div>
              <button
                type="button"
                className="banner-generate-btn"
                disabled={busyPhase !== 'idle'}
                onClick={onGenerateDocs}
              >
                {busyPhase === 'generating' ? (
                  <>
                    <RefreshCw className="spin" size={13} /> Generating Wiki…
                  </>
                ) : (
                  <>
                    <Sparkles size={13} /> Generate Wiki with AI
                  </>
                )}
              </button>
            </div>
          )}

          {/* Main Content Body */}
          <div className="wiki-reader-content">
            {readerMode === 'document' && activeDocument ? (
              <div className="wiki-markdown-body">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    h1: ({ children }) => <h1 className="md-h1">{children}</h1>,
                    h2: ({ children }) => <h2 className="md-h2">{children}</h2>,
                    h3: ({ children }) => <h3 className="md-h3">{children}</h3>,
                    code({ className, children, ...props }) {
                      const value = String(children).replace(/\n$/, '')
                      const citation = value.match(
                        /^(.+\.(?:py|js|ts|tsx|sql|json|md|sh)):(\d+)(?:-(\d+))?$/i
                      )
                      const language = /language-(\w+)/.exec(className || '')?.[1]
                      if (citation && onOpenFile) {
                        return (
                          <button
                            type="button"
                            className="inline-citation-badge"
                            onClick={() => onOpenFile(citation[1], Number(citation[2]))}
                          >
                            <FileCode2 size={12} />
                            <span>{value}</span>
                          </button>
                        )
                      }
                      return language ? (
                        <SyntaxHighlighter language={language} style={oneDark}>
                          {value}
                        </SyntaxHighlighter>
                      ) : (
                        <code className="inline-code" {...props}>
                          {children}
                        </code>
                      )
                    },
                  }}
                >
                  {activeDocument.content}
                </ReactMarkdown>
              </div>
            ) : activeWikiPage ? (
              <div className="wiki-sections-body">
                {Object.entries(activeWikiPage.sections).map(([title, items]) => (
                  <div key={title} className="wiki-section-card">
                    <h4 className="section-card-title">{title}</h4>
                    <ul className="section-card-list">
                      {items.map((item, idx) => (
                        <li key={idx} className="section-card-item">
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                {/* Source References Pill List */}
                {activeWikiPage.source_references && activeWikiPage.source_references.length > 0 && (
                  <div className="wiki-sources-box">
                    <h4 className="section-card-title">Source References</h4>
                    <div className="wiki-sources-pills">
                      {activeWikiPage.source_references.map((path) => (
                        <button
                          key={path}
                          type="button"
                          className="wiki-src-pill"
                          onClick={() => onOpenFile?.(path)}
                        >
                          <FileCode2 size={12} />
                          <span>{path}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  )
}
