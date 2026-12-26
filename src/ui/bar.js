const $ = s => document.querySelector(s)
const omni = $('#omnibox')
const tabsEl = $('#tabs')
const cv = $('#gl')
const tabPreview = $('#tab-preview')
const drop = $('#drop')

const BAR_HEIGHT_COMPACT = 48
const BAR_HEIGHT_STANDARD = 88
const BOOKMARK_BAR_HEIGHT = 30
const PREVIEW_DELAY_MS = 450
const SEARCH_DEBOUNCE_MS = 120
const MAX_DROPDOWN_SUGGESTIONS = 8
const MAX_PINNED_EXTS = 4
const MAX_BLOCKED_PREVIEW = 60
const MAX_POPUP_DOWNLOADS = 8
const MAX_SHIELD_BADGE = 999
const DRAG_THRESHOLD_PX = 6
const POPUP_MARGIN_PX = 8
const PREVIEW_WIDTH_PX = 240
const COOKIE_REFRESH_MS = 900
const SITE_RESCAN_POLL_MS = 1000
const MS_PER_DAY = 864e5

let barHeight = BAR_HEIGHT_STANDARD
let state = { tabs: [], activeId: null }
let prevTimer = 0
let lastState = ''
let sugg = []
let sel = -1
let typed = ''
let seq = 0
let searchTimer
let popBtn = null
let activePermId = null
let bmd = { show: false, items: [], other: [] }
let exts = []
let siteInfo = null
let siteSeq = 0
let siteTab = null
let siteUrl = ''
let findQ = ''
let findIn = null
let findCount = null
let dlList = []

const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
const HAT = '<svg class="incog" viewBox="0 0 24 24"><path d="M3.5 11.5 9 9l2.2-3.2h1.6L15 9l5.5 2.5-1.2 3.1c-.6 1.5-2 2.4-3.6 2.4h-7.4c-1.6 0-3-.9-3.6-2.4z"/><circle cx="9.3" cy="13.2" r="1.25"/><circle cx="14.7" cy="13.2" r="1.25"/></svg>'
const MUTE_ICO = '<svg class="mute" viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>'
const FOLDER = '<svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>'
const PIN = '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/></svg>'

const GROUP_COLORS = {
  red: '#ff6b6b',
  orange: '#ffa94d',
  yellow: '#ffd43b',
  green: '#51cf66',
  blue: '#4dabf7',
  purple: '#b197fc',
  pink: '#f783ac',
}

const ICON = {
  url: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
}

const ic = d => '<svg viewBox="0 0 24 24">' + d + '</svg>'
const LOCK = ic('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>')
const OPEN = ic('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/>')
const INFO = ic('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>')
const CERT = ic('<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M7.5 8.5h9M7.5 11.5h4"/><circle cx="16" cy="14" r="2.4"/>')
const WARN = ic('<path d="M12 4 3 19.5h18z"/><path d="M12 10v4.5M12 17h.01"/>')
const BARS = ic('<path d="M6 19v-6M12 19V6M18 19v-9"/>')
const RELOAD = ic('<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5"/>')
const GEAR = ic('<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>')

const SEC = {
  ok: [LOCK, '', 'Connection is secure'],
  http: [OPEN, 'bad', 'Not secure'],
  bad: [OPEN, 'bad', 'Certificate is not valid'],
  local: [INFO, '', 'Local site'],
  qat: [INFO, '', 'Qat page'],
  other: [INFO, '', 'Site info'],
}

