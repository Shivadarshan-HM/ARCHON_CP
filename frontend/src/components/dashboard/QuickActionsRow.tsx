import {
  ArrowRight,
  BookOpen,
  Code2,
  MessageSquare,
  Network,
  Zap,
} from 'lucide-react'

interface QuickActionsRowProps {
  onAnalyze: () => void
  onGenerateDocs: () => void
  onAskArchon: () => void
  onExploreUniverse: () => void
}

export function QuickActionsRow({
  onAnalyze,
  onGenerateDocs,
  onAskArchon,
  onExploreUniverse,
}: QuickActionsRowProps) {
  const actions = [
    {
      id: 'analyze',
      title: 'Analyze Repository',
      description: 'Generate a full codebase analysis',
      icon: Code2,
      primary: true,
      onClick: onAnalyze,
    },
    {
      id: 'documentation',
      title: 'Generate Documentation',
      description: 'Create structured documentation',
      icon: BookOpen,
      primary: false,
      onClick: onGenerateDocs,
    },
    {
      id: 'ask',
      title: 'Ask ARCHON',
      description: 'Get answers about your codebase',
      icon: MessageSquare,
      primary: false,
      onClick: onAskArchon,
    },
    {
      id: 'universe',
      title: 'Explore System Universe',
      description: 'Visualize your architecture in 3D',
      icon: Network,
      primary: false,
      onClick: onExploreUniverse,
    },
  ]

  return (
    <section className="dash-quick-section" aria-labelledby="quick-actions-title">
      <div className="dash-quick-head">
        <Zap size={15} aria-hidden="true" />
        <h2 id="quick-actions-title">Quick Actions</h2>
      </div>

      <div className="dash-quick-grid">
        {actions.map((action) => {
          const Icon = action.icon
          return (
            <button
              key={action.id}
              type="button"
              className={`dash-quick-card ${action.primary ? 'is-primary' : ''}`}
              onClick={action.onClick}
            >
              <div className="dash-quick-icon" aria-hidden="true">
                <Icon size={16} />
              </div>
              <div className="dash-quick-copy">
                <strong>{action.title}</strong>
                <span>{action.description}</span>
              </div>
              <ArrowRight size={15} className="dash-quick-arrow" aria-hidden="true" />
            </button>
          )
        })}
      </div>
    </section>
  )
}
