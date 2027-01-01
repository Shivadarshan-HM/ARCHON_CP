import {mark,readPackages,reviewFacts} from '../review/facts'
import {packageSetup} from '../understand/setup'
import { sourceDecoder } from '../../../../phase1/input'
import type { Finding } from './types'
import { filtered, type Input } from '../../../../phase1/input'

export const classic = /(^|\/)(package\.json|requirements\.txt)$/
export const manifest =
  /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|pom\.xml|build\.gradle(?:\.kts)?|Cargo\.toml|go\.mod|composer\.json|Gemfile|pubspec\.yaml|[^/]+\.csproj|Package\.swift|CMakeLists\.txt|[tj]sconfig\.json)$/
export const example = /(^|\/)\.env\.example$/
const catalog = new Map(
  Object.entries({
    react: 'React',
    express: 'Express',
    next: 'Next.js',
    vue: 'Vue',
    typescript: 'TypeScript',
    svelte: 'Svelte',
    fastify: 'Fastify',
    '@angular/core': 'Angular',
    '@nestjs/core': 'NestJS',
    prisma: 'Prisma',
    '@prisma/client': 'Prisma',
    mongoose: 'Mongoose',
    sequelize: 'Sequelize',
    typeorm: 'TypeORM',
    graphql: 'GraphQL',
    'socket.io': 'Socket.IO',
    vite: 'Vite',
    fastapi: 'FastAPI',
    torch: 'PyTorch',
    sqlalchemy: 'SQLAlchemy',
    flask: 'Flask',
    django: 'Django',
    tensorflow: 'TensorFlow',
    numpy: 'NumPy',
    pandas: 'pandas',
    pydantic: 'Pydantic',
    requests: 'Requests',
    'spring-web': 'Spring Web',
    'hibernate-core': 'Hibernate',
    junit: 'JUnit',
    'actix-web': 'Actix Web',
    tokio: 'Tokio',
    axum: 'Axum',
    serde: 'Serde',
    'github.com/gin-gonic/gin': 'Gin',
    'github.com/gofiber/fiber/v2': 'Fiber',
    'google.golang.org/grpc': 'gRPC',
    'laravel/framework': 'Laravel',
    'symfony/framework-bundle': 'Symfony',
    rails: 'Rails',
    sinatra: 'Sinatra',
    flutter: 'Flutter',
    dio: 'Dio',
    'Microsoft.EntityFrameworkCore': 'Entity Framework Core',
    'Microsoft.AspNetCore.App': 'ASP.NET Core',
    Vapor: 'Vapor',
    Alamofire: 'Alamofire',
    Qt6: 'Qt 6',
    OpenSSL: 'OpenSSL',
    Boost: 'Boost',
  }),
)
const known = (key: string) =>
  catalog.get(key) ?? (/^spring-boot-starter(?:-[\w-]+)?$/.test(key) ? 'Spring Boot' : undefined)