const mk = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
const looksUrl = s => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^localhost(:\d+)?([/?#]|$)/i.test(s) || (!/\s/.test(s) && s.includes('.'))
const gsearch = q => 'https://www.google.com/search?q=' + encodeURIComponent(q)
const bare = u => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
const day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

const menu = $('#menu')
const mbtn = $('#menu-btn')
const extmenu = $('#extmenu')
const fold = $('#bmfold')
const sitepop = $('#sitepop')
const starpop = $('#starpop')
const wspop = $('#wspop')
const transpop = $('#transpop')
const dlpop = $('#dlpop')
const permpop = $('#permpop')
const pwpop = $('#pwpop')
const shieldpop = $('#shieldpop')
const findpop = $('#findpop')
const palEl = $('#palette')
const pops = [menu, extmenu, fold, sitepop, starpop, wspop, transpop, dlpop, permpop, pwpop, shieldpop, findpop, palEl]

const tabEls = new Map()
const groupChipEls = new Map()

const hidePrev = () => {
  clearTimeout(prevTimer)
  tabPreview.hidden = true
  fit()
}

function tabEl(tab) {
  const el = document.createElement('div')
  const isActive = tab.id === state.activeId
  el.className = 'tab'
    + (isActive ? ' lg active' : '')
    + (tab.sleeping ? ' sleeping' : '')
    + (tab.ai ? ' ai' : '')
    + (tab.incog ? ' incog' : '')
    + (tab.pinned ? ' pinned' : '')
  el.title = tab.ai
    ? tab.title + ' (Qat is working in this tab)'
    : tab.incog
      ? tab.title + ' (Incognito)'
      : tab.title
  // keep current tone on freshly created active node until the next glass frame
  if (isActive && document.body.dataset.tone) el.dataset.tone = document.body.dataset.tone

  const grp = tab.groupId && GROUP_COLORS[tab.groupId]
    ? `<i class="grp" style="background:${GROUP_COLORS[tab.groupId]}"></i>`
    : ''
  const leadIcon = tab.loading
    ? '<i class="spin"></i>'
    : tab.favicon && !tab.incog
      ? '<img class="fav" alt="">'
      : tab.incog
        ? HAT
        : '<i class="dot"></i>'
  el.innerHTML = grp + leadIcon + '<span class="title"></span>' + (tab.muted ? MUTE_ICO : '') + '<button class="x" title="Close tab">' + X + '</button>'
  el.querySelector('.title').textContent = tab.title

  const img = el.querySelector('img')
  if (img) {
    img.src = tab.favicon
    img.onerror = () => img.replaceWith(Object.assign(document.createElement('i'), { className: 'dot' }))
  }

  el.onmousedown = e => {
    hidePrev()
    if (e.button === 1) {
      e.preventDefault()
      qat.closeTab(tab.id)
      return
    }
    if (e.button === 0 && !e.target.closest('.x')) qat.activateTab(tab.id)
  }
  el.oncontextmenu = e => {
    e.preventDefault()
    hidePrev()
    qat.tabMenu(tab.id)
  }
  el.onpointerenter = () => {
    clearTimeout(prevTimer)
    if (tab.id === state.activeId || tab.sleeping || popBtn) return
    prevTimer = setTimeout(async () => {
      const preview = await qat.previewTab(tab.id).catch(() => null)
      if (!preview || popBtn || !el.matches(':hover')) return
      tabPreview.replaceChildren(
        Object.assign(mk('img'), { src: preview, alt: '' }),
        mk('b', '', tab.title || 'Tab'),
        mk('small', '', tab.url || '')
      )
      const rectBox = el.getBoundingClientRect()
      tabPreview.style.top = rectBox.bottom + 6 + 'px'
      tabPreview.style.left = Math.max(POPUP_MARGIN_PX, Math.min(rectBox.left, innerWidth - PREVIEW_WIDTH_PX - POPUP_MARGIN_PX)) + 'px'
      tabPreview.dataset.tone = document.body.dataset.tone || 'dark'
      tabPreview.hidden = false
      fit()
    }, PREVIEW_DELAY_MS)
  }
  el.onpointerleave = hidePrev
  el.querySelector('.x').onclick = () => qat.closeTab(tab.id)
  return el
}

function render() {
  document.body.classList.toggle('vtabs', !!state.verticalTabs)
  syncBH()
  const groups = state.groups || {}
  const visTabs = state.activeWorkspace
    ? state.tabs.filter(t => !t.workspaceId || t.workspaceId === state.activeWorkspace)
    : state.tabs
  const cur = visTabs.find(t => t.id === state.activeId)
    || state.tabs.find(t => t.id === state.activeId)
    || state.tabs[0]
    || { url: '', title: '', loading: false, canGoBack: false, canGoForward: false, shield: false, blocked: 0, zoom: 100 }

  let moved = false
  const orderedEls = []
  const seenGroups = new Set()

  for (const tab of visTabs) {
    if (tab.groupId && GROUP_COLORS[tab.groupId]) {
      if (!seenGroups.has(tab.groupId)) {
        seenGroups.add(tab.groupId)
        const isCollapsed = !!groups[tab.groupId]?.collapsed
        const groupCount = visTabs.filter(t => t.groupId === tab.groupId).length
        const groupSig = [tab.groupId, isCollapsed, groupCount].join(':')

        let chip = groupChipEls.get(tab.groupId)
        if (chip?.sig !== groupSig) {
          const groupTitle = tab.groupId[0].toUpperCase() + tab.groupId.slice(1)
          const label = isCollapsed ? `${groupTitle} (${groupCount})` : groupTitle
          const button = mk('button', 'tab-grp' + (isCollapsed ? ' col' : ''), label)
          button.style.background = GROUP_COLORS[tab.groupId]
          button.style.color = ['yellow', 'orange', 'green'].includes(tab.groupId) ? '#14161c' : '#fff'
          button.title = isCollapsed ? 'Expand group' : 'Collapse group'
          button.onclick = () => qat.groupCollapse(tab.groupId)
          button.sig = groupSig
          chip = button
          groupChipEls.set(tab.groupId, button)
          moved = true
        }
        orderedEls.push(chip)
      }
      if (groups[tab.groupId]?.collapsed && tab.id !== state.activeId) continue
    }

    const sig = [
      tab.title,
      tab.loading,
      tab.favicon,
      tab.sleeping,
      tab.ai,
      tab.incog,
      tab.pinned,
      tab.muted,
      tab.groupId,
      tab.id === state.activeId,
    ].join('\n')

    let el = tabEls.get(tab.id)
    if (el?.sig !== sig) {
      const nextEl = tabEl(tab)
      el?.replaceWith(nextEl)
      el = nextEl
      el.sig = sig
      tabEls.set(tab.id, el)
      moved = true
    }
    orderedEls.push(el)
  }

  const activeElements = new Set(orderedEls)
  for (const [id, el] of tabEls) {
    if (!activeElements.has(el)) {
      el.remove()
      tabEls.delete(id)
      moved = true
    }
  }
  for (const [groupId, chip] of groupChipEls) {
    if (!activeElements.has(chip)) {
      chip.remove()
      groupChipEls.delete(groupId)
      moved = true
    }
  }
  orderedEls.forEach((el, i) => {
    if (tabsEl.children[i] !== el) {
      tabsEl.insertBefore(el, tabsEl.children[i] || null)
      moved = true
    }
  })

  $('#back').disabled = !cur.canGoBack
  $('#forward').disabled = !cur.canGoForward
  $('#reload').classList.toggle('loading', cur.loading)
  $('#loadbar').classList.toggle('on', cur.loading)
  if (document.activeElement !== omni) omni.value = cur.url
  // incognito tints the toolbar and hides star/shield because nothing is persisted
  document.body.classList.toggle('incog', !!cur.incog)

  const shield = $('#shield')
  const isWeb = /^https?:/.test(cur.url)
  shield.classList.toggle('na', !isWeb)
  shield.classList.toggle('off', !cur.shield)
  shield.title = cur.shield
    ? cur.blocked + ' ads and trackers blocked. Click to allow ads on this site'
    : 'Ad blocker off for this site. Click to turn it back on'
  $('#star').classList.toggle('na', !isWeb)
  $('#star').classList.toggle('on', !!cur.starred)
  $('#star').title = cur.starred ? 'Remove bookmark' : 'Bookmark this tab (Ctrl+D)'
  $('#zoom-val').textContent = (cur.zoom || 100) + '%'
  $('#shield-n').textContent = cur.shield && cur.blocked
    ? (cur.blocked > MAX_SHIELD_BADGE ? MAX_SHIELD_BADGE + '+' : cur.blocked)
    : ''

  const site = $('#site')
  const isOpen = cur.sec === 'http' || cur.sec === 'bad'
  const level = cur.risk?.level
  const isBad = level === 'dangerous'
  site.classList.toggle('warn', isOpen || isBad)
  site.classList.toggle('danger', isBad)
  site.classList.toggle('risk', level === 'suspicious')
  site.classList.toggle('chk', level === 'checking')
  $('#site-lbl').textContent = level === 'checking' ? 'Checking website...' : isOpen ? 'Not secure' : ''
  site.title = isBad
    ? 'This site might be a scam. Click for details'
    : level === 'suspicious'
      ? 'This site looks a bit off. Click for details'
      : 'View site information'

  if (!sitepop.hidden) {
    if (cur.id !== siteTab || cur.url !== siteUrl) {
      siteSeq++
      openPop(null)
    } else {
      paintSite()
    }
  }
  if (moved) watchRects()
}

qat.on('tabs', nextState => {
  const serialized = JSON.stringify(nextState)
  if (serialized === lastState) return
  lastState = serialized
  state = nextState
  render()
})
qat.on('mem', mb => { $('#mem-val').textContent = mb + ' MB' })
qat.on('side', open => $('#ai-toggle').classList.toggle('on', open))
qat.on('focus-omnibox', () => {
  omni.focus()
  omni.select()
})
qat.on('maximized', max => { $('#w-max').title = max ? 'Restore' : 'Maximize' })
qat.on('updater:available', info => console.log('[updater] Update available:', info.version))
qat.on('updater:progress', p => console.log('[updater] Download progress:', Math.round(p.percent) + '%'))
qat.on('updater:downloaded', info => console.log('[updater] Update downloaded:', info.version))

function show(list) {
  sugg = list.slice(0, MAX_DROPDOWN_SUGGESTIONS)
  sel = -1
  drop.innerHTML = ''
  for (const s of sugg) {
    const el = document.createElement('div')
    el.className = 'sg'
    el.innerHTML = ICON[s.star ? 'star' : s.kind] + '<span class="t"></span><span class="u"></span>'
    el.querySelector('.t').textContent = s.title || s.text
    el.querySelector('.u').textContent = s.title ? s.text : ''
    el.onmousedown = e => {
      e.preventDefault()
      if (e.button < 2) go(s)
    }
    drop.append(el)
  }
  drop.hidden = !sugg.length
  const r = $('#omni').getBoundingClientRect()
  Object.assign(drop.style, { left: r.x + 'px', width: r.width + 'px' })
  drop.dataset.tone = $('#omni').dataset.tone || 'dark'
  fit()
}

// grow the bar view while a popup is open so popups can hang over the web contents
const fit = () => qat.barHeight(
  Math.max(barHeight, ...[...document.querySelectorAll('.pop:not([hidden])')].map(p => Math.ceil(p.getBoundingClientRect().bottom) + 16))
)

function dismissPendingPerm() {
  if (activePermId == null) return
  const pendingId = activePermId
  activePermId = null
  qat.perm.reply(pendingId, false, false)
}

// show at most one dropdown anchored under its trigger button; clicking the same trigger closes it
function openPop(el, btn, left) {
  hidePrev()
  const same = el && !el.hidden && popBtn === btn
  if (!findpop.hidden && (same || el !== findpop)) qat.find.stop()
  if (!permpop.hidden && (same || el !== permpop)) dismissPendingPerm()
  for (const p of pops) p.hidden = true
  popBtn?.classList.remove('on')
  popBtn = null
  if (el && !same) {
    el.hidden = false
    popBtn = btn
    btn.classList.add('on')
    const r = btn.getBoundingClientRect()
    el.style.top = r.bottom + 6 + 'px'
    const rawLeft = left ? r.left : r.right - el.offsetWidth
    el.style.left = Math.max(POPUP_MARGIN_PX, Math.min(rawLeft, innerWidth - el.offsetWidth - POPUP_MARGIN_PX)) + 'px'
    el.dataset.tone = btn.closest('.lg')?.dataset.tone || document.body.dataset.tone || 'dark'
  }
  fit()
}

mbtn.onclick = () => openPop(menu, mbtn)
menu.onclick = e => {
  const action = e.target.closest('[data-a]')?.dataset.a
  if (!action) return
  qat.menu(action)
  if (!['zin', 'zout'].includes(action)) openPop(null)
}
addEventListener('keydown', e => {
  if (e.key === 'Escape' && popBtn) openPop(null)
})
addEventListener('blur', () => openPop(null))

function ico(bookmark) {
  const span = mk('span')
  span.style.display = 'contents'
  if (bookmark.items || !bookmark.icon) {
    span.innerHTML = bookmark.items ? FOLDER : ICON.url
    return span
  }
  span.append(Object.assign(mk('img'), {
    src: bookmark.icon,
    alt: '',
    onerror: () => { span.innerHTML = ICON.url },
  }))
  return span
}

const openUrl = (u, e) => (e.button === 1 || e.ctrlKey ? qat.newTab(u) : qat.go(u))

function showFolder(items, btn) {
  fold.innerHTML = ''
  for (const b of items) {
    const row = mk('div', 'sg')
    row.append(ico(b), mk('span', 't', b.title))
    row.title = b.url
    row.onmousedown = e => {
      e.preventDefault()
      if (e.button >= 2) return
      openUrl(b.url, e)
      openPop(null)
    }
    row.oncontextmenu = e => {
      e.preventDefault()
      qat.bm.ctx({ url: b.url, folder: b.folder })
    }
    fold.append(row)
  }
  openPop(fold, btn, true)
}

function bmBtn(b) {
  const el = mk('button', 'bm' + (b.items ? ' bmf' : ''))
  el.append(ico(b), mk('span', '', b.items ? b.name : b.title))
  el._b = b
  el.title = b.items ? b.name : b.title + '\n' + b.url
  el.onmousedown = e => {
    if (e.button !== 1 || !b.url) return
    e.preventDefault()
    openUrl(b.url, e)
  }
  el.oncontextmenu = e => {
    e.preventDefault()
    qat.bm.ctx(b.items ? { name: b.name, folder: b.folder } : { url: b.url, folder: b.folder })
  }
  el.onpointerdown = e => {
    if (e.button !== 0) return
    const startX = e.clientX
    const startY = e.clientY
    let dragging = false
    let target = null
    let after = false

    const move = ev => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > DRAG_THRESHOLD_PX) {
        dragging = true
        el.classList.add('dragging')
        if (!fold.hidden) openPop(null)
      }
      if (!dragging) return
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).find(x => x.classList?.contains('bm') && x !== el && x._b) || null
      if (target && target !== hit) target.classList.remove('over')
      target = hit
      if (!target) return
      target.classList.add('over')
      const r = target.getBoundingClientRect()
      after = r ? ev.clientX > r.left + r.width / 2 : false
    }

    const up = ev => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      el.classList.remove('dragging')
      if (target) target.classList.remove('over')
      if (dragging && target?._b) {
        const tb = target._b
        if (b.items) qat.bm.reorderFolder(b.folder, tb.url || null, tb.folder || null)
        else if (tb.items) qat.bm.move(b.url, tb.folder)
        else {
          const next = after ? target.nextElementSibling?._b : tb
          qat.bm.reorder(b.url, next?.url || next?.items?.[0]?.url || null, tb.folder)
        }
        return
      }
      if (!dragging) {
        if (b.items) showFolder(b.items, el)
        else openUrl(b.url, ev)
      }
    }

    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  return el
}

