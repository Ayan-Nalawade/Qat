const $ = s => document.querySelector(s)
const list = $('#v-list')
const wsPop = $('#ws-pop')
const wsItems = $('#ws-items')
const wsLabel = $('#ws-label')

let state = {
  tabs: [],
  activeId: null,
  workspaces: [{ id: 'default', name: 'Default' }],
  activeWorkspace: 'default',
}

const ICONS = {
  pin: '<svg viewBox="0 0 24 24"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>',
  sleep: '<svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  globe: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9aa0a6" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>'),
}

function renderWorkspaces() {
  const workspaces = state.workspaces || [{ id: 'default', name: 'Default' }]
  const active = workspaces.find(w => w.id === state.activeWorkspace) || workspaces[0]
  wsLabel.textContent = active ? active.name : 'Default'
  wsItems.innerHTML = ''
  for (const w of workspaces) {
    const row = document.createElement('div')
    row.className = 'ws-row' + (w.id === state.activeWorkspace ? ' on' : '')
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ws-name'
    btn.textContent = w.name
    btn.onclick = () => {
      qat.ws.switch(w.id)
      wsPop.hidden = true
    }
    row.appendChild(btn)
    if (workspaces.length > 1 && w.id !== 'default') {
      const del = document.createElement('button')
      del.type = 'button'
      del.className = 'ws-del'
      del.innerHTML = ICONS.close
      del.title = 'Delete workspace'
      del.onclick = e => {
        e.stopPropagation()
        qat.ws.delete(w.id)
      }
      row.appendChild(del)
    }
    wsItems.appendChild(row)
  }
}

function renderTabs() {
  const wsId = state.activeWorkspace || 'default'
  const tabs = (state.tabs || []).filter(t => !t.workspaceId || t.workspaceId === wsId)
  list.innerHTML = ''
  for (const tab of tabs) {
    const row = document.createElement('div')
    row.className = 'v-tab' + (tab.id === state.activeId ? ' on' : '') + (tab.sleeping ? ' sleep' : '')
    row.title = tab.title || tab.url || 'New Tab'
    row.onclick = () => qat.activateTab(tab.id)
    row.oncontextmenu = e => {
      e.preventDefault()
      qat.tabMenu(tab.id)
    }

    const fav = document.createElement('img')
    fav.className = 'v-fav'
    fav.src = tab.favicon || ICONS.globe
    fav.onerror = () => { fav.src = ICONS.globe }

    const titleEl = document.createElement('span')
    titleEl.className = 'v-ttl'
    titleEl.textContent = tab.title || 'New Tab'

    const indicators = document.createElement('span')
    indicators.className = 'v-ind'
    if (tab.pinned) indicators.innerHTML += ICONS.pin
    if (tab.muted) indicators.innerHTML += ICONS.mute
    if (tab.sleeping) indicators.innerHTML += ICONS.sleep

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'v-x'
    closeBtn.innerHTML = ICONS.close
    closeBtn.title = 'Close tab'
    closeBtn.onclick = e => {
      e.stopPropagation()
      qat.closeTab(tab.id)
    }

    row.append(fav, titleEl, indicators, closeBtn)
    list.appendChild(row)
  }
}

function render() {
  renderWorkspaces()
  renderTabs()
}

$('#ws-btn').onclick = () => { wsPop.hidden = !wsPop.hidden }
$('#col-btn').onclick = () => {
  const collapsed = document.body.classList.toggle('collapsed')
  qat.vtabs.collapse?.(collapsed)
}
$('#new-tab').onclick = () => qat.newTab()
$('#ws-form').onsubmit = e => {
  e.preventDefault()
  const name = $('#ws-in').value.trim()
  if (!name) return
  qat.ws.create(name)
  $('#ws-in').value = ''
  wsPop.hidden = true
}
document.addEventListener('click', e => {
  if (!wsPop.hidden && !wsPop.contains(e.target) && !$('#ws-btn').contains(e.target)) {
    wsPop.hidden = true
  }
})

qat.on('tabs', nextState => {
  state = { ...state, ...nextState }
  render()
})
render()
qat.ready()