function join(dir: string, spec: string) {
  const parts = dir.split('/').filter(Boolean)
  if (!/^[\w@./*-]+$/.test(spec) || spec.startsWith('/')) return
  for (const part of spec.split('/')) {
    if (part === '..') {
      if (!parts.length) return
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
// Remove JSONC comments only outside strings. Unclosed comments remain invalid JSON.
function compilerConfig(text: string) {
  const quoted = /"(?:[^"\\]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g
  const clean = text.replace(quoted, (s) => (s.startsWith('"') ? s : ' '))
  return JSON.parse(clean.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (s) => (s === ',' ? '' : s)))
}
type Add = (f: Finding) => void
export class Manifests {
  readonly review=reviewFacts()
  readonly setup: ReturnType<typeof packageSetup>[] = []
  private configs = new Map<string, { parent?: string; paths?: Map<string, string[]> }>()
  private aliases = new Map<string, Map<string, string[]>>()
  private packages = new Map<string, string[] | null>()
  private subpaths = new Map<string, Map<string, string>>()
  private declared = new Map<string, Set<string>>()
  packageFor(source: string, spec: string) {
    const name = spec
      .split('/')
      .slice(0, spec.startsWith('@') ? 2 : 1)
      .join('/')
    if (!/^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/.test(name) || this.packages.has(name)) return
    const parts = source.split('/')
    parts.pop()
    do {
      const dir = parts.join('/')
      if (this.roots.has(dir)) return this.declared.get(dir)?.has(name) ? name : undefined
    } while (parts.pop() !== undefined)
  }
  private roots = new Set<string>()
  resolve = (source: string, spec: string) => {
    let dir = source.split('/').slice(0, -1).join('/')
    const bases: string[] = []
    for (;;) {
      const config = this.aliases.get(dir)
      if (config) {
        let best = -1
        for (const [key, targets] of config) {
          const star = key.endsWith('*')
          const prefix = star ? key.slice(0, -1) : key
          if (star ? !spec.startsWith(prefix) : spec !== key) continue
          const rank = star ? prefix.length : Infinity
          if (rank < best) continue
          if (rank > best) bases.length = 0
          best = rank
          for (const target of targets) {
            const resolved = join('', target.replace('*', spec.slice(prefix.length)))
            if (resolved) bases.push(resolved)
          }
        }
        break
      }
      if (!dir) break
      dir = dir.split('/').slice(0, -1).join('/')
    }
    if (!bases.length && this.roots.size > 1) {
      bases.push(...(this.packages.get(spec) ?? []))
      const pkg = spec
        .split('/')
        .slice(0, spec.startsWith('@') ? 2 : 1)
        .join('/')
      const path =
        this.packages.get(pkg) && this.subpaths.get(pkg)?.get('.' + spec.slice(pkg.length))
      if (path) bases.push(path)
    }
    return [
      ...new Set(
        bases.flatMap((b) => [
          b,
          ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].flatMap((e) => [
            b + e,
            b + '/index' + e,
          ]),
        ]),
      ),
    ]
  }
  private inspect(path: string, text: string, add: Add) {
    this.review.marks.set(path, mark(text))
    const file = path.split('/').pop()!,
      dir = path.split('/').slice(0, -1).join('/')
    const seen = new Set<string>()
    function dep(key: string, basis: string, line?: number) {
      const label = known(key)
      if (!label || seen.has(key)) return
      seen.add(key)
      add({ kind: 'tech', label, basis, path, line })
    }
    if (file.endsWith('.json')) {
      const data = /^[tj]sconfig/.test(file) ? compilerConfig(text) : JSON.parse(text)
      if (!data || Array.isArray(data) || typeof data !== 'object') throw Error()
      if (/^[tj]sconfig/.test(file)) {
        const config = data.compilerOptions ?? {}
        const aliases = new Map<string, string[]>()
        for (const [key, list] of Object.entries(config.paths ?? {})) {
          if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) continue
          const targets = list.flatMap((x) => join(dir, (config.baseUrl ?? '.') + '/' + x) ?? [])
          aliases.set(key, targets)
        }
        const parent =
          typeof data.extends === 'string' && /^\.{1,2}\//.test(data.extends)
            ? join(dir, data.extends)
            : undefined
        this.configs.set(path, {
          parent: parent && !parent.endsWith('.json') ? parent + '.json' : parent,
          paths: config.paths !== undefined ? aliases : undefined,
        })
        return
      }
      if (file === 'package.json') {
        if(data && typeof data === "object") this.setup.push(packageSetup(path,data))
        if(data && typeof data==='object')this.review.packages.set(path,readPackages(data))
        this.roots.add(dir)
        this.declared.set(dir, new Set())
        if (typeof data.name === 'string') {
          // Respect literal package exports. Do not select a conditional branch blindly.
          const exposed = new Map<string, string>()
          if (data.exports !== undefined) {
            const entries = typeof data.exports === 'string' ? { '.': data.exports } : data.exports
            for (const [key, value] of Object.entries(entries ?? {})) {
              if (
                !/^\.(?:\/[\w./-]+)?$/.test(key) ||
                typeof value !== 'string' ||
                !value.startsWith('./') ||
                value.includes('*') ||
                value.split('/').includes('..')
              )
                continue
              const path = join(dir, value)
              if (path) exposed.set(key, path)
            }
            this.subpaths.set(data.name, exposed)
          }
          const bases =
            data.exports !== undefined
              ? []
              : [
                  data.source,
                  data.module,
                  data.main,
                  ...(!data.main && !data.module ? ['index'] : []),
                ].flatMap((x) => (typeof x === 'string' ? (join(dir, x) ?? []) : []))
          this.packages.set(data.name, this.packages.has(data.name) ? null : bases)
        }
      }
      for (const field of file === 'package.json'
        ? ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
        : ['require', 'require-dev']) {
        for (const [key, value] of Object.entries(data[field] ?? {}))
          if (typeof value === 'string' && value.trim() && !value.startsWith('npm:')) {
            if (file === 'package.json' && !/^(workspace|link|file|portal):/.test(value))
              this.declared.get(dir)?.add(key)
            dep(key, field + '.' + key)
          }
      }
      return
    }
    let section = '',
      list = false
    const lines = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')).split(/\r?\n/)
    for (const [i, raw] of lines.entries()) {
      const line = raw.trim()
      if (!line || /^(?:#|\/\/|\/\*|\*)/.test(line)) continue
      const emit = (key?: string) => {
        if (key)
          dep(
            key,
            file === 'requirements.txt' ? 'Requirement declaration' : 'Declared dependency ' + key,
            i + 1,
          )
      }
      if (file === 'requirements.txt')
        emit(/^([a-zA-Z0-9_.-]+)(?=\s*(?:$|#|;|\[|~=|!=|==|[<>]))/.exec(line)?.[1]?.toLowerCase())
      if (file === 'pyproject.toml' || file === 'Cargo.toml') {
        if (line.startsWith('[')) {
          section = line
          list = false
        }
        if (
          file === 'pyproject.toml' &&
          section === '[project]' &&
          /^dependencies\s*=\s*\[/.test(line)
        )
          list = true
        if (list) {
          for (const m of line.matchAll(/["']([\w.-]+)(?=[\s;[~!=<>"'])/g)) emit(m[1].toLowerCase())
          if (/\]\s*$/.test(line)) list = false
        }
        if (/^\[(?:tool\.poetry\.|workspace\.)?(?:dev-|build-)?dependencies\]$/.test(section))
          emit(/^["']?([\w.-]+)["']?\s*=/.exec(line)?.[1])
      }
      if (file === 'pom.xml')
        for (const m of line.matchAll(/<artifactId>\s*([\w.-]+)\s*<\/artifactId>/g)) emit(m[1])
      if (file.startsWith('build.gradle'))
        emit(
          /^(?:implementation|api|compileOnly|testImplementation|runtimeOnly)\s*\(?\s*['"][\w.-]+:([\w.-]+)/.exec(
            line,
          )?.[1],
        )
      if (file === 'go.mod') {
        if (/^require\s*\(/.test(line)) list = true
        if (line === ')') list = false
        if (list || line.startsWith('require '))
          emit(/^(?:require\s+)?([\w./-]+)\s+v\d/.exec(line)?.[1])
      }
      if (file === 'Gemfile') emit(/^gem\s*[( ]\s*['"]([\w-]+)['"]/.exec(line)?.[1])
      if (file === 'pubspec.yaml') {
        if (/^\S/.test(raw)) list = /^(?:dev_)?dependencies:/.test(line)
        if (list) emit(/^\s+([\w-]+):/.exec(raw)?.[1])
      }
      if (file.endsWith('.csproj'))
        for (const m of line.matchAll(
          /<(?:Package|Framework)Reference\s+Include=["']([\w.]+)["']/g,
        ))
          emit(m[1])
      if (file === 'Package.swift')
        emit(
          /\.package\(\s*url:\s*"https:\/\/github\.com\/[\w.-]+\/([\w-]+)(?:\.git)?"/.exec(
            line,
          )?.[1],
        )
      if (file === 'CMakeLists.txt') emit(/^find_package\s*\(\s*(\w+)/i.exec(line)?.[1])
    }
  }
  async prepare(tree: Input, add: Add) {
    let read = 0,
      skipped = 0
    for (const entry of tree.entries) {
      const path = entry.path
      const exampleOnly = example.test(path) && !filtered(path.split('/').slice(0, -1).join('/'))
      if (!exampleOnly && (filtered(path) || !manifest.test(path))) continue
      try {
        if (tree.limit !== undefined) throw Error()
        const bytes = await entry.read()
        const text = sourceDecoder(bytes).decode(bytes)
        if (text.includes('\0')) throw Error()
        if (exampleOnly) {
          for (const [i, row] of text.split('\n').entries()) {
            const key = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]{0,99})\s*=/.exec(row)?.[1]
            if (key)
              add({ path, line: i + 1, kind: 'variable', label: key, basis: 'Example key only' })
          }
        } else {
          this.inspect(path, text, add)
          read++
        }
      } catch {
        if (!exampleOnly) skipped++
      }
    }
    // Resolve relative config inheritance after indexing, independent of ZIP order.
    for (const path of this.configs.keys()) {
      const dir = path.split('/').slice(0, -1).join('/')
      if (path.endsWith('jsconfig.json') && this.aliases.has(dir)) continue
      const visited = new Set<string>()
      let current: string | undefined = path
      while (current && !visited.has(current)) {
        visited.add(current)
        const cfg = this.configs.get(current)
        if (cfg?.paths) {
          this.aliases.set(dir, cfg.paths)
          break
        }
        current = cfg?.parent
      }
      if (!current || !this.configs.get(current)?.paths) this.aliases.set(dir, new Map())
    }
    if (this.roots.size > 1)
      add({
        kind: 'insight',
        label: 'Multiple npm packages',
        path: ([...this.roots][0] ? [...this.roots][0] + '/' : '') + 'package.json',
        basis: this.roots.size + ' distinct package roots. Check workspace configuration.',
      })
    return { manifestsRead: read, manifestsSkipped: skipped }
  }
}
