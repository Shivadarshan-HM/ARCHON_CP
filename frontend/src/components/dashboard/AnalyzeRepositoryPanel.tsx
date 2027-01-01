import { useState, type FormEvent } from 'react'
import { ArrowRight, Github, Link2, RefreshCw } from 'lucide-react'

const GITHUB_URL_PATTERN =
  /^https:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/

const QUICK_EXAMPLES = [
  { label: 'octocat/Hello-World', url: 'https://github.com/octocat/Hello-World' },
  { label: 'pallets/flask', url: 'https://github.com/pallets/flask' },
  { label: 'fastapi/fastapi', url: 'https://github.com/fastapi/fastapi' },
]

interface AnalyzeRepositoryPanelProps {
  busyRepository: string
  onAnalyze: (url: string) => void
  title?: string
  description?: string
  inputId?: string
}

export function AnalyzeRepositoryPanel({
  busyRepository,
  onAnalyze,
  title = 'Analyze a Repository',
  description = 'Connect a public or private GitHub repository to generate a comprehensive analysis.',
  inputId = 'repository-url',
}: AnalyzeRepositoryPanelProps) {
  const [url, setUrl] = useState('')
  const [validation, setValidation] = useState('')
  const busy = Boolean(busyRepository)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = url.trim()
    if (!GITHUB_URL_PATTERN.test(value)) {
      setValidation(
        'Enter a valid GitHub repository URL in the form https://github.com/owner/repository.',
      )
      return
    }
    setValidation('')
    onAnalyze(value)
  }

  return (
    <section
      className="dash-panel dash-analyze-panel"
      aria-labelledby={`${inputId}-panel-title`}
    >
      <div className="dash-analyze-head">
        <div className="dash-analyze-title-wrap">
          <div className="dash-badge-icon" aria-hidden="true">
            <Github size={18} />
          </div>
          <div>
            <h2 id={`${inputId}-panel-title`} className="dash-panel-title">
              {title}
            </h2>
            <p className="dash-panel-desc">{description}</p>
          </div>
        </div>
      </div>

      <form className="dash-analyze-form" onSubmit={handleSubmit} aria-busy={busy} noValidate>
        <div className="dash-input-row">
          <div className="dash-url-shell">
            <Link2 size={15} aria-hidden="true" />
            <input
              id={inputId}
              type="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value)
                if (validation) setValidation('')
              }}
              placeholder="https://github.com/owner/repository"
              aria-label="GitHub repository URL"
              aria-invalid={Boolean(validation)}
              disabled={busy}
            />
          </div>

          <button
            type="submit"
            className="dash-cta-btn dash-analyze-cta"
            disabled={busy || !url.trim()}
          >
            {busy ? (
              <>
                <RefreshCw size={14} className="spin" aria-hidden="true" />
                <span>Analyzing…</span>
              </>
            ) : (
              <>
                <span>Analyze Repository</span>
                <ArrowRight size={14} aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        <div className="dash-examples-row">
          <span className="dash-examples-label">Quick examples:</span>
          {QUICK_EXAMPLES.map((example) => (
            <button
              key={example.label}
              type="button"
              className="dash-example-chip"
              disabled={busy}
              onClick={() => {
                setUrl(example.url)
                setValidation('')
              }}
            >
              <Github size={11} aria-hidden="true" />
              <span>{example.label}</span>
            </button>
          ))}
        </div>

        {validation && (
          <p className="dash-form-error" role="alert">
            {validation}
          </p>
        )}

        {busy && (
          <p className="dash-form-status" role="status">
            Analyzing repository structure and creating a persisted snapshot…
          </p>
        )}
      </form>
    </section>
  )
}
