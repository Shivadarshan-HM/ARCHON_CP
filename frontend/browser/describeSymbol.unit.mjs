import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  entryPoints: ['../src/browser/symbols/describeSymbol.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { describeSymbol } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
const entry = {
  name: 'total',
  kind: 'function',
  line: 2,
  info: { params: ['items'], end: 3 },
  children: [],
  outgoing: [],
}
test('attached comments and explicit annotations stay local to the selection', () => {
  const data = describeSymbol(entry, {
    line_start: 1,
    content:
      '/** Adds prices. */\nfunction total(items: Item[]): number {\n return items.length; }\nfunction unrelated(){}',
  })
  assert.equal(data.purpose, 'Adds prices.')
  assert.equal(data.type, 'number')
  assert.equal(data.params[0].type, 'Item[]')
  assert.equal(data.result, 'items.length')
  assert.equal(data.code.length, 2)
})
test('missing source leaves undocumented types and purposes unknown', () => {
  const data = describeSymbol(entry)
  assert.equal(data.type, undefined)
  assert.equal(data.params[0].type, undefined)
  assert.equal(data.example, undefined)
  assert.equal(data.result, undefined)
  assert.match(data.purpose, /No description/)
})
test('boolean false and Python annotations are recognized', () => {
  assert.equal(
    describeSymbol({ ...entry, info: { ...entry.info, booleanReturn: false } }).type,
    'boolean',
  )
  const data = describeSymbol(entry, {
    line_start: 2,
    content: 'def total(items: list) -> int:\n    return len(items)',
  })
  assert.equal(data.type, 'int')
  assert.equal(data.params[0].type, 'list')
})
