import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Lock,
  RefreshCw,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import {
  getRecoveryUrlError,
  MIN_PASSWORD_LENGTH,
  validateResetPasswordForm,
} from '../../utils/recoveryValidation'

const LOWER_RIGHT_PARTICLES = [
  { cx: 180, cy: 255, r: 1.5, opacity: 0.48 },
  { cx: 204, cy: 244, r: 1.2, opacity: 0.35 },
  { cx: 228, cy: 262, r: 1.7, opacity: 0.52 },
  { cx: 252, cy: 236, r: 1.3, opacity: 0.42 },
  { cx: 274, cy: 250, r: 1.9, opacity: 0.58 },
  { cx: 296, cy: 218, r: 1.4, opacity: 0.45 },
  { cx: 318, cy: 238, r: 1.6, opacity: 0.55 },
  { cx: 336, cy: 202, r: 1.2, opacity: 0.38 },
  { cx: 356, cy: 220, r: 1.8, opacity: 0.6 },
  { cx: 374, cy: 184, r: 1.3, opacity: 0.44 },
  { cx: 392, cy: 198, r: 2.0, opacity: 0.65 },
  { cx: 408, cy: 164, r: 1.4, opacity: 0.42 },
  { cx: 422, cy: 144, r: 1.7, opacity: 0.54 },
  { cx: 242, cy: 276, r: 1.1, opacity: 0.3 },
  { cx: 288, cy: 272, r: 1.4, opacity: 0.4 },
  { cx: 334, cy: 260, r: 1.5, opacity: 0.46 },
  { cx: 378, cy: 242, r: 1.2, opacity: 0.35 },
  { cx: 414, cy: 218, r: 1.6, opacity: 0.5 },
  { cx: 442, cy: 186, r: 1.3, opacity: 0.4 },
  { cx: 458, cy: 152, r: 1.8, opacity: 0.56 },
]

