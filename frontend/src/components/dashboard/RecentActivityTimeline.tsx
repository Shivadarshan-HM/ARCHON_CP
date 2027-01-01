import { Activity, ArrowRight, BookOpen, History } from 'lucide-react'
import type { WorkspaceActivityItem } from '../../types/api'

interface RecentActivityTimelineProps {
  items: WorkspaceActivityItem[]
  loading: boolean
  onOpenActivity: (item: WorkspaceActivityItem) => void
  onViewHistory: () => void
  formatRelative: (value: string) => string
  formatDate: (value: string) => string
}

export function RecentActivityTimeline({
  items,
  loading,
  onOpenActivity,
  onViewHistory,
  formatRelative,
  formatDate,
}: RecentActivityTimelineProps) {
  const visible = items.slice(0, 5)

  return (
    <section className="dash-panel" aria-labelledby="recent-activity-title">
      <div className="dash-card-header">
        <div className="dash-card-title-group">
          <History size={16} aria-hidden="true" />
          <h2 id="recent-activity-title">Recent Activity</h2>
        </div>

        <button
          type="button"
          className="dash-link-btn"
          onClick={onViewHistory}
        >
          <span>View History</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>

      {loading ? (
        <div style={{ padding: '18px 20px', display: 'grid', gap: 16 }}>
          {[0, 1, 2].map((idx) => (
            <div key={idx} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div className="dash-skeleton-line" style={{ width: 21, height: 21, borderRadius: 999 }} />
              <div style={{ flex: 1 }}>
                <div className="dash-skeleton-line" style={{ width: '58%', height: 12, marginBottom: 6 }} />
                <div className="dash-skeleton-line" style={{ width: '76%', height: 10 }} />
              </div>
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="dash-empty-box">
          <div className="dash-empty-icon" aria-hidden="true">
            <Activity size={18} />
          </div>
          <strong>No activity recorded</strong>
          <p>
            Completed repository analyses and generated documentation will appear in this timeline.
          </p>
        </div>
      ) : (
        <div className="dash-timeline">
          {visible.map((item) => (
            <button
              key={item.id}
              type="button"
              className="dash-timeline-item"
              title={formatDate(item.occurred_at)}
              onClick={() => onOpenActivity(item)}
            >
              <span className="dash-timeline-node" aria-hidden="true">
                {item.kind === 'documentation_generated' ? (
                  <BookOpen size={11} />
                ) : (
                  <span className="dash-timeline-dot" />
                )}
              </span>
              <div className="dash-timeline-body">
                <strong>{item.summary}</strong>
                <span>
                  {item.repository_name} · {formatRelative(item.occurred_at)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
