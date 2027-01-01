import {mark} from '../review/facts'
import { enrichModels, type DataFacts } from './dataFacts'
import { Mounts } from './mounts'
import { signals, matchRequests } from './signals'
import { analyzeLanguage } from './polyglot'
import type { EvidenceHooks, SyntaxNode } from '../../../../phase1/analysis'
import { Manifests } from './manifests'
import { type Input } from '../../../../phase1/input'
import type { Link } from '../../../../phase1/model'
import { describe } from './definitions'
import { inspectSyntax } from './syntaxEvidence'
import { cycles } from './importCycles'
import type { Evidence, Finding } from './types'

const importNotes = new Map([
  [
    'Ambiguous target',
    'Multiple source paths match this import. Check the extension and module resolution settings.',
  ],
  [
    'Target skipped',
    'The target was listed but could not be parsed. See Repository files for its status.',
  ],
  ['Dynamic target', 'The module path is computed or unsupported. No target was inferred.'],
  ['Package or alias', 'Check package declarations and project path aliases.'],
  ['Outside repository', 'The relative path leaves the selected repository.'],
  ['No matching source', 'No eligible source matches this path in the loaded files.'],
  ['Invalid relative import', 'The relative import cannot be resolved from this package.'],
  ['External or missing module', 'Check dependencies and source roots.'],
])
export class EvidenceCollector implements EvidenceHooks {
  private result: Evidence = { findings: [], limited: false, manifestsRead: 0, manifestsSkipped: 0 }
  private languages = new Set<string>()
  private locate?: ReturnType<typeof describe>['locate']
  definitions = (path: string, root: SyntaxNode, nodes: SyntaxNode[]) => {
    this.locate = undefined
    if (!nodes.length && !root.namedChildren.some((n) => n?.type === 'export_statement')) return
    if(nodes.length)this.review.definitions.set(path,nodes.map(n=>mark(n.text)))
    const { definitions, locate, exports } = describe(root, nodes)
    this.locate = locate
    const code = (this.result.code ??= [])
    code.push({ path, definitions, ...(exports.length ? { exports } : {}) })
  }
  extended: NonNullable<EvidenceHooks['extended']> = (
    path,
    lang,
    text,
    symbols,
    nodes,
    available,
  ) => {
    const { definitions, refs } = analyzeLanguage(
      path,
      lang,
      text,
      symbols,
      nodes,
      available,
      this.add,
    )
    if (definitions.length) (this.result.code ??= []).push({ path, definitions })
    return refs
  }
  private add = (finding: Finding) => {
    this.result.findings.push(finding)
  }
  source = (
    path: string,
    lang: string,
    root: SyntaxNode,
    onImport: Parameters<EvidenceHooks['source']>[3],
  ) => {
    const label = lang === 'python' ? 'Python' : lang === 'javascript' ? 'JavaScript' : 'TypeScript'
    if (!this.languages.has(label)) {
      this.languages.add(label)
      this.add({ path, label, kind: 'tech', basis: 'Parsed source' })
    }
    const locate = this.locate
    this.locate = undefined
    inspectSyntax(path, lang, root, this.add, onImport, this.mounts, locate)
  }
  unresolved = (path: string, line: number, label: string, spec?: string) => {
    if (label === 'Package or alias' && spec) {
      const name = this.manifests.packageFor(path, spec)
      if (name) (this.result.packages ??= new Map()).set(this.result.findings.length, name)
    }
    this.add({
      kind: 'unresolved',
      label,
      path,
      line,
      basis: importNotes.get(label) ?? 'Static import resolution',
    })
  }
  private mounts = new Mounts()
  private manifests = new Manifests()
  readonly review=this.manifests.review
  readonly setup = this.manifests.setup
  aliases = this.manifests.resolve
  async prepare(tree: Input) {
    Object.assign(this.result, await this.manifests.prepare(tree, this.add))
  }
  readonly dataFacts: DataFacts = { fields: new Map(), uses: [], enums: new Set() }
  signals = (path: string, lang: string, text: string) => {
    this.review.marks.set(path,mark(text))
    signals(path, lang, text, this.add, this.dataFacts)
  }
  async finish(_tree: Input, edges: Link[]) {
    enrichModels(this.result.findings, this.dataFacts)
    this.mounts.finish(edges)
    matchRequests(this.result.findings)
    for (const { members, edge } of cycles(edges))
      this.add({
        kind: 'cycle',
        path: edge.source,
        line: edge.line,
        label: members.join(' · '),
        basis: 'Mutually reachable imports',
      })
    return this.result
  }
}
