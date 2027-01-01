export const MB = 1024 * 1024
export type Entry = {
  path: string
  size: number
  read: () => Promise<Uint8Array>
  stream?: () => AsyncIterable<Uint8Array>
  member?: ZipMember
  raw?: { sha: string; read: () => Promise<Uint8Array> }
}
export type SourceRead =
  | { entry: Entry; chunks: AsyncIterable<Uint8Array> }
  | { entry: Entry; data: Uint8Array }
  | { entry: Entry; reason: string }
export type RetryTree = {
  name:string
  commit:string
  entries: {path:string;sha:string;size:number;type:'blob';mode:'100644'}[]
  truncated:boolean
}
export type Input = {
  failures?: Map<string,string>
  retryAt?:number
  retryTree?:RetryTree
  name: string
  entries: Entry[]
  bytes: number
  extensionZip?:boolean
  archiveFile?: File
  remoteFiles?: Map<string, File>
  commit?: string
  warning?: string
  // Remaining REST blob budget only. Raw file requests are separate.
  limit?: number
  sources?: (eligible: Entry[]) => AsyncIterable<SourceRead>
}
export type Progress = (stage: string, done?: number, total?: number) => void

export const languageNames: Record<string, string> = {
  python: 'Python',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  tsx: 'TypeScript',
  bash: 'Shell',
  c: 'C',
  cpp: 'C++',
  c_sharp: 'C#',
  css: 'CSS',
  dart: 'Dart',
  elisp: 'Emacs Lisp',
  elixir: 'Elixir',
  embedded_template: 'Embedded template',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  kotlin: 'Kotlin',
  lua: 'Lua',
  objc: 'Objective-C',
  ocaml: 'OCaml',
  php: 'PHP',
  rescript: 'ReScript',
  ruby: 'Ruby',
  rust: 'Rust',
  scala: 'Scala',
  solidity: 'Solidity',
  swift: 'Swift',
  systemrdl: 'SystemRDL',
  tlaplus: 'TLA+',
  toml: 'TOML',
  vue: 'Vue',
  zig: 'Zig',
  sql: 'SQL',
  r: 'R',
  haskell: 'Haskell',
  perl: 'Perl',
  julia: 'Julia',
  powershell: 'PowerShell',
  yaml: 'YAML',
  elm: 'Elm',
  ql: 'CodeQL',
  svelte: 'Svelte',
  luaText: 'Luau',
  groovy: 'Groovy',
  fortran: 'Fortran',
  clojure: 'Clojure',
  fsharp: 'F#',
  erlang: 'Erlang',
  assembly: 'Assembly',
  text: 'Other text',
}
export const suffixes: Record<string, string> = {
  python: 'py pyw pyi',
  typescript: 'ts mts cts',
  tsx: 'tsx',
  javascript: 'js jsx mjs cjs',
  bash: 'sh bash',
  c: 'c h',
  cpp: 'cpp hpp cxx cc hh hxx',
  c_sharp: 'cs',
  css: 'css',
  dart: 'dart',
  elisp: 'el',
  elixir: 'ex exs',
  embedded_template: 'erb ejs',
  go: 'go',
  html: 'html htm',
  java: 'java',
  kotlin: 'kt kts',
  lua: 'lua',
  objc: 'm',
  ocaml: 'ml',
  php: 'php',
  rescript: 'res',
  ruby: 'rb',
  rust: 'rs',
  scala: 'scala sc',
  solidity: 'sol',
  swift: 'swift',
  systemrdl: 'rdl',
  tlaplus: 'tla',
  toml: 'toml',
  vue: 'vue',
  zig: 'zig',
  sql: 'sql',
  r: 'r',
  haskell: 'hs',
  perl: 'pl pm',
  julia: 'jl',
  powershell: 'ps1 psm1',
  yaml: 'yml yaml',
  elm: 'elm',
  ql: 'ql qll',
  svelte: 'svelte',
  luaText: 'luau',
  groovy: 'groovy',
  fortran: 'f f90 f95',
  clojure: 'clj cljs',
  fsharp: 'fs fsx',
  erlang: 'erl',
  assembly: 's asm',
}
const extensions = new Map(
  Object.entries(suffixes).flatMap(([key, list]) =>
    list.split(' ').map((ext) => [ext, key] as const),
  ),
)
export function language(path: string): string | undefined {
  const name = path.split('/').at(-1)!.toLowerCase()
  if (
    /^(?:readme|licen[cs]e|changelog|authors|notice|copying)(?:\.|$)/.test(name) &&
    !extensions.has(name.split('.').at(-1)!)
  )
    return
  if (
    /\.(?:md|mdx|rst|txt|json|jsonl|lock|csv|tsv|log|pdf|zip|gz|tar|rar|7z|woff2?|ttf|png|jpe?g|webp|gif|ico|bmp|mp[34]|wav|mov|avi|exe|dll|so|wasm|class|jar|o|bin|pyc|db|sqlite|map)$/.test(
      name,
    )
  )
    return
  if (name.startsWith('.') && !name.slice(1).includes('.')) return
  return extensions.get(name.split('.').at(-1)!) ?? 'text'
}

