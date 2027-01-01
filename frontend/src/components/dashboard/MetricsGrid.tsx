import { BarChart3, BookOpen, Layers } from 'lucide-react'
import type { ReactNode } from 'react'
import type { WorkspaceSummary } from '../../types/api'

interface MetricsGridProps {
  summary: WorkspaceSummary | null
  loading: boolean
}

function MetricSpark({ points, id }: { points: number[]; id: string }) {
  const width = 68
  const height = 28
  const max = Math.max(...points, 1)
  const coords = points.map((val, idx) => {
    const x = (idx / Math.max(points.length - 1, 1)) * width
    const y = height - 4 - (val / max) * (height - 8)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const linePath = `M ${coords.join(' L ')}`
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`

  return (
    <svg
      className="dash-metric-spark"
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B8F34A" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#B8F34A" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#spark-${id})`} />
      <path d={linePath} stroke="#B8F34A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function buildDailySeries(dates: string[]): number[] {
  const days = 7
  const buckets = new Array<number>(days).fill(0)
  const now = Date.now()
  const dayMs = 86_400_000
  for (const iso of dates) {
    const ts = new Date(iso).getTime()
    if (Number.isNaN(ts)) continue
    const diffDays = Math.floor((now - ts) / dayMs)
    if (diffDays >= 0 && diffDays < days) {
      buckets[days - 1 - diffDays] += 1
    }
  }
  return buckets
}

export function MetricsGrid({ summary, loading }: MetricsGridProps) {
  if (loading) {
    return (
      <section className="dash-metrics-grid" aria-label="Loading workspace metrics">
        {[0, 1, 2].map((idx) => (
          <div className="dash-metric-card" key={idx}>
            <div className="dash-metric-left" style={{ width: '100%' }}>
              <div className="dash-skeleton-line" style={{ width: 40, height: 40, borderRadius: 10 }} />
              <div style={{ flex: 1 }}>
                <div className="dash-skeleton-line" style={{ width: '55%', height: 12, marginBottom: 8 }} />
                <div className="dash-skeleton-line" style={{ width: '32%', height: 22 }} />
              </div>
            </div>
          </div>
        ))}
      </section>
    )
  }

  const repos = summary?.repositories ?? []
  const activity = summary?.recent_activity ?? []

  const repoDates = repos.map((r) => r.analyzed_at)
  const snapshotDates = activity
    .filter((a) => a.kind === 'analysis_completed')
    .map((a) => a.occurred_at)
  const docDates = activity
    .filter((a) => a.kind === 'documentation_generated')
    .map((a) => a.occurred_at)

  const cards: {
    id: string
    icon: ReactNode
    label: string
    value: number
    note: string | null
    series: number[]
    hasSeries: boolean
  }[] = [
    {
      id: 'repos',
      icon: <Layers size={17} />,
      label: 'Repositories',
      value: summary?.unique_repository_count ?? 0,
      note:
        (summary?.unique_repository_count ?? 0) > 0
          ? `${repos.filter((r) => r.analysis_status === 'completed').length} analyzed`
          : null,
      series: buildDailySeries(repoDates),
      hasSeries: repoDates.length > 0,
    },
    {
      id: 'snapshots',
      icon: <BarChart3 size={17} />,
      label: 'Analysis Snapshots',
      value: summary?.analysis_snapshot_count ?? 0,
      note:
        (summary?.analysis_snapshot_count ?? 0) > 0
          ? 'Persisted'
          : null,
      series: buildDailySeries(snapshotDates),
      hasSeries: snapshotDates.length > 0,
    },
    {
      id: 'docs',
      icon: <BookOpen size={17} />,
      label: 'Documentation Projects',
      value: summary?.documentation_project_count ?? 0,
      note:
        (summary?.documentation_project_count ?? 0) > 0
          ? 'Generated'
          : '—',
      series: buildDailySeries(docDates),
      hasSeries: docDates.length > 0,
    },
  ]

  return (
    <section className="dash-metrics-grid" aria-label="Workspace metrics">
      {cards.map((card) => (
        <article className="dash-metric-card" key={card.id}>
          <div className="dash-metric-left">
            <div className="dash-metric-icon" aria-hidden="true">
              {card.icon}
            </div>
            <div>
              <span className="dash-metric-label">{card.label}</span>
              <div className="dash-metric-val-row">
                <strong className="dash-metric-value">
                  {card.value.toLocaleString()}
                </strong>
                {card.note && (
                  <span
                    className={`dash-metric-note ${
                      card.value > 0 ? 'is-positive' : ''
                    }`}
                  >
                    {card.note}
                  </span>
                )}
              </div>
            </div>
          </div>

          {card.hasSeries && <MetricSpark id={card.id} points={card.series} />}
        </article>
      ))}
    </section>
  )
}
