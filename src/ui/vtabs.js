const $ = s => document.querySelector(s)
const list = $('#v-list'), wsPop = $('#ws-pop'), wsItems = $('#ws-items'), wsLabel = $('#ws-label')
let state = { tabs: [], activeId: null, workspaces: [{ id: 'default', name: 'Default' }], activeWorkspace: 'default' }

const ICONS = {
  pin: '<svg viewBox="0 0 24 24"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>',
  sleep: '<svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  globe: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9aa0a6" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>')
}

function renderWorkspaces() {
  const ws = state.workspaces || [{ id: 'default', name: 'Default' }]
  const cur = ws.find(w => w.id === state.activeWorkspace) || ws[0]
  wsLabel.textContent = cur ? cur.name : 'Default'
  wsItems.innerHTML = ''
  for (const w of ws) {
    const row = document.createElement('div')
    row.className = 'ws-row' + (w.id === state.activeWorkspace ? ' on' : '')
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ws-name'
    btn.textContent = w.name
    btn.onclick = () => { qat.ws.switch(w.id); wsPop.hidden = true }
    row.appendChild(btn)
    if (ws.length > 1 && w.id !== 'default') {
      const del = document.createElement('button')
      del.type = 'button'
      del.className = 'ws-del'
      del.innerHTML = ICONS.close
      del.title = 'Delete workspace'
      del.onclick = e => { e.stopPropagation(); qat.ws.delete(w.id) }
      row.appendChild(del)
    }
    wsItems.appendChild(row)
  }
}

function renderTabs() {
  const wsId = state.activeWorkspace || 'default'
  const tabs = (state.tabs || []).filter(t => !t.workspaceId || t.workspaceId === wsId)
  list.innerHTML = ''
  for (const t of tabs) {
    const el = document.createElement('div')
    el.className = 'v-tab' + (t.id === state.activeId ? ' on' : '') + (t.sleeping ? ' sleep' : '')
    el.title = t.title || t.url || 'New Tab'
    el.onclick = () => qat.activateTab(t.id)
    el.oncontextmenu = e => { e.preventDefault(); qat.tabMenu(t.id) }

    const img = document.createElement('img')
    img.className = 'v-fav'
    img.src = t.favicon || ICONS.globe
    img.onerror = () => { img.src = ICONS.globe }

    const ttl = document.createElement('span')
    ttl.className = 'v-ttl'
    ttl.textContent = t.title || 'New Tab'

    const ind = document.createElement('span')
    ind.className = 'v-ind'
    if (t.pinned) ind.innerHTML += ICONS.pin
    if (t.muted) ind.innerHTML += ICONS.mute
    if (t.sleeping) ind.innerHTML += ICONS.sleep

    const x = document.createElement('button')
    x.type = 'button'
    x.className = 'v-x'
    x.innerHTML = ICONS.close
    x.title = 'Close tab'
    x.onclick = e => { e.stopPropagation(); qat.closeTab(t.id) }

    el.append(img, ttl, ind, x)
    list.appendChild(el)
  }
}

function render() { renderWorkspaces(); renderTabs() }

$('#ws-btn').onclick = () => { wsPop.hidden = !wsPop.hidden }
$('#col-btn').onclick = () => { const c = document.body.classList.toggle('collapsed'); qat.vtabs.collapse?.(c) }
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
  if (!wsPop.hidden && !wsPop.contains(e.target) && !$('#ws-btn').contains(e.target)) wsPop.hidden = true
})

qat.on('tabs', data => {
  state = { ...state, ...data }
  render()
qat.ready()
})
render()
qat.ready()
