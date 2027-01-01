import { Feedback } from './Feedback'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ShieldCheck, Folder, Archive, FileClock, ArrowUpRight } from 'lucide-react'
import { InputHeader } from './InputHeader'
import { RepositoryForm } from './RepositoryForm'
import { sharedRepository } from './productivity/links'
import { normalizeEntry } from './normalizeEntry'
import { AnalysisProvider, useAnalysis } from './state/AnalysisProvider'
import { AnalysisProgress } from './AnalysisProgress'
import { Workspace } from './Workspace'

function LocalInput({ label }: { label: string }) {
  const { start } = useAnalysis()
  return (
    <label className="zip">
      {label === 'Choose ZIP' ? (
        <>
          <svg viewBox="0 0 64 72" aria-hidden="true">
            <path d="M40 4H10Q6 4 6 8V64Q6 68 10 68H54Q58 68 58 64V22L40 4V19Q40 22 43 22H58"
              stroke="currentColor" strokeWidth="4" strokeLinejoin="round" fill="none" />
            <text x="32" y="53" textAnchor="middle" fill="currentColor" fontSize="20" fontWeight="700">ZIP</text>
          </svg>
          <span><strong>Upload ZIP</strong>Drop a .zip file or <b>browse</b></span>
        </>
      ) : <><Archive size={18} />{label}</>}
      <input
        type="file"
        aria-label={label}
        accept=".zip"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) void start({ kind: 'zip', file })
        }}
      />
    </label>
  )
}

function LocalProject() {
  const { start } = useAnalysis()
  const [error, setError] = useState('')
  const [over, drag] = useState(false)
  const supported = 'webkitdirectory' in document.createElement('input')
  function choose(files: FileList, folder = false) {
    setError('')
    if (folder) {
      if (!files.length) return setError('Choose a non-empty project folder.')
      void start({
        kind: 'folder',
        items: Array.from(files, (file) => ({ relativePath: file.webkitRelativePath, file })),
      })
    } else if (files.length === 1 && /\.zip$/i.test(files[0].name)) {
      void start({ kind: 'zip', file: files[0] })
    } else setError('Drop one ZIP file or use the folder picker.')
  }
  return (
    <section
      className={'upload' + (over ? ' dragging' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        drag(true)
      }}
      onDragLeave={() => drag(false)}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        choose(e.dataTransfer.files)
      }}
    >
      <div className="local-copy">
        <h2>{over ? 'Release to analyze' : 'Open a local project'}</h2>
        <p><ShieldCheck aria-hidden="true" />Local files stay on your device</p>
      </div>
      <div className="local-actions">
        <LocalInput label="Choose ZIP" />
        {supported ? (
          <label className="zip folder">
            <Folder aria-hidden="true" strokeWidth={1.6} />
            <span><strong>Choose folder</strong>Select a project from your device</span>
            <input
              type="file"
              multiple
              aria-label="Choose folder"
              ref={(el) => {
                el?.setAttribute('webkitdirectory', '')
              }}
              onChange={(e) => {
                const el = e.currentTarget
                if (el.files) choose(el.files, true)
                el.value = ''
              }}
            />
          </label>
        ) : (
          <p>Folder selection is unavailable here. Use a ZIP.</p>
        )}
      </div>
      {error && <Feedback tone="error" title="Check the selected files" dismiss={()=>setError('')} dismissLabel="Dismiss file error">{error}</Feedback>}
    </section>
  )
}
function App() {
  const { state, cancel, clear, start } = useAnalysis()
  const [notice, dismiss] = useState(initialNotice)
  const [shared, resetShared] = useState(initialRepositoryUrl)
  useEffect(() => { initialRepositoryUrl = '' }, [])
  const previous = useRef(state.status)
  useEffect(() => {
    if (previous.current === state.status) return
    previous.current = state.status
    const target = {
      running: '#cancel-analysis',
      ready: '.studio .title',
      error: '.launch > [role="alert"]',
      cancelled: '.launch > .cancelled',
      idle: '.dash-url-shell input',
    }[state.status]
    document.querySelector<HTMLElement>(target)?.focus()
  }, [state.status])
  useEffect(() => {
    if (state.status !== 'idle') { resetShared(''); dismiss('') }
  }, [state.status])

  const ready = state.status === 'ready'
  return (
    <>
      {state.status === 'running' && <InputHeader />}
      {ready ? (
        <Workspace replace={<LocalInput label="Replace ZIP" />} />
      ) : (
        <main className={state.status === 'running' ? 'launch scanning' : 'launch repo-launch'}>
          {notice && (
            <Feedback tone="info" title="Start a new session" dismissLabel="Dismiss link notice" dismiss={() => dismiss('')}>{notice}</Feedback>
          )}
          {state.status === 'running' ? (
            <AnalysisProgress state={state} cancel={cancel} />
          ) : (
            <>
              {state.status === 'error' && (
                <Feedback tone="error" focusable title={state.code === 'timeout' ? 'Analysis timed out' : 'Analysis could not finish'}
                  dismiss={clear} dismissLabel="Dismiss error"
                  action={state.retry ? <button type="button" onClick={()=>void start({kind:'github',url:state.retry!})}>Retry GitHub analysis</button> : undefined}>
                  {state.message}
                </Feedback>
              )}
              {state.status === 'cancelled' && (
                <Feedback tone="info" className="cancelled" focusable title="Analysis cancelled" dismiss={clear}>
                  Try again or choose another project.
                </Feedback>
              )}
              <div className="inputs">
                <RepositoryForm initialUrl={state.retry || shared} />
                <LocalProject />
              </div>
              <div className="restore-session">
                <span><FileClock aria-hidden="true" />Have a saved analysis?</span>
                <label className="zip" title="Analysis only, no source code">
                  Import .archon.json <ArrowUpRight aria-hidden="true" />
                  <input
                    type="file"
                    aria-label="Open saved session"
                    accept=".archon.json"
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0]
                      e.currentTarget.value = ''
                      if (file) void start({ kind: 'portable', file })
                    }}
                  />
                </label>
              </div>
            </>
          )}
        </main>
      )}
    </>
  )
}
// The entry normalizer removes the fragment before rendering. Release the
// temporary prefill once React has taken its initial value.
let initialRepositoryUrl =
  !location.search && /^\/(?:landing\/)?(?:index\.html)?$/.test(location.pathname)
    ? sharedRepository(location.hash)
    : ''
const initialNotice = normalizeEntry()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AnalysisProvider>
      <App />
    </AnalysisProvider>
  </StrictMode>,
)
