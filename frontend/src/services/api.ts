import axios from 'axios'
import type {
  ArchitectureGraph,
  AnalysisHistoryItem,
  AskArchonResponse,
  DocumentationResponse,
  DocumentationLibraryItem,
  DependencyEdge,
  KnowledgeGraph,
  RepositoryAnalysisResponse,
  RepositoryContext,
  SourceFileAnalysis,
  SourceExcerpt,
  SymbolIndexEntry,
  WorkspaceSummary,
  WorkspaceRepositoryItem,
} from '../types/api'
import { supabase } from './supabase'

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000',
  timeout: 180_000,
})

api.interceptors.request.use(async (config) => {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (session?.access_token) {
      config.headers.Authorization = `Bearer ${session.access_token}`
    }
  } catch (err) {
    console.warn('[ARCHON API] Error reading auth token for request:', err)
  }
  return config
})

export async function analyzeRepository(url: string) {
  const { data } = await api.post<RepositoryAnalysisResponse>('/api/repository/analyze', { url })
  return data
}

export async function generateDocumentation(repositoryUrl: string) {
  const { data } = await api.post<DocumentationResponse>('/api/documentation/generate', {
    repository_url: repositoryUrl,
  })
  return data
}

export async function generateDocumentationForSnapshot(snapshotId: string) {
  const { data } = await api.post<DocumentationResponse>('/api/documentation/generate', {
    snapshot_id: snapshotId,
  })
  return data
}

export async function getWorkspaceSummary() {
  const { data } = await api.get<WorkspaceSummary>('/api/workspace/summary')
  return data
}

export async function getWorkspaceRepositories() {
  const { data } = await api.get<WorkspaceRepositoryItem[]>('/api/workspace/repositories')
  return data
}

export async function getWorkspaceHistory() {
  const { data } = await api.get<AnalysisHistoryItem[]>('/api/workspace/history')
  return data
}

export async function getDocumentationLibrary() {
  const { data } = await api.get<DocumentationLibraryItem[]>('/api/documentation/library')
  return data
}

export async function getRepositorySnapshot(repositoryId: string, snapshotId: string) {
  const [owner, repository] = repositoryId.split('/', 2)
  const { data } = await api.get<RepositoryAnalysisResponse>(
    `/api/repository/${owner}/${repository}/snapshots/${snapshotId}`,
  )
  return data
}

export async function getDocumentationForSnapshot(snapshotId: string) {
  try {
    const { data } = await api.get<DocumentationResponse>(`/api/documentation/by-snapshot/${snapshotId}`)
    return data
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null
    throw error
  }
}

export async function getRepositoryContext(repositoryId: string) {
  const { data } = await api.get<RepositoryContext>(`/api/repository/${repositoryId}/context`)
  return data
}

export async function getRepositoryHistory(repositoryId: string) {
  const { data } = await api.get<AnalysisHistoryItem[]>(`/api/repository/${repositoryId}/history`)
  return data
}

export async function getArchitectureGraph(repositoryId: string) {
  const { data } = await api.get<ArchitectureGraph>(`/api/repository/${repositoryId}/graph`)
  return data
}

export async function getSourceAnalysis(repositoryId: string) {
  const { data } = await api.get<SourceFileAnalysis[]>(`/api/repository/${repositoryId}/source-analysis`)
  return data
}

export async function getSourceExcerpt(
  repositoryId: string,
  path: string,
  lineStart = 1,
  lineEnd?: number,
  snapshotId?: string,
) {
  const { data } = await api.get<SourceExcerpt>(`/api/repository/${repositoryId}/source`, {
    params: { path, line_start: lineStart, line_end: lineEnd, snapshot_id: snapshotId },
  })
  return data
}

export async function getSymbolIndex(repositoryId: string, query?: string, limit = 200) {
  const { data } = await api.get<SymbolIndexEntry[]>(`/api/repository/${repositoryId}/symbols`, {
    params: { q: query, limit },
  })
  return data
}

export async function getDependencies(repositoryId: string) {
  const { data } = await api.get<DependencyEdge[]>(`/api/repository/${repositoryId}/dependencies`)
  return data
}

export async function getKnowledgeGraph(repositoryId: string) {
  const { data } = await api.get<KnowledgeGraph>(`/api/repository/${repositoryId}/knowledge-graph`)
  return data
}

export async function getDeploymentGraph(repositoryId: string) {
  const { data } = await api.get<KnowledgeGraph>(`/api/repository/${repositoryId}/deployment-graph`)
  return data
}

export async function askArchon(repositoryId: string, question: string, snapshotId?: string) {
  const { data } = await api.post<AskArchonResponse>(`/api/repository/${repositoryId}/ask`, {
    question,
    snapshot_id: snapshotId,
  })
  return data
}

export async function getDocumentation(id: string) {
  const { data } = await api.get<DocumentationResponse>(`/api/documentation/${id}`)
  return data
}

export function documentationDownloadUrl(id: string) {
  return `${api.defaults.baseURL}/api/documentation/${id}/download`
}

export function getErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return fallback
}