// move overflowing bookmark buttons into the >> dropdown
function overflow() {
  const box = $('#bms')
  const more = $('#bm-more')
  more.hidden = false
  for (const el of box.children) el.style.visibility = ''
  const limit = box.getBoundingClientRect().right
  const hiddenBtns = [...box.children].filter(el => el.getBoundingClientRect().right > limit + 1)
  hiddenBtns.forEach(el => { el.style.visibility = 'hidden' })
  more.hidden = !hiddenBtns.length
  more.onclick = () => showFolder(hiddenBtns.flatMap(el => el._b.items || [el._b]), more)
}

const syncBH = () => {
  const nextHeight = (state.verticalTabs ? BAR_HEIGHT_COMPACT : BAR_HEIGHT_STANDARD) + (bmd.show ? BOOKMARK_BAR_HEIGHT : 0)
  if (nextHeight === barHeight) return
  barHeight = nextHeight
  cv.style.height = barHeight + 'px'
  qat.strip(barHeight)
  fit()
  want()
}

qat.on('bookmarks', nextBookmarks => {
  bmd = nextBookmarks
  $('#bmbar').hidden = !nextBookmarks.show
  syncBH()
  $('#bms').replaceChildren(...nextBookmarks.items.map(bmBtn))
  $('#bm-other').hidden = !nextBookmarks.other.length
  $('#bm-other').onclick = () => showFolder(nextBookmarks.other, $('#bm-other'))
  if (nextBookmarks.show) overflow()
})
addEventListener('resize', () => bmd.show && overflow())