export function checkPath(path: string) {
  if (
    !path ||
    path.length > 4096 ||
    /[\\:\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(path) ||
    path.split('/').some((p) => !p || p === '.' || p === '..')
  )
    throw Error('Unsafe or invalid repository path.')
}
export function filtered(path: string) {
  return path
    .split('/')
    .some((p) =>
      /^(?:\.git|node_modules|\.venv|venv|__pycache__|dist|coverage|build|\.next|vendor|\.env.*|\.npmrc|id_rsa|id_dsa|service-account.*|.*(?:secret|credential).*|.*\.(?:pem|key|pfx|p12|token))$/i.test(
        p,
      ),
    )
}
class ByteLimitError extends Error {}
async function bounded(stream: ReadableStream<Uint8Array>, max: number) {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > max) {
      await reader.cancel()
      throw new ByteLimitError('Input exceeds the byte limit.')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

const table = Uint32Array.from({ length: 256 }, (_, x) => {
  for (let n = 0; n < 8; n++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0)
  return x
})
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255]
  return (crc ^ 0xffffffff) >>> 0
}

const invalidZip = () => Error('Invalid or unsupported ZIP. Use a single UTF-8 ZIP archive.')

// Independent forward windows keep the central directory and local headers from
// evicting each other. Never retain a view of a page in an entry closure.
function windowReader(file: Blob) {
  let start = -1
  let page = new Uint8Array()
  return async (offset: number, length: number) => {
    if (offset < 0 || offset + length > file.size || length > 65536) throw invalidZip()
    if (start < 0 || offset < start || offset + length > start + page.length) {
      start = offset
      page = new Uint8Array(await file.slice(offset, offset + 65536).arrayBuffer())
    }
    return new DataView(page.buffer, offset - start, length)
  }
}
const word = (v: DataView, at: number) => v.getUint16(at, true)
const uint = (v: DataView, at: number) => v.getUint32(at, true)
function wide(v: DataView, at: number) {
  if (at + 8 > v.byteLength) throw invalidZip()
  const value = Number(v.getBigUint64(at, true))
  if (!Number.isSafeInteger(value)) throw invalidZip()
  return value
}

