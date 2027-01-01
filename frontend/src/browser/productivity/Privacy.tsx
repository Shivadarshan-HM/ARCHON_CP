import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ShieldCheck, X } from 'lucide-react'
import type { BrowserSnapshot } from '../engine/types'
import { useAnalysis } from '../state/AnalysisProvider'
type Props = { s: BrowserSnapshot }
export function Privacy({ s, close }: Props & { close: () => void }) {
  const { clear } = useAnalysis()
  const repo = s.repository.origin === 'github'
  return (
    <>
      <h2>Runs in your browser</h2>
      <h3>
        {
          {
            github: 'Public GitHub',
            zip: 'Local ZIP',
            folder: 'Local folder',
            portable: 'Imported session',
          }[s.repository.origin]
        }
      </h3>
      {repo && (
        <p>
          Retrieved via{' '}
          {s.repository.retrieval === 'extension'
            ? 'ARCHON extension ZIP'
            : s.repository.retrieval === 'tree'
              ? 'individual GitHub files'
              : 'direct commit ZIP'}{' '}
          · {s.coverage.fetched} of {s.coverage.eligible} files
        </p>
      )}
      <p>
        {repo
          ? 'GitHub receives public repository requests and any issue requests you initiate.'
          : 'ARCHON analyzes your local input without uploading it.'}
      </p>
      <p>
        ARCHON keeps analysis in tab memory. No account, database or AI key is required. Context
        generation sends nothing to an AI service.
      </p>
      <p>
        Clearing returns to the input page. Downloads and clipboard copies remain under your
        control.
      </p>
      <button
        className="pd-save"
        onClick={() => {
          close()
          clear()
        }}
      >
        Clear current session
      </button>
    </>
  )
}
export function PrivacyButton({ s }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [open, set] = useState(false)
  useEffect(() => {
    if (!open) return
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [open])
  return (
    <span>
      <button className="pd-privacy" onClick={() => set(true)}>
        <ShieldCheck />
        Runs in your browser
      </button>
      {open &&
        createPortal(
          <dialog
            className="un-panel pd-panel pd-only"
            aria-label="Session privacy"
            ref={ref}
            onCancel={() => set(false)}
          >
            <div className="un-shell">
              <header>
                <strong>Session privacy</strong>
                <button aria-label="Close privacy" onClick={() => set(false)}>
                  <X />
                </button>
              </header>
              <div className="un-body">
                <Privacy s={s} close={() => set(false)} />
              </div>
            </div>
          </dialog>,
          document.body,
        )}
    </span>
  )
}
