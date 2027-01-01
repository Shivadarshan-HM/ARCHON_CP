import type { Link } from '../../../../phase1/model'

// Iterative Kosaraju traversal avoids recursion on long import chains.
export function cycles(edges: Link[]) {
  const forward = new Map<string, string[]>(),
    reverse = new Map<string, string[]>()
  for (const { source, target } of edges) {
    if (!forward.has(source)) forward.set(source, [])
    if (!reverse.has(target)) reverse.set(target, [])
    forward.get(source)!.push(target)
    reverse.get(target)!.push(source)
  }
  const seen = new Set<string>(),
    order: string[] = []
  for (const root of forward.keys()) {
    if (seen.has(root)) continue
    const stack = [{ node: root, next: 0 }]
    seen.add(root)
    while (stack.length) {
      const frame = stack[stack.length - 1]
      const child = forward.get(frame.node)?.[frame.next++]
      if (child === undefined) {
        order.push(frame.node)
        stack.pop()
      } else if (!seen.has(child)) {
        seen.add(child)
        stack.push({ node: child, next: 0 })
      }
    }
  }
  seen.clear()
  const groups = new Map<string, string[]>()
  for (const root of order.reverse()) {
    if (seen.has(root)) continue
    const stack = [root],
      members: string[] = []
    seen.add(root)
    while (stack.length) {
      const item = stack.pop()!
      members.push(item)
      for (const prev of reverse.get(item) ?? [])
        if (!seen.has(prev)) {
          stack.push(prev)
          seen.add(prev)
        }
    }
    if (members.length > 1 || forward.get(root)?.includes(root)) {
      members.sort()
      for (const member of members) groups.set(member, members)
    }
  }
  const emitted = new Set<string[]>()
  const result: { members: string[]; edge: Link }[] = []
  for (const edge of edges) {
    const group = groups.get(edge.source)
    if (group && group === groups.get(edge.target) && !emitted.has(group)) {
      emitted.add(group)
      result.push({ members: group, edge })
    }
  }
  return result
}
