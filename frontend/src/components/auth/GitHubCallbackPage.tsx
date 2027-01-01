import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react'
import { completeGitHubOAuth, getErrorMessage } from '../../services/api'

export default function GitHubCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const handledRef = useRef(false)
  const [status, setStatus] = useState<'exchanging' | 'connected' | 'error'>('exchanging')
  const [message, setMessage] = useState('Finalizing GitHub repository authorization…')
  const [githubLogin, setGithubLogin] = useState<string | null>(null)

  useEffect(() => {
    if (handledRef.current) return
    handledRef.current = true

    const oauthError = searchParams.get('error')
    const oauthErrorDesc = searchParams.get('error_description')
    const code = searchParams.get('code')
    const state = searchParams.get('state')

    // Remove OAuth code/state from browser history immediately
    navigate('/github/callback', { replace: true })

    if (oauthError) {
      setStatus('error')
      setMessage(
        oauthError === 'access_denied'
          ? 'GitHub authorization was cancelled.'
          : oauthErrorDesc || `GitHub authorization error: ${oauthError}`,
      )
      return
    }

    if (!code || !state) {
      setStatus('error')
      setMessage('Missing GitHub authorization code or state parameter.')
      return
    }

    void completeGitHubOAuth(code, state)
      .then((res) => {
        setGithubLogin(res.github_login ?? null)
        setStatus('connected')
        setMessage(
          res.github_login
            ? `Connected GitHub account @${res.github_login}.`
            : 'GitHub repository access is now connected.',
        )
      })
      .catch((err: unknown) => {
        setStatus('error')
        setMessage(getErrorMessage(err, 'Unable to complete GitHub OAuth authorization.'))
      })
  }, [navigate, searchParams])

  return (
    <main className="workspace-empty" style={{ minHeight: '100vh' }}>
      <div className="empty-brand">
        <span>A</span>
        <b>ARCHON</b>
      </div>
      <div className="empty-inner" style={{ maxWidth: 460 }}>
        <span className="workspace-kicker">GitHub OAuth Connection</span>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {status === 'exchanging' && <RefreshCw size={20} className="spin" />}
          {status === 'connected' && <CheckCircle2 size={20} />}
          {status === 'error' && <AlertTriangle size={20} />}
          <span>
            {status === 'exchanging'
              ? 'Connecting GitHub…'
              : status === 'connected'
                ? 'GitHub Connected'
                : 'Authorization Failed'}
          </span>
        </h1>
        <p>{message}</p>
        {githubLogin && (
          <p style={{ opacity: 0.75, fontSize: 13 }}>
            Authorized account: <strong>@{githubLogin}</strong>
          </p>
        )}
        <button
          className="button button-accent"
          type="button"
          onClick={() => navigate('/dashboard', { replace: true })}
        >
          <ArrowLeft size={15} /> Return to workspace
        </button>
      </div>
    </main>
  )
}
