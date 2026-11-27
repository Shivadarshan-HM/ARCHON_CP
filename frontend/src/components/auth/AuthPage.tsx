import { useState, type FormEvent, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import gsap from 'gsap'
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { ArchonAuth3DScene } from './ArchonAuth3DScene'

interface AuthPageProps {
  initialMode?: 'login' | 'signup'
}

export function AuthPage({ initialMode = 'login' }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [verificationSent, setVerificationSent] = useState(false)

  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false,
  )

  const formScopeRef = useRef<HTMLDivElement | null>(null)

  const {
    user,
    error: authError,
    clearError,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
  } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/dashboard'

  // If already logged in, redirect
  useEffect(() => {
    if (user) {
      navigate(from, { replace: true })
    }
  }, [user, navigate, from])

  // Track reduced-motion & compact viewport breakpoints cleanly
  useEffect(() => {
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const compactMq = window.matchMedia('(max-width: 767px)')

    const updateMotion = () => setReducedMotion(motionMq.matches)
    const updateCompact = () => setIsCompactViewport(compactMq.matches)

    motionMq.addEventListener('change', updateMotion)
    compactMq.addEventListener('change', updateCompact)

    return () => {
      motionMq.removeEventListener('change', updateMotion)
      compactMq.removeEventListener('change', updateCompact)
    }
  }, [])

  // Restrained one-time GSAP entrance sequence for the right-side authentication interface
  useEffect(() => {
    if (!formScopeRef.current || reducedMotion) return

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        defaults: { ease: 'power3.out', duration: 0.48, clearProps: 'transform,opacity' },
      })

      tl.from('[data-auth-anim="logo"]', { opacity: 0, y: 10 }, 0.08)
        .from('[data-auth-anim="eyebrow"]', { opacity: 0, y: 8 }, 0.16)
        .from('[data-auth-anim="heading-line"]', { opacity: 0, y: 12, stagger: 0.08 }, 0.22)
        .from('[data-auth-anim="desc"]', { opacity: 0, y: 8 }, 0.34)
        .from('[data-auth-anim="tabs"]', { opacity: 0, y: 8 }, 0.4)
        .from('[data-auth-anim="google"]', { opacity: 0, y: 8 }, 0.46)
        .from('[data-auth-anim="divider"]', { opacity: 0 }, 0.5)
        .from('[data-auth-anim="fields"]', { opacity: 0, y: 8 }, 0.54)
        .from('[data-auth-anim="submit"]', { opacity: 0, y: 8 }, 0.6)
        .from('[data-auth-anim="footer"]', { opacity: 0, y: 6 }, 0.66)
    }, formScopeRef)

    return () => ctx.revert()
  }, [reducedMotion])

  const errorMessage = localError || authError

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    clearError()
    setVerificationSent(false)

    if (!email.trim() || !password) {
      setLocalError('Please fill in all required fields.')
      return
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setLocalError('Passwords do not match.')
      return
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters long.')
      return
    }

    setSubmitting(true)
    try {
      if (mode === 'login') {
        const { error } = await signInWithEmail(email, password)
        if (!error) {
          navigate(from, { replace: true })
        }
      } else {
        const { error, needsEmailVerification } = await signUpWithEmail(email, password)
        if (!error) {
          if (needsEmailVerification) {
            setVerificationSent(true)
          } else {
            navigate(from, { replace: true })
          }
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setLocalError(null)
    clearError()
    setGoogleLoading(true)
    try {
      await signInWithGoogle()
    } finally {
      setGoogleLoading(false)
    }
  }

  return (
    <div className="auth-split-shell">
      {/* Subtle architectural background grid & ambient curves */}
      <div className="auth-split-bg-grid" aria-hidden="true" />
      <div className="auth-split-ambient-glow" aria-hidden="true" />
      <svg
        className="auth-split-bg-arcs"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M -120 260 Q 160 120 340 -60"
          stroke="rgba(163, 230, 53, 0.22)"
          strokeWidth="1"
        />
        <path
          d="M 1080 960 Q 1300 780 1520 560"
          stroke="rgba(163, 230, 53, 0.20)"
          strokeWidth="1"
        />
        <path
          d="M -60 760 Q 240 890 560 880"
          stroke="rgba(163, 230, 53, 0.14)"
          strokeWidth="1"
        />
      </svg>

      <div className="auth-split-grid">
        {/* LEFT COLUMN — Cinematic Real 3D Layered ARCHON Assembly */}
        <div className="auth-visual-col">
          <ArchonAuth3DScene reducedMotion={reducedMotion} compact={isCompactViewport} />
        </div>

        {/* RIGHT COLUMN — Clean Functional Authentication Interface */}
        <div className="auth-form-col" ref={formScopeRef}>
          <div className="auth-form-inner">
            {/* Brand Header */}
            <div className="auth-split-header">
              <div data-auth-anim="logo">
                <Link to="/landing" className="auth-split-logo" title="Return to ARCHON overview">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M12 3L3 20H8.2L12 12.6L15.8 20H21L12 3Z"
                      fill="#b4d464"
                    />
                  </svg>
                  <span className="auth-split-wordmark">ARCHON</span>
                </Link>
              </div>

              <span className="auth-split-kicker" data-auth-anim="eyebrow">
                PERSONAL ARCHITECTURAL WORKSPACE
              </span>

              <h1 className="auth-split-title">
                <span className="auth-split-title-line" data-auth-anim="heading-line">
                  {mode === 'login' ? (
                    <>
                      Sign in to your{' '}
                      <span className="auth-split-title-accent" data-auth-anim="heading-line">
                        workspace
                      </span>
                    </>
                  ) : (
                    <>
                      Create your{' '}
                      <span className="auth-split-title-accent" data-auth-anim="heading-line">
                        workspace
                      </span>
                    </>
                  )}
                </span>
              </h1>

              <p className="auth-split-subtitle" data-auth-anim="desc">
                {mode === 'login'
                  ? 'Access private repository analyses, architecture maps, and knowledge wikis.'
                  : 'Start analyzing codebases with multi-tenant private repository storage.'}
              </p>
            </div>

            {/* Mode Tabs */}
            <div className="auth-split-tabs" role="tablist" data-auth-anim="tabs">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`auth-split-tab ${mode === 'login' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('login')
                  setLocalError(null)
                  clearError()
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={`auth-split-tab ${mode === 'signup' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('signup')
                  setLocalError(null)
                  clearError()
                }}
              >
                Create Account
              </button>
            </div>

            {/* Error notification */}
            {errorMessage && (
              <div className="auth-alert is-error" role="alert">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Verification Sent notification */}
            {verificationSent && (
              <div className="auth-alert is-success" role="status">
                <CheckCircle2 size={16} />
                <div>
                  <strong>Verification email sent!</strong>
                  <p>Check your inbox for a confirmation link to activate your personal workspace.</p>
                </div>
              </div>
            )}

            {/* Google OAuth Button */}
            <div data-auth-anim="google">
              <button
                type="button"
                className="auth-split-google-btn"
                onClick={handleGoogleSignIn}
                disabled={googleLoading || submitting}
              >
                {googleLoading ? (
                  <RefreshCw className="spin" size={16} />
                ) : (
                  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                )}
                <span>{mode === 'login' ? 'Sign in with Google' : 'Sign up with Google'}</span>
              </button>
            </div>

            {/* Divider */}
            <div className="auth-split-divider" data-auth-anim="divider">
              <span>OR CONTINUE WITH EMAIL</span>
            </div>

            {/* Email & Password Form */}
            <form className="auth-split-form" onSubmit={handleSubmit} noValidate>
              <div className="auth-split-fields" data-auth-anim="fields">
                <div className="auth-split-field">
                  <label htmlFor="auth-email">Email Address</label>
                  <div className="auth-split-input-wrap">
                    <Mail size={15} className="auth-split-input-icon" />
                    <input
                      id="auth-email"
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

                <div className="auth-split-field">
                  <div className="auth-field-row">
                    <label htmlFor="auth-password">Password</label>
                    {mode === 'login' && (
                      <Link to="/forgot-password" className="auth-split-forgot">
                        Forgot password?
                      </Link>
                    )}
                  </div>
                  <div className="auth-split-input-wrap">
                    <Lock size={15} className="auth-split-input-icon" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      required
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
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

                {mode === 'signup' && (
                  <div className="auth-split-field">
                    <label htmlFor="auth-confirm-password">Confirm Password</label>
                    <div className="auth-split-input-wrap">
                      <Lock size={15} className="auth-split-input-icon" />
                      <input
                        id="auth-confirm-password"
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
                )}
              </div>

              <div data-auth-anim="submit">
                <button
                  type="submit"
                  className="auth-split-submit-btn"
                  disabled={submitting || googleLoading}
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="spin" size={15} />
                      <span>{mode === 'login' ? 'Signing in…' : 'Creating account…'}</span>
                    </>
                  ) : (
                    <>
                      <span>{mode === 'login' ? 'Sign In to ARCHON' : 'Create Personal Workspace'}</span>
                      <ArrowRight size={15} />
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Footer */}
            <div className="auth-split-footer" data-auth-anim="footer">
              <p>
                {mode === 'login' ? "Don't have a personal account yet?" : 'Already have an account?'}{' '}
                <button
                  type="button"
                  className="auth-link-action"
                  onClick={() => {
                    setMode(mode === 'login' ? 'signup' : 'login')
                    setLocalError(null)
                    clearError()
                  }}
                >
                  {mode === 'login' ? 'Create an account' : 'Sign in'}
                </button>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
