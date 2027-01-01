// Run archive reads in a short-lived extension page. The background worker
// can sleep without interrupting an active download.
if (
  location.origin === 'http://127.0.0.1:5173' &&
  ['/', '/index.html'].includes(location.pathname)
) {
  window.addEventListener('message', (event) => {
    if (
      event.origin !== location.origin ||
      event.source !== window ||
      event.data?.kind !== 'archon:zip' ||
      event.ports.length !== 1
    )
      return
    const client = event.ports[0]
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.title = 'ARCHON archive transfer'
    frame.referrerPolicy = 'no-referrer'
    const { port1, port2 } = new MessageChannel()
    let ended = false
    function finish() {
      if (ended) return
      ended = true
      client.postMessage(null)
      client.close()
      port1.close()
      frame.remove()
    }
    client.onmessage = finish
    port1.onmessage = ({ data }) => {
      if (ended) return
      if (!data) return finish()
      if (data instanceof ArrayBuffer) client.postMessage(data, [data])
      else client.postMessage(data)
    }
    client.postMessage('connecting')
    frame.onerror = finish
    frame.onload = () => {
      if (ended) return
      try {
        frame.contentWindow.postMessage(
          { repo: event.data.repo, sha: event.data.sha },
          'chrome-extension://' + chrome.runtime.id,
          [port2],
        )
      } catch {
        finish()
      }
    }
    try {
      frame.src = chrome.runtime.getURL('archive.html')
      document.documentElement.append(frame)
    } catch {
      finish()
    }
  })
}
