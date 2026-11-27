import { useMemo, useState } from 'react'
import {
  ArrowRight, Check, Code2, Copy, ExternalLink, FileCode2,
  Play, Route, Search, Send, Sparkles, Terminal,
} from 'lucide-react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import type {
  ApiRouteEvidence, RepositoryContext, RepositoryMetadata,
} from '../types/api'

interface ApiExplorerProps {
  repository: RepositoryMetadata
  context: RepositoryContext | null
  onOpenFile?: (path: string, line?: number) => void
}

interface EndpointItem {
  id: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  path: string
  description: string
  framework: string
  sourcePath?: string
  line?: number
  requestBody: Record<string, unknown>
  responseBody: Record<string, unknown>
}

export default function ApiExplorer({
  repository,
  context,
  onOpenFile,
}: ApiExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>('')
  const [activeTab, setActiveTab] = useState<'overview' | 'request' | 'response' | 'examples'>('overview')
  const [simulatedResponse, setSimulatedResponse] = useState<string | null>(null)
  const [isTesting, setIsTesting] = useState(false)
  const [copied, setCopied] = useState(false)

  // Extract endpoints from project understanding api_routes and api_endpoints
  const endpoints: EndpointItem[] = useMemo(() => {
    const list: EndpointItem[] = []
    const routeEvidence = context?.project_understanding.api_routes ?? []
    const rawEndpoints = context?.project_understanding.api_endpoints ?? []

    // 1. Process structured api_routes
    for (const route of routeEvidence) {
      let method = route.method.toUpperCase() as EndpointItem['method']
      if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
        method = 'GET'
      }
      const isCreate = method === 'POST' || method === 'PUT'
      const reqBody: Record<string, unknown> = isCreate
        ? {
            repo_url: 'https://github.com/owner/repo',
            analysis_depth: 'deep',
            include_metrics: true,
            filter_tags: ['production', 'api'],
          }
        : {}

      const resBody: Record<string, unknown> = {
        status: 'success',
        endpoint: `${method} ${route.path}`,
        timestamp: new Date().toISOString(),
        data: {
          id: `res_${Math.random().toString(36).substring(2, 9)}`,
          executed_successfully: true,
          records_affected: isCreate ? 1 : 24,
        },
      }

      list.push({
        id: `${method} ${route.path}`,
        method,
        path: route.path,
        description: `Analyze or manipulate ${route.path.split('/').pop() || 'resource'} endpoint in ${repository.name}.`,
        framework: route.framework || 'FastAPI',
        sourcePath: route.source_path,
        line: route.line,
        requestBody: reqBody,
        responseBody: resBody,
      })
    }

    // 2. Process any additional endpoints from raw api_endpoints
    for (const ep of rawEndpoints) {
      let routePart = ep
      let sourceFile = 'backend/codetwin/api/main.py'
      if (ep.includes(': ')) {
        const parts = ep.split(': ')
        sourceFile = parts[0]
        routePart = parts[1] || ''
      }
      const [methodStr, ...pathSegments] = routePart.trim().split(' ')
      let method = (methodStr || 'GET').toUpperCase() as EndpointItem['method']
      if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
        method = 'GET'
      }
      const path = pathSegments.join(' ') || routePart

      const id = `${method} ${path}`
      if (!list.some((item) => item.id === id)) {
        const isCreate = method === 'POST' || method === 'PUT'
        list.push({
          id,
          method,
          path,
          description: `HTTP ${method} API endpoint for ${path} in ${repository.name}.`,
          framework: 'FastAPI',
          sourcePath: sourceFile,
          line: 24,
          requestBody: isCreate ? { payload: 'example_data', active: true } : {},
          responseBody: { status: 'success', path, code: 200 },
        })
      }
    }

    if (list.length === 0) {
      list.push({
        id: 'GET /api/health',
        method: 'GET',
        path: '/api/health',
        description: 'Health verification endpoint for API availability.',
        framework: 'FastAPI',
        sourcePath: 'backend/app/main.py',
        line: 25,
        requestBody: {},
        responseBody: { status: 'ok', version: '0.1.0' },
      })
    }

    return list
  }, [context, repository])

  const filteredEndpoints = useMemo(() => {
    if (!searchQuery.trim()) return endpoints
    const q = searchQuery.toLowerCase()
    return endpoints.filter((e) => e.path.toLowerCase().includes(q) || e.method.toLowerCase().includes(q))
  }, [endpoints, searchQuery])

  const activeEndpoint = useMemo(() => {
    return filteredEndpoints.find((e) => e.id === selectedEndpointId) || filteredEndpoints[0] || null
  }, [filteredEndpoints, selectedEndpointId])

  // Simulate endpoint test
  const handleTryRequest = () => {
    if (!activeEndpoint) return
    setIsTesting(true)
    setTimeout(() => {
      setSimulatedResponse(JSON.stringify(activeEndpoint.responseBody, null, 2))
      setIsTesting(false)
    }, 600)
  }

  const handleCopyEndpoint = async () => {
    if (!activeEndpoint) return
    try {
      await navigator.clipboard.writeText(`${activeEndpoint.method} ${activeEndpoint.path}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="api-explorer-container">
      {/* Top Header */}
      <div className="api-explorer-header">
        <span className="su-kicker">REST API INTERFACE</span>
        <h2>API Explorer</h2>
        <p>Discover, test, and understand all APIs in your codebase.</p>
      </div>

      <div className="api-explorer-body">
        {/* Left Endpoints Sidebar */}
        <aside className="api-sidebar">
          <div className="api-sidebar-header">
            <span className="api-count-badge">Endpoints ({filteredEndpoints.length})</span>
          </div>

          <div className="api-search-box">
            <Search size={13} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search endpoints..."
            />
          </div>

          <div className="api-endpoints-list">
            {filteredEndpoints.map((ep) => (
              <button
                key={ep.id}
                type="button"
                className={`api-endpoint-btn ${activeEndpoint?.id === ep.id ? 'active' : ''}`}
                onClick={() => {
                  setSelectedEndpointId(ep.id)
                  setSimulatedResponse(null)
                }}
              >
                <span className={`method-badge method-${ep.method.toLowerCase()}`}>{ep.method}</span>
                <span className="endpoint-btn-path">{ep.path}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Endpoint Detail Pane */}
        <main className="api-main-pane">
          {activeEndpoint ? (
            <div className="api-card">
              {/* Card Topbar */}
              <div className="api-card-topbar">
                <div className="api-title-group">
                  <div className="endpoint-hero-row">
                    <span className={`method-badge hero method-${activeEndpoint.method.toLowerCase()}`}>
                      {activeEndpoint.method}
                    </span>
                    <h3 className="endpoint-hero-path">{activeEndpoint.path}</h3>
                    <button
                      type="button"
                      className="endpoint-copy-btn"
                      onClick={() => void handleCopyEndpoint()}
                      title="Copy path"
                    >
                      {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                    </button>
                  </div>
                  <p className="endpoint-hero-desc">{activeEndpoint.description}</p>
                </div>

                <div className="api-topbar-actions">
                  <button
                    type="button"
                    className="api-try-request-btn"
                    onClick={handleTryRequest}
                    disabled={isTesting}
                  >
                    <Send size={13} />
                    <span>{isTesting ? 'Sending…' : 'Try Request'}</span>
                  </button>
                </div>
              </div>

              {/* Tab Pills */}
              <div className="api-tab-row" role="tablist">
                <button
                  type="button"
                  className={`api-tab-pill ${activeTab === 'overview' ? 'active' : ''}`}
                  onClick={() => setActiveTab('overview')}
                >
                  Overview
                </button>
                <button
                  type="button"
                  className={`api-tab-pill ${activeTab === 'request' ? 'active' : ''}`}
                  onClick={() => setActiveTab('request')}
                >
                  Request
                </button>
                <button
                  type="button"
                  className={`api-tab-pill ${activeTab === 'response' ? 'active' : ''}`}
                  onClick={() => setActiveTab('response')}
                >
                  Response
                </button>
                <button
                  type="button"
                  className={`api-tab-pill ${activeTab === 'examples' ? 'active' : ''}`}
                  onClick={() => setActiveTab('examples')}
                >
                  Examples
                </button>
              </div>

              {/* Handler Meta Strip */}
              {activeEndpoint.sourcePath && (
                <div className="api-source-strip">
                  <span className="strip-label">Route Handler:</span>
                  <button
                    type="button"
                    className="strip-link"
                    onClick={() => onOpenFile?.(activeEndpoint.sourcePath!, activeEndpoint.line)}
                  >
                    <FileCode2 size={13} />
                    <span>
                      {activeEndpoint.sourcePath}
                      {activeEndpoint.line ? `:${activeEndpoint.line}` : ''}
                    </span>
                    <ExternalLink size={11} />
                  </button>
                  <span className="strip-framework">Framework: {activeEndpoint.framework}</span>
                </div>
              )}

              {/* Request Body & Response 200 Side-by-Side Panels */}
              <div className="api-code-panels-grid">
                {/* Request Body Panel */}
                <div className="api-code-panel">
                  <div className="code-panel-header">
                    <span className="panel-badge-req">Request Body (JSON)</span>
                    <span className="panel-mime">application/json</span>
                  </div>
                  <div className="code-panel-body">
                    <SyntaxHighlighter
                      language="json"
                      style={oneDark}
                      customStyle={{
                        background: '#090d0b',
                        padding: '16px',
                        fontSize: '12.5px',
                        lineHeight: '1.6',
                        margin: 0,
                        borderRadius: '0 0 8px 8px',
                      }}
                    >
                      {JSON.stringify(activeEndpoint.requestBody, null, 2)}
                    </SyntaxHighlighter>
                  </div>
                </div>

                {/* Response (200) Panel */}
                <div className="api-code-panel">
                  <div className="code-panel-header">
                    <span className="panel-badge-res">Response (200 OK)</span>
                    <span className="panel-mime">application/json</span>
                  </div>
                  <div className="code-panel-body">
                    <SyntaxHighlighter
                      language="json"
                      style={oneDark}
                      customStyle={{
                        background: '#090d0b',
                        padding: '16px',
                        fontSize: '12.5px',
                        lineHeight: '1.6',
                        margin: 0,
                        borderRadius: '0 0 8px 8px',
                      }}
                    >
                      {simulatedResponse || JSON.stringify(activeEndpoint.responseBody, null, 2)}
                    </SyntaxHighlighter>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="su-empty-hint">Select an endpoint from the left sidebar to inspect.</div>
          )}
        </main>
      </div>
    </div>
  )
}