async function directoryInfo(file: Blob) {
  const base = Math.max(0, file.size - 65557)
  const tail = new DataView(await file.slice(base).arrayBuffer())
  let i = tail.byteLength - 22
  while (
    i >= 0 &&
    (uint(tail, i) !== 0x06054b50 || i + 22 + word(tail, i + 20) !== tail.byteLength)
  )
    i--
  if (i < 0 || uint(tail, i + 4) || word(tail, i + 8) !== word(tail, i + 10)) throw invalidZip()
  let count = word(tail, i + 10),
    size = uint(tail, i + 12),
    directory = uint(tail, i + 16),
    end = base + i
  // Large file counts can require ZIP64 even with small offsets and sizes.
  const read = windowReader(file)
  if (end >= 20 && (count === 65535 || directory === 0xffffffff || size === 0xffffffff)) {
    const loc = await read(end - 20, 20)
    if (uint(loc, 0) === 0x07064b50) {
      const at = wide(loc, 8)
      if (uint(loc, 4) || uint(loc, 16) !== 1 || at + 56 !== end - 20) throw invalidZip()
      const record = await read(at, 56)
      if (
        uint(record, 0) !== 0x06064b50 ||
        wide(record, 4) !== 44 ||
        uint(record, 16) ||
        uint(record, 20) ||
        wide(record, 24) !== wide(record, 32)
      )
        throw invalidZip()
      if (count !== 65535 && count !== wide(record, 32)) throw invalidZip()
      count = wide(record, 32)
      if (
        (size !== 0xffffffff && size !== wide(record, 40)) ||
        (directory !== 0xffffffff && directory !== wide(record, 48))
      )
        throw invalidZip()
      size = wide(record, 40)
      directory = wide(record, 48)
      end = at
    }
  }
  if (directory + size !== end || count * 46 > size) throw invalidZip()
  return { directory, count, end }
}

export type ZipMember = Pick<Member, 'start' | 'packed' | 'size' | 'method' | 'crc'>
type Member = {
  file: string
  local: number
  length: number
  flags: number
  method: number
  crc: number
  packed: number
  size: number
  hidden: boolean
  start: number
}
// Limit the input to each native inflate call. A forged tiny output size must
// not let one highly compressed browser chunk expand unchecked before read().
function inflate(part: Blob) {
  let offset = 0
  return new ReadableStream<BufferSource>({
    async pull(controller) {
      if (offset === part.size) return controller.close()
      const bytes = await part.slice(offset, offset + 4096).arrayBuffer()
      if (!bytes.byteLength) throw invalidZip()
      offset += bytes.byteLength
      controller.enqueue(new Uint8Array(bytes))
    },
  }).pipeThrough(new DecompressionStream('deflate-raw'))
}

export async function* fileChunks(file: Blob) {
  for (let i = 0; i < file.size; i += 65536)
    yield new Uint8Array(await file.slice(i, i + 65536).arrayBuffer())
}
export async function* memberChunks(blob: Blob, m: ZipMember) {
  const { start, packed, size, method, crc } = m
  if (
    ![start, packed, size, method, crc].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    start + packed > blob.size ||
    ![0, 8].includes(method) ||
    (method === 0 && packed !== size)
  )
    throw invalidZip()
  const part = blob.slice(start, start + packed)
  const reader = (method === 0 ? part.stream() : inflate(part)).getReader()
  let offset = 0,
    check = 0xffffffff
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      offset += value.length
      if (offset > size) throw invalidZip()
      for (const byte of value) check = (check >>> 8) ^ table[(check ^ byte) & 255]
      yield value
    }
    if (offset !== size || (check ^ 0xffffffff) >>> 0 !== crc)
      throw Error('ZIP source integrity check failed.')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

// Only the worker's validated member ranges are reused for local previews.
export async function readMember(
  blob: Blob,
  m: ZipMember,
  max: number,
  page?: ReturnType<typeof windowReader>,
) {
  const { start, packed, size, method, crc } = m
  if (
    ![start, packed, size, method, crc].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    start + packed > blob.size ||
    ![0, 8].includes(method) ||
    (method === 0 && packed !== size)
  )
    throw invalidZip()
  if (size > max) throw Error('ZIP source exceeds the file limit.')
  let bytes: Uint8Array
  if (page && method === 0 && size <= 4096) {
    // Adjacent tiny stored files share a bounded window instead of one stream per file.
    const v = await page(start, size)
    bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()
  } else {
    const part = blob.slice(start, start + packed)
    const stream = method === 0 ? part.stream() : inflate(part)
    const reader = stream.getReader()
    bytes = new Uint8Array(size)
    let offset = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > size) {
        await reader.cancel().catch(() => {})
        throw new ByteLimitError('Input exceeds the byte limit.')
      }
      bytes.set(value, offset)
      offset += value.length
    }
    if (offset !== size) throw Error('ZIP source integrity check failed.')
  }
  if (crc32(bytes) !== crc) throw Error('ZIP source integrity check failed.')
  return bytes
}

