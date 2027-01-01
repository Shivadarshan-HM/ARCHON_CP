export function sharedRepository(hash: string) {
  const match = /^#repo=([a-z\d-]{1,39})\/([\w.-]{1,100})(?:@([a-f\d]{40}))?$/i.exec(hash)
  if (!match || /^\.+$/.test(match[2]) || match[0] !== hash) return ''
  return 'https://github.com/' + match[1] + '/' + match[2] + (match[3] ? '/commit/' + match[3] : '')
}
