import type { LiveMap } from '../engine/liveArchitecture'
import type { Input, Progress, Session, Selection, FailureCode } from '../engine/types'
import type { SourceExcerpt } from '../../types/api'

type Source = Input['kind'] | 'portable'
export type State =
  | { status: 'idle' | 'cancelled'; retry?: string }
  | { status: 'running'; kind: Source; retry?: string; progress: Progress; preview?: LiveMap }
  | { status: 'error'; retry?: string; code: FailureCode; message: string }
  | {
      status: 'ready'
      session: Session
      selection?: Selection
      excerpt?: SourceExcerpt
      reading: boolean
      readError?: string
    }
type Event =
  | { type: 'start'; kind: Source; retry?: string }
  | { type: 'progress'; progress: Progress }
  | { type: 'preview'; preview: LiveMap }
  | { type: 'ready'; session: Session }
  | { type: 'failure'; code: FailureCode; message: string }
  | { type: 'cancel' | 'clear' }
  | { type: 'select'; selection: Selection; reading: boolean }
  | { type: 'excerpt'; selection: Selection; excerpt?: SourceExcerpt; error?: string }

export function analysisReducer(state: State, e: Event): State {
  switch (e.type) {
    case 'start':
      return {
        status: 'running',
        kind: e.kind,
        retry: e.retry,
        progress: {
          stage: e.kind === 'portable' ? 'Validating saved analysis' : 'Starting local worker',
        },
      }
    case 'preview':
      return state.status === 'running' ? { ...state, preview: e.preview } : state
    case 'progress':
      return state.status === 'running' ? { ...state, progress: e.progress } : state
    case 'ready':
      return { status: 'ready', session: e.session, reading: false }
    case 'failure':
      return {
        status: 'error',
        retry: state.status === 'running' ? state.retry : undefined,
        code: e.code,
        message: e.message,
      }
    case 'cancel':
      return state.status === 'running' ? { status: 'cancelled', retry: state.retry } : state
    case 'clear':
      return { status: 'idle' }
    case 'select':
      return state.status === 'ready'
        ? { status: 'ready', session: state.session, selection: e.selection, reading: e.reading }
        : state
    case 'excerpt':
      return state.status === 'ready' && state.selection === e.selection
        ? { ...state, reading: false, excerpt: e.excerpt, readError: e.error }
        : state
  }
}
