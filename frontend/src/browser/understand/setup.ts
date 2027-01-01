import type { BrowserSnapshot } from '../engine/types'

export type PackageSetup = { path: string; manager?: string; node?: string; scripts: string[] }
// No script bodies, arbitrary script names or configuration values cross the worker boundary.
export function packageSetup(path: string, data: Record<string, unknown>): PackageSetup {
  const manager =
    typeof data.packageManager === 'string'
      ? /^(npm|yarn|pnpm|bun)(?:@[\w.+-]+)?$/.exec(data.packageManager)?.[1]
      : undefined
  const engines = data.engines as { node?: unknown } | undefined
  const node =
    typeof engines?.node === 'string' && /^[0-9.xX~^<>= |*-]{1,60}$/.test(engines.node)
      ? engines.node
      : undefined
  const tasks = data.scripts as Record<string, unknown> | undefined
  const scripts = ['dev', 'start', 'test', 'build', 'lint', 'preview'].filter(
    (k) => typeof tasks?.[k] === 'string',
  )
  return { path, manager, node, scripts }
}
type SetupRow = { path: string; label: string; command?: string; note?: string }
const locks = new Map([
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
])
const conventions = new Map([
  ['requirements.txt', ['Install Python packages', 'python -m pip install -r requirements.txt']],
  ['Cargo.toml', ['Build Rust project', 'cargo build']],
  ['go.mod', ['Download Go modules', 'go mod download']],
  ['pom.xml', ['Run Maven tests', 'mvn test']],
  ['composer.json', ['Install PHP packages', 'composer install']],
  ['Gemfile', ['Install Ruby packages', 'bundle install']],
  ['pubspec.yaml', ['Install Dart packages', 'dart pub get']],
  ['pyproject.toml', ['Python configuration', '']],
  ['build.gradle', ['Gradle configuration', '']],
  ['build.gradle.kts', ['Gradle configuration', '']],
])
export type DocCommand = { path: string; line: number; command: string }
// Keep only common standalone commands, never arbitrary shell text or arguments.
export function documentedCommands(path: string, text: string) {
  const commands: DocCommand[] = []
  const seen = new Set<string>()
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    const command = line.trim().replace(/^\$\s+/, '')
    if (
      !/^(?:(?:npm|pnpm|bun|yarn) (?:install|(?:run )?(?:dev|start|test|build|lint|preview))|npm ci|(?:python -m )?pip install -r requirements\.txt|cargo build|mvn test|go mod download|composer install|bundle install|dart pub get)$/.test(
        command,
      ) ||
      seen.has(command)
    )
      continue
    commands.push({ path, line: i + 1, command })
    seen.add(command)
  }
  return commands
}
export function setupRows(s: BrowserSnapshot) {
  const rows: SetupRow[] = []
  for (const { path, line, command } of s.setupDocs ?? []) {
    rows.push({
      path: path + ':' + line,
      command,
      label: 'Repository instructions',
      note: 'Documented',
    })
  }
  const services = new Set<string>()
  for (const f of s.evidence.findings) {
    if (f.kind !== 'variable') continue
    const key =
      /^(REDIS|POSTGRES|PG|MYSQL|MONGO(?:DB)?|DATABASE|RABBITMQ|KAFKA)_(?:URL|URI|HOST|PORT|DSN|CONNECTION_STRING)$/.exec(
        f.label,
      )?.[1]
    if (key && !services.has(key)) {
      services.add(key)
      rows.push({
        path: f.path + (f.line ? ':' + f.line : ''),
        label: 'Check ' + key.toLowerCase() + ' configuration',
        note: f.label,
      })
    }
  }
  const files = new Set(s.index.files.map((f) => f.path))
  const packages = new Map(s.setup?.map((pkg) => [pkg.path, pkg]))
  for (const path of files) {
    const name = path.split('/').pop()!
    const dir = path.slice(0, -name.length)
    const standard = conventions.get(name)
    if (standard)
      rows.push({ path, label: standard[0], command: standard[1], note: 'Suggested from manifest' })
    if (name !== 'package.json') continue
    const pkg = packages.get(path)
    if (pkg?.node) rows.push({ path, label: 'Node.js ' + pkg.node, note: 'engines.node' })
    const local = [...locks].filter(([file]) => files.has(dir + file))
    const managers = new Set(local.map(([, manager]) => manager))
    if (pkg?.manager) managers.add(pkg.manager)
    const docs = (s.setupDocs ?? []).filter(
      (d) =>
        d.path.slice(0, d.path.lastIndexOf('/') + 1) === dir &&
        /^(npm|pnpm|bun|yarn) /.test(d.command),
    )
    for (const doc of docs) managers.add(doc.command.split(' ')[0])
    if (managers.size > 1) {
      rows.push({
        path,
        label: 'Check package manager',
        note: [pkg?.manager, ...local.map(([file]) => file), ...docs.map((d) => d.command)]
          .filter(Boolean)
          .join(' · '),
      })
      continue
    }
    const manager = pkg?.manager ?? local[0]?.[1] ?? docs[0]?.command.split(' ')[0] ?? 'npm'
    for (const doc of docs) {
      const script = doc.command.split(' ').at(-1)!
      if (pkg && !['ci', 'install'].includes(script) && !pkg.scripts.includes(script))
        rows.push({
          path,
          label: 'Check script “' + script + '”',
          note: 'Not declared here · ' + doc.path + ':' + doc.line,
        })
    }
    rows.push({
      path: pkg?.manager || !local.length ? path : dir + local[0][0],
      label: 'Install packages',
      command: manager + ' install',
      note: pkg?.manager
        ? 'packageManager'
        : local.length
          ? 'Lockfile'
          : docs.length
            ? 'Documented manager'
            : 'npm suggested',
    })
    for (const task of pkg?.scripts ?? [])
      rows.push({ path, label: task, command: manager + ' run ' + task, note: 'Declared script' })
  }
  return rows
}
