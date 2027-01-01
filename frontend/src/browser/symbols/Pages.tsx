export function Pages({
  name,
  count,
  size,
  page,
  move,
}: {
  name: string
  count: number
  size: number
  page: number
  move: (n: number) => void
}) {
  if (count <= size) return null
  return (
    <div className="symbol-pages">
      <button aria-label={'Previous ' + name} disabled={!page} onClick={() => move(page - 1)}>
        ‹
      </button>
      {page + 1} / {Math.ceil(count / size)}
      <button
        aria-label={'Next ' + name}
        disabled={(page + 1) * size >= count}
        onClick={() => move(page + 1)}
      >
        ›
      </button>
    </div>
  )
}