export async function archive(blob: Blob, name: string, progress?: Progress): Promise<Input> {
  const { directory, count, end } = await directoryInfo(blob)
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const members: Member[] = []
  const seen = new Set<string>()
  const read = windowReader(blob)
  let cursor = directory,
    total = 0,
    packedTotal = 0
  for (let i = 0; i < count; i++) {
    if (i % 1000 === 0) progress?.('Checking ZIP directory', i, count)
    const v = await read(cursor, 46)
    const method = word(v, 10),
      flags = word(v, 8),
      crc = uint(v, 16),
      length = word(v, 28)
    let packed = uint(v, 20),
      size = uint(v, 24),
      local = uint(v, 42)
    if ([packed, size, local].includes(0xffffffff)) {
      const extra = await read(cursor + 46 + length, word(v, 30))
      let at = 0,
        found = false
      while (at + 4 <= extra.byteLength) {
        const id = word(extra, at),
          bytes = word(extra, at + 2)
        at += 4
        if (at + bytes > extra.byteLength) throw invalidZip()
        if (id === 1) {
          const fields = new DataView(extra.buffer, extra.byteOffset + at, bytes)
          let pos = 0
          if (size === 0xffffffff) {
            size = wide(fields, pos)
            pos += 8
          }
          if (packed === 0xffffffff) {
            packed = wide(fields, pos)
            pos += 8
          }
          if (local === 0xffffffff) local = wide(fields, pos)
          found = true
          break
        }
        at += bytes
      }
      if (!found) throw invalidZip()
    }
    total += size
    packedTotal += packed
    if (!Number.isSafeInteger(total) || packedTotal > blob.size) throw invalidZip()
    if (
      uint(v, 0) !== 0x02014b50 ||
      flags & 0x2041 ||
      word(v, 34) ||
      ![0, 8].includes(method) ||
      (method === 0 && size !== packed) ||
      local + 30 > directory ||
      length > 16384
    )
      throw invalidZip()
    const file = decoder.decode(await read(cursor + 46, length))
    cursor += 46 + length + word(v, 30) + word(v, 32)
    if (cursor > end) throw invalidZip()
    const path = file.replace(/\/$/, '')
    checkPath(path)
    if (seen.has(path)) throw Error('Duplicate path in ZIP.')
    seen.add(path)
    members.push({
      file,
      local,
      length,
      method,
      flags,
      crc,
      packed,
      size,
      hidden: file.endsWith('/') || uint(v, 38) >>> 28 === 10,
      start: 0,
    })
  }
  if (cursor !== end) throw invalidZip()
  // Validate every header in physical order and reject overlapping payloads.
  let previous = 0
  for (const [i, m] of [...members].sort((a, b) => a.local - b.local).entries()) {
    if (i % 1000 === 0) progress?.('Checking ZIP headers', i, count)
    if (m.local < previous) throw invalidZip()
    const v = await read(m.local, 30)
    m.start = m.local + 30 + m.length + word(v, 28)
    previous = m.start + m.packed
    if (
      uint(v, 0) !== 0x04034b50 ||
      word(v, 6) !== m.flags ||
      word(v, 8) !== m.method ||
      word(v, 26) !== m.length ||
      !Number.isSafeInteger(previous) ||
      previous > directory ||
      decoder.decode(await read(m.local + 30, m.length)) !== m.file
    )
      throw invalidZip()
  }
  const entries: Entry[] = []
  for (const m of members) {
    if (m.hidden) continue
    const { start, packed, size, method, crc } = m
    const member = { start, packed, size, method, crc }
    entries.push({
      path: m.file,
      size,
      member,
      stream: () => memberChunks(blob, member),
      read: () => readMember(blob, member, member.size, read),
    })
  }
  const prefix = entries[0]?.path.split('/')[0] + '/'
  if (!filtered(prefix.slice(0, -1)) && entries.every((e) => e.path.startsWith(prefix)))
    for (const e of entries) e.path = e.path.slice(prefix.length)
  return { entries, name, bytes: blob.size }
}

