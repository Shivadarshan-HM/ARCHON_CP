import { useEffect, useState } from 'react'
import {
  Archive,
  Check,
  ChevronDown,
  Clock3,
  FolderOpen,
  Github,
  History,
  LoaderCircle,
  X,
} from 'lucide-react'
import { ArchitectureMark } from './InputHeader'
import { LiveArchitecture } from './architecture/LiveArchitecture'
import type { State } from './state/analysisReducer'

type Running = Extract<State, { status: 'running' }>
const sources = {
  github: { label: 'Public GitHub repository', Icon: Github },
  zip: { label: 'Local ZIP', Icon: Archive },
  folder: { label: 'Local folder', Icon: FolderOpen },
  portable: { label: 'Saved session', Icon: History },
}

function Elapsed() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const timer = window.setInterval(
      () => setSeconds(Math.floor((performance.now() - start) / 1000)),
      1000,
    )
    return () => window.clearInterval(timer)
  }, [])
  return (
    <span className="scan-time" role="timer" aria-label="Elapsed time">
      <Clock3 size={14} aria-hidden="true" />
      {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}

export function AnalysisProgress({ state, cancel }: { state: Running; cancel: () => void }) {
  const { kind, preview, progress } = state
  const { label, Icon } = sources[kind]
  const repository =
    preview?.name ||
    (kind === 'github' &&
      state.retry
        ?.match(/^https:\/\/(?:www\.)?github\.com\/([^/]+\/[^/?#]+)/i)?.[1]
        ?.replace(/\.git$/, ''))
  const restoring = kind === 'portable'
  // A live snapshot can arrive after indexing, before the next worker status.
  const reading =
    preview && preview.eligible > 0 && preview.parsed + preview.skipped < preview.eligible
  const { stage, done, total } =
    reading &&
    ![
      'Reading GitHub sources',
      'Resolving imports',
      'Checking repository evidence',
      'Building file index',
    ].includes(progress.stage)
      ? {
          stage: 'Analyzing source files',
          done: preview.parsed + preview.skipped,
          total: preview.eligible,
        }
      : progress
  const measured = typeof total === 'number' && total > 0 && typeof done === 'number'
  const activity = progress.stage.startsWith('Loading ') ? progress.stage : stage
  const [history, setHistory] = useState<string[]>([])
  useEffect(() => {
    setHistory((previous) => (previous.at(-1) === activity ? previous : [...previous, activity]))
  }, [activity])
  return (
    <>
      <section className="scan-status" aria-label="Analysis progress">
        <div className="scan-meta" title={label}>
          <Icon size={16} aria-hidden="true" />
          <span>{repository || label}</span>
        </div>
        <div className="scan-title">
          <h1>{restoring ? 'Restoring analysis' : 'Analyzing repository'}</h1>
          <Elapsed />
          <button id="cancel-analysis" onClick={cancel}>
            <X size={15} aria-hidden="true" />
            Cancel
          </button>
        </div>
        <div className="scan-stage">
          <LoaderCircle className="spinner" size={17} aria-hidden="true" />
          <span role="status">{stage}</span>
          {measured && (
            <span className="scan-count">
              {done} / {total}
              {['Reading GitHub sources', 'Analyzing source files', 'Indexed files'].includes(stage)
                ? ' files'
                : ''}{' '}
              <strong>{Math.floor((done * 100) / total)}%</strong>
            </span>
          )}
        </div>
        <progress
          aria-label={stage}
          max={measured ? total : 1}
          value={measured ? done : undefined}
        />
        <details className="scan-log">
          <summary>
            <ChevronDown size={15} aria-hidden="true" /> Activity
          </summary>
          <ol>
            {history.map((item, index) => (
              <li key={index}>
                {index === history.length - 1 ? (
                  <span className="scan-dot" />
                ) : (
                  <Check size={14} aria-hidden="true" />
                )}
                {item}
              </li>
            ))}
          </ol>
        </details>
      </section>
      {preview ? (
        <LiveArchitecture map={preview} />
      ) : (
        <div className="scan-wait">
          <ArchitectureMark />
          <div>
            <h2>{restoring ? 'Opening your workspace' : 'Preparing the architecture preview'}</h2>
            <p>
              {restoring
                ? 'Checking the saved analysis on this device. Original source files are not included.'
                : 'Explore folders and imports as soon as the first source paths are ready.'}
            </p>
          </div>
        </div>
      )}
    </>
  )
}
