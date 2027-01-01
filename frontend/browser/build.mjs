import ts from '../../phase1/node_modules/typescript/lib/typescript.js'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { assets, grammars } from './static.mjs'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
execFileSync(
  process.execPath,
  ['../../phase1/node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'],
  { stdio: 'inherit' },
)
const dir = 'dist'
await mkdir(dir, { recursive: true })
// Fail closed if a previous build left unrelated files in the public directory.
for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (!entry.isFile() || !Object.hasOwn(assets, entry.name))
    throw Error('Unexpected static output: ' + entry.name)
}
// tree-sitter-wasms ships external scanners that import C library helpers
// omitted by web-tree-sitter's smaller Emscripten runtime. Provide the C
// locale classification and turn scanner assertions into recoverable errors.
const scannerImports = {
  name: 'scanner-imports',
  setup(builder) {
    builder.onLoad({ filter: /[\\/]web-tree-sitter[\\/]tree-sitter\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const marker = 'var wasmImports = {'
      if (!source.includes(marker)) throw Error('Review Tree-sitter scanner imports after upgrade')
      return { contents: source.replace(marker, marker + `
        isalpha: (code) => Number((code >= 65 && code <= 90) || (code >= 97 && code <= 122)),
        __assert_fail: () => { throw Error("Scanner assertion failed") },
        abort: () => { throw Error("Scanner aborted") },
      `), loader: 'js' }
    })
  },
}
const bundle = await build({
  plugins: [scannerImports],
  absWorkingDir: process.cwd(),
  entryPoints: {
    main: '../src/browser/main.tsx',
    worker: '../src/browser/engine/worker.ts',
    excerpt: '../src/browser/engine/excerpt.ts',
  },
  outdir: dir,
  bundle: true,
  write: false,
  metafile: true,
  format: 'esm',
  jsx: 'automatic',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  external: ['fs', 'fs/promises', 'module', 'path', 'url', 'node:*'],
  define: { 'process.env.NODE_ENV': '"production"' },
})
for (const path of Object.keys(bundle.metafile.inputs)) {
  if (
    !/^(?:\.\.\/src\/browser\/|\.\.\/\.\.\/phase1\/(?:input|analysis|model)\.ts$|\.\.\/(?:\.\.\/phase1\/)?node_modules\/(?:react|react-dom|scheduler|lucide-react|fflate|web-tree-sitter)\/)/.test(
      path.replaceAll('\\', '/'),
    )
  )
    throw Error('Unexpected runtime dependency: ' + path)
}
// The landing map shows real local imports from this build only. Keep the
// graph independent of visitor sessions, third-party sources and absolute paths.
const local = new Map()
for (const id of Object.keys(bundle.metafile.inputs)) {
  const path = id.replaceAll('\\', '/')
  if (path.includes('/node_modules/')) continue
  if (path.startsWith('../src/browser/')) local.set(id, path.slice(15))
  else if (path.startsWith('../../phase1/')) local.set(id, path.slice(6))
}
const importers = new Map(
  Array.from(local.values())
    .sort()
    .map((name) => [name, new Set()]),
)
for (const [id, name] of local) {
  for (const edge of bundle.metafile.inputs[id].imports) {
    const target = local.get(edge.path)
    if (target && target !== name && !edge.external) importers.get(target).add(name)
  }
}
const graph = Array.from(importers, ([name, sources]) => [name, [...sources].sort()])
// Extract the actual GitHub GET templates used by the browser loader. Only
// approved URL components are displayed, never arbitrary source or user input.
const source = ts.createSourceFile(
  'input.ts',
  await readFile('../../phase1/input.ts', 'utf8'),
  ts.ScriptTarget.Latest,
  true,
)
const loader = source.statements.find(
  (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'github',
)
const transport = source.statements.find(
  (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'responseFor',
)
const requests = []
function describe(node) {
  if (ts.isStringLiteral(node)) return node.text
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return describe(node.left) + describe(node.right)
  }
  if (ts.isCallExpression(node) && node.expression.getText(source) === 'encodeURIComponent')
    return '{ref}'
  if (node.getText(source) === 'api') return base
  const value = new Map([
    ['name', '{owner}/{repo}'],
    ['commit', '{sha}'],
    ['path', '{path}'],
    ['item.sha', '{blob}'],
    ['sha', '{tree}'],
  ]).get(node.getText(source))
  if (!value) throw Error('Review GitHub path template at ' + node.pos)
  return value
}
let base
function collect(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'api')
    base = describe(node.initializer)
  if (ts.isCallExpression(node)) {
    const op = node.expression.getText(source)
    const arg = node.arguments[0]
    if (
      ['get', 'request', 'responseFor'].includes(op) &&
      arg &&
      !arg.getText(source).startsWith('api + path')
    ) {
      if (!base) throw Error('Missing GitHub API base')
      const url = op === 'get' ? base + describe(arg) : describe(arg)
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      if (!requests.some((entry) => entry.url === url)) requests.push({ url, line, method: 'GET' })
    }
  }
  ts.forEachChild(node, collect)
}
if (
  !loader ||
  !transport ||
  !transport.getText(source).includes('fetch(') ||
  /\bmethod\s*:/.test(transport.getText(source))
)
  throw Error('Review landing page GitHub transport')
