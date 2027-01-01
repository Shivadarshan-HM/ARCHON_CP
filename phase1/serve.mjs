// Static loopback preview, no API or upload handler.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
}
const policy =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; worker-src 'self'; connect-src 'self' https://api.github.com https://codeload.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
export function preview(port = 0) {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const file = req.url === '/' ? 'index.html' : req.url.slice(1)
      const type = types[file.split('.').pop()]
      if (req.method !== 'GET' || !/^[a-z-]+\.(js|html|css|wasm)$/.test(file) || !type)
        return res.writeHead(404).end()
      try {
        const data = await readFile(new URL('dist/' + file, import.meta.url))
        res
          .writeHead(200, {
            'Content-Type': type,
            'Cache-Control': 'no-store',
            'Content-Security-Policy': policy,
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
          })
          .end(data)
      } catch {
        res.writeHead(404).end()
      }
    })
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () =>
      resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' }),
    )
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log((await preview(4178)).url)
