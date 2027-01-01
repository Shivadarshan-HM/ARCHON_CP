import type { Finding } from '../engine/types'
import { endpointParts } from './model'

export type Match = {
  kind: 'literal' | 'parameter' | 'ambiguous' | 'method' | 'missing'
  route?: Finding
  alternatives?: Finding[]
}
type Links = { requests: Map<Finding, Match>; clients: Map<Finding, Finding[]> }
// Analysis snapshots are immutable. Share links across screens only for the
// lifetime of this findings array. No host, prefix or runtime ordering is inferred.
const cache = new WeakMap<Finding[], Links>()
const parameter = /^(?::[a-zA-Z_]\w*|\{[a-zA-Z_]\w*\})$/
const segment = /^[\w.-]+$/
// Keep literal and parameter branches separate so overlapping paths stay ambiguous.
type Branch = {
  fixed?: Map<string, Branch>
  variable?: Branch
  sites?: { site: Finding; order: number }[]
}
function insert(root: Branch, parts: string[], site: Finding, order: number) {
  let node = root
  for (const part of parts) {
    if (parameter.test(part)) node = node.variable ??= {}
    else {
      const children: Map<string, Branch> = (node.fixed ??= new Map())
      if (!children.has(part)) children.set(part, {})
      node = children.get(part)!
    }
  }
  ;(node.sites ??= []).push({ site, order })
}
function matching(root: Branch, parts: string[]) {
  let nodes = [root]
  for (const part of parts) {
    const next: Branch[] = []
    for (const node of nodes) {
      const exact = node.fixed?.get(part)
      if (exact) next.push(exact)
      if (node.variable && segment.test(part)) next.push(node.variable)
    }
    if (!next.length) return []
    nodes = next
  }
  return nodes.flatMap((n) => n.sites ?? []).sort((a, b) => a.order - b.order)
}
export function httpLinks(findings: Finding[]): Links {
  const previous = cache.get(findings)
  if (previous) return previous
  const literal = new Map<string, Finding[]>()
  const patterns: Branch = {}
  let order = 0
  const requests = new Map<Finding, Match>(),
    clients = new Map<Finding, Finding[]>()
  for (const f of findings) {
    if (f.kind !== 'route' || f.basis === 'OpenAPI operation') continue
    const ep = endpointParts(f)
    if (!ep) continue
    const parts = ep.path.split('/')
    if (parts.some((p) => p === '.' || p === '..')) continue
    if (parts.some((p) => parameter.test(p))) {
      insert(patterns, parts, f, order++ + (parameter.test(parts[1]) ? findings.length : 0))
    } else {
      const group = literal.get(ep.path) ?? []
      group.push(f)
      literal.set(ep.path, group)
    }
  }
  const byLabel = new Map<string, Match>()
  for (const f of findings) {
    if (f.kind !== 'request') continue
    const ep = endpointParts(f)
    if (!ep) continue
    let match = byLabel.get(f.label)
    if (!match) {
      const parts = ep.path.split('/')
      const candidates = [...(literal.get(ep.path) ?? [])]
      if (!parts.some((p) => p === '.' || p === '..' || parameter.test(p))) {
        for (const { site } of matching(patterns, parts)) candidates.push(site)
      }
      const same = candidates.filter((r) => r.label.startsWith(ep.verb + ' '))
      match =
        same.length === 1
          ? { kind: same[0].label === f.label ? 'literal' : 'parameter', route: same[0] }
          : same.length
            ? { kind: 'ambiguous', alternatives: same }
            : candidates.length
              ? { kind: 'method', alternatives: candidates }
              : { kind: 'missing' }
      byLabel.set(f.label, match)
    }
    requests.set(f, match)
    if (match.route) {
      const sites = clients.get(match.route) ?? []
      sites.push(f)
      clients.set(match.route, sites)
    }
  }
  const links = { requests, clients }
  cache.set(findings, links)
  return links
}
export function matchReason(match: Match) {
  switch (match.kind) {
    case 'literal':
      return 'Same method and literal path. Runtime host unverified.'
    case 'parameter':
      return 'Same method and matching route parameters. Runtime host unverified.'
    case 'ambiguous':
      return 'Multiple possible routes. Check the server and routing order.'
    case 'method':
      return 'Path found with a different HTTP method. Check the target server.'
    default:
      return 'No matching local route found. The request may use an external service.'
  }
}