const rect = el => {
  const r = el.getBoundingClientRect()
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
}

function fillExt() {
  const full = exts.filter(x => x.pin).length >= MAX_PINNED_EXTS
  extmenu.innerHTML = ''
  for (const ext of exts) {
    const row = mk('div', 'er')
    const pin = mk('button', 'mi' + (ext.pin ? ' on' : ''))
    row.append(Object.assign(mk('img'), { src: ext.icon || 'icon.png', alt: '' }), mk('span', '', ext.name), pin)
    pin.innerHTML = PIN
    pin.title = ext.pin ? 'Unpin from toolbar' : full ? 'Toolbar is full, unpin one first' : 'Pin to toolbar'
    pin.disabled = !ext.pin && full
    pin.onclick = e => {
      e.stopPropagation()
      qat.extPin(ext.id)
    }
    row.onclick = () => {
      openPop(null)
      qat.extOpen(ext.id, rect($('#ext-more')))
    }
    extmenu.append(row)
  }
  const manageRow = mk('div', 'er')
  manageRow.append(mk('span', '', 'Manage extensions'))
  manageRow.onclick = () => {
    openPop(null)
    qat.menu('extensions')
  }
  extmenu.append(mk('hr'), manageRow)
  fit()
}

qat.on('exts', extList => {
  exts = extList
  $('#exts').hidden = !extList.length
  $('#pins').replaceChildren(...extList.filter(x => x.pin).map(x => {
    const btn = mk('button', 'ib')
    btn.title = x.name
    btn.append(Object.assign(mk('img'), { src: x.icon || 'icon.png', alt: '' }))
    btn.onclick = () => qat.extOpen(x.id, rect(btn))
    return btn
  }))
  if (!extmenu.hidden) fillExt()
  watchRects()
})
$('#ext-more').onclick = () => {
  if (extmenu.hidden) fillExt()
  openPop(extmenu, $('#ext-more'))
}

const kv = rows => {
  const grid = mk('div', 'kv')
  for (const [k, v] of rows) {
    if (v != null && v !== '' && !Number.isNaN(v)) grid.append(mk('span', '', k), mk('span', '', String(v)))
  }
  return grid
}

const srow = (svg, cls, text, sub, click) => {
  const row = mk(click ? 'button' : 'div', 'srow ' + cls)
  row.innerHTML = svg
  const body = mk('span')
  body.append(text)
  if (sub) body.append(mk('small', '', sub))
  row.append(body)
  if (click) row.onclick = click
  return row
}

