const $ = s => document.querySelector(s)
const omni = $('#omnibox'), tabsEl = $('#tabs'), cv = $('#gl')
const MAX = 32
let BH = 88
let state = { tabs: [], activeId: null }
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
const HAT = '<svg class="incog" viewBox="0 0 24 24"><path d="M3.5 11.5 9 9l2.2-3.2h1.6L15 9l5.5 2.5-1.2 3.1c-.6 1.5-2 2.4-3.6 2.4h-7.4c-1.6 0-3-.9-3.6-2.4z"/><circle cx="9.3" cy="13.2" r="1.25"/><circle cx="14.7" cy="13.2" r="1.25"/></svg>'

const GROUP_COLORS = { red: '#ff6b6b', orange: '#ffa94d', yellow: '#ffd43b', green: '#51cf66', blue: '#4dabf7', purple: '#b197fc', pink: '#f783ac' }
const MUTE_ICO = '<svg class="mute" viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>'
const tabPreview = $('#tab-preview')
let prevT = 0
const hidePrev = () => { clearTimeout(prevT); tabPreview.hidden = true; fit() }

function tabEl(t) {
  const el = document.createElement('div')
  el.className = 'tab' + (t.id === state.activeId ? ' lg active' : '') + (t.sleeping ? ' sleeping' : '') + (t.ai ? ' ai' : '') + (t.incog ? ' incog' : '') + (t.pinned ? ' pinned' : '')
  el.title = t.ai ? t.title + ' (Qat is working in this tab)' : t.incog ? t.title + ' (Incognito)' : t.title
  if (t.id === state.activeId && document.body.dataset.tone) el.dataset.tone = document.body.dataset.tone // new node, keep the tone until the next frame
  const grp = t.groupId && GROUP_COLORS[t.groupId] ? `<i class="grp" style="background:${GROUP_COLORS[t.groupId]}"></i>` : ''
  el.innerHTML = grp + (t.loading ? '<i class="spin"></i>' : t.favicon && !t.incog ? '<img class="fav" alt="">' : t.incog ? HAT : '<i class="dot"></i>') + '<span class="title"></span>' + (t.muted ? MUTE_ICO : '') + '<button class="x" title="Close tab">' + X + '</button>'
  el.querySelector('.title').textContent = t.title
  const img = el.querySelector('img')
  if (img) { img.src = t.favicon; img.onerror = () => img.replaceWith(Object.assign(document.createElement('i'), { className: 'dot' })) }
  el.onmousedown = e => { hidePrev(); if (e.button === 1) { e.preventDefault(); qat.closeTab(t.id) } else if (e.button === 0 && !e.target.closest('.x')) qat.activateTab(t.id) }
  el.oncontextmenu = e => { e.preventDefault(); hidePrev(); qat.tabMenu(t.id) }
  el.onpointerenter = () => {
    clearTimeout(prevT)
    if (t.id === state.activeId || t.sleeping || popBtn) return
    prevT = setTimeout(async () => {
      const data = await qat.previewTab(t.id).catch(() => null)
      if (!data || popBtn || !el.matches(':hover')) return
      tabPreview.replaceChildren(Object.assign(mk('img'), { src: data, alt: '' }), mk('b', '', t.title || 'Tab'), mk('small', '', t.url || ''))
      const r = el.getBoundingClientRect()
      tabPreview.style.top = r.bottom + 6 + 'px'
      tabPreview.style.left = Math.max(8, Math.min(r.left, innerWidth - 248)) + 'px'
      tabPreview.dataset.tone = document.body.dataset.tone || 'dark'
      tabPreview.hidden = false
      fit()
    }, 450)
  }
  el.onpointerleave = hidePrev
  el.querySelector('.x').onclick = () => qat.closeTab(t.id)
  return el
}

