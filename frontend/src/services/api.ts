import axios from 'axios'
import type {
  ArchitectureGraph,
  AnalysisHistoryItem,
  AskArchonResponse,
  DocumentationResponse,
  DocumentationLibraryItem,
  DependencyEdge,
  JobStatusResponse,
  KnowledgeGraph,
  RepositoryAnalysisResponse,
  RepositoryContext,
  SourceFileAnalysis,
  SourceExcerpt,
  SymbolIndexEntry,
  UsageSummaryResponse,
  WorkspaceSummary,
  WorkspaceRepositoryItem,
} from '../types/api'
import { supabase } from './supabase'
import { shouldRetryColdStart } from '../utils/apiRetry'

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

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error?.config as
      | (typeof error.config & { __retriedColdStart?: boolean })
      | undefined
    if (shouldRetryColdStart(error, config)) {
      config!.__retriedColdStart = true
      await new Promise((resolve) => setTimeout(resolve, 1500))
      return api.request(config!)
    }
    return Promise.reject(error)
  },
)

async function waitForJob(jobId: string, timeoutMs = 240_000): Promise<JobStatusResponse> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const { data: job } = await api.get<JobStatusResponse>(`/api/jobs/${jobId}`)
    if (job.status === 'completed') return job
    if (job.status === 'failed') {
      throw new Error(job.error || 'Background job failed.')
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error('Background job timed out waiting for completion.')
}

export async function analyzeRepository(url: string) {
  const { data: job } = await api.post<JobStatusResponse>('/api/repository/analyze/jobs', { url })
  const finished = job.status === 'completed' ? job : await waitForJob(job.job_id)
  const result = (finished.result || {}) as { repository_id?: string; snapshot_id?: string }
  if (!result.repository_id || !result.snapshot_id) {
    throw new Error('Repository analysis completed without snapshot metadata.')
  }
  return getRepositorySnapshot(result.repository_id, result.snapshot_id)
}

export async function generateDocumentation(repositoryUrl: string) {
  const { data: job } = await api.post<JobStatusResponse>('/api/documentation/generate/jobs', {
    repository_url: repositoryUrl,
  })
  const finished = job.status === 'completed' ? job : await waitForJob(job.job_id)
  const result = (finished.result || {}) as { document_id?: string }
  if (!result.document_id) {
    throw new Error('Documentation generation completed without a document ID.')
  }
  return getDocumentation(result.document_id)
}

export async function generateDocumentationForSnapshot(snapshotId: string) {
  const { data: job } = await api.post<JobStatusResponse>('/api/documentation/generate/jobs', {
    snapshot_id: snapshotId,
  })
  const finished = job.status === 'completed' ? job : await waitForJob(job.job_id)
  const result = (finished.result || {}) as { document_id?: string }
  if (!result.document_id) {
    throw new Error('Documentation generation completed without a document ID.')
  }
  return getDocumentation(result.document_id)
}

export async function getWorkspaceSummary() {
  const { data } = await api.get<WorkspaceSummary>('/api/workspace/summary')
  return data
}

export async function getUsageSummary(limit = 20) {
  const { data } = await api.get<UsageSummaryResponse>('/api/usage/summary', {
    params: { limit },
  })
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
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }
  return fallback
}

export async function getGitHubOAuthStatus() {
  const { data } = await api.get<{
    connected: boolean
    configured: boolean
    encryption_configured: boolean
    github_login: string | null
    scope: string | null
  }>('/api/github/oauth/status')
  return data
}

export async function startGitHubOAuth(includePrivateRepos = true) {
  const { data } = await api.post<{ authorize_url: string; state: string }>(
    '/api/github/oauth/authorize',
    { include_private_repos: includePrivateRepos },
  )
  return data
}

export async function completeGitHubOAuth(code: string, state: string) {
  const { data } = await api.post<{
    connected: boolean
    github_login: string | null
    scope: string | null
  }>('/api/github/oauth/callback', { code, state })
  return data
}

export async function disconnectGitHubOAuth() {
  const { data } = await api.delete<{ disconnected: boolean; token_removed: boolean }>(
    '/api/github/oauth/disconnect',
  )
  return data
}