function paintSite() {
  const cur = state.tabs.find(t => t.id === state.activeId)
  const info = siteInfo || {}
  const [svg, cls, title] = SEC[cur.sec] || SEC.other
  const nerdOpen = sitepop.querySelector('.nerd')?.open
  const risk = cur.risk
  const sub = cur.sec === 'http'
    ? "Don't type passwords or card details here"
    : cur.sec === 'bad'
      ? info.certErr || cur.certErr
      : ''
  sitepop.replaceChildren(mk('div', 'host', info.host || cur.url), srow(svg, cls, title, sub))

  if (risk?.level === 'checking') {
    const row = srow('<i class="spin"></i>', '', 'Checking this site', risk.stage + ' · ' + Math.max(0, Math.round((Date.now() - risk.since) / 1000)) + 's')
    if (risk.peek) row.lastChild.append(mk('small', 'peek', risk.peek))
    sitepop.append(row)
  } else if (risk?.level === 'error') {
    sitepop.append(srow(INFO, '', "Couldn't check this site", risk.reason))
  }

  if (risk?.level === 'dangerous' || risk?.level === 'suspicious') {
    sitepop.append(srow(WARN, risk.level === 'dangerous' ? 'bad' : 'sus', risk.level === 'dangerous' ? 'Might be a scam' : 'Looks a bit off', risk.reason))
  }
  if (info.scam && info.ai && ['safe', 'suspicious', 'dangerous', 'error'].includes(risk?.level) && !risk.trusted) {
    sitepop.append(srow(RELOAD, '', 'Check again', '', () => qat.site.rescan()))
  }

  if (info.cert) {
    const daysLeft = Math.ceil((info.cert.to - Date.now()) / MS_PER_DAY)
    const certSub = (info.cert.issuerOrg || info.cert.issuer) + (daysLeft < 0 ? ', expired' : ', expires ' + day(info.cert.to))
    sitepop.append(srow(CERT, '', 'Certificate', certSub, () => qat.site.view(info.host)))
  } else if (info.err) {
    sitepop.append(srow(CERT, '', 'Certificate', "Couldn't read it"))
  }

  if (info.url && /^https?:/.test(info.url) && !info.incog) {
    const delBtn = srow('', '', 'Delete cookies for this site', info.cookies ? info.cookies + ' saved' : 'none found', async () => {
      if (delBtn.disabled) return
      delBtn.disabled = true
      try {
        const resp = await qat.site.delCookies(info.host)
        const removed = resp?.removed ?? 0
        delBtn.lastChild.replaceChildren(mk('small', '', resp?.error || (removed ? removed + ' deleted, re-login may be needed' : 'none found')))
        if (removed) {
          siteInfo = { ...siteInfo, cookies: 0 }
          setTimeout(paintSite, COOKIE_REFRESH_MS)
        } else {
          delBtn.disabled = false
        }
      } catch (err) {
        delBtn.lastChild.replaceChildren(mk('small', '', err.message))
        delBtn.disabled = false
      }
    })
    sitepop.append(delBtn)
  }

  if (info.url && (info.tls || info.page)) {
    const nerd = mk('details', 'nerd')
    const tls = info.tls || {}
    const cert = info.cert || {}
    const page = info.page || {}
    const ms = v => (v ? v + ' ms' : null)
    const summary = mk('summary')
    summary.innerHTML = BARS
    summary.append('Stats for nerds')
    nerd.append(summary, kv([
      ['TLS', tls.version], ['Cipher', tls.cipher], ['Key exchange', tls.group], ['Protocol', page.proto], ['Server IP', tls.ip], ['Handshake', ms(tls.ms)],
      ['Cert key', cert.key], ['Signature', cert.sig], ['Names on cert', cert.names], ['Valid from', cert.from && day(cert.from)], ['Chain', cert.chain?.join(' < ')], ['Serial', cert.serial], ['SHA-256', cert.sha256],
      ['DNS', ms(page.dns)], ['Connect', ms(page.connect)], ['TLS setup', ms(page.tls)], ['First byte', ms(page.ttfb)], ['DOM ready', ms(page.dom)], ['Loaded', ms(page.load)],
      ['Requests', page.requests], ['Downloaded', page.kb ? page.kb + ' KB' : null], ['Cookies', info.cookies], ['Ads blocked', cur.blocked],
    ]))
    nerd.open = !!nerdOpen
    nerd.ontoggle = fit
    sitepop.append(nerd)
  }

  if (info.url && /^https?:/.test(info.url) && !info.incog) {
    sitepop.append(mk('hr'))
    const mkToggle = (label, checked, onChange) => {
      const row = mk('label', 'srow')
      const cb = Object.assign(mk('input'), { type: 'checkbox', checked: !!checked })
      cb.onchange = () => onChange(cb.checked)
      row.append(mk('span', '', label), cb)
      return row
    }

    const darkModeRow = mk('div', 'srow')
    const darkModeSelect = mk('select', 'pop-sel')
    for (const [value, label] of [['auto', 'Auto'], ['on', 'Force dark'], ['off', 'Off']]) {
      darkModeSelect.append(new Option(label, value, false, (info.darkMode || 'auto') === value))
    }
    darkModeSelect.onchange = async () => {
      siteInfo = { ...siteInfo, darkMode: await qat.site.setDark(darkModeSelect.value) }
    }
    darkModeRow.append(mk('span', '', 'Dark mode'), darkModeSelect)

    const userAgentRow = mk('div', 'srow')
    const userAgentSelect = mk('select', 'pop-sel')
    const userAgents = [
      ['', 'Default'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Chrome (Win)'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'Safari (Mac)'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Mobile (iOS)'],
    ]
    for (const [value, label] of userAgents) {
      userAgentSelect.append(new Option(label, value, false, (info.userAgent || '') === value))
    }
    userAgentSelect.onchange = async () => {
      siteInfo = { ...siteInfo, userAgent: await qat.site.setUa(userAgentSelect.value) }
    }
    userAgentRow.append(mk('span', '', 'User agent'), userAgentSelect)

    sitepop.append(
      mkToggle('JavaScript', info.javascript !== false, async v => { siteInfo = { ...siteInfo, javascript: await qat.site.setJs(v) } }),
      mkToggle('Block 3rd-party cookies', !!info.cookiePolicy?.blockThirdParty, async v => { siteInfo = { ...siteInfo, cookiePolicy: await qat.site.setCookiePolicy(v) } }),
      darkModeRow,
      userAgentRow
    )
  }

  if (info.permissions && Object.keys(info.permissions).length) {
    sitepop.append(mk('hr'))
    for (const [k, v] of Object.entries(info.permissions)) {
      const row = mk('div', 'srow')
      const permSel = mk('select', 'pop-sel')
      for (const opt of ['ask', 'allow', 'block']) permSel.append(new Option(opt, opt, false, v === opt))
      permSel.onchange = () => {
        qat.perm.set(info.host, k, permSel.value)
        if (siteInfo?.permissions) siteInfo.permissions[k] = permSel.value
      }
      row.append(mk('span', '', k), permSel)
      sitepop.append(row)
    }
  }

  if (/^https?:/.test(cur.url) && cur.sec !== 'local') {
    sitepop.append(mk('hr'))
    const scamOff = info.url && (!info.scam || !info.ai)
    const scamSub = scamOff
      ? (info.scam ? 'Needs an AI key' : 'Off')
      : risk?.level === 'safe'
        ? 'Looks fine' + (risk.reason ? ': ' + risk.reason : '')
        : ''
    sitepop.append(srow(GEAR, '', 'Scam check', scamSub, () => {
      openPop(null)
      qat.site.settings('settings')
    }))
  }
  fit()
}

setInterval(() => {
  if (!sitepop.hidden && state.tabs.find(t => t.id === state.activeId)?.risk?.level === 'checking') {
    paintSite()
  }
}, SITE_RESCAN_POLL_MS)

$('#site').onclick = async () => {
  if (!sitepop.hidden) {
    siteSeq++
    openPop(null)
    return
  }
  const mySeq = ++siteSeq
  const cur = state.tabs.find(t => t.id === state.activeId)
  siteTab = state.activeId
  siteUrl = cur?.url || ''
  siteInfo = null
  paintSite()
  openPop(sitepop, $('#site'), true)
  try {
    const info = await qat.site.info()
    if (
      mySeq !== siteSeq ||
      sitepop.hidden ||
      !info ||
      state.activeId !== siteTab ||
      state.tabs.find(t => t.id === siteTab)?.url !== siteUrl
    ) {
      return
    }
    siteInfo = info
    paintSite()
  } catch {
    if (mySeq === siteSeq && !sitepop.hidden) openPop(null)
  }
}