const tabEls = new Map()
const groupChipEls = new Map()
let lastState = ''
function render() {
  document.body.classList.toggle('vtabs', !!state.verticalTabs)
  syncBH()
  const groups = state.groups || {}
  const visTabs = state.activeWorkspace ? state.tabs.filter(t => !t.workspaceId || t.workspaceId === state.activeWorkspace) : state.tabs
  const cur = visTabs.find(t => t.id === state.activeId) || state.tabs.find(t => t.id === state.activeId) || state.tabs[0] || { url: '', title: '', loading: false, canGoBack: false, canGoForward: false, shield: false, blocked: 0, zoom: 100 }
  let moved = false
  const orderedEls = []
  const seenGroups = new Set()

  for (const tab of visTabs) {
    if (tab.groupId && GROUP_COLORS[tab.groupId]) {
      if (!seenGroups.has(tab.groupId)) {
        seenGroups.add(tab.groupId)
        const isCollapsed = !!groups[tab.groupId]?.collapsed
        const groupCount = visTabs.filter(item => item.groupId === tab.groupId).length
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

    const sig = [tab.title, tab.loading, tab.favicon, tab.sleeping, tab.ai, tab.incog, tab.pinned, tab.muted, tab.groupId, tab.id === state.activeId].join('\n')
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
  orderedEls.forEach((el, index) => {
    if (tabsEl.children[index] !== el) {
      tabsEl.insertBefore(el, tabsEl.children[index] || null)
      moved = true
    }
  })
  $('#back').disabled = !cur.canGoBack
  $('#forward').disabled = !cur.canGoForward
  $('#reload').classList.toggle('loading', cur.loading)
  $('#loadbar').classList.toggle('on', cur.loading)
  if (document.activeElement !== omni) omni.value = cur.url
  document.body.classList.toggle('incog', !!cur.incog) // tints the toolbar and hides the star/shield, they do nothing here
  const sh = $('#shield'), web = /^https?:/.test(cur.url)
  sh.classList.toggle('na', !web)
  sh.classList.toggle('off', !cur.shield)
  sh.title = cur.shield ? cur.blocked + ' ads and trackers blocked. Click to allow ads on this site' : 'Ad blocker off for this site. Click to turn it back on'
  $('#star').classList.toggle('na', !web)
  $('#star').classList.toggle('on', !!cur.starred)
  $('#star').title = cur.starred ? 'Remove bookmark' : 'Bookmark this tab (Ctrl+D)'
  $('#zoom-val').textContent = (cur.zoom || 100) + '%'
  $('#shield-n').textContent = cur.shield && cur.blocked ? (cur.blocked > 999 ? '999+' : cur.blocked) : ''
  const site = $('#site'), open = cur.sec === 'http' || cur.sec === 'bad', lv = cur.risk?.level, bad = lv === 'dangerous'
  site.classList.toggle('warn', open || bad)
  site.classList.toggle('danger', bad) // a likely scam swaps the certificate for a warning sign
  site.classList.toggle('risk', lv === 'suspicious')
  site.classList.toggle('chk', lv === 'checking')
  $('#site-lbl').textContent = lv === 'checking' ? 'Checking website...' : open ? 'Not secure' : ''
  site.title = bad ? 'This site might be a scam. Click for details' : lv === 'suspicious' ? 'This site looks a bit off. Click for details' : 'View site information'
  if (!sitepop.hidden) {
    if (cur.id !== siteTab || cur.url !== siteUrl) { siteSeq++; openPop(null) }
    else paintSite()
  }
  if (moved) watchRects()
}

qat.on('tabs', s => { const j = JSON.stringify(s); if (j === lastState) return; lastState = j; state = s; render() })
qat.on('mem', mb => { $('#mem-val').textContent = mb + ' MB' })
qat.on('side', open => $('#ai-toggle').classList.toggle('on', open))
qat.on('focus-omnibox', () => { omni.focus(); omni.select() })
qat.on('maximized', m => { $('#w-max').title = m ? 'Restore' : 'Maximize' })
qat.on('updater:available', info => console.log('[updater] Update available:', info.version))
qat.on('updater:progress', p => console.log('[updater] Download progress:', Math.round(p.percent) + '%'))
qat.on('updater:downloaded', info => console.log('[updater] Update downloaded:', info.version))

const drop = $('#drop'), looksUrl = s => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^localhost(:\d+)?([/?#]|$)/i.test(s) || (!/\s/.test(s) && s.includes('.'))
const ICON = { url: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"/></svg>', star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>', search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' }
const gsearch = q => 'https://www.google.com/search?q=' + encodeURIComponent(q), bare = u => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
let sugg = [], sel = -1, typed = '', seq = 0, gt

function show(list) {
  sugg = list.slice(0, 8); sel = -1
  drop.innerHTML = ''
  for (const s of sugg) {
    const el = document.createElement('div')
    el.className = 'sg'
    el.innerHTML = ICON[s.star ? 'star' : s.kind] + '<span class="t"></span><span class="u"></span>'
    el.querySelector('.t').textContent = s.title || s.text
    el.querySelector('.u').textContent = s.title ? s.text : ''
    el.onmousedown = e => { e.preventDefault(); e.button < 2 && go(s) }
    drop.append(el)
  }
  drop.hidden = !sugg.length
  const r = $('#omni').getBoundingClientRect()
  Object.assign(drop.style, { left: r.x + 'px', width: r.width + 'px' })
  drop.dataset.tone = $('#omni').dataset.tone || 'dark'
  fit()
}

// the bar view grows while a popup is open so it can hang over the page
const fit = () => qat.barHeight(Math.max(BH, ...[...document.querySelectorAll('.pop:not([hidden])')].map(p => Math.ceil(p.getBoundingClientRect().bottom) + 16)))

const menu = $('#menu'), mbtn = $('#menu-btn'), extmenu = $('#extmenu'), fold = $('#bmfold'), sitepop = $('#sitepop'), starpop = $('#starpop'), wspop = $('#wspop'), transpop = $('#transpop'), dlpop = $('#dlpop'), permpop = $('#permpop'), pwpop = $('#pwpop'), shieldpop = $('#shieldpop'), findpop = $('#findpop'), palEl = $('#palette'), pops = [menu, extmenu, fold, sitepop, starpop, wspop, transpop, dlpop, permpop, pwpop, shieldpop, findpop, palEl]
const mk = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
let popBtn = null

// one dropdown at a time, hung under whichever button opened it. same button again closes it
function openPop(el, btn, left) {
  hidePrev()
  const same = el && !el.hidden && popBtn === btn
  if (!findpop.hidden && (same || el !== findpop)) qat.find.stop()
  for (const p of pops) p.hidden = true
  popBtn?.classList.remove('on')
  popBtn = null
  if (el && !same) {
    el.hidden = false
    popBtn = btn
    btn.classList.add('on')
    const r = btn.getBoundingClientRect()
    el.style.top = r.bottom + 6 + 'px'
    el.style.left = Math.max(8, Math.min(left ? r.left : r.right - el.offsetWidth, innerWidth - el.offsetWidth - 8)) + 'px'
    el.dataset.tone = btn.closest('.lg')?.dataset.tone || document.body.dataset.tone || 'dark'
  }
  fit()
}
mbtn.onclick = () => openPop(menu, mbtn)
menu.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; qat.menu(a); if (!['zin', 'zout'].includes(a)) openPop(null) }
addEventListener('keydown', e => e.key === 'Escape' && popBtn && openPop(null))
addEventListener('blur', () => openPop(null))

const FOLDER = '<svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>'
const PIN = '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/></svg>'
let bmd = { show: false, items: [], other: [] }, exts = []

function ico(b) {
  const s = mk('span')
  s.style.display = 'contents'
  if (b.items || !b.icon) s.innerHTML = b.items ? FOLDER : ICON.url
  else s.append(Object.assign(mk('img'), { src: b.icon, alt: '', onerror: () => { s.innerHTML = ICON.url } }))
  return s
}
const open = (u, e) => e.button === 1 || e.ctrlKey ? qat.newTab(u) : qat.go(u)

function showFolder(items, btn) {
  fold.innerHTML = ''
  for (const b of items) {
    const r = mk('div', 'sg')
    r.append(ico(b), mk('span', 't', b.title))
    r.title = b.url
    r.onmousedown = e => { e.preventDefault(); if (e.button < 2) { open(b.url, e); openPop(null) } }
    r.oncontextmenu = e => { e.preventDefault(); qat.bm.ctx({ url: b.url, folder: b.folder }) }
    fold.append(r)
  }
  openPop(fold, btn, true)
}

function bmBtn(b) {
  const el = mk('button', 'bm' + (b.items ? ' bmf' : ''))
  el.append(ico(b), mk('span', '', b.items ? b.name : b.title))
  el._b = b
  el.title = b.items ? b.name : b.title + '\n' + b.url
  el.onmousedown = e => { if (e.button === 1 && b.url) { e.preventDefault(); open(b.url, e) } }
  el.oncontextmenu = e => { e.preventDefault(); qat.bm.ctx(b.items ? { name: b.name, folder: b.folder } : { url: b.url, folder: b.folder }) }
  el.onpointerdown = e => {
    if (e.button !== 0) return
    const startX = e.clientX, startY = e.clientY
    let dragging = false, target = null, after = false
    const move = ev => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        dragging = true
        el.classList.add('dragging')
        if (!fold.hidden) openPop(null)
      }
      if (!dragging) return
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).find(x => x.classList?.contains('bm') && x !== el && x._b) || null
      if (target && target !== hit) target.classList.remove('over')
      target = hit
      if (target) {
        target.classList.add('over')
        const r = target.getBoundingClientRect()
        after = r ? ev.clientX > r.left + r.width / 2 : false
      }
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
      } else if (!dragging) {
        if (b.items) showFolder(b.items, el)
        else open(b.url, ev)
      }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  return el
}

function overflow() { // anything cut off by the window edge moves into the >> dropdown
  const box = $('#bms'), more = $('#bm-more')
  more.hidden = false
  for (const el of box.children) el.style.visibility = ''
  const lim = box.getBoundingClientRect().right, hid = [...box.children].filter(el => el.getBoundingClientRect().right > lim + 1)
  hid.forEach(el => el.style.visibility = 'hidden')
  more.hidden = !hid.length
  more.onclick = () => showFolder(hid.flatMap(el => el._b.items || [el._b]), more)
}

const syncBH = () => { const h = (state.verticalTabs ? 48 : 88) + (bmd.show ? 30 : 0); if (h !== BH) { BH = h; cv.style.height = BH + 'px'; qat.strip(BH); fit(); want() } }
qat.on('bookmarks', d => {
  bmd = d
  $('#bmbar').hidden = !d.show
  syncBH()
  $('#bms').replaceChildren(...d.items.map(bmBtn))
  $('#bm-other').hidden = !d.other.length
  $('#bm-other').onclick = () => showFolder(d.other, $('#bm-other'))
  if (d.show) overflow()
})
addEventListener('resize', () => bmd.show && overflow())

const rect = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } }

function fillExt() {
  const full = exts.filter(x => x.pin).length >= 4
  extmenu.innerHTML = ''
  for (const x of exts) {
    const r = mk('div', 'er'), pin = mk('button', 'mi' + (x.pin ? ' on' : ''))
    r.append(Object.assign(mk('img'), { src: x.icon || 'icon.png', alt: '' }), mk('span', '', x.name), pin)
    pin.innerHTML = PIN
    pin.title = x.pin ? 'Unpin from toolbar' : full ? 'Toolbar is full, unpin one first' : 'Pin to toolbar'
    pin.disabled = !x.pin && full
    pin.onclick = e => { e.stopPropagation(); qat.extPin(x.id) }
    r.onclick = () => { openPop(null); qat.extOpen(x.id, rect($('#ext-more'))) }
    extmenu.append(r)
  }
  const m = mk('div', 'er')
  m.append(mk('span', '', 'Manage extensions'))
  m.onclick = () => { openPop(null); qat.menu('extensions') }
  extmenu.append(mk('hr'), m)
  fit()
}

qat.on('exts', l => {
  exts = l
  $('#exts').hidden = !l.length
  $('#pins').replaceChildren(...l.filter(x => x.pin).map(x => {
    const b = mk('button', 'ib')
    b.title = x.name
    b.append(Object.assign(mk('img'), { src: x.icon || 'icon.png', alt: '' }))
    b.onclick = () => qat.extOpen(x.id, rect(b))
    return b
  }))
  if (!extmenu.hidden) fillExt()
  watchRects()
})
$('#ext-more').onclick = () => { if (extmenu.hidden) fillExt(); openPop(extmenu, $('#ext-more')) }

const ic = d => '<svg viewBox="0 0 24 24">' + d + '</svg>'
const LOCK = ic('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'), OPEN = ic('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/>'), INFO = ic('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>')
const CERT = ic('<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M7.5 8.5h9M7.5 11.5h4"/><circle cx="16" cy="14" r="2.4"/>'), WARN = ic('<path d="M12 4 3 19.5h18z"/><path d="M12 10v4.5M12 17h.01"/>'), BARS = ic('<path d="M6 19v-6M12 19V6M18 19v-9"/>'), RELOAD = ic('<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5"/>'), GEAR = ic('<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>')
const SEC = { ok: [LOCK, '', 'Connection is secure'], http: [OPEN, 'bad', 'Not secure'], bad: [OPEN, 'bad', 'Certificate is not valid'], local: [INFO, '', 'Local site'], qat: [INFO, '', 'Qat page'], other: [INFO, '', 'Site info'] }
let siteData = null, siteSeq = 0, siteTab = null, siteUrl = ''
const day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const kv = rows => { const g = mk('div', 'kv'); for (const [k, v] of rows) if (v != null && v !== '' && !Number.isNaN(v)) g.append(mk('span', '', k), mk('span', '', String(v))); return g }
const srow = (svg, cls, text, sub, click) => { const r = mk(click ? 'button' : 'div', 'srow ' + cls); r.innerHTML = svg; const t = mk('span'); t.append(text); if (sub) t.append(mk('small', '', sub)); r.append(t); if (click) r.onclick = click; return r }

function paintSite() {
  const cur = state.tabs.find(t => t.id === state.activeId), d = siteData || {}, [svg, cls, title] = SEC[cur.sec] || SEC.other, open = sitepop.querySelector('.nerd')?.open, r = cur.risk
  const sub = cur.sec === 'http' ? "Don't type passwords or card details here" : cur.sec === 'bad' ? d.certErr || cur.certErr : ''
  sitepop.replaceChildren(mk('div', 'host', d.host || cur.url), srow(svg, cls, title, sub))
  if (r?.level === 'checking') {
    const row = srow('<i class="spin"></i>', '', 'Checking this site', r.stage + ' · ' + Math.max(0, Math.round((Date.now() - r.since) / 1000)) + 's')
    if (r.peek) row.lastChild.append(mk('small', 'peek', r.peek))
    sitepop.append(row)
  } else if (r?.level === 'error') sitepop.append(srow(INFO, '', "Couldn't check this site", r.reason))
  if (r?.level === 'dangerous' || r?.level === 'suspicious') sitepop.append(srow(WARN, r.level === 'dangerous' ? 'bad' : 'sus', r.level === 'dangerous' ? 'Might be a scam' : 'Looks a bit off', r.reason))
  if (d.scam && d.ai && ['safe', 'suspicious', 'dangerous', 'error'].includes(r?.level) && !r.trusted) sitepop.append(srow(RELOAD, '', 'Check again', '', () => qat.site.rescan()))
  if (d.cert) {
    const left = Math.ceil((d.cert.to - Date.now()) / 864e5)
    sitepop.append(srow(CERT, '', 'Certificate', (d.cert.issuerOrg || d.cert.issuer) + (left < 0 ? ', expired' : ', expires ' + day(d.cert.to)), () => qat.site.view(d.host)))
  } else if (d.err) sitepop.append(srow(CERT, '', 'Certificate', "Couldn't read it"))
  if (d.url && /^https?:/.test(d.url) && !d.incog) {
    const delBtn = srow('', '', 'Delete cookies for this site', d.cookies ? d.cookies + ' saved' : 'none found', async () => {
      if (delBtn.disabled) return
      delBtn.disabled = true
      try {
        const r = await qat.site.delCookies(d.host), n = r?.removed ?? 0
        delBtn.lastChild.replaceChildren(mk('small', '', r?.error || (n ? n + ' deleted, re-login may be needed' : 'none found')))
        if (n) { siteData = { ...siteData, cookies: 0 }; setTimeout(paintSite, 900) }
        else delBtn.disabled = false
      } catch (e) { delBtn.lastChild.replaceChildren(mk('small', '', e.message)); delBtn.disabled = false }
    })
    sitepop.append(delBtn)
  }
  if (d.url && (d.tls || d.page)) {
    const n = mk('details', 'nerd'), t = d.tls || {}, c = d.cert || {}, p = d.page || {}, ms = v => v ? v + ' ms' : null, s = mk('summary')
    s.innerHTML = BARS
    s.append('Stats for nerds')
    n.append(s, kv([
      ['TLS', t.version], ['Cipher', t.cipher], ['Key exchange', t.group], ['Protocol', p.proto], ['Server IP', t.ip], ['Handshake', ms(t.ms)],
      ['Cert key', c.key], ['Signature', c.sig], ['Names on cert', c.names], ['Valid from', c.from && day(c.from)], ['Chain', c.chain?.join(' < ')], ['Serial', c.serial], ['SHA-256', c.sha256],
      ['DNS', ms(p.dns)], ['Connect', ms(p.connect)], ['TLS setup', ms(p.tls)], ['First byte', ms(p.ttfb)], ['DOM ready', ms(p.dom)], ['Loaded', ms(p.load)],
      ['Requests', p.requests], ['Downloaded', p.kb ? p.kb + ' KB' : null], ['Cookies', d.cookies], ['Ads blocked', cur.blocked],
    ]))
    n.open = !!open
    n.ontoggle = fit
    sitepop.append(n)
  }
  if (d.url && /^https?:/.test(d.url) && !d.incog) {
    sitepop.append(mk('hr'))
    const mkTog = (label, val, onChg) => {
      const r = mk('label', 'srow')
      const cb = Object.assign(mk('input'), { type: 'checkbox', checked: !!val })
      cb.onchange = () => onChg(cb.checked)
      r.append(mk('span', '', label), cb)
      return r
    }
    const darkModeRow = mk('div', 'srow')
    const darkModeSelect = mk('select', 'pop-sel')
    for (const [value, label] of [['auto', 'Auto'], ['on', 'Force dark'], ['off', 'Off']]) {
      darkModeSelect.append(new Option(label, value, false, (d.darkMode || 'auto') === value))
    }
    darkModeSelect.onchange = async () => {
      siteData = { ...siteData, darkMode: await qat.site.setDark(darkModeSelect.value) }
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
      userAgentSelect.append(new Option(label, value, false, (d.userAgent || '') === value))
    }
    userAgentSelect.onchange = async () => {
      siteData = { ...siteData, userAgent: await qat.site.setUa(userAgentSelect.value) }
    }
    userAgentRow.append(mk('span', '', 'User agent'), userAgentSelect)

    sitepop.append(
      mkTog('JavaScript', d.javascript !== false, async v => { siteData = { ...siteData, javascript: await qat.site.setJs(v) } }),
      mkTog('Block 3rd-party cookies', !!d.cookiePolicy?.blockThirdParty, async v => { siteData = { ...siteData, cookiePolicy: await qat.site.setCookiePolicy(v) } }),
      darkModeRow,
      userAgentRow
    )
  }
  if (d.permissions && Object.keys(d.permissions).length) {
    sitepop.append(mk('hr'))
    for (const [k, v] of Object.entries(d.permissions)) {
      const r = mk('div', 'srow')
      const sel = mk('select', 'pop-sel')
      for (const opt of ['ask', 'allow', 'block']) sel.append(new Option(opt, opt, false, v === opt))
      sel.onchange = () => { qat.perm.set(d.host, k, sel.value); if (siteData?.permissions) siteData.permissions[k] = sel.value }
      r.append(mk('span', '', k), sel)
      sitepop.append(r)
    }
  }
  if (/^https?:/.test(cur.url) && cur.sec !== 'local') {
    sitepop.append(mk('hr'))
    const off = d.url && (!d.scam || !d.ai)
    sitepop.append(srow(GEAR, '', 'Scam check', off ? (d.scam ? 'Needs an AI key' : 'Off') : r?.level === 'safe' ? 'Looks fine' + (r.reason ? ': ' + r.reason : '') : '', () => { openPop(null); qat.site.settings('settings') }))
  }
  fit()
}

setInterval(() => !sitepop.hidden && state.tabs.find(t => t.id === state.activeId)?.risk?.level === 'checking' && paintSite(), 1000)
$('#site').onclick = async () => {
  if (!sitepop.hidden) { siteSeq++; return openPop(null) }
  const my = ++siteSeq, cur = state.tabs.find(t => t.id === state.activeId)
  siteTab = state.activeId
  siteUrl = cur?.url || ''
  siteData = null
  paintSite()
  openPop(sitepop, $('#site'), true)
  try {
    const d = await qat.site.info()
    if (my !== siteSeq || sitepop.hidden || !d || state.activeId !== siteTab || state.tabs.find(t => t.id === siteTab)?.url !== siteUrl) return
    siteData = d
    paintSite()
  } catch { if (my === siteSeq && !sitepop.hidden) openPop(null) }
}

function build(v, m, g = []) {
  const list = [looksUrl(v) ? { kind: 'url', text: v, url: v } : { kind: 'search', text: v, title: v + ' - Google Search', url: gsearch(v) }], seen = new Set([bare(v)])
  for (const h of m.items) {
    if (h.kind === 'tab') { list.push({ kind: 'tab', tabId: h.tabId, text: bare(h.url), title: h.title, url: h.url }); continue }
    if (!seen.has(bare(h.url))) { seen.add(bare(h.url)); list.push({ kind: 'url', text: bare(h.url), title: h.title, url: h.url, star: h.star }) }
  }
  for (const q of g) if (q !== typed) list.push({ kind: 'search', text: q, url: gsearch(q) })
  return list
}

function go(s) { s.kind === 'tab' && s.tabId != null ? qat.activateTab(s.tabId) : qat.go(s.url); omni.blur() }

omni.addEventListener('input', async e => {
  typed = omni.value
  const my = ++seq, del = e.inputType?.startsWith('delete')
  clearTimeout(gt)
  if (!typed.trim()) return show([])
  const m = await qat.match(typed)
  if (my !== seq) return
  if (!del && m.inline.toLowerCase().startsWith(typed.toLowerCase()) && m.inline.length > typed.length && omni.value === typed) { omni.value = typed + m.inline.slice(typed.length); omni.setSelectionRange(typed.length, omni.value.length) }
  const v = omni.value // first row is what was typed plus the inline completion, not a suggestion picked with the arrows later
  show(build(v, m))
  gt = setTimeout(() => qat.search(typed).then(g => my === seq && sel < 0 && show(build(v, m, g))), 120)
})
omni.addEventListener('keydown', e => {
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && sugg.length) {
    e.preventDefault()
    sel = (sel + 1 + (e.key === 'ArrowDown' ? 1 : sugg.length)) % (sugg.length + 1) - 1
    drop.querySelectorAll('.sg').forEach((el, i) => el.classList.toggle('hi', i === sel))
    omni.value = sel < 0 ? typed : sugg[sel].kind === 'url' ? sugg[sel].url : sugg[sel].text
  } else if (e.key === 'Enter' && omni.value.trim()) { sel >= 0 ? go(sugg[sel]) : qat.go(omni.value); omni.blur() }
  else if (e.key === 'Escape') { if (sugg.length) { show([]); omni.value = typed } else omni.blur() }
})
omni.addEventListener('focus', () => omni.select())
omni.addEventListener('blur', () => { seq++; clearTimeout(gt); show([]); state.activeId && render() })
addEventListener('mousedown', e => { if (e.target === document.body || e.target === document.documentElement) omni.blur(); if (popBtn && !e.target.closest('.pop, #menu-btn, #ext-more, .bmf, #site, #star, #shield, #ws-btn, #trans-btn, #dl-btn')) openPop(null) })
async function openStar() {
  if (!starpop.hidden && popBtn === $('#star')) return openPop(null)
  const d = await qat.bm.state()
  if (!d) return
  if (!d.starred) await qat.bm.save({ url: d.url, title: d.title, icon: d.icon, folder: '' })
  starpop.innerHTML = ''
  const titleIn = Object.assign(mk('input'), { value: d.title || '', placeholder: 'Bookmark name' })
  const sel = mk('select')
  const extraFolders = [...new Set((d.folders || []).filter(f => f !== 'Other bookmarks' && f !== 'Bookmarks bar'))]
  const opts = [['Bookmarks bar', ''], ['Other bookmarks', 'Other bookmarks'], ...extraFolders.map(f => [f, f]), ['+ New folder...', '__NEW__']]
  for (const [label, val] of opts) sel.append(new Option(label, val, false, val === (d.folder || '')))
  const newRow = mk('div', 'sp-new')
  newRow.hidden = true
  const newIn = Object.assign(mk('input'), { placeholder: 'Folder name' })
  const addBtn = mk('button', 'sp-btn', 'Add')
  newRow.append(newIn, addBtn)
  sel.onchange = () => { newRow.hidden = sel.value !== '__NEW__'; if (!newRow.hidden) newIn.focus() }
  const addFolder = async () => {
    const name = newIn.value.trim()
    if (!name) return
    await qat.bm.createFolder(name)
    sel.insertBefore(new Option(name, name, true, true), sel.lastChild)
    sel.value = name
    newRow.hidden = true
    newIn.value = ''
  }
  addBtn.onclick = addFolder
  newIn.onkeydown = e => e.key === 'Enter' && (e.preventDefault(), addFolder())
  const act = mk('div', 'sp-act')
  const remBtn = mk('button', 'sp-btn', 'Remove')
  remBtn.onclick = async () => { await qat.bm.remove(d.url); openPop(null) }
  const doneBtn = mk('button', 'sp-btn pri', 'Done')
  const saveDone = async () => {
    const folder = sel.value === '__NEW__' ? (d.folder || '') : sel.value
    await qat.bm.save({ url: d.url, title: titleIn.value.trim() || d.title, icon: d.icon, folder })
    openPop(null)
  }
  doneBtn.onclick = saveDone
  titleIn.onkeydown = e => e.key === 'Enter' && (e.preventDefault(), saveDone())
  act.append(remBtn, doneBtn)
  starpop.append(mk('label', '', 'Name'), titleIn, mk('label', '', 'Folder'), sel, newRow, act)
  openPop(starpop, $('#star'))
  titleIn.focus()
  titleIn.select()
}
let findQ = '', findIn = null, findCount = null
function openFind() {
  if (!findpop.firstChild) {
    findIn = Object.assign(mk('input', 'pop-in'), { placeholder: 'Find in page' })
    findCount = mk('span', 'find-n', '')
    const prev = mk('button', 'pop-btn', '↑'), next = mk('button', 'pop-btn', '↓'), x = mk('button', 'pop-btn', '×')
    findIn.oninput = () => { findQ = findIn.value; qat.find.start(findQ); if (!findQ) findCount.textContent = '' }
    findIn.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); qat.find.next(findQ, !e.shiftKey) }
      else if (e.key === 'Escape') { e.preventDefault(); qat.find.stop(); openPop(null) }
    }
    prev.onclick = () => findQ && qat.find.next(findQ, false)
    next.onclick = () => findQ && qat.find.next(findQ, true)
    x.onclick = () => { qat.find.stop(); openPop(null) }
    const row = mk('div', 'pop-row')
    row.append(findIn, findCount, prev, next, x)
    findpop.append(row)
  }
  if (findpop.hidden) openPop(findpop, $('#menu-btn'))
  findIn.focus(); findIn.select()
}
qat.on('find:open', openFind)
qat.on('find:step', fwd => { if (findpop.hidden) openFind(); else if (findQ) qat.find.next(findQ, fwd) })
qat.on('find:result', r => { if (findCount) findCount.textContent = r.matches ? `${r.activeMatch}/${r.matches}` : (findQ ? '0/0' : '') })

