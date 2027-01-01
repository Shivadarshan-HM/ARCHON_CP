import { InputScene } from './InputScene'
import { Feedback } from './Feedback'
import { useEffect, useState } from 'react'
import { ArrowRight, Info } from 'lucide-react'
import { githubAddress } from './engine/loadRepository'
import { useAnalysis } from './state/AnalysisProvider'

const examples = ['octocat/Hello-World', 'pallets/flask', 'fastapi/fastapi']

export function RepositoryForm({ initialUrl = '' }: { initialUrl?: string }) {
  const { start } = useAnalysis()
  const [url, edit] = useState(initialUrl)
  const [message, error] = useState('')
  // A page restored from the browser's back/forward cache can keep form state.
  useEffect(() => {
    function discard() {
      edit('')
      error('')
    }
    window.addEventListener('pagehide', discard)
    return () => window.removeEventListener('pagehide', discard)
  }, [])
  function change(value: string) {
    edit(value)
    error('')
  }
  return (
    <section className="repo-hero" aria-labelledby="remote-title">
      <InputScene />
      <h1 id="remote-title"><span>Visualize your repository</span></h1>
      <p>Explore architecture, API routes and dependencies in an interactive map.</p>
      <div className="input-label">
        <details>
          <summary aria-label="GitHub privacy" title="GitHub privacy">
            <Info size={17} aria-hidden="true" />
          </summary>
          <p>
            GitHub receives your IP address and repository requests. If the ZIP download fails,
            ARCHON tries individual source files from the same commit. For offline source analysis,
            use a ZIP or folder. Large projects may take longer. You can cancel at any time.
            <button type="button" onClick={(event) => {
              change('https://github.com/' + examples[0])
              event.currentTarget.closest('details')?.removeAttribute('open')
              document.querySelector<HTMLInputElement>('.dash-url-shell input')?.focus()
            }}>{examples[0]}</button>
          </p>
        </details>
      </div>
      <form
        noValidate
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          try {
            const address = githubAddress(url)
            void start({ kind: 'github', url: address })
          } catch {
            event.currentTarget.querySelector('input')?.focus()
            error('Enter a public repository URL such as https://github.com/owner/repository.')
          }
        }}
      >
        <div className="dash-input-row">
          <label className="dash-url-shell">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .6A11.7 11.7 0 0 0 8.3 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.8.1-.8.1-.8 1.2.1 1.8 1.3 1.8 1.3 1.1 1.9 2.8 1.4 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.4-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.2-3.2 0 0 1-.3 3.3 1.2a11.8 11.8 0 0 1 6 0c2.2-1.5 3.2-1.2 3.2-1.2.7 1.7.3 2.9.2 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1.1.9 2.2v3.2c0 .3.2.7.8.6A11.7 11.7 0 0 0 12 .6Z" />
            </svg>
            <input
              type="url"
              spellCheck={false}
              aria-label="GitHub repository URL"
              aria-invalid={!!message}
              aria-describedby={message ? 'url-error' : undefined}
              value={url}
              placeholder="https://github.com/owner/repository"
              title="Public repository, branch, tag, commit or tree directory URL"
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <button className="dash-cta-btn" aria-label="Analyze Repository" type="submit" disabled={!url.trim()}>
            Analyze repo <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="dash-examples-row">
          <span>Try an example</span>
          {examples.slice(1).map((name) => (
            <button
              key={name}
              type="button"
              className="dash-example-chip"
              onClick={() => change('https://github.com/' + name)}
            >
              {name}
            </button>
          ))}
        </div>
        {message && (
          <Feedback
            id="url-error"
            tone="error"
            title="Check the repository link"
            action={
              <button
                type="button"
                onClick={(event) => {
                  change('')
                  event.currentTarget.form?.querySelector('input')?.focus()
                }}
              >
                Clear URL
              </button>
            }
          >
            {message}
          </Feedback>
        )}
      </form>
    </section>
  )
}
