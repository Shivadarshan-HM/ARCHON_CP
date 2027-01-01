import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { assets, policy } from './static.mjs'

// Only the standalone hero loads embedded artwork and fonts. Authorize
// its two inline blocks by hash without relaxing the analyzer's CSP.
function heroPolicy(content) {
  const html = content.toString().replaceAll('\r\n', '\n')
  const hash = (tag) => {
    const block = html.split('<' + tag + '>')[1].split('</' + tag + '>')[0]
    return "'sha256-" + createHash('sha256').update(block).digest('base64') + "'"
  }
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    'style-src ' + hash('style'),
    'script-src ' + hash('script'),
    'font-src data:',
    'img-src data:',
    'media-src data:',
  ].join('; ')
}

export function preview(port = 0, root = new URL('./dist/', import.meta.url), home = 'index.html') {
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    const route =
      /^\/(?:workspace|dashboard|auth)(?:\/|$)|^\/(?:login|signup|landing|forgot-password|reset-password|github\/callback)\/?$/.test(
        path,
      )
    const filename = req.url === '/' ? home : path === '/' || route ? 'index.html' : path.slice(1)
    if (req.method !== 'GET' || !path.startsWith('/') || !Object.hasOwn(assets, filename))
      return res.writeHead(404).end()
    try {
      const content = await readFile(new URL(filename, root))
      res
        .writeHead(200, {
          'Content-Type': assets[filename],
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': filename === 'landing.html' ? heroPolicy(content) : policy,
        })
        .end(content)
    } catch {
      res.writeHead(404).end()
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () =>
      resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' }),
    )
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = process.argv.lastIndexOf('--port')
  console.log(
    (await preview(arg < 0 ? 4179 : Number(process.argv[arg + 1]), undefined, 'landing.html')).url,
  )
}
