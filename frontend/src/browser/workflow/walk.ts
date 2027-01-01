import type { Entity } from '../data/model'
import type { Usage } from '../engine/dataFacts'
import type { Finding } from '../engine/types'
import { label, type Entry, type Link } from '../symbols/model'
import { matchReason } from '../http/links'
import type { Start, workflows } from './model'

export type Step = {
  id: number
  depth: number
  title: string
  path: string
  line: number
  kind: 'route' | 'function' | 'request' | 'variable' | 'unknown' | 'model'
  reason?: string
  schema?: { path: string; line: number }
  entry?: Entry
  link?: Link
  parent?: Step
  children: Step[]
  revisit?: Step
  cycle?: boolean
}

// Breadth first traversal gives each definition one expandable occurrence.
// Additional call sites point to that occurrence without copying its subtree.
export function buildWalk(
  start: Start,
  evidence: Map<Entry, Finding[]>,
  links?: ReturnType<typeof workflows>['links'],
) {
  const steps: Step[] = []
  const seen = new Map<Entry, Step>()
  function add(
    parent: Step | undefined,
    fields: Pick<Step, 'title' | 'line' | 'path' | 'kind' | 'entry' | 'link'>,
  ) {
    const node: Step = {
      ...fields,
      id: steps.length,
      depth: parent ? parent.depth + 1 : 0,
      parent,
      children: [],
    }
    parent?.children.push(node)
    steps.push(node)
    if (node.entry) {
      const prior = seen.get(node.entry)
      if (prior) {
        node.revisit = prior
        for (let a = parent; a; a = a.parent)
          if (a === prior) {
            node.cycle = true
            break
          }
      } else seen.set(node.entry, node)
    }
    return node
  }
  const route = start.route
    ? add(undefined, { kind: 'route', title: start.title, path: start.path, line: start.line })
    : undefined
  function fn(parent: Step | undefined, e: Entry, link?: Link) {
    return add(parent, {
      kind: 'function',
      entry: e,
      path: e.path,
      line: e.line,
      title: label(e) + '()',
      link,
    })
  }
  if (start.entry) fn(route, start.entry)
  for (let i = 0; i < steps.length; i++) {
    const node = steps[i],
      entry = node.entry
    if (!entry || node.revisit) continue
    const facts = evidence.get(entry) ?? []
    const requests = new Set(facts.filter((f) => f.kind === 'request').map((f) => f.line))
    const rows: {
      line: number
      fact?: Finding
      link?: Link
      operation?: { entity: Entity; usage: Usage }
    }[] = facts.map((f) => ({
      line: f.line!,
      fact: f,
    }))
    for (const operation of links?.database.get(entry) ?? [])
      rows.push({ line: operation.usage.line, operation })
    for (const link of entry.outgoing) {
      if (!link.target && link.site.name === 'fetch' && requests.has(link.site.line)) continue
      rows.push({ link, line: link.site.line })
    }
    for (const { link, fact, line, operation } of rows.sort((a, b) => a.line - b.line)) {
      if (operation) {
        const { entity, usage } = operation
        const op = add(node, {
          kind: 'model',
          path: usage.path,
          line: usage.line,
          title: usage.operation + ' · ' + entity.name,
        })
        op.schema = { path: entity.path, line: entity.line }
      } else if (fact) {
        const step = add(node, {
          kind: fact.kind === 'request' ? 'request' : 'variable',
          title: fact.label,
          path: fact.path,
          line,
        })
        const match = links?.requests.get(fact)
        if (match) {
          step.reason = matchReason(match)
          const route = match.route
          if (route) {
            const next = add(step, {
              kind: 'route',
              path: route.path,
              line: route.line!,
              title: route.label,
            })
            next.reason = step.reason
            const handler =
              route.owner === undefined ? undefined : links?.byFile.get(route.path)?.[route.owner]
            if (handler) fn(next, handler)
          }
        }
      } else if (link?.target) fn(node, link.target, link)
      else if (link)
        add(node, { kind: 'unknown', title: link.site.name + '()', link, line, path: entry.path })
    }
  }
  return steps
}
export function ancestors(node: Step) {
  const path: Step[] = []
  for (let n: Step | undefined = node; n; n = n.parent) path.push(n)
  return path.reverse()
}
export function explanation(node: Step) {
  if (node.cycle)
    return (
      'This call returns to ' + node.title + ' on the current path. The walkthrough stops here.'
    )
  if (node.revisit)
    return 'Another path also reaches this definition. Open its first occurrence to explore further.'
  if (node.kind === 'model')
    return 'Possible database operation matched to a unique model or table name. Check the call and schema.'
  if (node.kind === 'request' && node.reason) return node.reason
  if (node.kind === 'route')
    return node.children.length
      ? 'This route points to ' + node.children[0].title + ' as a possible handler.'
      : 'Handler unknown. No unique handler was found for this route.'
  if (node.kind === 'unknown') return 'ARCHON could not match this call to a unique definition.'
  if (node.kind === 'variable')
    return 'Reads the environment variable ' + node.title + '. Its value is hidden.'
  if (node.kind === 'request')
    return (
      'The code contains a ' +
      node.title.split(' ')[0] +
      ' request to ' +
      node.title.split(' ')[1] +
      '.'
    )
  if (node.entry?.info.booleanReturn !== undefined)
    return 'Returns ' + node.entry.info.booleanReturn + '.'
  const phrases = node.children.slice(0, 3).map((s) => {
    const [method, path] = s.title.split(' ')
    return s.kind === 'variable'
      ? 'reads ' + s.title
      : s.kind === 'request'
        ? 'sends a ' + method + ' request to ' + path
        : s.kind === 'model'
          ? 'may perform ' + s.title
          : 'calls ' + s.title
  })
  if (!phrases.length) return 'No further supported calls or references were detected.'
  if (node.children.length > 3)
    phrases.push('has ' + (node.children.length - 3) + ' more references')
  const last = phrases.pop()
  const sentence = phrases.length ? phrases.join(', ') + ' and ' + last : last!
  return sentence[0].toUpperCase() + sentence.slice(1) + '.'
}
