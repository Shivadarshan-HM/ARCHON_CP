import { ChevronLeft, ChevronRight } from 'lucide-react'
export function Pager({
  what,
  index,
  total,
  size,
  move,
}: {
  what: string
  index: number
  total: number
  size: number
  move: (n: number) => void
}) {
  const start = Math.floor(index / size) * size
  return total > size ? (
    <div className="api-controls">
      <button aria-label={'Previous ' + what} disabled={!start} onClick={() => move(start - size)}>
        <ChevronLeft />
      </button>
      {start + 1}&ndash;{Math.min(total, start + size)} / {total}
      <button
        aria-label={'Next ' + what}
        disabled={start + size >= total}
        onClick={() => move(start + size)}
      >
        <ChevronRight />
      </button>
    </div>
  ) : null
}
