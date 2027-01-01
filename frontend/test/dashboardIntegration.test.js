import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')

test('Dashboard API contracts: services/api.ts exposes required workspace and usage endpoints', () => {
  const apiSource = fs.readFileSync(path.join(srcDir, 'services/api.ts'), 'utf8')
  const requiredExports = [
    'getWorkspaceSummary',
    'getUsageSummary',
    'getWorkspaceHistory',
    'getDocumentationLibrary',
    'analyzeRepository',
  ]
  for (const symbol of requiredExports) {
    assert.ok(
      apiSource.includes(`export async function ${symbol}`),
      `Missing API helper ${symbol}`,
    )
  }
  assert.ok(apiSource.includes('/api/workspace/summary'))
  assert.ok(apiSource.includes('/api/usage/summary'))
  assert.ok(apiSource.includes('/api/repository/analyze/jobs'))
})

test('Dashboard design tokens: dashboard.css defines canonical palette variables', () => {
  const css = fs.readFileSync(path.join(srcDir, 'dashboard.css'), 'utf8')
  const expectedTokens = [
    '--archon-bg: #070D0B',
    '--archon-sidebar: #0A1310',
    '--archon-surface: #101B17',
    '--archon-surface-elevated: #14231D',
    '--archon-lime: #B8F34A',
    '--archon-green: #7FAD36',
    '--archon-text: #F0F3EC',
  ]
  for (const token of expectedTokens) {
    assert.ok(css.includes(token), `Missing design token: ${token}`)
  }
})

test('AnalyzeRepositoryPanel validation regex accepts canonical GitHub URLs and rejects invalid URLs', () => {
  const component = fs.readFileSync(
    path.join(srcDir, 'components/dashboard/AnalyzeRepositoryPanel.tsx'),
    'utf8',
  )
  const match = component.match(/const GITHUB_URL_PATTERN =\s*\n?\s*(\/[^\r\n]+\/)/)
  assert.ok(match, 'GITHUB_URL_PATTERN must be defined')
  const pattern = new RegExp(match[1].slice(1, -1))

  assert.ok(pattern.test('https://github.com/octocat/Hello-World'))
  assert.ok(pattern.test('https://github.com/pallets/flask/'))
  assert.ok(pattern.test('https://www.github.com/fastapi/fastapi.git'))
  assert.ok(!pattern.test('http://github.com/octocat/Hello-World'))
  assert.ok(!pattern.test('https://evil.example.com/octocat/Hello-World'))
  assert.ok(!pattern.test('https://github.com/only-owner'))
})

test('Dashboard usage components read monthly quotas dynamically from usage.limits without hardcoding', () => {
  const sidebar = fs.readFileSync(
    path.join(srcDir, 'components/dashboard/DashboardSidebar.tsx'),
    'utf8',
  )
  const modals = fs.readFileSync(
    path.join(srcDir, 'components/dashboard/WorkspaceModals.tsx'),
    'utf8',
  )
  for (const fileSource of [sidebar, modals]) {
    assert.ok(fileSource.includes('usage.limits.monthly_analyze_limit'))
    assert.ok(fileSource.includes('usage.limits.monthly_documentation_limit'))
    assert.ok(fileSource.includes('usage.limits.monthly_ask_limit'))
  }
})