async function openShield() {
  if (!shieldpop.hidden && popBtn === $('#shield')) return openPop(null)
  const [info, list] = await Promise.all([qat.shieldInfo(), qat.blockList()])
  if (!info) return
  shieldpop.innerHTML = ''
  const tog = mk('button', 'pop-btn' + (info.enabled ? ' pri' : ''), info.enabled ? 'Enabled on this site' : 'Paused on this site')
  tog.onclick = () => { qat.shield(); openPop(null) }
  const deepRow = mk('label', 'pop-chk'), deepCb = Object.assign(mk('input'), { type: 'checkbox', checked: !!info.deep })
  deepCb.onchange = async () => { deepCb.disabled = true; try { deepCb.checked = await qat.setBlock(deepCb.checked) } finally { deepCb.disabled = false } }
  deepRow.append(deepCb, 'Deep scan (bigger lists)')
  const scamRow = mk('label', 'pop-chk'), scamCb = Object.assign(mk('input'), { type: 'checkbox', checked: !!info.scam })
  scamCb.onchange = async () => { scamCb.checked = await qat.setScam(scamCb.checked) }
  scamRow.append(scamCb, 'Scam check')
  shieldpop.append(mk('div', 'pop-hd', 'Ad & tracker blocker'), mk('div', 'pop-sub', `${info.blocked} blocked on this page`), tog, deepRow, scamRow)
  if (list?.length) {
    const det = mk('details'), sum = mk('summary', 'pop-sub', `Blocked requests (${list.length})`), box = mk('div', 'bl-list')
    for (const u of list.slice(0, 60)) box.append(mk('div', '', u))
    det.append(sum, box); det.ontoggle = fit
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
  if (!wspop.hidden) return openPop(null)
  const list = state.workspaces || [{ id: 'default', name: 'Default' }]
  const active = state.activeWorkspace || 'default'
  wspop.innerHTML = ''
  wspop.append(mk('div', 'pop-hd', 'Workspaces'))
  for (const w of list) {
    const row = mk('div', 'ws-item' + (w.id === active ? ' on' : ''))
    const name = mk('span', '', w.name)
    row.onclick = () => { qat.ws.switch(w.id); openPop(null) }
    row.append(name)
    if (w.id !== 'default') {
      const del = mk('button', 'pop-btn', '×')
      del.onclick = async e => { e.stopPropagation(); await qat.ws.delete(w.id); wspop.hidden = true; openWs() }
      row.append(del)
    }
    wspop.append(row)
  }
  const addRow = mk('div', 'pop-row')
  const inp = Object.assign(mk('input', 'pop-in'), { placeholder: 'New workspace' })
  const addBtn = mk('button', 'pop-btn pri', 'Add')
  inp.onkeydown = e => e.key === 'Enter' && (e.preventDefault(), addBtn.click())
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
    const workspaceName = list.find(w => w.id === rule.workspaceId)?.name || rule.workspaceId
    ruleRow.append(mk('span', '', `${rule.host} → ${workspaceName}`))
    const deleteBtn = mk('button', 'pop-btn', '×')
    deleteBtn.onclick = async event => {
      event.stopPropagation()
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
  } catch {}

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
  if (!transpop.hidden) return openPop(null)
  transpop.innerHTML = ''
  const sel = mk('select', 'pop-sel')
  for (const [code, label] of [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese'], ['zh', 'Chinese'], ['ko', 'Korean'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['ar', 'Arabic']]) {
    sel.append(new Option(label, code))
  }
  const status = mk('div', 'pop-sub', '')
  const act = mk('div', 'pop-row')
  const goBtn = mk('button', 'pop-btn pri', 'Translate')
  goBtn.onclick = async () => {
    goBtn.disabled = true; status.textContent = 'Translating...'; fit()
    try {
      const n = await qat.translate.page(sel.value)
      if (n && !n.error) openPop(null)
      else { status.textContent = n?.error || 'Nothing to translate on this page'; goBtn.disabled = false; fit() }
    } catch (e) { status.textContent = e.message || 'Translation failed'; goBtn.disabled = false; fit() }
  }
  const rstBtn = mk('button', 'pop-btn', 'Restore')
  rstBtn.onclick = () => { qat.translate.restore(); openPop(null) }
  act.append(goBtn, rstBtn)
  transpop.append(mk('div', 'pop-hd', 'Translate page'), sel, status, act)
  openPop(transpop, $('#trans-btn'))
}
$('#trans-btn').onclick = openTrans
qat.on('translate:open', () => { transpop.hidden = true; openTrans() })

let dlList = []
function paintDl() {
  dlpop.innerHTML = ''
  dlpop.append(mk('div', 'pop-hd', 'Downloads'))
  if (!dlList.length) dlpop.append(mk('div', 'pop-sub', 'No recent downloads'))
  for (const d of dlList.slice(0, 8)) {
    const row = mk('div', 'dl-item'), meta = mk('div', 'dl-meta')
    const pct = d.totalBytes > 0 ? Math.round((d.receivedBytes / d.totalBytes) * 100) + '%' : ''
    meta.append(mk('span', '', d.filename), mk('small', '', d.state + (pct ? ' · ' + pct : '')))
    if (d.scan?.level === 'dangerous' || d.scan?.level === 'suspicious') meta.append(mk('small', '', d.scan.reason))
    row.append(meta)
    if (d.state === 'progressing' || d.state === 'paused') {
      const paused = d.state === 'paused'
      const p = mk('button', 'pop-btn', paused ? 'Resume' : 'Pause')
      p.onclick = () => paused ? qat.dl.resume(d.id) : qat.dl.pause(d.id)
      const c = mk('button', 'pop-btn', 'Cancel')
      c.onclick = () => qat.dl.cancel(d.id)
      row.append(p, c)
    } else if (d.state === 'completed') {
      if (d.scan?.level !== 'dangerous' && d.scan?.level !== 'scanning') {
        const o = mk('button', 'pop-btn', 'Open')
        o.onclick = () => { qat.dl.open(d.id); openPop(null) }
        row.append(o)
      }
      const s = mk('button', 'pop-btn', 'Show')
      s.onclick = () => { qat.dl.show(d.id); openPop(null) }
      row.append(s)
    }
    dlpop.append(row)
  }
  const all = mk('button', 'pop-btn', 'All downloads')
  all.onclick = () => { qat.menu('downloads'); openPop(null) }
  dlpop.append(all)
}
qat.on('downloads:list', list => {
  dlList = list || []
  $('#dl-btn').classList.toggle('active', dlList.some(d => d.state === 'progressing'))
  if (!dlpop.hidden) { paintDl(); fit() }
})
$('#dl-btn').onclick = () => { if (!dlpop.hidden) return openPop(null); paintDl(); openPop(dlpop, $('#dl-btn')) }

qat.on('perm:ask', d => {
  permpop.innerHTML = ''
  const rem = Object.assign(mk('input'), { type: 'checkbox', checked: true })
  const chk = mk('label', 'pop-chk')
  chk.append(rem, 'Remember this decision')
  const act = mk('div', 'pop-row')
  const allow = mk('button', 'pop-btn pri', 'Allow')
  allow.onclick = () => { qat.perm.reply(d.id, true, rem.checked); openPop(null) }
  const block = mk('button', 'pop-btn', 'Block')
  block.onclick = () => { qat.perm.reply(d.id, false, rem.checked); openPop(null) }
  act.append(allow, block)
  permpop.append(mk('div', 'pop-hd', d.host || 'Site permission'), mk('div', 'pop-sub', 'Wants to use ' + (d.perm || 'permission')), chk, act)
  openPop(permpop, $('#site'), true)
})

qat.on('pw:save-prompt', d => {
  pwpop.innerHTML = ''
  const act = mk('div', 'pop-row')
  const save = mk('button', 'pop-btn pri', 'Save')
  save.onclick = () => { qat.pw.save(d); openPop(null) }
  const notNow = mk('button', 'pop-btn', 'Not now')
  notNow.onclick = () => openPop(null)
  const close = mk('button', 'pop-btn', 'Close')
  close.onclick = () => openPop(null)
  act.append(save, notNow, close)
  pwpop.append(mk('div', 'pop-hd', 'Save password?'), mk('div', 'pop-sub', (d.username || '') + ' · ' + (d.origin || '')), act)
  openPop(pwpop, $('#site'), true)
})

const { collect, watchRects, want } = window.QatGlass({ cv, tabsEl, getBH: () => BH })
const palette = window.QatPalette({ el: palEl, getState: () => state, openPop, fit, mk })
qat.on('palette:open', palette.open)
qat.ready()
