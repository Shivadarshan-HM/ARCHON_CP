import { restore } from '../exports/portable'
import { AnalysisSession } from '../engine/AnalysisSession'
import { AnalysisError, type Input, type AnalysisEngine } from '../engine/types'
import { analysisReducer, type State } from './analysisReducer'

// One owner per mounted browser workspace. Abort releases resources. Identity
// checks also guard against engines that finish after abort.
export class AnalysisController {
  private state: State = { status: 'idle' }
  private previous?: Extract<State, { status: 'ready' }>['session']
  private job?: AbortController
  private listeners = new Set<() => void>()
  constructor(private engine: AnalysisEngine) {}
  snapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private dispatch(event: Parameters<typeof analysisReducer>[1]) {
    const next = analysisReducer(this.state, event)
    if (next === this.state) return
    this.state = next
    this.listeners.forEach((fn) => fn())
  }
  private release() {
    this.previous?.dispose()
    this.previous = undefined
    this.job?.abort()
    this.job = undefined
    if (this.state.status === 'ready') this.state.session.dispose()
  }
  clear = () => {
    this.release()
    this.dispatch({ type: 'clear' })
  }
  cancel = () => {
    if (!this.job) return
    if (this.previous) {
      this.job.abort()
      this.job = undefined
      this.dispatch({ type: 'ready', session: this.previous })
      this.previous = undefined
      return
    }
    this.release()
    this.dispatch({ type: 'cancel' })
  }
  start = async (input: Input | { kind: 'portable'; file: File }) => {
    if (input.kind === 'github' && input.recovery && this.state.status === 'ready') {
      if ((this.state.session.getRepositorySnapshot().coverage.retryAt ?? 0) > Date.now()) return
      this.previous = this.state.session
    } else this.release()
    const job = (this.job = new AbortController())
    this.dispatch({
      type: 'start',
      kind: input.kind,
      retry: input.kind === 'github' ? input.url : undefined,
    })
    try {
      const report =
        input.kind === 'portable'
          ? await restore(input.file)
          : await this.engine.analyzeRepository(
              input,
              job.signal,
              (progress) => {
                if (this.job === job) this.dispatch({ type: 'progress', progress })
              },
              (preview) => {
                if (this.job === job) this.dispatch({ type: 'preview', preview })
              },
            )
      if (this.job !== job) return
      const session = new AnalysisSession(this.engine, input, report)
      this.job = undefined
      this.previous?.dispose()
      this.previous = undefined
      this.dispatch({ type: 'ready', session })
      const first = session.getDependencies()[0]?.source ?? session.getSourceAnalysis()[0]?.path
      if (first && this.state.status === 'ready' && this.state.session === session)
        await this.select(first)
    } catch (error) {
      if (this.job !== job) return
      this.job = undefined
      if (this.previous) {
        this.dispatch({ type: 'ready', session: this.previous })
        this.previous = undefined
        return
      }
      const failure =
        error instanceof AnalysisError
          ? error
          : new AnalysisError('worker', 'Unable to process this repository.')
      this.dispatch({ type: 'failure', code: failure.code, message: failure.message })
    }
  }
  select = async (path: string, line?: number) => {
    if (this.state.status !== 'ready') return
    const session = this.state.session
    const selection = session.select(path, line)
    const reading = session.getRepositorySnapshot().capabilities.sourceExcerpts
    this.dispatch({ type: 'select', selection, reading })
    if (!reading) return
    try {
      const excerpt = await session.getSourceExcerpt(selection)
      this.dispatch({ type: 'excerpt', selection, excerpt })
    } catch (e) {
      this.dispatch({
        type: 'excerpt',
        selection,
        error: e instanceof AnalysisError ? e.message : 'Cannot read this source.',
      })
    }
  }
}
