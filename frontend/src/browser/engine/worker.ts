import { readReferences } from '../review/facts'
import { documentedCommands } from '../understand/setup'
import { readGuides } from '../guide/documents'
import { liveArchitecture } from './liveArchitecture'
import { pacedProgress, workerBudget } from './workerBudget'
import {
  analyze,
  disposeParsers,
  progress as postProgress,
  send,
} from '../../../../phase1/analysis'
import { EvidenceCollector } from './evidence'
import { createIndex } from './repositoryIndex'
import type { Input, BrowserReport } from './types'
import { loadRepository } from './loadRepository'

self.onmessage = async ({ data }: { data: Input & { assist?: boolean } }) => {
  try {
    const budget = workerBudget(navigator)
    const progress = pacedProgress(postProgress, budget.interval)
    progress('Checking input')
    const tree = await loadRepository(
      data,
      progress,
      budget.rawWidth,
      !data.assist
        ? undefined
        : (archive, revision) =>
            new Promise((resolve) => {
              const { port1, port2 } = new MessageChannel()
              port1.onmessage = (event) => {
                port1.close()
                resolve(event.data instanceof File ? event.data : undefined)
              }
              self.postMessage({ archive, revision }, { transfer: [port2] })
            }),
    )
    const skipped = new Map<string, string>()
    const collector = new EvidenceCollector()
    progress('Reading dependency manifests')
    await collector.prepare(tree)
    const report = await analyze(
      tree,
      (path, reason) => skipped.set(path, reason),
      collector,
      progress,
      liveArchitecture(tree.name, (map) => self.postMessage({ map }), budget.interval * 2),
    )
    disposeParsers()
    progress('Checking repository evidence')
    const evidence = await collector.finish(tree, report.edges)
    progress('Building file index')
    const result: BrowserReport = { ...report, evidence, index: createIndex(tree.entries, skipped) }
    result.review = collector.review
    result.setup = collector.setup
    result.dataFacts = collector.dataFacts
    const setupDocs: NonNullable<BrowserReport['setupDocs']> = []
    result.guideFiles = await readGuides(tree, (path, text) => {
      readReferences(collector.review, path, text)
      for (const command of documentedCommands(path, text)) setupDocs.push(command)
    })
    result.setupDocs = setupDocs
    // Local ZIP reads are sequential. Match only successfully parsed paths,
    // in report order, and transfer ownership without cloning the index.
    const transfer: ArrayBuffer[] = []
    if (data.kind === 'github') {
      if (tree.archiveFile) {
        result.archiveFile = tree.archiveFile
        result.extensionZip = tree.extensionZip
      }
      if (tree.remoteFiles) {
        if (tree.failures?.size && tree.retryTree) {
          result.failures = tree.failures
          result.retryAt = tree.retryAt
          result.recovery = { tree: tree.retryTree, files: new Map(tree.remoteFiles) }
        }
        const parsed = new Set(report.files.map((f) => f.path))
        for (const key of tree.remoteFiles.keys())
          if (!parsed.has(key)) tree.remoteFiles.delete(key)
        result.remoteFiles = tree.remoteFiles
      }
    }
    if (data.kind === 'zip' || tree.archiveFile) {
      const OffsetArray =
        (tree.archiveFile?.size ?? (data.kind === 'zip' ? data.file.size : 0)) > 0xffffffff ||
        tree.entries.some((e) => e.size > 0xffffffff)
          ? Float64Array
          : Uint32Array
      const locations = new OffsetArray(report.files.length * 5)
      let i = 0
      for (const entry of tree.entries) {
        if (entry.path !== report.files[i]?.path) continue
        if (!entry.member) throw Error('Missing ZIP location.')
        const { start, packed, size, method, crc } = entry.member
        locations.set([start, packed, size, method, crc], i++ * 5)
      }
      if (i !== report.files.length) throw Error('Inconsistent ZIP locations.')
      result.locations = locations
      transfer.push(locations.buffer)
    }
    tree.entries.length = 0
    skipped.clear()
    self.postMessage({ result }, { transfer })
  } catch (error) {
    send({ error: error instanceof Error ? error.message : 'Could not load this repository.' })
  } finally {
    disposeParsers()
  }
}
