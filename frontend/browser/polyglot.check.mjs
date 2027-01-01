import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'
import { preview } from './serve.mjs'
const bundle = await build({
  stdin: {
    contents:
      "export {restore} from './exports/portable';export {AnalysisSession} from './engine/AnalysisSession';export {symbolGraph} from './symbols/model';export {impact,impactIndex,roots} from './impact/model';export {workflows} from './workflow/model';export {languageNames} from '../../../phase1/input'",
    resolveDir: fileURLToPath(new URL('../src/browser/', import.meta.url)),
    loader: 'ts',
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
})
const {
  restore,
  AnalysisSession,
  symbolGraph,
  impact,
  impactIndex,
  roots,
  workflows,
  languageNames,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
// Exercise both the AST and supplemental language collectors beyond former cutoffs.
const padding = ' '.repeat(3 * 1024 * 1024)
const files = {
  ...Object.fromEntries(
    Array.from({ length: 67 }, (_, i) => [
      'packages/p' + i + '/package.json',
      JSON.stringify({
        name: 'p' + i,
        dependencies: { react: '1' },
        description: ' '.repeat(i < 4 ? 300000 : 0),
      }),
    ]),
  ),
  'packages/p66/index.ts': 'export function local(){}',
  'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@lib/*': ['./lib/*'] } } }),
  'lib/items.ts': 'export function list(){}',
  'consumer.ts':
    "import {list} from '@lib/items';\nimport {local} from 'p66';\nfunction useBoth(){list();local()}",
  'pom.xml': '<dependency><artifactId>spring-boot-starter-web</artifactId></dependency>',
  'build.gradle': "implementation 'org.hibernate:hibernate-core:6'",
  'Cargo.toml': '[dependencies]\naxum = "0.8"',
  'go.mod': 'module demo\nrequire github.com/gin-gonic/gin v1.0.0',
  'composer.json': '{"require":{"laravel/framework":"11"}}',
  'pyproject.toml': '[project]\ndependencies = ["django>=5"]',
  Gemfile: "gem 'rails'",
  'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter',
  'app.csproj': '<PackageReference Include="Microsoft.EntityFrameworkCore" />',
  'Package.swift': '.package(url: "https://github.com/vapor/Vapor.git", from: "4.0.0")',
  'CMakeLists.txt': 'find_package(OpenSSL REQUIRED)',
  '.env.example': 'API_TOKEN=DO_NOT_EXPORT\\n\n# COMMENT=NEVER_SHOW',
  '.env': 'HIDDEN_SETTING=DO_NOT_EXPORT',
  'env.go': 'package main\nfunc load(){ os.Getenv("REGION") }',
  'env.rs': 'fn read(){std::env::var("DB_URL").expect("DO_NOT_EXPORT");}',
  'routes.ts':
    "import express from 'express';\nconst router=express.Router();\nfunction list(){}\nrouter.get('/users', auth, list);\nexport default router",
  'server.ts':
    "import express from 'express';\nimport router from './routes';\nconst app=express();\napp.use('/api',router);\nfetch('/api/users');",
  'v2.py':
    "from fastapi import FastAPI, APIRouter\napp=FastAPI()\nr=APIRouter(prefix='/items')\n@r.post('/add',response_model=Output)\ndef add(item: Input):\n    pass\napp.include_router(r,prefix='/v2')",
  'schema.prisma': 'model Order {\n  id Int @id\n  title String\n}',
  'db.sql':
    'CREATE TABLE products (\n' +
    Array.from({ length: 10005 }, (_, i) => 'col' + i + ' INT').join(',\n') +
    '\n);\nCREATE TABLE detail (id INT PRIMARY KEY, product INT REFERENCES products(col0));',
  'db.py':
    'from django.db import models\nclass Product(models.Model):\n    name = models.CharField(max_length=100)',
  'User.java': '@Entity\npublic class User {\n@Id\nprivate int id;\n}',
  'orm.ts': '@Entity()\nclass Account {\n@PrimaryColumn()\nid: number;\n}',
  'Entity.cs': '[Table("Books")]\nclass Book {\npublic int Id { get; set; }\n}',
  'mongodb.js': 'const schema = new mongoose.Schema({ title: String });',
  'db.js': "const Record = sequelize.define('record', {title:DataTypes.STRING});",
  'types.graphql': 'type Query { product: Product }',
  'service.proto': 'service Shop { rpc Find (Item) returns (Product); }',
  'socket.js': "const ws=new WebSocket('wss://DO_NOT_EXPORT')",
  'params.js':
    'function many(' +
    Array.from({ length: 45 }, (_, i) => 'a' + i).join(',') +
    '){' +
    '('.repeat(140) +
    'helper()' +
    ')'.repeat(140) +
    '}\nfunction helper(){}',

  'large.js':
    padding +
    '\nfunction ping() {}\nfunction afterLimit() {\n' +
    'ping();\n'.repeat(20001) +
    'ping();\n}',
  'large.go':
    'package demo\n' + padding + '\nfunc run(){\n' + 'work()\n'.repeat(20003) + '}\nfunc work(){}',
  'large.yaml':
    'openapi: 3.1.0\npaths:\n' +
    Array.from({ length: 10003 }, (_, i) => '  /path' + i + ':\n    get: {}\n').join(''),

  'flask.py':
    'from flask import Flask\napp=Flask(__name__)\n@app.route("/messages", methods=["POST","PUT"])\ndef send():\n    deliver()\ndef deliver():\n    pass',
  'openapi.yml':
    'openapi: 3.1.0\npaths:\n  /people:\n    patch:\n      description: Demo\ncomponents:\n  /fake:\n    post:',
  'neg.rs': '/* #[get("/fake")] */\nfn example(){ let x = "example"; }',
  'neg.vue':
    '<script>\n// fetch("/fake")\nfunction example(){ const x = \'fetch("/fake")\'; }\n</script>',
  'more.r': 'run <- function() { helper() }\nhelper <- function() { return(1) }',
  'more.erl': 'run() -> helper().\nhelper() -> ok.',
  'more.clj': '(defn run [] (helper))\n(defn helper [] 1)',
  'more.asm': 'run:\n call helper\nhelper:\n ret',
  'more.lua': 'local m = require("helper")\nfunction run() m.work() end',
  'helper.lua': 'function work() end',
  'more.rs': 'use crate::util::check;\nfn run(){check();}',
  'more.f90':
    'subroutine run()\n call helper()\nend subroutine\nsubroutine helper()\nend subroutine',
  'more.sh': 'run() { helper; }\nhelper() { echo ok; }',

  'Main.java':
    'import api.Service;\nclass Main {\n@GetMapping("/orders")\npublic void orders(){ Service.load(); }\n// @PostMapping("/fake")\n}',
  'api/Service.java':
    'package api;\npublic class Service { public static void load(){ save(); } static void save(){} }',
  'main.go':
    'package main\nimport "net/http"\nfunc main(){ http.HandleFunc("POST /items", create) }\nfunc create(){ store() }\nfunc store(){}',
  'api.rs': 'mod util;\n#[get("/health")]\nfn health(){ util::check(); }',
  'util.rs': 'pub fn check() {}',
  'index.php':
    "<?php\nrequire 'util.php';\nRoute::get('/orders', 'show');\nfunction show(){ work(); }",
  'util.php': '<?php function work(){}',
  'api.rb': "require_relative 'helper'\nget '/ruby' do\nend\ndef show()\n helper()\nend",
  'helper.rb': 'def helper()\nend',
  'api.cs': 'class Api {\n[HttpPut("/update")]\npublic void Update(){ Save(); }\nvoid Save(){}\n}',
  'api.kt': 'fun show() { get("/kotlin") { } }',
  'a.c': '#include "local.h"\nint readData(){ return 1; }\nint run(){return readData();}',
  'local.h': 'int readData();',
  'a.cpp': '#include "local.h"\nvoid run(){}',
  'a.m': '#import "local.h"\nvoid run(){}',
  'a.dart': "import 'b.dart';\nvoid main(){ work(); }",
  'b.dart': 'void work(){}',
  'a.swift': 'func run(){ app.get("/swift") }',
  'a.scala': 'object Api { def run() = 1 }',
  'a.sh': 'source ./b.sh\nrun() { echo ok; }',
  'b.sh': 'echo ok',
  'a.el': '(defun run () (other))',
  'a.ex': 'defmodule Demo do\n def run(), do: other()\nend',
  'a.ml': 'let run x = other x',
  'a.res': 'let run = x => other(x)',
  'a.lua': 'local m = require("thing")\nfunction run() end',
  'thing.lua': 'return {}',
  'a.luau': 'function run() end',
  'a.zig': 'const u = @import("b.zig");\nfn run() void {}',
  'b.zig': 'pub fn b() void {}',
  'a.sol': 'contract A { function run() public {} }',
  'a.erl': 'run() -> other().',
  'a.fs': 'let run x = other x',
  'a.clj': '(defn run [] (other))',
  'a.asm': 'run:\n call other',
  'a.f90': 'subroutine run()\nend subroutine',
  'a.groovy': 'def run(){ other() }',
  'a.jl': 'function run()\n other()\nend',
  'a.ps1': 'function Run { Other }',
  'a.r': 'run <- function() { other() }',
  'a.hs': 'run x = other x',
  'a.pl': 'sub run { other(); }',
  'a.elm': 'run x = other x',
  'a.ql': 'predicate run() { other() }',
  'a.sql': 'create procedure run() begin call other(); end;',
  'a.tla': '---- MODULE a ----\nRun(x) == x\n====',
  'a.rdl': 'addrmap demo { };',
  'a.css': '@import "b.css";',
  'b.css': 'body {}',
  'a.html': '<script src="app.js"></script><form action="/submit" method="post"></form>',
  'a.erb': '<script src="app.js"></script>',
  'a.vue': '<script>\nimport "./app.js";\nfunction run(){fetch("/vue")}\n</script>',
  'a.svelte': '<script>\nimport "./app.js";\nfunction run(){fetch("/svelte")}\n</script>',
  'a.toml': 'path = "app.js"',
  'a.yaml': 'include: ./app.js',
  'app.js': 'export function run(){}',
  'a.ts': 'function run(){}',
  'a.tsx': 'function Run(){return <div/>}',
  'a.py': 'def run():\n    pass',
  'x/Dup.java': 'class Dup {}',
  'y/Dup.java': 'class Dup {}',
  'amb.java': 'import Dup;\nclass Test {}',
  'negative.go':
    'package demo\n// r.GET("/fake", run)\nfunc f(){ r.GET("/dynamic" + name, run); s := "run()" }',
}
const { server, url } = await preview()
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', timeout: 90000 })
  const p = await browser.newPage()
  await p.route('**/*', (route) =>
    route.request().url().startsWith(url) ? route.continue() : route.abort(),
  )
  await p.goto(url)
  const bytes = zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => ['demo/' + path, Buffer.from(text)]),
    ),
  )
  const report = await p.evaluate(
    (bytes) =>
      new Promise((resolve, reject) => {
        const w = new Worker('./worker.js', { type: 'module' })
        w.onerror = (e) => reject(Error(e.message))
        w.onmessage = ({ data }) => {
          if (data.error || data.result) {
            w.terminate()
            if (data.error) reject(Error(data.error))
            else resolve(JSON.parse(JSON.stringify(data.result)))
          }
        }
        w.postMessage({ kind: 'zip', file: new File([new Uint8Array(bytes)], 'mixed.zip') })
      }),
    Array.from(bytes),
  )
  delete report.locations
  const snap = new AnalysisSession({}, { kind: 'zip', file: {} }, report).getRepositorySnapshot()
  const serialized = new AnalysisSession({}, { kind: 'zip', file: {} }, report).exportPortable()
  const restored = new AnalysisSession(
    {},
    { kind: 'portable' },
    await restore(new File([serialized], 'session.json')),
  ).getRepositorySnapshot()
  assert.deepEqual(restored.evidence, snap.evidence)
  assert.deepEqual(restored.dependencies, snap.dependencies)
  const graph = symbolGraph(snap),
    index = impactIndex(snap, graph)
  for (const [path, name, count] of [
    ['large.js', 'afterLimit', 20002],
    ['large.go', 'run', 20003],
  ]) {
    const file = graph.byFile.get(path)
    const entry = file?.find((e) => e.name === name)
    assert.equal(entry?.outgoing.length, count, path)
    assert.equal(entry.outgoing.at(-1)?.target?.incoming.length, count)
    assert.equal(report.files.find((f) => f.path === path)?.scan, undefined)
  }
  const operations = snap.evidence.findings.filter(
    (f) => f.path === 'large.yaml' && f.kind === 'route',
  )
  assert.equal(operations.length, 10003)
  assert.equal(operations.at(-1).label, 'GET /path10002')
  assert.equal(snap.evidence.limited, false)
  assert.ok(!snap.evidence.codeLimited)
  console.log(
    'PASS 3 MiB+ JS and Go syntax, 40,005 linked calls, 10,003 OpenAPI findings and portable round trip',
  )
  assert.doesNotMatch(serialized, /DO_NOT_EXPORT|HIDDEN_SETTING|NEVER_SHOW/)
  const facts = snap.evidence.findings
  const labels = new Set(facts.map((f) => f.label))
  const missing = [
    'Spring Boot',
    'Hibernate',
    'Axum',
    'Gin',
    'Laravel',
    'Django',
    'Rails',
    'Flutter',
    'Entity Framework Core',
    'Vapor',
    'OpenSSL',
    'API_TOKEN',
    'REGION',
    'DB_URL',
    'GET /api/users',
    'POST /v2/items/add',
    'Response model Output',
    'Request type candidate Input',
    'GET /api/users candidate match',
    'Middleware candidate auth',
    'GraphQL type Query',
    'gRPC Find',
    'WebSocket client',
    'Multiple npm packages',
  ].filter((x) => !labels.has(x))
  assert.deepEqual(missing, [])
  assert.equal(facts.filter((f) => f.label === 'React').length, 67)
  assert.equal(snap.evidence.manifestsSkipped, 0)
  const models = facts.filter((f) => f.schema)
  assert.equal(models.find((f) => f.label === 'products')?.schema.columns.length, 10005)
  assert.equal(
    models.find((f) => f.label === 'detail')?.schema.columns[1].reference.target,
    'products.col0',
  )
  for (const label of ['Product', 'Order', 'User', 'Account', 'Book', 'schema', 'Record'])
    assert.ok(models.find((f) => f.label === label)?.schema.columns.length, label)
  const many = graph.byFile.get('params.js')[0]
  assert.equal(many.info.params.length, 45)
  assert.equal(many.outgoing[0]?.target?.name, 'helper')
  assert.deepEqual(
    graph.byFile.get('consumer.ts')[0].outgoing.map((l) => l.target?.name),
    ['list', 'local'],
  )
  console.log(
    'PASS manifests, aliases, workspace packages, literal mounts, protocols, ORM, SQL, deep scopes and example-key privacy',
  )
  const flow = workflows(graph, snap.evidence.findings)
  const routes = flow.starts.filter((s) => s.route).map((s) => [s.title, s.entry?.name])
  for (const source of [
    'Main.java',
    'api.rs',
    'index.php',
    'api.rb',
    'a.c',
    'a.cpp',
    'a.m',
    'a.dart',
    'a.sh',
    'a.lua',
    'a.zig',
    'a.css',
    'a.html',
    'a.erb',
    'a.vue',
    'a.svelte',
    'a.toml',
    'a.yaml',
  ]) {
    assert.ok(
      report.edges.some((e) => e.source === source),
      source,
    )
  }
  for (const [file, name] of Object.entries({
    'more.r': 'helper',
    'more.erl': 'helper',
    'more.clj': 'helper',
    'more.asm': 'helper',
    'more.f90': 'helper',
    'more.sh': 'helper',
    'more.rs': 'check',
    'more.lua': 'work',
    'a.c': 'readData',
  })) {
    assert.ok(
      graph.byFile.get(file)?.some((e) => e.outgoing.some((link) => link.target?.name === name)),
      file + ' calls ' + name,
    )
  }
  for (const label of ['GET /vue', 'GET /svelte', 'POST /submit'])
    assert.ok(
      snap.evidence.findings.some((f) => f.kind === 'request' && f.label === label),
      label,
    )
  assert.ok(!snap.evidence.findings.some((f) => f.label.includes('/fake')))
  assert.ok(routes.some(([title]) => title === 'PATCH /people'))
  for (const lang of Object.keys(languageNames).filter((l) => l !== 'text'))
    assert.ok(
      report.files.some(
        (f) =>
          f.language === lang &&
          (f.symbols.length || report.edges.some((edge) => edge.source === f.path)),
      ),
      lang,
    )
  for (const [title, name] of [
    ['GET /orders', 'orders'],
    ['GET /orders', 'show'],
    ['POST /messages', 'send'],
    ['PUT /messages', 'send'],
    ['POST /items', 'create'],
    ['GET /health', 'health'],
    ['PUT /update', 'Update'],
  ])
    assert.ok(
      routes.some(([t, n]) => t === title && n === name),
      title,
    )
  assert.ok(!routes.some(([title]) => /fake|dynamic/.test(title)))
  assert.ok(!report.edges.some((e) => e.source === 'amb.java'))
  for (const [file, name, route] of [
    ['api/Service.java', 'save', 'GET /orders'],
    ['main.go', 'store', 'POST /items'],
    ['flask.py', 'deliver', 'POST /messages'],
    ['util.rs', 'check', 'GET /health'],
    ['api.cs', 'Save', 'PUT /update'],
  ]) {
    const target = graph.byFile.get(file).find((e) => e.name === name)
    const titles = impact(roots(index, target), 5).results.map((s) => s.item.title)
    assert.ok(titles.includes(route), file + ' ' + titles.join(','))
  }
  console.log('PASS mixed-language browser worker, workflow and reverse impact')
} catch (e) {
  console.error(
    e.message,
    e.stack
      ?.split('\n')
      .filter((s) => s.length < 300)
      .slice(0, 6),
  )
  process.exitCode = 1
} finally {
  await browser?.close()
  server.close()
}
