window.QatPalette = function initPalette({ el, getState, openPop, fit, mk }) {
  let input
  let listElement
  let items = []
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
    listElement = mk('div', 'pal-list')
    el.append(input, listElement)

    input.oninput = () => query(input.value)
    input.onkeydown = event => {
      if (event.key === 'ArrowDown' && items.length) {
        event.preventDefault()
        selectedIndex = (selectedIndex + 1) % items.length
        paint()
      } else if (event.key === 'ArrowUp' && items.length) {
        event.preventDefault()
        selectedIndex = (selectedIndex - 1 + items.length) % items.length
        paint()
      } else if (event.key === 'Enter' && items[selectedIndex]) {
        event.preventDefault()
        run(items[selectedIndex])
      } else if (event.key === 'Escape') {
        event.preventDefault()
        openPop(null)
      }
    }
  }

  function run(item) {
    openPop(null)
    item.run()
  }

  function paint() {
    listElement.innerHTML = ''
    items.forEach((item, index) => {
      const row = mk('div', 'pal-item' + (index === selectedIndex ? ' hi' : ''))
      row.append(mk('span', 'pal-k', item.badge), mk('span', 'pal-t', item.title))
      if (item.sub) {
        row.append(mk('small', 'pal-s', item.sub))
      }
      row.onmousedown = event => {
        event.preventDefault()
        run(item)
      }
      listElement.append(row)
    })
    if (!items.length) {
      listElement.append(mk('div', 'pop-sub', 'No matches'))
    }
    fit()
  }

  async function query(rawQuery) {
    const searchText = rawQuery.trim().toLowerCase()
    const currentSeq = ++requestSeq
    const state = getState()

    const tabMatches = (state.tabs || [])
      .filter(tab => !searchText || `${tab.title} ${tab.url}`.toLowerCase().includes(searchText))
      .slice(0, 6)
      .map(tab => ({
        badge: 'Tab',
        title: tab.title || tab.url,
        sub: tab.url,
        run: () => qat.activateTab(tab.id),
      }))

    const commandMatches = COMMANDS
      .filter(([name]) => !searchText || name.toLowerCase().includes(searchText))
      .slice(0, 8)
      .map(([name, shortcut, handler]) => ({
        badge: 'Cmd',
        title: name,
        sub: shortcut,
        run: handler,
      }))

    items = [...tabMatches, ...commandMatches]
    selectedIndex = 0
    paint()

    if (!searchText) return
    const matchResult = await qat.match(searchText).catch(() => null)
    if (currentSeq !== requestSeq || !matchResult?.items) return

    const webMatches = matchResult.items
      .filter(entry => entry.url && entry.kind !== 'tab')
      .slice(0, 6)
      .map(entry => ({
        badge: entry.star ? 'BM' : 'Hist',
        title: entry.title || entry.url,
        sub: entry.url,
        run: () => qat.go(entry.url),
      }))

    items = [...tabMatches, ...commandMatches, ...webMatches].slice(0, 14)
    selectedIndex = Math.min(selectedIndex, Math.max(0, items.length - 1))
    paint()
  }

  function open() {
    ensure()
    if (!el.hidden) return openPop(null)
    input.value = ''
    openPop(el, document.querySelector('#omni'), true)
    el.style.left = Math.max(8, Math.round((innerWidth - el.offsetWidth) / 2)) + 'px'
    query('')
    input.focus()
  }

  return { open }
}
