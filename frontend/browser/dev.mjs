import { watch } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { preview } from './serve.mjs'
const dir = new URL('./', import.meta.url)
const build = () =>
  execFileSync(process.execPath, [fileURLToPath(new URL('build.mjs', dir))], { stdio: 'inherit' })
build()
console.log((await preview(5173, undefined, 'landing.html')).url)
let timer
function refresh() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      build()
      console.log('Rebuilt. Refresh the browser.')
    } catch {
      console.error('Build failed. Edit a source file to retry.')
    }
  }, 200)
}
watch(new URL('../src/browser/', dir), { recursive: true }, refresh)
for (const path of ['./', '../../phase1/', '../src/types/']) {
  watch(new URL(path, dir), (_, name) => {
    if (name && /\.(ts|css|html|mjs|json)$/.test(name)) refresh()
  })
}
