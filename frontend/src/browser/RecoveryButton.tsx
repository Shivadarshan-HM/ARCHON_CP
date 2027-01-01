import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useAnalysis } from './state/AnalysisProvider'
import type { Coverage, Session } from './engine/types'

export function RecoveryButton({ coverage, session }: { coverage: Coverage; session: Session }) {
  const { start } = useAnalysis()
  const [open, set] = useState(false)
  const [now, tick] = useState(Date.now)
  const dialog = useRef<HTMLDialogElement>(null)
  const retryAt = coverage.retryAt ?? 0
  useEffect(() => {
    if (!open) return
    const el = dialog.current!
    el.showModal()
    tick(Date.now())
    const timer =
      retryAt > Date.now()
        ? setTimeout(() => tick(Date.now()), Math.min(2147483647, retryAt - Date.now() + 100))
        : undefined
    return () => {
      clearTimeout(timer)
      el.close()
    }
  }, [open, retryAt])
  const failed = coverage.failures
  if (!failed?.size) return null
  return (
    <>
      <button onClick={() => set(true)}>{failed.size} missing</button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="un-panel pd-panel"
            aria-label="GitHub retrieval"
            onCancel={() => set(false)}
          >
            <div className="un-shell">
              <header>
                <strong>GitHub retrieval</strong>
                <button onClick={() => set(false)}>Close</button>
              </header>
              <div className="un-body">
                <h2>
                  {coverage.fetched} of {coverage.eligible} files retrieved
                </h2>
                <p>
                  Retry downloads only missing files from the same commit. ARCHON rebuilds the
                  analysis locally.
                </p>
                {Array.from(failed, ([path, reason]) => (
                  <p key={path}>
                    <strong>{path}</strong>
                    <br />
                    {reason}
                  </p>
                ))}
              </div>
              <footer>
                {retryAt > now && <span>Retry after {new Date(retryAt).toLocaleString()}</span>}
                <button
                  className="un-primary"
                  disabled={retryAt > now}
                  onClick={() => {
                    const input = session.retryMissing?.()
                    if (input) void start(input)
                  }}
                >
                  Retry missing files
                </button>
              </footer>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  )
}
