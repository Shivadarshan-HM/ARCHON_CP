export type SymbolInfo = { name: string; line: number; kind: string }
export type FileInfo = {
  scan?: boolean
  lineCount: number
  path: string
  language: string
  symbols: SymbolInfo[]
}
export type Link = { source: string; line: number; target: string }
export type Report = {
  name: string
  commit?: string
  warning?: string
  partial: boolean
  bytes: number
  listed: number
  eligible: number
  fetched: number
  files: FileInfo[]
  edges: Link[]
  unknown: number
  issues: Record<string, number>
  initMs: number
  parseMs: number
  transferStart: number
  workerHeap?: number
}
export type Notice =
  | { stage: string; done?: number; total?: number }
  | { error: string }
  | { result: Report }
