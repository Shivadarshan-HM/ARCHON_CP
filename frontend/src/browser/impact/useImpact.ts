import { useMemo, useEffect, useState } from 'react'
import { walkImpact, type Item } from './model'

export function useImpact(starts: Item[], depth: number) {
  // Resolve small graphs in the same render as the selection. A large traversal
  // resumes in animation frames and is discarded when its target changes.
  const job = useMemo(() => {
    const first = walkImpact(starts, depth).next()
    return { starts, depth, immediate: first.done ? first.value : undefined }
  }, [starts, depth])
  const [done, finish] = useState<{
    job: typeof job
    value: ReturnType<typeof import('./model').impact>
  }>()
  useEffect(() => {
    if (job.immediate) return
    const walk = walkImpact(job.starts, job.depth)
    let frame = 0
    function next() {
      const begin = performance.now()
      do {
        const step = walk.next()
        if (step.done) {
          finish({ job, value: step.value })
          return
        }
      } while (performance.now() - begin < 7)
      frame = requestAnimationFrame(next)
    }
    next()
    return () => cancelAnimationFrame(frame)
  }, [job])
  const response = job.immediate ?? (done?.job === job ? done.value : undefined)
  const ready = !!response
  const { results, deeper } = response ?? { results: [], deeper: false }
  const tests = useMemo(
    () =>
      new Set(
        results
          .filter((r) =>
            /(?:^|\/)(?:tests?|__tests__|spec)\/|(?:\.test\.|\.spec\.|_test\.|\/test_)/i.test(
              r.item.path,
            ),
          )
          .map((r) => r.item.path),
      ),
    [results],
  )
  return { ready, results, deeper, tests }
}
