import { useEffect, useState } from 'react'
import { Github, Unlink, X } from 'lucide-react'
import {
  disconnectGitHubOAuth,
  getErrorMessage,
  getGitHubOAuthStatus,
  startGitHubOAuth,
} from '../../services/api'
import type { UsageSummaryResponse } from '../../types/api'

export type ActiveModalType = 'upgrade' | 'settings' | 'help' | null

interface WorkspaceModalsProps {
  activeModal: ActiveModalType
  onClose: () => void
  userEmail: string
  workspaceName: string
  usage: UsageSummaryResponse | null
}

export function WorkspaceModals({
  activeModal,
  onClose,
  userEmail,
  workspaceName,
  usage,
}: WorkspaceModalsProps) {
  const [ghStatus, setGhStatus] = useState<{
    connected: boolean
    configured: boolean
    github_login: string | null
  } | null>(null)
  const [ghBusy, setGhBusy] = useState(false)
  const [ghError, setGhError] = useState('')

  useEffect(() => {
    if (activeModal !== 'settings') return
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
  }, [activeModal])

  useEffect(() => {
    if (!activeModal) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeModal, onClose])

  if (!activeModal) return null

  const handleConnectGitHub = async () => {
    if (ghBusy) return
    setGhBusy(true)
    setGhError('')
    try {
      const { authorize_url } = await startGitHubOAuth(true)
      window.location.assign(authorize_url)
    } catch (err: unknown) {
      setGhError(getErrorMessage(err, 'Unable to start GitHub OAuth flow.'))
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
    <div
      className="dash-modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="dash-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dash-modal-title"
      >
        <div className="dash-modal-head">
          <h2 id="dash-modal-title">
            {activeModal === 'upgrade' && 'Plan & Monthly Quotas'}
            {activeModal === 'settings' && 'Workspace Settings'}
            {activeModal === 'help' && 'Help & Keyboard Shortcuts'}
          </h2>
          <button
            type="button"
            className="dash-icon-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={15} />
          </button>
        </div>

        {activeModal === 'upgrade' && (
          <>
            <div className="dash-modal-section">
              <strong>Current Monthly Quotas</strong>
              <p>
                Real-time quota enforcement is active on your ARCHON personal workspace.
              </p>
              {usage ? (
                <>
                  <div className="dash-modal-row">
                    <span>Repository Analyses</span>
                    <strong>
                      {usage.analyze_total} / {usage.limits.monthly_analyze_limit}
                    </strong>
                  </div>
                  <div className="dash-modal-row">
                    <span>Documentation Generations</span>
                    <strong>
                      {usage.documentation_total} / {usage.limits.monthly_documentation_limit}
                    </strong>
                  </div>
                  <div className="dash-modal-row">
                    <span>Ask ARCHON Queries</span>
                    <strong>
                      {usage.ask_total} / {usage.limits.monthly_ask_limit}
                    </strong>
                  </div>
                  <div className="dash-modal-row">
                    <span>Total AI Tokens Used</span>
                    <strong>{usage.total_tokens.toLocaleString()}</strong>
                  </div>
                </>
              ) : (
                <p>Usage quota details are currently unavailable.</p>
              )}
            </div>
            <div className="dash-modal-section">
              <strong>Need higher workspace limits?</strong>
              <p>
                Paid billing upgrades are managed by your ARCHON administrator via monthly quota
                configuration. Contact workspace support to request a quota increase.
              </p>
            </div>
          </>
        )}

        {activeModal === 'settings' && (
          <>
            <div className="dash-modal-section">
              <strong>Account &amp; Workspace</strong>
              <div className="dash-modal-row">
                <span>Workspace</span>
                <strong>{workspaceName}</strong>
              </div>
              <div className="dash-modal-row">
                <span>Signed-in Email</span>
                <strong>{userEmail}</strong>
              </div>
            </div>

            <div className="dash-modal-section">
              <strong>GitHub Private Repositories</strong>
              <p>
                {ghStatus
                  ? ghStatus.connected
                    ? `Connected as ${ghStatus.github_login ? `@${ghStatus.github_login}` : 'GitHub user'}. Private repository tokens are encrypted at rest.`
                    : 'Connect GitHub OAuth to analyze private repositories from your workspace.'
                  : 'Checking GitHub OAuth status…'}
              </p>
              {ghError && <p style={{ color: '#fca5a5' }}>{ghError}</p>}
              {ghStatus && (
                <div>
                  {ghStatus.connected ? (
                    <button
                      type="button"
                      className="dash-danger-btn"
                      disabled={ghBusy}
                      onClick={() => void handleDisconnectGitHub()}
                    >
                      <Unlink size={14} />
                      <span>Disconnect GitHub</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="dash-secondary-btn"
                      disabled={ghBusy || !ghStatus.configured}
                      onClick={() => void handleConnectGitHub()}
                    >
                      <Github size={14} />
                      <span>
                        {ghStatus.configured
                          ? 'Connect GitHub Account'
                          : 'GitHub OAuth Not Configured'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {activeModal === 'help' && (
          <>
            <div className="dash-modal-section">
              <strong>Keyboard Shortcuts</strong>
              <div className="dash-modal-row">
                <span>Focus Workspace Search</span>
                <kbd className="dash-kbd">Ctrl + K</kbd>
              </div>
              <div className="dash-modal-row">
                <span>Close Popovers &amp; Modals</span>
                <kbd className="dash-kbd">Esc</kbd>
              </div>
            </div>
            <div className="dash-modal-section">
              <strong>Workflow Tips</strong>
              <p>
                1. Paste a GitHub repository URL into Analyze a Repository to build an AST-backed
                architecture snapshot.
                <br />
                2. Open any repository row to launch System Universe 3D, Documentation Wiki, or Ask
                ARCHON with line-level source citations.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
