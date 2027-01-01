import {
  BookOpen,
  Boxes,
  FolderGit2,
  HelpCircle,
  History,
  Home,
  MessageSquare,
  Network,
  Settings,
  X,
  Zap,
} from 'lucide-react'
import type { UsageSummaryResponse } from '../../types/api'

export type DashboardSection =
  | 'home'
  | 'repositories'
  | 'history'
  | 'documentation'
  | 'new-analysis'

interface DashboardSidebarProps {
  section: DashboardSection
  mobileOpen: boolean
  onCloseMobile: () => void
  onNavigateSection: (path: string) => void
  onLaunchSystemUniverse: () => void
  onLaunchAskArchon: () => void
  usage: UsageSummaryResponse | null
  usageLoading: boolean
  usageError: boolean
  onOpenUpgrade: () => void
  onOpenSettings: () => void
  onOpenHelp: () => void
}

export function DashboardSidebar({
  section,
  mobileOpen,
  onCloseMobile,
  onNavigateSection,
  onLaunchSystemUniverse,
  onLaunchAskArchon,
  usage,
  usageLoading,
  usageError,
  onOpenUpgrade,
  onOpenSettings,
  onOpenHelp,
}: DashboardSidebarProps) {
  const periodLabel = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
  }).format(new Date())

  const navItems: {
    id: string
    label: string
    icon: typeof Home
    active: boolean
    onClick: () => void
  }[] = [
    {
      id: 'home',
      label: 'Overview',
      icon: Home,
      active: section === 'home',
      onClick: () => onNavigateSection('/dashboard'),
    },
    {
      id: 'repositories',
      label: 'Repositories',
      icon: FolderGit2,
      active: section === 'repositories',
      onClick: () => onNavigateSection('/dashboard/repositories'),
    },
    {
      id: 'history',
      label: 'Analysis History',
      icon: History,
      active: section === 'history',
      onClick: () => onNavigateSection('/dashboard/history'),
    },
    {
      id: 'documentation',
      label: 'Documentation',
      icon: BookOpen,
      active: section === 'documentation',
      onClick: () => onNavigateSection('/dashboard/documentation'),
    },
    {
      id: 'universe',
      label: 'System Universe',
      icon: Network,
      active: false,
      onClick: onLaunchSystemUniverse,
    },
    {
      id: 'ask',
      label: 'Ask ARCHON',
      icon: MessageSquare,
      active: false,
      onClick: onLaunchAskArchon,
    },
  ]

  const meters = usage
    ? [
        {
          label: 'Analyses',
          used: usage.analyze_total,
          limit: usage.limits.monthly_analyze_limit,
        },
        {
          label: 'Documentation',
          used: usage.documentation_total,
          limit: usage.limits.monthly_documentation_limit,
        },
        {
          label: 'Ask ARCHON',
          used: usage.ask_total,
          limit: usage.limits.monthly_ask_limit,
        },
      ]
    : []

  return (
    <>
      {mobileOpen && (
        <div
          className="dash-sidebar-backdrop"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside
        className={`dash-sidebar ${mobileOpen ? 'is-open' : ''}`}
        aria-label="Workspace navigation"
      >
        <div className="dash-sidebar-brand-row">
          <button
            className="dash-brand"
            type="button"
            onClick={() => {
              onNavigateSection('/dashboard')
              onCloseMobile()
            }}
            aria-label="ARCHON workspace home"
          >
            <span className="dash-brand-mark" aria-hidden="true">
              A
            </span>
            <span>ARCHON</span>
          </button>

          <button
            type="button"
            className="dash-mobile-close"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className="dash-sidebar-section-label">Workspace</div>
        <nav className="dash-nav" aria-label="Workspace pages">
          {navItems.map(({ id, label, icon: Icon, active, onClick }) => (
            <button
              key={id}
              type="button"
              className={`dash-nav-item ${active ? 'is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                onClick()
                onCloseMobile()
              }}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="dash-usage-box">
          <div className="dash-usage-header">
            <span>Usage</span>
            <span className="dash-usage-period">({periodLabel})</span>
          </div>

          {usageLoading && (
            <div className="dash-usage-meters" aria-label="Loading usage quotas">
              {[0, 1, 2].map((idx) => (
                <div key={idx}>
                  <div
                    className="dash-skeleton-line"
                    style={{ height: 11, width: '72%', marginBottom: 6 }}
                  />
                  <div className="dash-skeleton-line" style={{ height: 4, width: '100%' }} />
                </div>
              ))}
            </div>
          )}

          {!usageLoading && usageError && (
            <p className="dash-usage-error">Monthly usage metrics unavailable.</p>
          )}

          {!usageLoading && !usageError && usage && (
            <div className="dash-usage-meters">
              {meters.map((meter) => {
                const pct =
                  meter.limit > 0
                    ? Math.min(100, Math.round((meter.used / meter.limit) * 100))
                    : 0
                const toneClass =
                  pct >= 100 ? 'is-full' : pct >= 80 ? 'is-warn' : ''
                return (
                  <div key={meter.label}>
                    <div className="dash-usage-meter-top">
                      <span>{meter.label}</span>
                      <strong>
                        {meter.used}
                        <small> / {meter.limit}</small>
                      </strong>
                    </div>
                    <div
                      className="dash-usage-track"
                      role="progressbar"
                      aria-label={`${meter.label} monthly usage`}
                      aria-valuenow={meter.used}
                      aria-valuemin={0}
                      aria-valuemax={meter.limit}
                    >
                      <div
                        className={`dash-usage-fill ${toneClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <button
            type="button"
            className="dash-upgrade-btn"
            onClick={() => {
              onOpenUpgrade()
              onCloseMobile()
            }}
          >
            <Zap size={14} aria-hidden="true" />
            <span>Upgrade Plan</span>
          </button>
        </div>

        <div className="dash-sidebar-utilities">
          <button
            type="button"
            className="dash-utility-btn"
            onClick={() => {
              onOpenSettings()
              onCloseMobile()
            }}
          >
            <Settings size={15} aria-hidden="true" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            className="dash-utility-btn"
            onClick={() => {
              onOpenHelp()
              onCloseMobile()
            }}
          >
            <HelpCircle size={15} aria-hidden="true" />
            <span>Help &amp; Feedback</span>
          </button>
        </div>
      </aside>
    </>
  )
}

export { Boxes }
