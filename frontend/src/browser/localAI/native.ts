type State = 'available' | 'downloadable' | 'downloading' | 'unavailable'
type Session = {
  prompt: (text: string, options: { signal: AbortSignal }) => Promise<string>
  destroy: () => void
}
const options = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
}
export type Device = {
  availability: (opts: typeof options) => Promise<string>
  create: (
    opts: typeof options & { signal: AbortSignal; monitor?: (events: EventTarget) => void },
  ) => Promise<Session>
}
export function device(): Device | undefined {
  if (!window.isSecureContext) return
  const api = (window as unknown as { LanguageModel?: Device }).LanguageModel
  if (typeof api?.availability === 'function' && typeof api.create === 'function') return api
}
export async function check(api?: Device): Promise<State> {
  if (!api) return 'unavailable'
  const state = await api.availability(options)
  return state === 'available' || state === 'downloadable' || state === 'downloading'
    ? state
    : 'unavailable'
}

// Some implementations do not settle aborted requests. Stop waiting immediately,
// and let the session owner dispose even a late create() result.
export async function bounded<T>(
  controller: AbortController,
  ms: number,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const { signal } = controller
  signal.throwIfAborted()
  const timer = setTimeout(
    () => controller.abort(new DOMException('Timed out', 'TimeoutError')),
    ms,
  )
  let stop = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
  })
  try {
    return await Promise.race([cancelled, run(signal)])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}
export async function prepare(
  api: Device,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  signal.throwIfAborted()
  const session = await api.create({
    ...options,
    signal,
    monitor: (events) => {
      events.addEventListener(
        'downloadprogress',
        (event) => {
          const loaded = (event as ProgressEvent).loaded
          if (!signal.aborted && Number.isFinite(loaded))
            progress(Math.round(Math.max(0, Math.min(1, loaded)) * 100))
        },
        { signal },
      )
    },
  })
  try {
    signal.throwIfAborted()
  } finally {
    session.destroy()
  }
}
export async function explain(api: Device, signal: AbortSignal, prompt: string) {
  signal.throwIfAborted()
  if ((await check(api)) !== 'available') throw Error('Model no longer ready')
  signal.throwIfAborted()
  const session = await api.create({ ...options, signal })
  let closed = false
  function close() {
    if (closed) return
    closed = true
    session.destroy()
  }
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', close, { once: true })
    const answer = await session.prompt(prompt, { signal })
    signal.throwIfAborted()
    return answer
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}
