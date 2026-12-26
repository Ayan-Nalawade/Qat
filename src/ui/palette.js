window.QatPalette = function initPalette({ el, getState, openPop, fit, mk }) {
  const MAX_TAB_MATCHES = 6
  const MAX_CMD_MATCHES = 8
  const MAX_WEB_MATCHES = 6
  const MAX_TOTAL_RESULTS = 14
  const EDGE_MARGIN_PX = 8

  let input
  let listEl
  let entries = []
  let selectedIndex = 0
  let requestSeq = 0

  const COMMANDS = [
    ['New tab', 'Ctrl+T', () => qat.newTab()],
    ['New incognito window', 'Ctrl+Shift+N', () => qat.newIncognito()],
    ['Reopen closed tab', 'Ctrl+Shift+T', () => qat.reopenTab()],
    ['Toggle shield (ad blocker)', '', () => qat.shield()],
    ['Toggle force dark mode', '', () => qat.menu('forceDark')],
    ['Toggle vertical tabs', '', () => qat.vtabs.toggle()],
    ['Toggle split view', '', () => qat.split.toggle()],
    ['Toggle bookmarks bar', 'Ctrl+Shift+B', () => qat.menu('bmbar')],
    ['Toggle reader mode', '', () => qat.reader()],
    ['Translate page', '', () => qat.menu('translate')],
    ['Find in page', 'Ctrl+F', () => qat.menu('find')],
    ['Clear browsing data', 'Ctrl+Shift+Del', () => qat.menu('clearData')],
    ['Open settings', '', () => qat.menu('settings')],
    ['Open history', 'Ctrl+H', () => qat.menu('history')],
    ['Open downloads', 'Ctrl+J', () => qat.menu('downloads')],
    ['Open passwords', '', () => qat.menu('passwords')],
    ['Open bookmarks', 'Ctrl+Shift+O', () => qat.menu('bookmarks')],
    ['Open extensions', '', () => qat.menu('extensions')],
    ['Open site safety history', '', () => qat.menu('safety')],
    ['Open task manager', 'Shift+Esc', () => qat.menu('tasks')],
    ['Sleep background tabs', '', () => qat.sleepAll()],
    ['Print page', 'Ctrl+P', () => qat.print()],
    ['Save page', 'Ctrl+S', () => qat.savePage()],
    ['View page source', 'Ctrl+U', () => qat.viewSource()],
    ['Developer tools', 'F12', () => qat.menu('dev')],
    ['Zoom in', 'Ctrl+=', () => qat.menu('zin')],
    ['Zoom out', 'Ctrl+-', () => qat.menu('zout')],
    ['Reset zoom', 'Ctrl+0', () => qat.menu('zreset')],
    ['Toggle fullscreen', 'F11', () => qat.menu('full')],
  ]

  function ensure() {
    if (el.firstChild) return

    input = mk('input', 'pop-in')
    input.placeholder = 'Search tabs, history, bookmarks, or commands...'
    listEl = mk('div', 'pal-list')
    el.append(input, listEl)

    input.oninput = () => query(input.value)
    input.onkeydown = event => {
      if (event.key === 'ArrowDown' && entries.length) {
        event.preventDefault()
        selectedIndex = (selectedIndex + 1) % entries.length
        paint()
        return
      }
      if (event.key === 'ArrowUp' && entries.length) {
        event.preventDefault()
        selectedIndex = (selectedIndex - 1 + entries.length) % entries.length
        paint()
        return
      }
      if (event.key === 'Enter' && entries[selectedIndex]) {
        event.preventDefault()
        run(entries[selectedIndex])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        openPop(null)
      }
    }
  }

  function run(entry) {
    openPop(null)
    entry.run()
  }

  function paint() {
    listEl.innerHTML = ''
    entries.forEach((entry, i) => {
      const row = mk('div', 'pal-item' + (i === selectedIndex ? ' hi' : ''))
      row.append(mk('span', 'pal-k', entry.badge), mk('span', 'pal-t', entry.title))
      if (entry.sub) row.append(mk('small', 'pal-s', entry.sub))
      row.onmousedown = event => {
        event.preventDefault()
        run(entry)
      }
      listEl.append(row)
    })
    if (!entries.length) listEl.append(mk('div', 'pop-sub', 'No matches'))
    fit()
  }

  async function query(rawQuery) {
    const searchText = rawQuery.trim().toLowerCase()
    const currentSeq = ++requestSeq
    const state = getState()

    const tabMatches = (state.tabs || [])
      .filter(tab => !searchText || `${tab.title} ${tab.url}`.toLowerCase().includes(searchText))
      .slice(0, MAX_TAB_MATCHES)
      .map(tab => ({
        badge: 'Tab',
        title: tab.title || tab.url,
        sub: tab.url,
        run: () => qat.activateTab(tab.id),
      }))

    const commandMatches = COMMANDS
      .filter(([name]) => !searchText || name.toLowerCase().includes(searchText))
      .slice(0, MAX_CMD_MATCHES)
      .map(([name, shortcut, handler]) => ({
        badge: 'Cmd',
        title: name,
        sub: shortcut,
        run: handler,
      }))

    entries = [...tabMatches, ...commandMatches]
    selectedIndex = 0
    paint()

    if (!searchText) return
    const match = await qat.match(searchText).catch(() => null)
    if (currentSeq !== requestSeq || !match?.items) return

    const webMatches = match.items
      .filter(entry => entry.url && entry.kind !== 'tab')
      .slice(0, MAX_WEB_MATCHES)
      .map(entry => ({
        badge: entry.star ? 'BM' : 'Hist',
        title: entry.title || entry.url,
        sub: entry.url,
        run: () => qat.go(entry.url),
      }))

    entries = [...tabMatches, ...commandMatches, ...webMatches].slice(0, MAX_TOTAL_RESULTS)
    selectedIndex = Math.min(selectedIndex, Math.max(0, entries.length - 1))
    paint()
  }

  function open() {
    ensure()
    if (!el.hidden) {
      openPop(null)
      return
    }
    input.value = ''
    openPop(el, document.querySelector('#omni'), true)
    el.style.left = Math.max(EDGE_MARGIN_PX, Math.round((innerWidth - el.offsetWidth) / 2)) + 'px'
    query('')
    input.focus()
  }

  return { open }
}