function build(v, matchInfo, googleSugg = []) {
  const firstItem = looksUrl(v)
    ? { kind: 'url', text: v, url: v }
    : { kind: 'search', text: v, title: v + ' - Google Search', url: gsearch(v) }
  const list = [firstItem]
  const seen = new Set([bare(v)])

  for (const h of matchInfo.items) {
    if (h.kind === 'tab') {
      list.push({ kind: 'tab', tabId: h.tabId, text: bare(h.url), title: h.title, url: h.url })
      continue
    }
    if (!seen.has(bare(h.url))) {
      seen.add(bare(h.url))
      list.push({ kind: 'url', text: bare(h.url), title: h.title, url: h.url, star: h.star })
    }
  }
  for (const q of googleSugg) {
    if (q !== typed) list.push({ kind: 'search', text: q, url: gsearch(q) })
  }
  return list
}

function go(suggestion) {
  if (suggestion.kind === 'tab' && suggestion.tabId != null) qat.activateTab(suggestion.tabId)
  else qat.go(suggestion.url)
  omni.blur()
}

omni.addEventListener('input', async e => {
  typed = omni.value
  const mySeq = ++seq
  const isDelete = e.inputType?.startsWith('delete')
  clearTimeout(searchTimer)
  if (!typed.trim()) return show([])
  const matchInfo = await qat.match(typed)
  if (mySeq !== seq) return
  if (
    !isDelete &&
    matchInfo.inline.toLowerCase().startsWith(typed.toLowerCase()) &&
    matchInfo.inline.length > typed.length &&
    omni.value === typed
  ) {
    omni.value = typed + matchInfo.inline.slice(typed.length)
    omni.setSelectionRange(typed.length, omni.value.length)
  }
  // first row reflects what is typed plus inline completion before arrow selection
  const completed = omni.value
  show(build(completed, matchInfo))
  searchTimer = setTimeout(() => {
    qat.search(typed).then(g => {
      if (mySeq === seq && sel < 0) show(build(completed, matchInfo, g))
    })
  }, SEARCH_DEBOUNCE_MS)
})

omni.addEventListener('keydown', e => {
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && sugg.length) {
    e.preventDefault()
    sel = (sel + 1 + (e.key === 'ArrowDown' ? 1 : sugg.length)) % (sugg.length + 1) - 1
    drop.querySelectorAll('.sg').forEach((el, i) => el.classList.toggle('hi', i === sel))
    omni.value = sel < 0 ? typed : sugg[sel].kind === 'url' ? sugg[sel].url : sugg[sel].text
    return
  }
  if (e.key === 'Enter' && omni.value.trim()) {
    if (sel >= 0) go(sugg[sel])
    else qat.go(omni.value)
    omni.blur()
    return
  }
  if (e.key === 'Escape') {
    if (sugg.length) {
      show([])
      omni.value = typed
    } else {
      omni.blur()
    }
  }
})

omni.addEventListener('focus', () => omni.select())
omni.addEventListener('blur', () => {
  seq++
  clearTimeout(searchTimer)
  show([])
  if (state.activeId) render()
})

addEventListener('mousedown', e => {
  if (e.target === document.body || e.target === document.documentElement) omni.blur()
  if (popBtn && !e.target.closest('.pop, #menu-btn, #ext-more, .bmf, #site, #star, #shield, #ws-btn, #trans-btn, #dl-btn')) {
    openPop(null)
  }
})

async function openStar() {
  if (!starpop.hidden && popBtn === $('#star')) {
    openPop(null)
    return
  }
  const bookmarkState = await qat.bm.state()
  if (!bookmarkState) return
  if (!bookmarkState.starred) {
    await qat.bm.save({
      url: bookmarkState.url,
      title: bookmarkState.title,
      icon: bookmarkState.icon,
      folder: '',
    })
  }
  starpop.innerHTML = ''
  const titleIn = Object.assign(mk('input'), { value: bookmarkState.title || '', placeholder: 'Bookmark name' })
  const folderSel = mk('select')
  const extraFolders = [...new Set((bookmarkState.folders || []).filter(f => f !== 'Other bookmarks' && f !== 'Bookmarks bar'))]
  const folderOpts = [['Bookmarks bar', ''], ['Other bookmarks', 'Other bookmarks'], ...extraFolders.map(f => [f, f])]
  for (const [label, val] of folderOpts) {
    folderSel.append(new Option(label, val, false, val === (bookmarkState.folder || '')))
  }

  const toggleNewBtn = mk('button', 'sp-btn', '+ New folder')
  const newRow = mk('div', 'sp-new')
  newRow.hidden = true
  const newIn = Object.assign(mk('input'), { placeholder: 'Folder name' })
  const addBtn = mk('button', 'sp-btn', 'Add')
  newRow.append(newIn, addBtn)

  toggleNewBtn.onclick = () => {
    newRow.hidden = !newRow.hidden
    if (!newRow.hidden) newIn.focus()
    fit()
  }

  const addFolder = async () => {
    const name = newIn.value.trim()
    if (!name) return
    await qat.bm.createFolder(name)
    folderSel.append(new Option(name, name, true, true))
    folderSel.value = name
    newRow.hidden = true
    newIn.value = ''
    fit()
  }
  addBtn.onclick = addFolder
  newIn.onkeydown = e => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    addFolder()
  }

  const act = mk('div', 'sp-act')
  const remBtn = mk('button', 'sp-btn', 'Remove')
  remBtn.onclick = async () => {
    await qat.bm.remove(bookmarkState.url)
    openPop(null)
  }
  const doneBtn = mk('button', 'sp-btn pri', 'Done')
  const saveDone = async () => {
    await qat.bm.save({
      url: bookmarkState.url,
      title: titleIn.value.trim() || bookmarkState.title,
      icon: bookmarkState.icon,
      folder: folderSel.value,
    })
    openPop(null)
  }
  doneBtn.onclick = saveDone
  titleIn.onkeydown = e => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    saveDone()
  }
  act.append(remBtn, doneBtn)
  starpop.append(mk('label', '', 'Name'), titleIn, mk('label', '', 'Folder'), folderSel, toggleNewBtn, newRow, act)
  openPop(starpop, $('#star'))
  titleIn.focus()
  titleIn.select()
}

