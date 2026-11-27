import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Mail, RefreshCw } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const { resetPasswordForEmail, error: authError, clearError } = useAuth()
  const errorMessage = localError || authError

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    clearError()
    setSent(false)

    if (!email.trim()) {
      setLocalError('Please enter your account email address.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await resetPasswordForEmail(email)
      if (!error) {
        setSent(true)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-container">
      <div className="auth-glow" aria-hidden="true" />
      <div className="auth-card">
        <div className="auth-header">
          <Link to="/login" className="auth-logo-link" title="Return to sign in">
            <span className="auth-logo-mark">A</span>
            <span className="auth-logo-text">ARCHON</span>
          </Link>
          <span className="auth-kicker">PASSWORD RECOVERY</span>
          <h1 className="auth-title">Reset your password</h1>
          <p className="auth-subtitle">
            Enter your account email address and we will send you a secure link to reset your password.
          </p>
        </div>

        {errorMessage && (
          <div className="auth-alert is-error" role="alert">
            <AlertCircle size={16} />
            <span>{errorMessage}</span>
          </div>
        )}

        {sent ? (
          <div className="auth-alert is-success" role="status">
            <CheckCircle2 size={16} />
            <div>
              <strong>Recovery email dispatched!</strong>
              <p>
                If an account exists for <strong>{email}</strong>, check your inbox for password
                reset instructions.
              </p>
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label htmlFor="recovery-email">Email Address</label>
              <div className="auth-input-wrap">
                <Mail size={15} className="auth-input-icon" />
                <input
                  id="recovery-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="developer@example.com"
                  required
                  autoComplete="email"
                  disabled={submitting}
                />
              </div>
            </div>

            <button
              type="submit"
              className="button button-accent auth-submit-btn"
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <RefreshCw className="spin" size={15} />
                  <span>Sending recovery link…</span>
                </>
              ) : (
                <>
                  <span>Send Recovery Email</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>
        )}

        <div className="auth-footer">
          <p>
            Remember your credentials?{' '}
            <Link to="/login" className="auth-link-action">
              <ArrowLeft size={13} style={{ display: 'inline', marginRight: 4 }} />
              Back to Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
