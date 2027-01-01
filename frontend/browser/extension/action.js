chrome.action.onClicked.addListener(async (tab) => {
  const id = tab.id
  const fail = (title = 'Open a public GitHub repository and try again') =>
    chrome.action.setTitle({ tabId: id, title })
  const match = /^https:\/\/github\.com\/([a-z\d-]{1,39}\/[\w.-]{1,100})\/?(?:[?#].*)?$/i.exec(
    tab.url || '',
  )
  if (!match || /\/\.+$/.test(match[1])) return fail()
  try {
    const [check] = await chrome.scripting.executeScript({
      target: { tabId: id },
      args: [match[1]],
      func: (slug) => {
        // Check the page identity too, since GitHub can navigate without a full reload.
        const meta = (key) =>
          document.querySelector('meta[name="octolytics-dimension-repository_' + key + '"]')
            ?.content
        if (
          location.origin !== 'https://github.com' ||
          location.pathname.replace(/\/$/, '') !== '/' + slug
        )
          return 'Repository changed. Refresh GitHub and try again'
        const name = meta('nwo')
        if (name && name.toLowerCase() !== slug.toLowerCase())
          return 'Repository changed. Refresh GitHub and try again'
        const visibility = meta('public')
        const badge = document.querySelector('[data-testid="repo-visibility-label"]')
        if (visibility !== undefined && visibility !== 'true')
          return 'Only public repositories are supported'
        if (badge)
          return (
            (badge.getClientRects().length > 0 && badge.textContent.trim() === 'Public') ||
            'Cannot confirm public visibility on this page'
          )
        return (Boolean(name) && visibility === 'true') || 'No public repository badge found'
      },
    })
    if (check?.result === true) {
      await chrome.action.setTitle({ tabId: id, title: 'Visualize with ARCHON' })
      await chrome.tabs.create({ url: 'http://127.0.0.1:5173/index.html#repo=' + match[1] })
    } else fail(check?.result || 'Could not read the repository page')
  } catch {
    await fail('Unable to open ARCHON. Refresh GitHub and try again')
  }
})