collect(loader)
if (
  !requests.length ||
  requests.some(
    (r) =>
      !/^https:\/\/(api\.github\.com|codeload\.github\.com|raw\.githubusercontent\.com)\//.test(
        r.url,
      ),
  )
)
  throw Error('Unexpected GitHub route')
const template = await readFile('landing.html', 'utf8')
const marker = '/* ARCHON_IMPORT_GRAPH */[]'
if (!template.includes(marker)) throw Error('Missing landing import graph marker')
const landing = template
  .replace('/* ARCHON_REQUESTS */[]', () => JSON.stringify(requests).replaceAll('<', '\\u003c'))
  .replace(marker, () => JSON.stringify(graph).replaceAll('<', '\\u003c'))

// Publish only after the entire import graph passes the allowlist.
// Share the landing artwork and Latin typefaces without loading the landing page.
function embedded(pattern) {
  const bytes = template.match(pattern)?.[1]
  if (!bytes) throw Error('Missing landing artwork or font: ' + pattern)
  return Buffer.from(bytes, 'base64')
}
await writeFile(dir + '/archon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
  <circle cx="20" cy="20" r="20" fill="white"/>
  <path d="M10 29L20 7L30 29L20 22Z" fill="#103ee4"/>
</svg>`)
await writeFile(dir + '/meadow.webp', embedded(/const landscape="data:image\/webp;base64,([^"]+)"/))
for (const family of ['Geist', 'Newsreader']) {
  const face = template.match(/@font-face\s*\{[^}]+}/g)?.find(rule =>
    rule.includes("font-family: '" + family + "'") && rule.includes('U+0000-00FF'))
  const data = face?.split('base64,')[1]?.split(')')[0]
  if (!data) throw Error('Missing Latin font: ' + family)
  await writeFile(dir + '/' + family.toLowerCase() + '.woff2', Buffer.from(data, 'base64'))
}
await writeFile(dir + '/landing.html', landing)
const filesForExtension = {}
for (const name of ['manifest.json','action.js','bridge.js','archive.html','archive.js'])
  filesForExtension[name] = await readFile(new URL('./extension/'+name, import.meta.url))
await writeFile(dir + '/archon-extension.zip',zipSync(filesForExtension))
await writeFile(dir + '/badge.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="153" height="24" role="img" aria-label="Explore in ARCHON"><rect width="153" height="24" rx="5" fill="#103ee4"/><path fill="white" d="M7 19L14 5L21 19L14 15Z"/><text x="28" y="16" font-family="Arial,sans-serif" font-size="12" fill="white">Explore in ARCHON</text></svg>')
for (const file of bundle.outputFiles) await writeFile(file.path, file.contents)
for (const file of ['index.html', 'style.css']) await copyFile(file, dir + '/' + file)
await copyFile(
  '../../phase1/node_modules/web-tree-sitter/tree-sitter.wasm',
  dir + '/tree-sitter.wasm',
)
for (const lang of grammars)
  await copyFile(
    '../../phase1/node_modules/tree-sitter-wasms/out/tree-sitter-' + lang + '.wasm',
    dir + '/' + lang + '.wasm',
  )
if ((await readdir(dir)).length !== Object.keys(assets).length)
  throw Error('Incomplete static output')
console.log('Browser entry built with strict checking and no legacy account or API clients.')
