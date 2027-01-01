// Only accept the direct local ARCHON parent. Do not accept a URL or request options.
window.addEventListener(
  'message',
  async (event) => {
    if (
      window === parent ||
      parent !== top ||
      event.source !== parent ||
      location.ancestorOrigins[0] !== 'http://127.0.0.1:5173' ||
      event.origin !== 'http://127.0.0.1:5173' ||
      event.ports.length !== 1
    )
      return
    const port = event.ports[0]
    const { repo, sha } = event.data || {}
    if (
      typeof repo !== 'string' ||
      !/^[a-z0-9-]{1,39}[/][\w.-]{1,100}$/i.test(repo) ||
      /[/]\.+$/.test(repo) ||
      typeof sha !== 'string' ||
      !/^[a-f0-9]{40}$/.test(sha)
    )
      return port.postMessage(null)
    const controller = new AbortController()
    window.addEventListener('pagehide', () => controller.abort(), { once: true })
    try {
      port.postMessage('ready')
      const response = await fetch('https://codeload.github.com/' + repo + '/zip/' + sha, {
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      })
      if (!response.ok || !response.body) throw Error()
      const reader = response.body.getReader()
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const buffer =
          value.byteLength === value.buffer.byteLength ? value.buffer : value.slice().buffer
        total += buffer.byteLength
        port.postMessage(buffer, [buffer])
      }
      port.postMessage({ complete: total })
    } catch {
      controller.abort()
      port.postMessage(null)
    } finally {
      port.close()
    }
  },
  { once: true },
)