class RemoteError extends Error {}
export class HttpError extends RemoteError {
  constructor(readonly status: number, readonly retryAt?:number) {
    super(
      status === 429 || status === 403
        ? 'GitHub access denied or rate limited. Open a local ZIP.'
        : 'GitHub returned HTTP ' + status + '. Check public access or use a ZIP.',
    )
  }
}

// Never render transport messages, response bodies or URLs. Fetch deliberately
// hides the distinction between network, redirect and cross-origin failures.
function archiveFailure(error: unknown) {
  if (error instanceof HttpError) return 'GitHub returned HTTP ' + error.status + ' for the ZIP.'
  if (error instanceof RemoteError) return 'GitHub returned no ZIP data.'
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return 'The GitHub ZIP request timed out.'
  return 'The browser could not read the GitHub ZIP. Network or cross-origin restrictions may apply.'
}
async function responseFor(
  url: string,
  accept = 'application/vnd.github+json',
  observe?: (headers: Headers) => void,
) {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { Accept: accept },
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    const after = response.headers.get('retry-after')
    const reset = response.headers.get('x-ratelimit-remaining')==='0' && response.headers.get('x-ratelimit-reset')
    const retryAt = after && /^\d{1,9}$/.test(after) ? Date.now()+Number(after)*1000 :
      reset && /^\d{1,11}$/.test(reset) ? Number(reset)*1000 : undefined
    throw new HttpError(response.status,retryAt)
  }
  observe?.(response.headers)
  if (!response.body) throw new RemoteError('No GitHub response body.')
  return response
}
async function request(
  url: string,
  max: number,
  accept = 'application/vnd.github+json',
  observe?: (headers: Headers) => void,
) {
  const response = await responseFor(url, accept, observe)
  if (!response.body) throw new RemoteError('No GitHub response body.')
  // Content-Length describes the encoded response. For small files gzip can
  // exceed the blob size, and CORS may hide Content-Encoding. Bound the
  // decoded stream instead, before collecting any excess bytes.
  return bounded(response.body, max)
}
type Item = { type: string; mode: string; sha: string; path: string; size: number }
export function githubAddress(raw: string) {
  const m =
    /^https:\/\/(?:www\.)?github\.com\/([a-z0-9-]{1,39})\/([\w.-]+)(?:\/(tree|commit)\/([^?#\\]+?))?\/?$/i.exec(
      raw.trim(),
    )
  const repo = m?.[2].replace(/\.git$/i, '')
  if (!m || !repo || repo.length > 100 || /^\.+$/.test(repo) || /^-|-$/.test(m[1]))
    throw Error('Use https://github.com/owner/repository')
  const base = 'https://github.com/' + m[1] + '/' + m[2]
  if (!m[3]) return base
  const kind = m[3].toLowerCase()
  const segments = m[4].split('/').map((part) => decodeURIComponent(part))
  if (
    segments.some((part) => /[\/?#%]/.test(part)) ||
    segments.length > 64 ||
    (kind === 'commit' && (segments.length !== 1 || !/^[0-9a-f]{7,40}$/i.test(segments[0])))
  )
    throw Error('Invalid GitHub reference.')
  checkPath(segments.join('/'))
  return base + '/' + kind + '/' + segments.map(encodeURIComponent).join('/')
}
export async function github(url: string, progress: Progress, retry?:RetryTree, assist?:(repo:string,sha:string)=>Promise<File|undefined>): Promise<Input> {
  const [owner, repository, kind, ...parts] = githubAddress(url)
    .slice('https://github.com/'.length)
    .split('/')
  const name = owner + '/' + repository.replace(/\.git$/i, ''),
    api = 'https://api.github.com/repos/' + name
  const segments = parts.map((part) => decodeURIComponent(part))
  let prefix = ''
  function scoped(entries: Entry[]) {
    if (!prefix) return entries
    const selected = entries.filter((e) => e.path.startsWith(prefix))
    if (!selected.length)
      throw new RemoteError('Directory unavailable at this revision. Check the GitHub tree URL.')
    for (const e of selected) e.path = e.path.slice(prefix.length)
    return selected
  }
  let bytes = 0
  // Only GitHub API calls spend the observed quota. Never expand a budget mid-scan.
  let remaining: number | undefined
  function observe(headers: Headers) {
    const raw = headers.get('x-ratelimit-remaining')
    if (raw && /^\d{1,9}$/.test(raw)) remaining = Math.min(remaining ?? Infinity, Number(raw))
  }
  function spend() {
    if (remaining === undefined) return
    if (remaining <= 0)
      throw new RemoteError('GitHub quota is low. Use a ZIP or folder to continue locally.')
    remaining--
  }
  async function get(path: string) {
    spend()
    const data = await request(api + path, Number.MAX_SAFE_INTEGER, undefined, observe)
    bytes += data.length
    return JSON.parse(new TextDecoder().decode(data))
  }
  try {
    progress('Reading public repository')
    let ref
    if (retry) {
      if(kind!=='commit'||segments[0]!==retry.commit||retry.name.split('/').slice(0,2).join('/')!==name) throw Error('Invalid retry target.')
      const sub=retry.name.split('/').slice(2).join('/')
      if(sub){checkPath(sub);prefix=sub+'/'}
      ref={sha:retry.commit}
    } else if (!kind) {
      const meta = await get('')
      if (
        typeof meta.default_branch !== 'string' ||
        !meta.default_branch ||
        ['.', '..'].includes(meta.default_branch)
      )
        throw Error()
      ref = await get('/commits/' + encodeURIComponent(meta.default_branch))
    } else {
      // A branch can contain slashes. Only shorten the candidate on a missing ref.
      for (let n = segments.length; n > 0; n--) {
        try {
          ref = await get('/commits/' + encodeURIComponent(segments.slice(0, n).join('/')))
          if (n < segments.length) {
            prefix = segments.slice(n).join('/') + '/'
            if (filtered(prefix)) throw new RemoteError('This directory is excluded from analysis.')
          }
          break
        } catch (error) {
          if (n === 1 || !(error instanceof HttpError) || ![404, 422].includes(error.status))
            throw error
        }
      }
    }
    const label = prefix ? name + '/' + prefix.slice(0, -1) : name
    const commit = ref.sha
    if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) throw Error()
    if(!retry) progress('Trying commit ZIP')
    let zip: File | undefined
    let extensionZip=false
    let reason = ''
    if(!retry) try {
      const response = await responseFor(
        'https://codeload.github.com/' + name + '/zip/' + commit,
        'application/zip',
      )
      zip = new File([await response.blob()], 'repository.zip')
    } catch (error) {
      reason = archiveFailure(error)
      if(assist && !(error instanceof HttpError)) {
        zip=await assist(name,commit)
        if(zip) {extensionZip=true;progress('Checking extension ZIP')}
      }
    }
    // Bytes that failed ZIP validation must never trigger additional requests.
    if (zip) {
      const snapshot = await archive(zip, label, progress)
      return {
        ...snapshot,
        entries: scoped(snapshot.entries),
        extensionZip,
        archiveFile: zip,
        commit,
        bytes: bytes + zip.size,
      }
    }
    progress('Reading commit tree')
    const tree = retry ? {tree:retry.entries,truncated:false} : await get('/git/trees/' + commit + '?recursive=1')
    if (!Array.isArray(tree.tree)) throw new RemoteError('Invalid GitHub tree. Try a local ZIP.')
    // GitHub may truncate recursive results. Walk the same pinned commit one directory
    // at a time, retaining the original partial tree if a directory is inaccessible.
    if (tree.truncated) {
      progress('Reading GitHub directories')
      const queue = [{ sha: commit, prefix: '' }]
      const expanded: Item[] = []
      try {
        for (let i = 0; i < queue.length; i++) {
          const { sha, prefix } = queue[i]
          const branch = await get('/git/trees/' + sha)
          if (!Array.isArray(branch.tree) || branch.truncated) throw Error()
          for (const item of branch.tree as Item[]) {
            if (typeof item.path !== 'string' || item.path.includes('/')) throw Error()
            const path = prefix + item.path
            checkPath(path)
            if (item.type === 'tree') {
              if (!/^[0-9a-f]{40}$/.test(item.sha)) throw Error()
              if (!filtered(path)) queue.push({ sha: item.sha, prefix: path + '/' })
            } else expanded.push({ ...item, path })
          }
        }
        tree.tree = expanded
        tree.truncated = false
      } catch {
        reason += ' GitHub did not return every directory.'
      }
    }
    if(retry?.truncated)tree.truncated=true
    const limit = remaining ?? Number.MAX_SAFE_INTEGER
    const entries: Entry[] = []
    for (const item of tree.tree as Item[]) {
      if (item.type !== 'blob' || !['100644', '100755'].includes(item.mode)) continue
      if (typeof item.path !== 'string' || typeof item.sha !== 'string') throw Error()
      checkPath(item.path)
      if (!/^[0-9a-f]{40}$/.test(item.sha) || !Number.isSafeInteger(item.size) || item.size < 0)
        throw Error()
      entries.push({
        path: item.path,
        size: item.size,
        raw: {
          sha: item.sha,
          async read() {
            const path = item.path.split('/').map(encodeURIComponent).join('/')
            return request(
              'https://raw.githubusercontent.com/' + name + '/' + commit + '/' + path,
              item.size,
              '*/*',
            )
          },
        },
        async read() {
          spend()
          const data = await request(
            api + '/git/blobs/' + item.sha,
            item.size,
            'application/vnd.github.raw+json',
            observe,
          )
          if (data.length !== item.size) throw new RemoteError('Unexpected blob length.')
          return data
        },
      })
    }
    return {
      name: label,
      commit,
      retryTree:{name:label,commit,truncated:!!tree.truncated,entries:entries.map(e=>({type:'blob',mode:'100644',path:e.path,sha:e.raw!.sha,size:e.size}))},
      entries: scoped(entries),
      bytes,
      limit,
      warning:
        (tree.truncated
          ? 'Partial: truncated GitHub tree. Counts cover visible files only. '
          : '') + reason,
    }
  } catch (e) {
    if (e instanceof RemoteError || zipProblem(e)) throw e
    throw Error('GitHub could not be read from this browser. Try a local ZIP.')
  }
}
function zipProblem(e: unknown) {
  return e instanceof Error && /ZIP|repository path/.test(e.message)
}

// Accept UTF-16 only with an explicit byte order mark. Unmarked sources stay strict UTF-8.
export function sourceDecoder(bytes: Uint8Array) {
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  return new TextDecoder(encoding, { fatal: true })
}
export class SourceEncodingError extends Error {}
export async function* sourceText(chunks: AsyncIterable<Uint8Array>) {
  let decoder: TextDecoder | undefined, first: number | undefined
  for await (const bytes of chunks) {
    if (!bytes.length) continue
    if (!decoder) {
      if (first === undefined && bytes.length === 1) {
        first = bytes[0]
        continue
      }
      decoder = sourceDecoder(first === undefined ? bytes : Uint8Array.of(first, bytes[0]))
      if (first !== undefined) decoder.decode(Uint8Array.of(first), { stream: true })
    }
    try {
      yield decoder.decode(bytes, { stream: true })
    } catch {
      throw new SourceEncodingError(decoder.encoding)
    }
  }
  try {
    if (decoder) decoder.decode()
    else if (first !== undefined)
      yield sourceDecoder(Uint8Array.of(first)).decode(Uint8Array.of(first))
  } catch {
    throw new SourceEncodingError(decoder?.encoding ?? 'utf-8')
  }
}
