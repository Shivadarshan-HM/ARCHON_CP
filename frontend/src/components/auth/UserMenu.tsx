import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, Github, LogOut, Unlink } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import {
  disconnectGitHubOAuth,
  getErrorMessage,
  getGitHubOAuthStatus,
  startGitHubOAuth,
} from '../../services/api'

export function UserMenu() {
  const { user, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [ghStatus, setGhStatus] = useState<{
    connected: boolean
    configured: boolean
    github_login: string | null
  } | null>(null)
  const [ghBusy, setGhBusy] = useState(false)
  const [ghError, setGhError] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (!open || !user) return
    let active = true
    void getGitHubOAuthStatus()
      .then((res) => {
        if (active) {
          setGhStatus({
            connected: res.connected,
            configured: res.configured && res.encryption_configured,
            github_login: res.github_login,
          })
          setGhError('')
        }
      })
      .catch(() => {
        if (active) setGhStatus(null)
      })
    return () => {
      active = false
    }
  }, [open, user])

  if (!user) return null

  const email = user.email || 'developer@archon'
  const initial = email[0].toUpperCase()

  const handleSignOut = async () => {
    setOpen(false)
    await signOut()
    navigate('/login', { replace: true })
  }

  const handleConnectGitHub = async () => {
    if (ghBusy) return
    setGhBusy(true)
    setGhError('')
    try {
      const { authorize_url } = await startGitHubOAuth(true)
      window.location.assign(authorize_url)
    } catch (err: unknown) {
      setGhError(getErrorMessage(err, 'GitHub OAuth could not be started.'))
      setGhBusy(false)
    }
  }

  const handleDisconnectGitHub = async () => {
    if (ghBusy) return
    setGhBusy(true)
    setGhError('')
    try {
      await disconnectGitHubOAuth()
      setGhStatus((prev) =>
        prev ? { ...prev, connected: false, github_login: null } : null,
      )
    } catch (err: unknown) {
      setGhError(getErrorMessage(err, 'Unable to disconnect GitHub.'))
    } finally {
      setGhBusy(false)
    }
  }

  return (
    <div className="user-menu-wrap" ref={menuRef}>
      <button
        type="button"
        className="user-menu-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="true"
        title={email}
      >
        <span className="user-menu-avatar">{initial}</span>
        <span className="user-menu-email">{email}</span>
        <ChevronDown size={13} className={`user-menu-chevron ${open ? 'is-open' : ''}`} />
      </button>

      {open && (
        <div className="user-menu-dropdown" role="menu">
          <div className="user-menu-header">
            <span className="user-menu-kicker">PERSONAL WORKSPACE</span>
            <strong className="user-menu-fullname" title={email}>
              {email}
            </strong>
            <span className="user-menu-tier">
              <span className="status-dot" aria-hidden="true" />
              <span>Multi-Tenant Auth Verified</span>
            </span>
          </div>

          <div className="user-menu-divider" />

          {ghStatus && (
            <>
              <div className="user-menu-header" style={{ paddingTop: 6, paddingBottom: 6 }}>
                <span className="user-menu-kicker">GITHUB PRIVATE REPOS</span>
                <span style={{ fontSize: 12, opacity: 0.85 }}>
                  {ghStatus.connected
                    ? `Connected${ghStatus.github_login ? ` (@${ghStatus.github_login})` : ''}`
                    : 'Not connected'}
                </span>
              </div>
              {ghStatus.connected ? (
                <button
                  type="button"
                  className="user-menu-item"
                  role="menuitem"
                  disabled={ghBusy}
                  onClick={() => void handleDisconnectGitHub()}
                >
                  <Unlink size={14} />
                  <span>Disconnect GitHub</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="user-menu-item"
                  role="menuitem"
                  disabled={ghBusy || !ghStatus.configured}
                  title={
                    ghStatus.configured
                      ? 'Connect your GitHub account for private repository access'
                      : 'GitHub OAuth is not configured on this server'
                  }
                  onClick={() => void handleConnectGitHub()}
                >
                  <Github size={14} />
                  <span>Connect GitHub</span>
                </button>
              )}
              {ghError && (
                <div style={{ padding: '4px 12px', fontSize: 11, color: '#f87171' }}>
                  {ghError}
                </div>
              )}
              <div className="user-menu-divider" />
            </>
          )}

          <button
            type="button"
            className="user-menu-item is-danger"
            role="menuitem"
            onClick={handleSignOut}
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      )}
    </div>
  )
}
