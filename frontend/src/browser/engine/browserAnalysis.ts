import { requestArchive } from './extensionArchive'
import { validLiveMap, type LiveMap } from './liveArchitecture'
import type { Notice } from '../../../../phase1/model'
import { AnalysisError, type BrowserReport, type AnalysisEngine, type Progress } from './types'

// Each request owns its worker. Termination cancels parser work and outstanding fetches.
export function createBrowserEngine(
  spawn = (script: string) => new Worker(new URL(script, import.meta.url), { type: 'module' }),
  timeoutMs?: number,
): AnalysisEngine {
  function request<T>(
    script: string,
    payload: unknown,
    signal: AbortSignal,
    progress?: (p: Progress) => void,
    preview?: (map: LiveMap) => void,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      let worker: Worker | undefined
      let timer: ReturnType<typeof setTimeout> | undefined
      let ended = false
      function end(error?: AnalysisError, result?: T) {
        if (ended) return
        ended = true
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        if (worker) {
          worker.onmessage = worker.onerror = worker.onmessageerror = null
          worker.terminate()
        }
        if (error) reject(error)
        else resolve(result!)
      }
      function cancel() {
        end(new AnalysisError('cancelled', 'Analysis cancelled.'))
      }
      function failed() {
        end(
          new AnalysisError(
            'worker',
            'The local worker failed. Check the static build and try again.',
          ),
        )
      }
      if (signal.aborted) return cancel()
      try {
        worker = spawn(script)
        signal.addEventListener('abort', cancel, { once: true })
        if (timeoutMs !== undefined)
          timer = setTimeout(
            () => end(new AnalysisError('timeout', 'Processing timed out. Try a smaller ZIP.')),
            timeoutMs,
          )
        worker.onerror = worker.onmessageerror = failed
        worker.onmessage = ({
          data,
          ports,
        }: {
          ports: readonly MessagePort[]
          data:
            | { archive: string; revision: string }
            | Notice
            | { result: string }
            | { map: LiveMap }
        }) => {
          if (ended) return
          if (!data || typeof data !== 'object') return failed()
          if ('archive' in data) {
            const port = ports?.[0]
            if (!port || script !== 'worker.js') return failed()
            void requestArchive(data.archive, data.revision, signal, (stage) => {
              if (!ended) progress?.({ stage })
            }).then((file) => {
              if (!ended) port.postMessage(file)
              port.close()
            })
          } else if ('map' in data) {
            if (script !== 'worker.js' || !validLiveMap(data.map)) return failed()
            preview?.(data.map)
          } else if ('stage' in data) {
            const { stage, done, total } = data
            if (
              !progress ||
              typeof stage !== 'string' ||
              !stage.trim() ||
              ((done !== undefined || total !== undefined) &&
                (done === undefined ||
                  total === undefined ||
                  !Number.isSafeInteger(done) ||
                  !Number.isSafeInteger(total) ||
                  done < 0 ||
                  done > total))
            )
              return failed()
            progress({ stage, done, total })
          } else if ('error' in data && typeof data.error === 'string')
            end(new AnalysisError('input', data.error))
          else if (
            'result' in data &&
            (script === 'worker.js'
              ? data.result && typeof data.result === 'object'
              : typeof data.result === 'string')
          )
            end(undefined, data.result as T)
          else failed()
        }
        if (
          script === 'worker.js' &&
          typeof location !== 'undefined' &&
          location.origin === 'http://127.0.0.1:5173' &&
          (payload as { kind?: string })?.kind === 'github'
        ) {
          worker.postMessage({ ...(payload as object), assist: true })
        } else worker.postMessage(payload)
      } catch {
        failed()
      }
    })
  }
  return {
    analyzeRepository(input, signal, progress, preview) {
      return request<BrowserReport>('worker.js', input, signal, progress, preview)
    },
    readSource(file, path, signal, direct = false, range) {
      return request<string>('excerpt.js', { file, path, direct, ...range }, signal)
    },
  }
}
