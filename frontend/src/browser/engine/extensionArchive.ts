// Use a short discovery window when the helper is absent. An installed
// helper gets a separate cold start window and a sliding inactivity timer.
export function requestArchive(
  repo: string,
  sha: string,
  signal: AbortSignal,
  onStatus: (stage: string) => void,
): Promise<File | undefined> {
  if (location.origin !== 'http://127.0.0.1:5173' || signal.aborted)
    return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const parts: ArrayBuffer[] = []
    let total = 0,
      ready = false,
      active = false,
      done = false,
      reported = 0
    let timer = setTimeout(finish, 1800)
    function reset(ms: number) {
      clearTimeout(timer)
      timer = setTimeout(finish, ms)
    }
    function finish(file?: File) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      port1.postMessage('close')
      port1.close()
      parts.length = 0
      resolve(file)
    }
    function cancel() {
      finish()
    }
    signal.addEventListener('abort', cancel, { once: true })
    port1.onmessage = ({ data }) => {
      if (data === 'connecting' && !active && !ready) {
        active = true
        // A cold extension process can take over 40s to load its local script.
        // Only grant this window after the installed bridge acknowledges us.
        reset(90000)
        onStatus('Connecting to ARCHON extension')
      } else if (data === 'ready' && !ready) {
        ready = true
        reset(45000)
        onStatus('Downloading extension ZIP')
      } else if (ready && data instanceof ArrayBuffer && data.byteLength > 0) {
        reset(45000)
        total += data.byteLength
        parts.push(data)
        const mb = Math.floor(total / 1048576)
        if (mb > reported) {
          reported = mb
          onStatus('Downloading extension ZIP · ' + mb + ' MiB')
        }
      } else if (ready && total > 0 && data?.complete === total) {
        finish(new File(parts, 'repository.zip', { type: 'application/zip' }))
      } else if (ready && data instanceof File && data.size) {
        // Support the previous extension during upgrades.
        finish(data)
      } else finish()
    }
    window.postMessage({ kind: 'archon:zip', repo, sha }, location.origin, [port2])
  })
}