function openFind() {
  if (!findpop.firstChild) {
    findIn = Object.assign(mk('input', 'pop-in'), { placeholder: 'Find in page' })
    findCount = mk('span', 'find-n', '')
    const prev = mk('button', 'pop-btn', '↑')
    const next = mk('button', 'pop-btn', '↓')
    const closeBtn = mk('button', 'pop-btn', '×')

    findIn.oninput = () => {
      findQ = findIn.value
      qat.find.start(findQ)
      if (!findQ) findCount.textContent = ''
    }
    findIn.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault()
        qat.find.next(findQ, !e.shiftKey)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        qat.find.stop()
        openPop(null)
      }
    }
    prev.onclick = () => findQ && qat.find.next(findQ, false)
    next.onclick = () => findQ && qat.find.next(findQ, true)
    closeBtn.onclick = () => {
      qat.find.stop()
      openPop(null)
    }
    const row = mk('div', 'pop-row')
    row.append(findIn, findCount, prev, next, closeBtn)
    findpop.append(row)
  }
  if (findpop.hidden) openPop(findpop, $('#menu-btn'))
  findIn.focus()
  findIn.select()
}

qat.on('find:open', openFind)
qat.on('find:step', fwd => {
  if (findpop.hidden) openFind()
  else if (findQ) qat.find.next(findQ, fwd)
})
qat.on('find:result', res => {
  if (!findCount) return
  findCount.textContent = res.matches ? `${res.activeMatch}/${res.matches}` : (findQ ? '0/0' : '')
})

async function openShield() {
  if (!shieldpop.hidden && popBtn === $('#shield')) {
    openPop(null)
    return
  }
  const [info, list] = await Promise.all([qat.shieldInfo(), qat.blockList()])
  if (!info) return
  shieldpop.innerHTML = ''
  const tog = mk('button', 'pop-btn' + (info.enabled ? ' pri' : ''), info.enabled ? 'Enabled on this site' : 'Paused on this site')
  tog.onclick = () => {
    qat.shield()
    openPop(null)
  }

  const deepRow = mk('label', 'pop-chk')
  const deepCb = Object.assign(mk('input'), { type: 'checkbox', checked: !!info.deep })
  deepCb.onchange = async () => {
    deepCb.disabled = true
    try {
      deepCb.checked = await qat.setBlock(deepCb.checked)
    } finally {
      deepCb.disabled = false
    }
  }
  deepRow.append(deepCb, 'Deep scan (bigger lists)')

  const scamRow = mk('label', 'pop-chk')
  const scamCb = Object.assign(mk('input'), { type: 'checkbox', checked: !!info.scam })
  scamCb.onchange = async () => {
    scamCb.checked = await qat.setScam(scamCb.checked)
  }
  scamRow.append(scamCb, 'Scam check')

  shieldpop.append(
    mk('div', 'pop-hd', 'Ad & tracker blocker'),
    mk('div', 'pop-sub', `${info.blocked} blocked on this page`),
    tog,
    deepRow,
    scamRow
  )

  if (list?.length) {
    const det = mk('details')
    const sum = mk('summary', 'pop-sub', `Blocked requests (${list.length})`)
    const box = mk('div', 'bl-list')
    for (const u of list.slice(0, MAX_BLOCKED_PREVIEW)) box.append(mk('div', '', u))
    det.append(sum, box)
    det.ontoggle = fit
    shieldpop.append(mk('hr'), det)
  }
  openPop(shieldpop, $('#shield'))
}

qat.on('star:open', openStar)
$('#shield').onclick = openShield
$('#star').onclick = openStar
$('#back').onclick = qat.back
$('#forward').onclick = qat.forward
$('#reload').onclick = qat.reload
$('#home').onclick = () => qat.menu('home')
$('#new-tab').onclick = () => qat.newTab()
$('#mem').onclick = qat.sleepAll
$('#ai-toggle').onclick = qat.toggleSide
$('#w-min').onclick = qat.minimize
$('#w-max').onclick = qat.maximize
$('#w-close').onclick = qat.close
$('#split-btn').onclick = () => qat.split.toggle()

async function openWs() {
  if (!wspop.hidden) {
    openPop(null)
    return
  }
  const workspaces = state.workspaces || [{ id: 'default', name: 'Default' }]
  const active = state.activeWorkspace || 'default'
  wspop.innerHTML = ''
  wspop.append(mk('div', 'pop-hd', 'Workspaces'))

  for (const w of workspaces) {
    const row = mk('div', 'ws-item' + (w.id === active ? ' on' : ''))
    row.onclick = () => {
      qat.ws.switch(w.id)
      openPop(null)
    }
    row.append(mk('span', '', w.name))
    if (w.id !== 'default') {
      const del = mk('button', 'pop-btn', '×')
      del.onclick = async e => {
        e.stopPropagation()
        await qat.ws.delete(w.id)
        wspop.hidden = true
        openWs()
      }
      row.append(del)
    }
    wspop.append(row)
  }

  const addRow = mk('div', 'pop-row')
  const inp = Object.assign(mk('input', 'pop-in'), { placeholder: 'New workspace' })
  const addBtn = mk('button', 'pop-btn pri', 'Add')
  inp.onkeydown = e => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    addBtn.click()
  }
  addBtn.onclick = async () => {
    const name = inp.value.trim()
    if (!name) return
    await qat.ws.create(name)
    wspop.hidden = true
    openWs()
  }
  addRow.append(inp, addBtn)
  wspop.append(addRow)

  const rules = state.workspaceRules || []
  wspop.append(mk('hr'), mk('div', 'pop-hd', 'Site rules'))
  for (const rule of rules) {
    const ruleRow = mk('div', 'ws-item')
    const workspaceName = workspaces.find(w => w.id === rule.workspaceId)?.name || rule.workspaceId
    ruleRow.append(mk('span', '', `${rule.host} → ${workspaceName}`))
    const deleteBtn = mk('button', 'pop-btn', '×')
    deleteBtn.onclick = async e => {
      e.stopPropagation()
      await qat.ws.delRule(rule.host)
      wspop.hidden = true
      openWs()
    }
    ruleRow.append(deleteBtn)
    wspop.append(ruleRow)
  }

  let currentHost = ''
  try {
    const activeUrl = state.tabs.find(t => t.id === state.activeId)?.url || ''
    currentHost = new URL(activeUrl).hostname.replace(/^www\./, '')
  } catch {
    // ignore non-standard or empty active tab URLs
  }

  if (currentHost) {
    const ruleBtn = mk('button', 'pop-btn', `Always open ${currentHost} here`)
    ruleBtn.onclick = async () => {
      await qat.ws.addRule(currentHost, active)
      wspop.hidden = true
      openWs()
    }
    wspop.append(ruleBtn)
  }
  openPop(wspop, $('#ws-btn'))
}
$('#ws-btn').onclick = openWs

