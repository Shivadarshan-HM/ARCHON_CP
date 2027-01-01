import { githubSources } from './githubSources'
import {
  archive,
  checkPath,
  filtered,
  github,
  language,
  fileChunks,
  type Input as Repository,
  type Progress,
} from '../../../../phase1/input'
import type { Input, FolderItem } from './types'

export { githubAddress } from '../../../../phase1/input'

function folder(items: FolderItem[]): Repository {
  if (!items.length) throw Error('Choose a non-empty project folder.')
  let root = '',
    bytes = 0
  const entries = items.map(({ relativePath, file }) => {
    checkPath(relativePath)
    const [name, ...parts] = relativePath.split('/')
    if (!parts.length || parts.at(-1) !== file.name || filtered(name) || (root && name !== root))
      throw Error('Select one project folder with valid relative paths.')
    root = name
    const path = parts.join('/')
    if (!filtered(path) && language(path)) bytes += file.size
    return {
      path,
      size: file.size,
      stream: () => fileChunks(file),
      async read() {
        try {
          const data = new Uint8Array(await file.arrayBuffer())
          if (data.length !== file.size) throw Error()
          return data
        } catch {
          throw Error('A selected file changed or is unavailable. Reopen the folder.')
        }
      },
    }
  })
  return { name: root, entries, bytes }
}

// Keep entry reads lazy. Only the parser opens eligible content.
export async function loadRepository(
  input: Input,
  progress: Progress,
  rawWidth = 4,
  assist?:(repo:string,sha:string)=>Promise<File|undefined>,
): Promise<Repository> {
  let tree: Repository
  switch (input.kind) {
    case 'github':
      tree = await github(input.url, progress,input.recovery?.tree,assist)
      break
    case 'folder':
      progress('Indexing folder')
      tree = folder(input.items)
      break
    case 'zip':
      if (!/\.zip$/i.test(input.file.name)) throw Error('Choose a .zip archive.')
      progress('Checking ZIP directory')
      tree = await archive(input.file, input.file.name, progress)
      break
    default:
      throw Error('Unsupported input.')
  }
  const paths = new Set<string>()
  for (const { path, size } of tree.entries) {
    checkPath(path)
    if (paths.has(path) || !Number.isSafeInteger(size) || size < 0)
      throw Error('Duplicate path or invalid file size.')
    paths.add(path)
  }
  for (const path of paths) {
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) {
      if (paths.has(path.slice(0, i))) throw Error('A file conflicts with a directory path.')
    }
  }
  if (input.kind === 'github' && tree.limit !== undefined) {
    tree.sources = (eligible) => githubSources(tree, eligible, progress, rawWidth,input.recovery?.files)
  }
  progress('Indexed files', paths.size, paths.size)
  return tree
}