export function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const {
    session,
    loading: authLoading,
    updatePassword,
    error: authError,
    clearError,
  } = useAuth()
  const navigate = useNavigate()

  const urlRecoveryError = useMemo(
    () => getRecoveryUrlError(window.location.search, window.location.hash),
    [],
  )

  useEffect(() => {
    clearError()
  }, [clearError])

  useEffect(() => {
    if (!success) return
    const timer = window.setTimeout(() => {
      navigate('/dashboard', { replace: true })
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [success, navigate])

  const hasValidSession = Boolean(session) && !urlRecoveryError
  const sessionUnavailable = !authLoading && !hasValidSession && !success
  const liveMismatch =
    confirmPassword.length > 0 && password !== confirmPassword
  const meetsMinLength = password.length >= MIN_PASSWORD_LENGTH
  const errorMessage = localError || urlRecoveryError || authError

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting || success) return

    setLocalError(null)
    clearError()

    if (!hasValidSession) {
      setLocalError(
        urlRecoveryError ||
          'Your password recovery session is missing or expired. Request a new recovery email to continue.',
      )
      return
    }

    const validationError = validateResetPasswordForm(password, confirmPassword)
    if (validationError) {
      setLocalError(validationError)
      return
    }

    setSubmitting(true)
    try {
      const { error } = await updatePassword(password)
      if (!error) {
        setSuccess(true)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="forgot-shell">
      <div className="forgot-ambient-glow" aria-hidden="true" />
      <div className="forgot-ambient-glow-secondary" aria-hidden="true" />

      {/* Upper-left flowing green wave lines */}
      <svg
        className="forgot-wave forgot-wave-tl"
        viewBox="0 0 560 380"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="resetWaveTL1" x1="0" y1="0" x2="520" y2="300" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#b4d464" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#34d399" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="resetWaveTL2" x1="0" y1="40" x2="480" y2="340" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4ade80" stopOpacity="0.28" />
            <stop offset="65%" stopColor="#a3b85c" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M-40 42 C 95 22, 165 148, 295 126 C 390 110, 445 32, 540 16"
          stroke="url(#resetWaveTL1)"
          strokeWidth="1.35"
        />
        <path
          d="M-40 84 C 82 54, 152 192, 286 168 C 388 148, 448 74, 548 54"
          stroke="url(#resetWaveTL1)"
          strokeWidth="1.15"
        />
        <path
          d="M-30 130 C 78 96, 146 240, 280 212 C 394 188, 452 120, 535 104"
          stroke="url(#resetWaveTL2)"
          strokeWidth="1"
        />
        <path
          d="M-35 178 C 72 146, 148 286, 272 256 C 382 230, 434 166, 512 152"
          stroke="url(#resetWaveTL2)"
          strokeWidth="0.9"
          strokeOpacity="0.7"
        />
      </svg>

      {/* Lower-right curved green wave lines & dotted particle pattern */}
      <svg
        className="forgot-wave forgot-wave-br"
        viewBox="0 0 520 320"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="resetWaveBR1" x1="520" y1="310" x2="60" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#b4d464" stopOpacity="0.48" />
            <stop offset="55%" stopColor="#34d399" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="resetWaveBR2" x1="500" y1="280" x2="80" y2="120" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4ade80" stopOpacity="0.32" />
            <stop offset="60%" stopColor="#a3b85c" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M540 280 C 430 296, 360 172, 238 198 C 148 218, 92 288, 12 308"
          stroke="url(#resetWaveBR1)"
          strokeWidth="1.35"
        />
        <path
          d="M540 238 C 425 256, 355 134, 232 162 C 140 184, 88 250, 8 272"
          stroke="url(#resetWaveBR1)"
          strokeWidth="1.1"
        />
        <path
          d="M535 192 C 420 214, 348 94, 224 128 C 134 152, 82 214, 18 236"
          stroke="url(#resetWaveBR2)"
          strokeWidth="0.95"
        />
        <g>
          {LOWER_RIGHT_PARTICLES.map((dot, idx) => (
            <circle
              key={idx}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={idx % 2 === 0 ? '#b4d464' : '#4ade80'}
              fillOpacity={dot.opacity}
            />
          ))}
        </g>
      </svg>

      <main className="forgot-stage">
        <section className="forgot-card reset-card" aria-labelledby="reset-page-title">
          <div className="forgot-card-inner reset-card-inner">
            {/* Top-center ARCHON branding */}
            <header className="forgot-brand-header">
              <Link to="/login" className="forgot-brand-link" title="Return to sign in">
                <span className="forgot-brand-mark" aria-hidden="true">
                  A
                </span>
                <span className="forgot-brand-wordmark">ARCHON</span>
              </Link>
            </header>

            {/* Three-step password recovery indicator */}
            <nav className="forgot-steps reset-steps" aria-label="Password recovery progress">
              <ol className="forgot-steps-list">
                <li className="forgot-step is-completed">
                  <span className="forgot-step-circle" aria-hidden="true">
                    <Check size={15} strokeWidth={2.5} />
                  </span>
                  <span className="forgot-step-label">Request Link</span>
                </li>

                <li className="forgot-step-connector is-completed-line" aria-hidden="true" />

                <li
                  className={`forgot-step ${success ? 'is-completed' : 'is-active'}`}
                  aria-current={success ? undefined : 'step'}
                >
                  <span className="forgot-step-circle" aria-hidden="true">
                    {success ? <Check size={15} strokeWidth={2.5} /> : <Lock size={15} strokeWidth={2.3} />}
                  </span>
                  <span className="forgot-step-label">Reset Password</span>
                </li>

                <li
                  className={`forgot-step-connector ${
                    success ? 'is-completed-line' : 'is-active-edge'
                  }`}
                  aria-hidden="true"
                />

                <li
                  className={`forgot-step ${success ? 'is-active' : ''}`}
                  aria-current={success ? 'step' : undefined}
                >
                  <span className="forgot-step-circle" aria-hidden="true">
                    <Check size={15} strokeWidth={2.2} />
                  </span>
                  <span className="forgot-step-label">Complete</span>
                </li>
              </ol>
            </nav>

            {/* Heading and supporting text */}
            <div className="forgot-copy reset-copy">
              <h1 id="reset-page-title" className="reset-title">
                Choose a new password
              </h1>
              <p className="forgot-subtitle reset-subtitle">
                Enter a secure password with at least 6 characters to regain access to your
                workspace.
              </p>
            </div>

            <div className="forgot-form-container">
              {authLoading && (
                <div className="reset-session-status" role="status">
                  <RefreshCw size={16} className="spin" aria-hidden="true" />
                  <span>Validating password recovery session…</span>
                </div>
              )}

              {errorMessage && (
                <div className="forgot-alert is-error" role="alert">
                  <AlertCircle size={16} className="forgot-alert-icon" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {sessionUnavailable && !urlRecoveryError && !errorMessage && (
                <div className="forgot-alert is-error" role="alert">
                  <AlertCircle size={16} className="forgot-alert-icon" aria-hidden="true" />
                  <div>
                    <strong>Recovery session required</strong>
                    <p style={{ margin: '4px 0 0', fontSize: 12.5 }}>
                      Open the reset link from your email or request a new recovery link to update
                      your password.
                    </p>
                  </div>
                </div>
              )}

              {success ? (
                <div className="forgot-alert is-success" role="status">
                  <CheckCircle2 size={18} className="forgot-alert-icon" aria-hidden="true" />
                  <div className="forgot-success-body">
                    <strong>Password updated successfully</strong>
                    <p>Redirecting you into your ARCHON workspace…</p>
                  </div>
                </div>
              ) : (
                !authLoading && (
                  <form className="forgot-form" onSubmit={handleSubmit} noValidate>
                    <div className="forgot-field">
                      <label htmlFor="new-password" className="forgot-label">
                        New Password
                      </label>
                      <div className="forgot-input-wrap">
                        <Lock size={16} className="forgot-input-icon" aria-hidden="true" />
                        <input
                          id="new-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value)
                            if (localError) setLocalError(null)
                          }}
                          placeholder="Enter new password"
                          required
                          autoComplete="new-password"
                          disabled={submitting || sessionUnavailable}
                        />
                        <button
                          type="button"
                          className="reset-eye-btn"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                          disabled={submitting || sessionUnavailable}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="forgot-field">
                      <label htmlFor="confirm-new-password" className="forgot-label">
                        Confirm New Password
                      </label>
                      <div
                        className={`forgot-input-wrap ${liveMismatch ? 'is-invalid' : ''}`}
                      >
                        <Lock size={16} className="forgot-input-icon" aria-hidden="true" />
                        <input
                          id="confirm-new-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value)
                            if (localError) setLocalError(null)
                          }}
                          placeholder="Confirm new password"
                          required
                          autoComplete="new-password"
                          aria-invalid={liveMismatch}
                          disabled={submitting || sessionUnavailable}
                        />
                        <button
                          type="button"
                          className="reset-eye-btn"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={
                            showConfirmPassword
                              ? 'Hide confirm password'
                              : 'Show confirm password'
                          }
                          disabled={submitting || sessionUnavailable}
                        >
                          {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                      {liveMismatch && (
                        <span className="reset-field-error" role="status">
                          Passwords do not match.
                        </span>
                      )}
                    </div>

                    {/* Subtle password requirement panel */}
                    <div
                      className={`reset-requirement-panel ${meetsMinLength ? 'is-satisfied' : ''}`}
                    >
                      <Info size={15} className="reset-requirement-icon" aria-hidden="true" />
                      <span>Password must be at least 6 characters.</span>
                    </div>

                    {sessionUnavailable ? (
                      <Link
                        to="/forgot-password"
                        className="forgot-submit-btn reset-submit-btn"
                        style={{ textDecoration: 'none' }}
                      >
                        <span>Request New Recovery Email</span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                    ) : (
                      <button
                        type="submit"
                        className="forgot-submit-btn reset-submit-btn"
                        disabled={submitting}
                      >
                        {submitting ? (
                          <>
                            <RefreshCw className="spin" size={16} aria-hidden="true" />
                            <span>Updating Password…</span>
                          </>
                        ) : (
                          <>
                            <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                            <span>Update Password &amp; Enter Workspace</span>
                            <ArrowRight size={15} aria-hidden="true" />
                          </>
                        )}
                      </button>
                    )}
                  </form>
                )
              )}

              <div className="forgot-back-row">
                <Link to="/login" className="forgot-back-link">
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Return to Sign In</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