function openTrans() {
  if (!transpop.hidden) {
    openPop(null)
    return
  }
  transpop.innerHTML = ''
  const langSel = mk('select', 'pop-sel')
  const langs = [
    ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'],
    ['zh', 'Chinese'], ['ko', 'Korean'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['ar', 'Arabic'],
  ]
  for (const [code, label] of langs) langSel.append(new Option(label, code))

  const status = mk('div', 'pop-sub', '')
  const act = mk('div', 'pop-row')
  const goBtn = mk('button', 'pop-btn pri', 'Translate')
  goBtn.onclick = async () => {
    goBtn.disabled = true
    status.textContent = 'Translating...'
    fit()
    try {
      const resp = await qat.translate.page(langSel.value)
      if (resp && !resp.error) {
        openPop(null)
        return
      }
      status.textContent = resp?.error || 'Nothing to translate on this page'
      goBtn.disabled = false
      fit()
    } catch (err) {
      status.textContent = err.message || 'Translation failed'
      goBtn.disabled = false
      fit()
    }
  }
  const rstBtn = mk('button', 'pop-btn', 'Restore')
  rstBtn.onclick = () => {
    qat.translate.restore()
    openPop(null)
  }
  act.append(goBtn, rstBtn)
  transpop.append(mk('div', 'pop-hd', 'Translate page'), langSel, status, act)
  openPop(transpop, $('#trans-btn'))
}

$('#trans-btn').onclick = openTrans
qat.on('translate:open', () => {
  transpop.hidden = true
  openTrans()
})

function paintDl() {
  dlpop.innerHTML = ''
  dlpop.append(mk('div', 'pop-hd', 'Downloads'))
  if (!dlList.length) dlpop.append(mk('div', 'pop-sub', 'No recent downloads'))

  for (const dl of dlList.slice(0, MAX_POPUP_DOWNLOADS)) {
    const row = mk('div', 'dl-item')
    const meta = mk('div', 'dl-meta')
    const pct = dl.totalBytes > 0 ? Math.round((dl.receivedBytes / dl.totalBytes) * 100) + '%' : ''
    meta.append(mk('span', '', dl.filename), mk('small', '', dl.state + (pct ? ' · ' + pct : '')))
    if (dl.scan?.level === 'dangerous' || dl.scan?.level === 'suspicious') {
      meta.append(mk('small', '', dl.scan.reason))
    }
    row.append(meta)

    if (dl.state === 'progressing' || dl.state === 'paused') {
      const paused = dl.state === 'paused'
      const pauseBtn = mk('button', 'pop-btn', paused ? 'Resume' : 'Pause')
      pauseBtn.onclick = () => (paused ? qat.dl.resume(dl.id) : qat.dl.pause(dl.id))
      const cancelBtn = mk('button', 'pop-btn', 'Cancel')
      cancelBtn.onclick = () => qat.dl.cancel(dl.id)
      row.append(pauseBtn, cancelBtn)
    } else if (dl.state === 'completed') {
      if (dl.scan?.level !== 'dangerous' && dl.scan?.level !== 'scanning') {
        const openBtn = mk('button', 'pop-btn', 'Open')
        openBtn.onclick = () => {
          qat.dl.open(dl.id)
          openPop(null)
        }
        row.append(openBtn)
      }
      const showBtn = mk('button', 'pop-btn', 'Show')
      showBtn.onclick = () => {
        qat.dl.show(dl.id)
        openPop(null)
      }
      row.append(showBtn)
    }
    dlpop.append(row)
  }

  const allBtn = mk('button', 'pop-btn', 'All downloads')
  allBtn.onclick = () => {
    qat.menu('downloads')
    openPop(null)
  }
  dlpop.append(allBtn)
}

qat.on('downloads:list', list => {
  dlList = list || []
  $('#dl-btn').classList.toggle('active', dlList.some(d => d.state === 'progressing'))
  if (!dlpop.hidden) {
    paintDl()
    fit()
  }
})
$('#dl-btn').onclick = () => {
  if (!dlpop.hidden) {
    openPop(null)
    return
  }
  paintDl()
  openPop(dlpop, $('#dl-btn'))
}

qat.on('perm:ask', perm => {
  dismissPendingPerm()
  activePermId = perm.id
  permpop.innerHTML = ''
  const rem = Object.assign(mk('input'), { type: 'checkbox', checked: true })
  const chk = mk('label', 'pop-chk')
  chk.append(rem, 'Remember this decision')

  const act = mk('div', 'pop-row')
  const allow = mk('button', 'pop-btn pri', 'Allow')
  allow.onclick = () => {
    activePermId = null
    qat.perm.reply(perm.id, true, rem.checked)
    openPop(null)
  }
  const block = mk('button', 'pop-btn', 'Block')
  block.onclick = () => {
    activePermId = null
    qat.perm.reply(perm.id, false, rem.checked)
    openPop(null)
  }
  act.append(allow, block)
  permpop.append(
    mk('div', 'pop-hd', perm.host || 'Site permission'),
    mk('div', 'pop-sub', 'Wants to use ' + (perm.perm || 'permission')),
    chk,
    act
  )
  openPop(permpop, $('#site'), true)
})

qat.on('pw:save-prompt', cred => {
  pwpop.innerHTML = ''
  const act = mk('div', 'pop-row')
  const save = mk('button', 'pop-btn pri', 'Save')
  save.onclick = () => {
    qat.pw.save(cred)
    openPop(null)
  }
  const notNow = mk('button', 'pop-btn', 'Not now')
  notNow.onclick = () => openPop(null)
  const closeBtn = mk('button', 'pop-btn', 'Close')
  closeBtn.onclick = () => openPop(null)
  act.append(save, notNow, closeBtn)
  pwpop.append(
    mk('div', 'pop-hd', 'Save password?'),
    mk('div', 'pop-sub', (cred.username || '') + ' · ' + (cred.origin || '')),
    act
  )
  openPop(pwpop, $('#site'), true)
})

const { watchRects, want } = window.QatGlass({ cv, tabsEl, getBH: () => barHeight })
const palette = window.QatPalette({ el: palEl, getState: () => state, openPop, fit, mk })
qat.on('palette:open', palette.open)
qat.ready()
