import {
  sourceText,
  checkPath,
  filtered,
  language,
  fileChunks,
  memberChunks,
} from '../../../../phase1/input'
import type { PreviewRequest } from './types'

// The immutable File was already validated during analysis. Read only the requested lines.
// Bound a single unbroken line in the viewer without rejecting its source file.
async function excerpt(chunks: AsyncIterable<Uint8Array>, start: number, end: number) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    end < start ||
    end - start > 18
  )
    throw Error()
  const lines: string[] = []
  let line = 1,
    current = '',
    long = false
  function add(part: string) {
    if (line < start || long) return
    const remaining = 16384 - current.length
    current += part.slice(0, remaining)
    long = part.length > remaining
  }
  function flush() {
    if (line >= start) lines.push(current.replace(/\r$/, '') + (long ? ' … [line shortened]' : ''))
    line++
    current = ''
    long = false
  }
  for await (const text of sourceText(chunks)) {
    let at = 0
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', at)) {
      if (line >= start) add(text.slice(at, i))
      flush()
      if (line > end) return lines.join('\n')
      at = i + 1
    }
    add(text.slice(at))
  }
  flush()
  if (line <= end) throw Error()
  return lines.join('\n')
}
// The worker only returns line numbers for search. Continuous reading is opt-in
// for one selected file and releases its buffer when the reader closes.
async function scan(chunks: AsyncIterable<Uint8Array>, query?: string) {
  let pending = '',
    number = 0
  const hits: number[] = [],
    rows: string[] = []
  const consume = (text: string) => {
    number++
    if (query) {
      if (text.toLowerCase().includes(query)) hits.push(number)
    } else rows.push(text.replace(/\r$/, ''))
  }
  for await (const chunk of sourceText(chunks)) {
    const parts = chunk.split('\n')
    parts[0] = pending + parts[0]
    pending = parts.pop()!
    for (const part of parts) consume(part)
  }
  consume(pending)
  self.postMessage(query ? { hits } : { rows })
}
self.onmessage = async ({
  data,
}: {
  data: PreviewRequest & { mode?: 'search' | 'continuous'; query?: string }
}) => {
  const { file, path, direct, start, end, member } = data
  try {
    checkPath(path)
    if (
      filtered(path) ||
      !language(path) ||
      (direct ? file.name !== path.split('/').at(-1) : !member)
    )
      throw Error()
    const chunks = direct ? fileChunks(file) : memberChunks(file, member!)
    if (data.mode === 'search' || data.mode === 'continuous') {
      if (data.mode === 'search' && !data.query) throw Error()
      return await scan(chunks, data.mode === 'search' ? data.query : undefined)
    }
    self.postMessage({ result: await excerpt(chunks, start, end) })
  } catch {
    self.postMessage({ error: 'Source unavailable. Reopen the project and try again.' })
  }
}
