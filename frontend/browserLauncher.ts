import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin, Connect } from 'vite'
import { assets, policy } from './browser/static.mjs'

// Keep the archived React app separate from the worker and its WASM files.
export function browserLauncher(): Plugin {
  const files = new Map<string, Buffer>()
  function compile() {
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./browser/build.mjs', import.meta.url))],
      { stdio: 'inherit' },
    )
    for (const name of Object.keys(assets)) {
      const data = readFileSync(new URL('./browser/dist/' + name, import.meta.url))
      files.set(
        name,
        name === 'index.html'
          ? Buffer.from(
              data
                .toString()
                .replace('href="/style.css"', 'href="/landing/style.css"')
                .replace('src="/main.js"', 'src="/landing/main.js"'),
            )
          : data,
      )
    }
  }
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const match = /^\/landing(?:\/([^/]*))?$/.exec(req.url?.split('?')[0] ?? '')
    if (!match) return next()
    const name = match[1] || 'index.html'
    const data = files.get(name)
    if (!data) {
      res.statusCode = 404
      res.end()
      return
    }
    res.setHeader('Content-Type', assets[name])
    res.setHeader('Content-Security-Policy', policy)
    res.setHeader('Cache-Control', 'no-store')
    res.end(data)
  }
  let production = false
  return {
    name: 'archon-browser-launcher',
    configResolved(config) {
      production = config.command === 'build'
    },
    configureServer(server) {
      compile()
      server.middlewares.use(serve)
    },
    buildStart() {
      if (!production) return
      compile()
      for (const [name, source] of files)
        this.emitFile({ type: 'asset', fileName: 'landing/' + name, source })
    },
    configurePreviewServer(server) {
      for (const name of Object.keys(assets))
        files.set(
          name,
          readFileSync(resolve(server.config.root, server.config.build.outDir, 'landing', name)),
        )
      server.middlewares.use(serve)
    },
  }
}
