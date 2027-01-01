import { sharedRepository } from './productivity/links'
// Never exchange old auth codes or fetch a saved snapshot. Drop every parameter
// before rendering, including fragments which may carry callback credentials.
export function normalizeEntry() {
  const { pathname, search, hash } = window.location
  const nested = new URL(import.meta.url).pathname === '/landing/main.js'
  const root = nested
    ? ['/landing', '/landing/', '/landing/index.html'].includes(pathname)
    : pathname === '/' || pathname === '/index.html'
  const workspace = /^\/workspace(?:\/|$)/.test(pathname)
  const stale = !root || !!search || !!hash
  if (stale) window.history.replaceState(null, '', nested ? '/landing/index.html' : '/')
  if (workspace)
    return 'This link points to a saved workspace. Reopen the project below with its ZIP, folder or public GitHub URL.'
  if (!root) return 'This page has moved. Open your repository below to start a new session.'
  if (!search && sharedRepository(hash)) return ''
  if (search || hash)
    return 'This link contains older session information. Open a project below to start again.'
  return ''
}
