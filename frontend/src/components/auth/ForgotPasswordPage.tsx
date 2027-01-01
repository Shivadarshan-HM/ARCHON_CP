import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  KeyRound,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const [submittedEmail, setSubmittedEmail] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const { resetPasswordForEmail, error: authError, clearError } = useAuth()
  const errorMessage = localError || authError

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    clearError()
    setSent(false)

    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setLocalError('Please enter your account email address.')
      return
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setLocalError('Please enter a valid email address.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await resetPasswordForEmail(trimmedEmail)
      if (!error) {
        setSubmittedEmail(trimmedEmail)
        setSent(true)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleResetForm = () => {
    setSent(false)
    setLocalError(null)
    clearError()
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
          <linearGradient id="forgotWaveTL1" x1="0" y1="0" x2="520" y2="300" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#b4d464" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#34d399" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="forgotWaveTL2" x1="0" y1="40" x2="480" y2="340" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4ade80" stopOpacity="0.28" />
            <stop offset="65%" stopColor="#a3b85c" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M-40 42 C 95 22, 165 148, 295 126 C 390 110, 445 32, 540 16"
          stroke="url(#forgotWaveTL1)"
          strokeWidth="1.35"
        />
        <path
          d="M-40 84 C 82 54, 152 192, 286 168 C 388 148, 448 74, 548 54"
          stroke="url(#forgotWaveTL1)"
          strokeWidth="1.15"
        />
        <path
          d="M-30 130 C 78 96, 146 240, 280 212 C 394 188, 452 120, 535 104"
          stroke="url(#forgotWaveTL2)"
          strokeWidth="1"
        />
        <path
          d="M-35 178 C 72 146, 148 286, 272 256 C 382 230, 434 166, 512 152"
          stroke="url(#forgotWaveTL2)"
          strokeWidth="0.9"
          strokeOpacity="0.7"
        />
        <path
          d="M-25 228 C 68 196, 152 326, 268 300 C 370 278, 418 220, 484 205"
          stroke="url(#forgotWaveTL2)"
          strokeWidth="0.8"
          strokeOpacity="0.45"
        />
      </svg>

      {/* Lower-right curved green wave lines & fine dotted particle pattern */}
      <svg
        className="forgot-wave forgot-wave-br"
        viewBox="0 0 520 320"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="forgotWaveBR1" x1="520" y1="310" x2="60" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#b4d464" stopOpacity="0.48" />
            <stop offset="55%" stopColor="#34d399" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="forgotWaveBR2" x1="500" y1="280" x2="80" y2="120" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4ade80" stopOpacity="0.32" />
            <stop offset="60%" stopColor="#a3b85c" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M540 280 C 430 296, 360 172, 238 198 C 148 218, 92 288, 12 308"
          stroke="url(#forgotWaveBR1)"
          strokeWidth="1.35"
        />
        <path
          d="M540 238 C 425 256, 355 134, 232 162 C 140 184, 88 250, 8 272"
          stroke="url(#forgotWaveBR1)"
          strokeWidth="1.1"
        />
        <path
          d="M535 192 C 420 214, 348 94, 224 128 C 134 152, 82 214, 18 236"
          stroke="url(#forgotWaveBR2)"
          strokeWidth="0.95"
        />
        <path
          d="M530 144 C 415 170, 340 58, 218 96 C 132 122, 90 178, 36 198"
          stroke="url(#forgotWaveBR2)"
          strokeWidth="0.85"
          strokeOpacity="0.65"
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
        <section className="forgot-card" aria-labelledby="forgot-page-title">
          <div className="forgot-card-inner">
            {/* Top-center ARCHON branding */}
            <header className="forgot-brand-header">
              <Link to="/login" className="forgot-brand-link" title="Return to sign in">
                <span className="forgot-brand-mark" aria-hidden="true">
                  A
                </span>
                <span className="forgot-brand-wordmark">ARCHON</span>
              </Link>
            </header>

            {/* Three-step recovery progress indicator */}
            <nav className="forgot-steps" aria-label="Password recovery progress">
              <ol className="forgot-steps-list">
                <li className="forgot-step is-active" aria-current="step">
                  <span className="forgot-step-circle" aria-hidden="true">
                    {sent ? <Check size={16} strokeWidth={2.4} /> : <Mail size={16} />}
                  </span>
                  <span className="forgot-step-label">Request Link</span>
                </li>

                <li className="forgot-step-connector is-active-edge" aria-hidden="true" />

                <li className="forgot-step">
                  <span className="forgot-step-circle" aria-hidden="true">
                    <KeyRound size={15} />
                  </span>
                  <span className="forgot-step-label">Reset Password</span>
                </li>

                <li className="forgot-step-connector" aria-hidden="true" />

                <li className="forgot-step">
                  <span className="forgot-step-circle" aria-hidden="true">
                    <CheckCircle2 size={15} />
                  </span>
                  <span className="forgot-step-label">Complete</span>
                </li>
              </ol>
            </nav>

            {/* Centered heading and supporting copy */}
            <div className="forgot-copy">
              <h1 id="forgot-page-title" className="forgot-title">
                Forgot your password?
              </h1>
              <p className="forgot-subtitle">
                No worries. Enter your account email and we’ll send you a secure link to reset your
                password.
              </p>
            </div>

            <div className="forgot-form-container">
              {errorMessage && (
                <div className="forgot-alert is-error" role="alert">
                  <AlertCircle size={16} className="forgot-alert-icon" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {sent ? (
                <div className="forgot-alert is-success" role="status">
                  <CheckCircle2 size={18} className="forgot-alert-icon" aria-hidden="true" />
                  <div className="forgot-success-body">
                    <strong>Recovery email sent</strong>
                    <p>
                      If an account is registered for <strong>{submittedEmail}</strong>, check your
                      inbox for your single-use password reset link.
                    </p>
                    <button
                      type="button"
                      className="forgot-resend-btn"
                      onClick={handleResetForm}
                    >
                      Send to a different email
                    </button>
                  </div>
                </div>
              ) : (
                <form className="forgot-form" onSubmit={handleSubmit} noValidate>
                  <div className="forgot-field">
                    <label htmlFor="recovery-email" className="forgot-label">
                      Email Address
                    </label>
                    <div className="forgot-input-wrap">
                      <Mail size={16} className="forgot-input-icon" aria-hidden="true" />
                      <input
                        id="recovery-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        required
                        autoComplete="email"
                        disabled={submitting}
                      />
                    </div>
                  </div>

                  <button type="submit" className="forgot-submit-btn" disabled={submitting}>
                    {submitting ? (
                      <>
                        <RefreshCw className="spin" size={16} aria-hidden="true" />
                        <span>Sending Recovery Email…</span>
                      </>
                    ) : (
                      <>
                        <Send size={15} aria-hidden="true" />
                        <span>Send Recovery Email</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="forgot-back-row">
                <Link to="/login" className="forgot-back-link">
                  <span aria-hidden="true">←</span>
                  <span>Back to Sign In</span>
                </Link>
              </div>
            </div>

            {/* Bottom security assurance panel */}
            <aside className="forgot-security-card" aria-label="Security information">
              <div className="forgot-security-icon-wrap" aria-hidden="true">
                <ShieldCheck size={19} />
              </div>
              <div className="forgot-security-copy">
                <h2>Secure &amp; Private</h2>
                <p>
                  The reset link is time-limited, single-use, and sent only to your registered
                  email.
                </p>
              </div>
            </aside>
          </div>
        </section>
      </main>
    </div>
  )
}
