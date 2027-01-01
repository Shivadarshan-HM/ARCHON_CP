import { filtered, sourceDecoder, type Input } from '../../../../phase1/input'

function priority(path: string) {
  const name = path.split('/').at(-1)!
  if (/^contributing(?:\.(?:md|markdown|rst|txt))?$/i.test(name)) return 0
  if (/^readme(?:\.(?:md|markdown|rst|txt))?$/i.test(name)) return 1
  if (
    /^(pull_request_template|issue_template)(?:\.md)?$/i.test(name) ||
    /(?:^|\/)(pull_request_template|issue_template)\/[^/]+\.(md|ya?ml)$/i.test(path)
  )
    return 2
  if (/^(code_of_conduct|security)\.(md|rst|txt)$/i.test(name)) return 3
  return -1
}

// File objects stay in the local session, outside evidence and portable exports.
export async function readGuides(tree: Input, onDocument?: (path:string,text:string)=>void) {
  const files = new Map<string, File | null>()
  const candidates = tree.entries
    .filter((e) => priority(e.path) >= 0 && !filtered(e.path))
    .sort(
      (a, b) =>
        priority(a.path) - priority(b.path) ||
        a.path.split('/').length - b.path.split('/').length ||
        a.path.localeCompare(b.path),
    )
  for (const entry of candidates) {
    try {
      const bytes = await entry.read()
      const text = sourceDecoder(bytes).decode(bytes)
      if (/[\0-\x08\x0e-\x1f]/.test(text)) throw Error()
      if (priority(entry.path) <= 1) onDocument?.(entry.path,text)
      if (priority(entry.path) !== 1 || parseGuide(entry.path, text).length)
        files.set(entry.path, new File([text], entry.path))
    } catch {
      files.set(entry.path, null)
    }
  }
  return files
}
export function parseGuide(path: string, text: string) {
  const lines = text.split(/\r\n?|\n/)
  const headings: { title: string; start: number; depth: number }[] = []
  const commands = new Map<number, string>()
  let fence = '',
    shell = false
  const front = lines[0] === '---' ? lines.indexOf('---', 1) : -1
  for (let i = front + 1; i < lines.length; i++) {
    const line = lines[i]
    const mark = line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/)
    if (fence) {
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) {
        fence = ''
        continue
      }
    } else if (mark) {
      fence = mark[1]
      shell = /^(sh|bash|shell|zsh|console|powershell|cmd)$/i.test(mark[2].trim())
      continue
    }
    const command = line.trim().replace(/^\$\s+/, '')
    if (
      command &&
      !command.startsWith('#') &&
      (fence
        ? shell || /^(npm|pnpm|yarn|bun|cargo|pytest|make|git|go|python)\b/.test(command)
        : /^\$\s/.test(line.trim()))
    )
      commands.set(i, command)
    if (fence) continue
    const m = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/)
    const underline = line.trim() && /^(?:=+|-+)\s*$/.test(lines[i + 1] || '')
    if (m || underline)
      headings.push({
        title: m ? m[2] : line.trim(),
        depth: m ? m[1].length : lines[i + 1][0] === '=' ? 1 : 2,
        start: i,
      })
  }
  const readme = priority(path) === 1
  if (
    !readme &&
    (!headings.length || lines.slice(front + 1, headings[0].start).some((l) => l.trim()))
  )
    headings.unshift({ title: path.split('/').at(-1)!, start: front + 1, depth: 0 })
  let scope = 0
  return headings.flatMap(({ title, depth, start }, j) => {
    if (readme) {
      if (depth <= scope) scope = 0
      if (
        !scope &&
        /\b(contribut(?:ing|e|ions?)|pull requests?|development guidelines)\b/i.test(title)
      )
        scope = depth
      if (!scope) return []
    }
    let end = headings[j + 1]?.start ?? lines.length
    while (end > start && !lines[end - 1].trim()) end--
    if (end <= start || (end === start + 1 && headings[j + 1]?.depth > depth)) return []
    return [
      {
        path,
        title,
        start,
        end,
        lines,
        commands: Array.from(commands).filter(([i]) => i >= start && i < end),
      },
    ]
  })
}
