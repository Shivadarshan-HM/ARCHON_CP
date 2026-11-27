import { useState, type FormEvent } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff, Lock, RefreshCw } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

export function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const { updatePassword, error: authError, clearError } = useAuth()
  const navigate = useNavigate()
  const errorMessage = localError || authError

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    clearError()

    if (!password || !confirmPassword) {
      setLocalError('Please fill in both password fields.')
      return
    }

    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.')
      return
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters long.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await updatePassword(password)
      if (!error) {
        setSuccess(true)
        setTimeout(() => {
          navigate('/dashboard', { replace: true })
        }, 2000)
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
          <div className="auth-logo-link">
            <span className="auth-logo-mark">A</span>
            <span className="auth-logo-text">ARCHON</span>
          </div>
          <span className="auth-kicker">SET NEW CREDENTIALS</span>
          <h1 className="auth-title">Choose a new password</h1>
          <p className="auth-subtitle">
            Enter a secure password with at least 6 characters to regain access to your workspace.
          </p>
        </div>

        {errorMessage && (
          <div className="auth-alert is-error" role="alert">
            <AlertCircle size={16} />
            <span>{errorMessage}</span>
          </div>
        )}

        {success ? (
          <div className="auth-alert is-success" role="status">
            <CheckCircle2 size={16} />
            <div>
              <strong>Password updated successfully!</strong>
              <p>Redirecting you to your ARCHON workspace…</p>
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label htmlFor="new-password">New Password</label>
              <div className="auth-input-wrap">
                <Lock size={15} className="auth-input-icon" />
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  autoComplete="new-password"
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="auth-field">
              <label htmlFor="confirm-new-password">Confirm New Password</label>
              <div className="auth-input-wrap">
                <Lock size={15} className="auth-input-icon" />
                <input
                  id="confirm-new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  autoComplete="new-password"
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
                  <span>Updating password…</span>
                </>
              ) : (
                <>
                  <span>Update Password & Enter Workspace</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>
        )}

        <div className="auth-footer">
          <p>
            <Link to="/login" className="auth-link-action">
              Return to Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
