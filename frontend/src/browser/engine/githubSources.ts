import {
  HttpError,
  type Input,
  type Entry,
  type Progress,
  type SourceRead,
} from '../../../../phase1/input'

// Compare the Git blob identifier to the pinned tree. Never evaluate the response.
async function verifiedRaw(entry: Entry) {
  if (!entry.raw || !globalThis.crypto?.subtle) throw Error('Raw verification unavailable')
  const bytes = await entry.raw.read()
  if (bytes.length !== entry.size) return
  const prefix = new TextEncoder().encode('blob ' + bytes.length + '\0')
  const blob = new Uint8Array(prefix.length + bytes.length)
  blob.set(prefix)
  blob.set(bytes, prefix.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', blob))
  const id = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
  if (id === entry.raw.sha) return bytes
}

// Keep only one batch of raw bodies in memory. Yield in tree order so parser
// output and evidence remain deterministic even for out-of-order responses.
export async function* githubSources(
  tree: Input,
  eligible: Entry[],
  progress: Progress,
  rawWidth = 4,
  cached?: Map<string, File>,
): AsyncGenerator<SourceRead> {
  let widthLimit = Math.max(1, rawWidth)
  let rawCount = 0,
    restCount = 0,
    reused = 0,
    attempts = 0,
    backoff = 0
  let stop = '',
    restStop = ''
  // When the raw host is offline, probe periodically instead of waiting
  // for thousands of doomed retries. A successful probe resumes normal reads.
  let disconnected = 0,
    nextProbe = 0
  const budget = tree.limit ?? 0
  tree.remoteFiles = new Map()
  type Result = { data?: Uint8Array; reason?: string; retry?: boolean }
  const denied = (e: unknown) => e instanceof HttpError && (e.status === 429 || e.status === 403)
  const describe = (e: unknown) =>
    e instanceof HttpError ? 'HTTP ' + e.status : 'network or read failure'
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  async function fetchRaw(entry: Entry): Promise<Result> {
    try {
      const data = await verifiedRaw(entry)
      return data ? { data } : { reason: 'content verification failed' }
    } catch (error) {
      if (denied(error)) {
        stop = 'GitHub denied or throttled raw access. No more requests were started.'
        if (error instanceof HttpError) tree.retryAt = error.retryAt
      }
      return {
        reason: describe(error),
        retry: !(error instanceof HttpError) || error.status >= 500 || error.status === 408,
      }
    }
  }
  async function recover(entry: Entry, result: Result) {
    // A blob error only affects that file. Stop REST on a quota/permission
    // response, but continue independently verified raw reads.
    let reason = result.reason
    if (!stop && !restStop && attempts < budget) {
      attempts++
      try {
        const data = await entry.read()
        restCount++
        return { data }
      } catch (error) {
        reason += ' / REST ' + describe(error)
        if (denied(error)) {
          restStop = 'GitHub denied or throttled REST access.'
          if (error instanceof HttpError) tree.retryAt = error.retryAt
        }
      }
    }
    if (!stop && result.retry && disconnected < 3) {
      for (let retry = 0; retry < 2 && !stop; retry++) {
        await pause(250 * 2 ** retry)
        const next = await fetchRaw(entry)
        if (next.data) {
          rawCount++
          return next
        }
        if (!next.retry) break
      }
    }
    return { reason }
  }
  for (let i = 0; i < eligible.length; ) {
    let width = 1
    if (rawCount > 0 && eligible[i].size <= 1024 * 1024) {
      while (
        width < widthLimit &&
        i + width < eligible.length &&
        eligible[i + width].size <= 1024 * 1024
      )
        width++
    }
    const batch = eligible.slice(i, i + width)
    if (!stop && (i === 0 || (i >= nextProbe && disconnected < 3) || attempts < budget))
      progress('Reading GitHub sources', i, eligible.length)
    const results = await Promise.all(
      batch.map(async (entry): Promise<Result> => {
        const prior = cached?.get(entry.path)
        if (prior && prior.size === entry.size) {
          reused++
          return { data: new Uint8Array(await prior.arrayBuffer()) }
        }
        if (stop) return { reason: stop }
        if (i < nextProbe) return { reason: 'Raw host unavailable after repeated network failures' }
        const result = await fetchRaw(entry)
        if (result.data) rawCount++
        return result
      }),
    )
    if (i >= nextProbe) {
      if (results.every((x) => x.reason === 'network or read failure')) {
        disconnected++
        if (disconnected >= 3) nextProbe = i + Math.min(256, 2 ** Math.min(8, disconnected - 1))
      } else disconnected = 0
    }
    if (results.some((x) => !x.data)) {
      widthLimit = Math.max(1, Math.floor(widthLimit / 2))
      backoff++
      if (!stop && backoff === 3) await pause(300)
    } else {
      backoff = 0
      widthLimit = Math.min(rawWidth, widthLimit + 1)
    }
    for (const [index, entry] of batch.entries()) {
      const result = results[index]
      const { data, reason } = result.data ? result : await recover(entry, result)
      if (data) {
        const copy =
          data.buffer instanceof ArrayBuffer
            ? (data as Uint8Array<ArrayBuffer>)
            : new Uint8Array(data)
        tree.remoteFiles.set(
          entry.path,
          cached?.get(entry.path) ?? new File([copy], entry.path.split('/').at(-1)!),
        )
        yield { entry, data }
      } else {
        const why = stop || reason || 'unavailable'
        ;(tree.failures ??= new Map()).set(entry.path, why)
        yield {
          entry,
          reason:
            stop || restStop || !budget || i < nextProbe ? 'unavailable' : 'GitHub read failed',
        }
      }
    }
    i += width
  }
  const notes = [
    tree.warning,
    'Read ' + rawCount + ' via GitHub raw and ' + restCount + ' via REST.',
  ]
  if (reused) notes.push('Reused ' + reused + ' files from this tab.')
  if (tree.failures?.size) {
    notes.push(
      stop ||
        restStop ||
        (attempts >= budget
          ? 'The REST request budget is exhausted.'
          : 'Some GitHub files could not be verified or read.'),
    )
    notes.push('Retry missing files or open a local ZIP or folder.')
  }
  tree.warning = notes.filter(Boolean).join(' ')
}
