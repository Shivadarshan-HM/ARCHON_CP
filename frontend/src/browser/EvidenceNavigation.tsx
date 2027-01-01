import { ArrowLeft } from 'lucide-react'

// On stacked layouts the source panel may be several screens below the selected row.
export function showDetails(button: HTMLButtonElement) {
  const section = button.closest('.evidence-view')
  requestAnimationFrame(() => {
    const back = section?.querySelector<HTMLButtonElement>('.evidence-back')
    if (!back?.offsetWidth) return
    back.focus({ preventScroll: true })
    back.closest('aside')?.scrollIntoView({ block: 'start' })
  })
}

export function BackToResults() {
  return (
    <button
      className="evidence-back"
      onClick={(event) => {
        const list = event.currentTarget
          .closest('.evidence-view')
          ?.querySelector('.evidence-results')
        const active =
          list?.querySelector<HTMLButtonElement>(':scope > button[aria-pressed="true"]') ??
          list?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
          list?.querySelector<HTMLButtonElement>('[data-origin="true"]') ??
          list?.querySelector<HTMLButtonElement>('button')
        active?.focus({ preventScroll: true })
        active?.scrollIntoView({ block: 'center' })
      }}
    >
      <ArrowLeft size={15} /> Back to results
    </button>
  )
}
