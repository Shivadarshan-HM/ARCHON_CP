import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  stdin: {
    contents:
      "export * from './src/browser/data/model';export * from './src/browser/engine/signals';export * from './src/browser/data/usage';export * from './src/browser/engine/dataFacts'",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { schemaGraph, signals, usageIndex, meta, relationship, enrichModels } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)

function parse(files) {
  const findings = [],
    facts = { fields: new Map(), enums: new Set(), uses: [] }
  for (const [path, lang, text] of files) signals(path, lang, text, (f) => findings.push(f), facts)
  enrichModels(findings, facts)
  return { graph: schemaGraph(findings), findings, facts }
}
test('Prisma header is not a field, FK and enum metadata use declarations', () => {
  const { graph, facts } = parse([
    [
      'schema.prisma',
      'text',
      'enum Role {\n ADMIN\n}\nmodel User {\n id Int @id\n role Role\n}\nmodel Account {\n owner User @relation(fields: [userId], references: [id])\n userId Int @unique\n}',
    ],
  ])
  const user = graph.nodes.find((n) => n.name === 'User')
  assert.deepEqual(
    user.schema.columns.map((c) => c.name),
    ['id', 'role'],
  )
  assert(meta(facts, user, user.schema.columns[1]).flags.includes('Enum'))
  const [edge] = graph.incoming.get(user)
  assert.equal(edge.column.name, 'userId')
  assert.equal(relationship(edge, facts), '1:1')
})
test('SQL flags, links and operation candidates ignore literal and comment text', () => {
  const { graph, facts } = parse([
    [
      'db.sql',
      'sql',
      "CREATE TABLE users (id INT PRIMARY KEY, email TEXT NOT NULL UNIQUE DEFAULT 'PRIVATE_VALUE');\nCREATE TABLE orders (owner INT REFERENCES users(id));\n-- DELETE FROM users\nSELECT email FROM users;",
    ],
  ])
  const user = graph.nodes.find((n) => n.name === 'users')
  assert.equal(relationship(graph.incoming.get(user)[0], facts), '1:N')
  assert.deepEqual(meta(facts, user, user.schema.columns[1]).flags, [
    'Required',
    'Unique',
    'Default',
  ])
  assert.equal(facts.uses.length, 1)
  assert.equal(facts.uses[0].operation, 'Read')
  assert(!JSON.stringify([...facts.fields]).includes('PRIVATE_VALUE'))
})
test('multiline ORM calls never link duplicate models or invent routes', () => {
  const { graph, facts, findings } = parse([
    [
      'app.ts',
      'typescript',
      "// prisma.user.delete()\nconst s='prisma.user.create()'\nprisma.user.update({\n data: {email: x}\n})",
    ],
    ['a.prisma', 'text', 'model User {\n id Int @id\n}'],
  ])
  assert.equal(facts.uses.length, 1)
  assert(facts.uses[0].fields.includes('email'))
  const symbols = { byFile: new Map([['app.ts', []]]) }
  const matches = usageIndex(graph.nodes, findings, symbols, facts)
  assert.equal(matches.get(graph.nodes[0])[0].route, undefined)
  assert.equal(
    usageIndex([...graph.nodes, { ...graph.nodes[0], path: 'b.prisma' }], findings, symbols, facts)
      .size,
    0,
  )
})
