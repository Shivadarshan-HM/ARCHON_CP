import type { Finding } from './types'
import type { Link } from '../../../../phase1/model'
const key = (path: string, id: string) => JSON.stringify([path, id])
// Join literal mounts after ordinary import resolution. Repeated mounts and cycles
// leave the declared path intact instead of guessing a single deployment path.
export class Mounts {
  private defaults = new Map<string, string>()
  private imports = new Map<string, { path: string; line: number }>()
  private mounts: { parent: string; child: string; prefix: string }[] = []
  private prefixes = new Map<string, string>()
  private routes: { finding: Finding; id: string }[] = []
  exported(path: string, id: string) {
    this.defaults.set(path, key(path, id))
  }
  imported(path: string, id: string, line: number) {
    this.imports.set(key(path, id), { path, line })
  }
  prefix(path: string, id: string, prefix: string) {
    this.prefixes.set(key(path, id), prefix)
  }
  use(path: string, parent: string, child: string, prefix: string) {
    this.mounts.push({ parent: key(path, parent), child: key(path, child), prefix })
  }
  record(path: string, id: string, finding: Finding) {
    this.routes.push({ finding, id: key(path, id) })
  }
  finish(edges: Link[]) {
    const links = new Map<string, string | null>()
    for (const e of edges) {
      const k = key(e.source, String(e.line))
      links.set(k, links.has(k) ? null : e.target)
    }
    const parents = new Map<string, { parent: string; prefix: string } | null>()
    for (const m of this.mounts) {
      const ref = this.imports.get(m.child)
      const target = ref && links.get(key(ref.path, String(ref.line)))
      const child = ref ? target && this.defaults.get(target) : m.child
      if (child) parents.set(child, parents.has(child) ? null : m)
    }
    for (const { finding, id } of this.routes) {
      const seen = new Set<string>()
      let current = id,
        ok = true
      const components: string[] = []
      while (true) {
        if (seen.has(current)) {
          ok = false
          break
        }
        seen.add(current)
        const prefix = this.prefixes.get(current)
        if (prefix) components.push(prefix)
        const mount = parents.get(current)
        if (mount === null) {
          ok = false
          break
        }
        if (!mount) break
        components.push(mount.prefix)
        current = mount.parent
      }
      if (!ok) {
        finding.basis += ' (multiple or cyclic mounts)'
        continue
      }
      if (!components.length) continue
      const [method, path] = finding.label.split(' ')
      const joined =
        components
          .reverse()
          .map((s) => s.replace(/\/$/, ''))
          .join('') + path
      if (joined.length <= 500) {
        finding.label = method + ' ' + joined
        finding.basis += ' with literal prefix'
      } else finding.basis += ' (prefix omitted)'
    }
  }
}
