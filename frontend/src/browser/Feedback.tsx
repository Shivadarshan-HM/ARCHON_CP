import type { ReactNode } from 'react'
import { CircleAlert, CircleCheck, Info, SearchX, FolderSearch, X } from 'lucide-react'

const icons = {
  error: CircleAlert,
  success: CircleCheck,
  info: Info,
  empty: FolderSearch,
  search: SearchX,
}
type Props = {
  tone: keyof typeof icons
  title?: string
  children: ReactNode
  action?: ReactNode
  dismiss?: () => void
  dismissLabel?: string
  className?: string
  id?: string
  focusable?: boolean
}

export function Feedback({
  tone,
  title,
  children,
  action,
  dismiss,
  dismissLabel = 'Dismiss notification',
  className = '',
  id,
  focusable,
}: Props) {
  const Icon = icons[tone]
  return (
    <div
      id={id}
      className={'feedback ' + className}
      data-tone={tone}
      role={tone === 'error' ? 'alert' : tone === 'empty' ? undefined : 'status'}
      tabIndex={focusable ? -1 : undefined}
    >
      <Icon size={18} aria-hidden="true" />
      <div className="feedback-body">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
        {action && <div className="feedback-action">{action}</div>}
      </div>
      {dismiss && (
        <button
          type="button"
          className="feedback-close"
          aria-label={dismissLabel}
          onClick={dismiss}
        >
          <X size={16} />
        </button>
      )}
    </div>
  )
}
