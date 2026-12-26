const { app, components, BaseWindow, WebContentsView, ipcMain, protocol, net, screen, dialog, session, Menu, clipboard, safeStorage, webContents } = require('electron')
const { ElectronChromeExtensions } = require('electron-chrome-extensions')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')
const { spawn } = require('child_process')
const put = require('./put'), block = require('./block'), site = require('./site'), { ask, ready } = require('./ai'), hist = require('./history'), bm = require('./bookmarks'), ext = require('./extensions'), chrome = require('./chrome'), web = require('./web')
const downloads = require('./downloads'), passwords = require('./passwords'), permissions = require('./permissions'), privacy = require('./privacy'), translate = require('./translate')
const { toUrl, forceHttps, upgradeHttpsOnly } = require('./navigation')
const prefs = require('./browser-settings')
const { createPageActions } = require('./page-actions')
const { tabSnapshot, sessionData, ClosedTabs, closeRight, closeOthers, orderPinned, matchTabs, memoryByProcess } = require('./tab-state')
const SessionStore = require('./session-store')
const bookmarkIO = require('./bookmark-io')
const { GistSync } = require('./gist')
const { extractArticle, readerHtml } = require('./reader')
const { thirdParty, filterCookieHeaders, filterSetCookie } = require('./cookie-policy')
const toBar = (ch, ...a) => live(bar) && bar.webContents.send(ch, ...a)
protocol.registerSchemesAsPrivileged([{ scheme: 'qat', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

let autoUpdater = null, log, updateReady = false // optional: missing module must not block boot
try {
  log = require('electron-log')
  log.transports.file.level = 'info'
  autoUpdater = require('electron-updater').autoUpdater
  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
} catch (e) { console.error('[updater] unavailable: ' + e.message) }

if (autoUpdater) {
  autoUpdater.on('checking-for-update', () => console.log('[updater] Checking for update...'))
  autoUpdater.on('update-available', info => { updateReady = false; console.log('[updater] Update available:', info.version); toBar('updater:available', { version: info.version, releaseNotes: info.releaseNotes, releaseDate: info.releaseDate }) })
  autoUpdater.on('update-not-available', info => console.log('[updater] Up to date:', info.version))
  autoUpdater.on('error', err => console.error('[updater] Error:', err))
  autoUpdater.on('download-progress', p => toBar('updater:progress', { percent: p.percent, transferred: p.transferred, total: p.total }))
  autoUpdater.on('update-downloaded', info => { updateReady = true; console.log('[updater] Update downloaded:', info.version); toBar('updater:downloaded', { version: info.version, releaseNotes: info.releaseNotes }) })
}
app.commandLine.appendSwitch('process-per-site')
app.commandLine.appendSwitch('renderer-process-limit', '6')
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,BackForwardCache') // site isolation stays on, captchas like cloudflare's fail when their frame shares the page's process
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2')
app.commandLine.appendSwitch('js-flags', '--optimize-for-size')
app.commandLine.appendSwitch('log-level', '3')
const NATIVE = app.userAgentFallback
app.userAgentFallback = NATIVE.replace(/ (Electron|qat)\/\S+/gi, '') // some video sites stall ~25s before playing for browsers they don't recognise
app.setAppUserModelId('qat.browser') // own taskbar group, otherwise windows shows electron.exe's icon
process.removeAllListeners('warning')
process.on('warning', w => /Failed to load URL/.test(w.message) || w.name === 'ExtensionLoadWarning' || console.warn(w.name + ': ' + w.message))

const INCOG = 'qat-incognito' // no "persist:" prefix, so the whole session lives in memory and dies with the app
const incogSession = () => session.fromPartition(INCOG)
const wsSessions = new Map()
const httpAllow = new Set()
const incogHttpAllow = new Set()
let groups = {}

function wsSession(workspaceId) {
  if (!workspaceId || workspaceId === 'default') return session.defaultSession
  if (wsSessions.has(workspaceId)) return wsSessions.get(workspaceId)

  const workspaceSession = session.fromPartition('persist:qat-ws-' + workspaceId)
  installCookiePolicy(workspaceSession)
  block.enableForSession(workspaceSession)
  downloads.attach(workspaceSession, false, () => {
    const list = downloads.list(isIncogWin)
    toBar('downloads:list', list)
  })
  permissions.attach(workspaceSession, askPerm)
  wsSessions.set(workspaceId, workspaceSession)
  return workspaceSession
}
const INCOG_ARG = '--incognito'
const isIncogWin = process.argv.includes(INCOG_ARG)
let wantIncog = isIncogWin
const solo = wantIncog ? true : app.requestSingleInstanceLock() // hand second launch args to existing window instead of rival copy
if (!solo) app.quit()
const tabs = new Map()
const closedTabs = new ClosedTabs()
const detachedWindows = new Set()
const sources = new Map()
const previews = new Map()
let sessionStore, processMemory = new Map(), persistTimer, sourceId = 1
const SIDE = 376
let STRIP = 88, crx, timers = [], countTimer, purgeTimers = new Set()
let win, bar, side, vtabs = null, vtabsCollapsed = false, quickBusy = false, quiet = false, barH = STRIP, activeId = null, splitId = null, splitRatio = 0.5, activeWorkspace = 'default', nextId = 1, sidebarOpen = false, pw = 0, hot = 0, busy = false

const live = v => v && !v.webContents.isDestroyed()
const send = (ch, ...a) => live(side) && side.webContents.send(ch, ...a)
const ui = () => { const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } }); v.webContents.on('will-navigate', e => e.preventDefault()); v.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); return v }
const keys = wc => wc.on('before-input-event', (e, input) => { if (shortcut(input)) e.preventDefault() })
const sendTabs = () => {
  if (win?.isDestroyed()) return
  const workspaces = conf('workspaces') || [{ id: 'default', name: 'Default' }]
  const workspaceRules = conf('workspaceRules') || []
  const payload = {
    activeId, splitId, splitRatio, verticalTabs: !!conf('verticalTabs'), workspaces, activeWorkspace, workspaceRules, groups,
    tabs: [...tabs.values()].map(t => {
      const wc = t.view?.webContents
      let pid = 0
      try { pid = wc && !wc.isDestroyed() ? wc.getOSProcessId() : 0 } catch {}
      return { id: t.id, title: t.title, ai: !!t.q?.run, url: t.url, favicon: t.favicon, loading: t.loading, canGoBack: t.canGoBack, canGoForward: t.canGoForward, sleeping: t.sleeping, incog: !!t.incog, pinned: !!t.pinned, muted: !!t.muted, audible: !!(wc && !wc.isDestroyed() && wc.isCurrentlyAudible()), groupId: t.groupId || '', workspaceId: t.workspaceId || 'default', reader: !!t.reader, memory: processMemory.get(pid) || 0, sec: site.sec(t.url, t.certErr), risk: scam && !t.incog ? site.risk(t.url) : null, starred: !t.incog && bm.has(t.url), blocked: wc && !wc.isDestroyed() ? block.count(wc.id) : 0, shield: !t.incog && block.enabled(t.url), zoom: wc && !wc.isDestroyed() ? Math.round(wc.getZoomFactor() * 100) : 100 }
    }),
  }
  send('ai:tab', { title: active()?.title, url: active()?.url, favicon: active()?.favicon, incog: !!active()?.incog })
  toBar('tabs', payload)
  live(vtabs) && vtabs.webContents.send('tabs', payload)
}
const active = () => tabs.get(activeId)
const tabOf = wc => [...tabs.values()].find(t => t.view?.webContents === wc)
const ctxTab = e => { const wc = e.sender; return tabOf(wc) || [...tabs.values()].find(t => t.q?.view?.webContents === wc) || (wc === bar?.webContents || wc === side?.webContents ? active() : null) }
const SET = () => path.join(app.getPath('userData'), 'settings.json')
const allConf = () => { try { return JSON.parse(fs.readFileSync(SET(), 'utf8')) } catch { return {} } }
const writeConf = s => put(SET(), JSON.stringify(s, null, 2))
const conf = (k, v) => { const s = allConf(); if (v === undefined) return s[k]; s[k] = v; writeConf(s) }
const homeUrl = () => prefs.homePage(allConf())
const newTabUrl = () => prefs.newTabTarget(allConf())
function persistSession(now = false) {
  if (isIncogWin) return
  clearTimeout(persistTimer)
  const save = () => sessionStore.save(sessionData(tabs.values(), activeId, groups))
  if (now) save(); else persistTimer = setTimeout(save, 500)
}
function reorderTabs() {
  const ordered = orderPinned([...tabs.values()])
  tabs.clear()
  for (const t of ordered) tabs.set(t.id, t)
}
function setSiteValue(key, url, value, defaultValue) {
  const host = prefs.hostOf(url), s = allConf()
  if (!host) return
  s[key] ||= {}
  if (JSON.stringify(value) === JSON.stringify(defaultValue)) delete s[key][host]; else s[key][host] = value
  writeConf(s)
}
const isWebUrl = u => /^(https?|qat|chrome-extension):/i.test(u)
let boot = Promise.resolve(), warmed = new Map(), scam = conf('scamCheck') !== false
// incognito preconnects on its own session to avoid leaking hostnames to persistent pool
const warm = (u, incog) => { let o; try { o = new URL(u).origin } catch { return } if (!/^https?:/.test(o)) return; const k = (incog ? 'i:' : '') + o; if (Date.now() - (warmed.get(k) || 0) < 10000) return; if (warmed.size > 300) warmed.clear(); warmed.set(k, Date.now()); (incog ? incogSession() : session.defaultSession).preconnect({ url: o, numSockets: 1 }) }

function sendBm() {
  const items = [], folders = new Map(), other = [], it = ({ url, title, icon, folder }) => ({ url, title, icon, folder: folder || '' })
  for (const b of bm.all()) {
    if (b.folder?.startsWith('Bookmarks bar/')) {
      const n = b.folder.slice(14).split('/')[0]
      if (!folders.has(n)) items.push(folders.set(n, { name: n, folder: 'Bookmarks bar/' + n, items: [] }).get(n))
      if (b.url !== '__FOLDER__') folders.get(n).items.push(it(b))
    } else if (b.url !== '__FOLDER__') {
      if (!b.folder || b.folder === 'Bookmarks bar') items.push(it(b))
      else other.push(it(b))
    }
  }
  toBar('bookmarks', { show: conf('bookmarksBar') !== false && (items.length > 0 || other.length > 0), items, other })
}
const sendExts = () => toBar('exts', ext.list().map(({ id, name, icon, pin, on, popup, options }) => ({ id, name, icon, pin, on, popup: !!(popup || options), options })))

function shortcut(input) {
  if (input.type !== 'keyDown') return false
  const c = input.control || input.meta, k = input.key.toLowerCase()
  if (c && !input.shift && !input.alt && k === ' ') active()?.q?.open && live(active().q.view) ? active().q.view.webContents.send('quick:shut') : toggleQuick(true) // closing goes through the page so it can fade out
  else if (c && input.shift && !input.alt && k === 't') reopenClosedTab()
  else if (c && !input.shift && !input.alt && k === 't') newTab(undefined, false, active()?.incog)
  else if (c && input.shift && !input.alt && k === 'n') newIncognito()
  else if ((c && k === 'w') || (c && k === 'f4')) closeTab(activeId)
  else if (c && k === 'l' || (input.alt && k === 'd')) focusOmnibox()
  else if (c && k === 'k') toBar('palette:open')
  else if (c && k === 'd') star()
  else if (c && input.shift && k === 'o') newTab('qat://bookmarks', false, active()?.incog ?? isIncogWin)
  else if (c && !input.shift && !input.alt && k === 'h') newTab('qat://history', false, active()?.incog ?? isIncogWin)
  else if (c && !input.shift && k === 'j') newTab('qat://downloads', false, active()?.incog ?? isIncogWin)
  else if (c && input.shift && k === 'delete') newTab('qat://clear-data', false, active()?.incog ?? isIncogWin)
  else if (c && input.shift && k === 'b') { conf('bookmarksBar', conf('bookmarksBar') === false); sendBm() }
  else if ((c && k === 'r') || k === 'f5') { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) (input.shift ? wc.reloadIgnoringCache() : wc.reload()) }
  else if (c && k === 'tab') cycle(input.shift ? -1 : 1)
  else if (c && /^[1-9]$/.test(k)) { const ids = [...tabs.keys()]; const i = k === '9' ? ids.length - 1 : +k - 1; if (ids[i]) activate(ids[i]) }
  else if (input.alt && k === 'arrowleft') { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.navigationHistory.goBack() }
  else if (input.alt && k === 'arrowright') { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.navigationHistory.goForward() }
  else if (input.alt && k === 'home') { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.loadURL(homeUrl()).catch(() => {}) }
  else if ((c && input.shift && k === 'i') || k === 'f12') { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.toggleDevTools() }
  else if (c && k === 'f') toBar('find:open')
  else if ((c && k === 'g') || k === 'f3') toBar('find:step', !input.shift)
  else if (c && k === 'u') viewSource()
  else if (c && k === 'p') printPage()
  else if (c && k === 's') savePage()
  else if (input.shift && k === 'escape') newTab('qat://tasks', false, active()?.incog ?? isIncogWin)
  else if (c && (k === '=' || k === '+')) zoom(1)
  else if (c && k === '-') zoom(-1)
  else if (c && k === '0') zoom(0)
  else if (k === 'f11') win && !win.isDestroyed() && win.setFullScreen(!win.isFullScreen())
  else return false
  return true
}

const ZOOMS = [.25, .33, .5, .67, .75, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
function zoom(d) {
  const t = active(), wc = t?.view?.webContents
  if (!wc || wc.isDestroyed()) return
  let i = ZOOMS.findIndex(z => z >= wc.getZoomFactor() - .001)
  if (i < 0) i = ZOOMS.length - 1
  const factor = d ? ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + d))] : 1
  wc.setZoomFactor(factor)
  if (!t.incog) setSiteValue('siteZoom', wc.getURL() || t.url, factor, 1)
  sendTabs()
}

function star() { const t = active(); if (t && !t.incog && /^https?:/.test(t.url)) toBar('star:open') }

function focusOmnibox() { if (live(bar)) { bar.webContents.focus(); toBar('focus-omnibox') } }

function cycle(d) {
  const ids = [...tabs.keys()]
  activate(ids[(ids.indexOf(activeId) + d + ids.length) % ids.length])
}

async function applyJavaScript(tab) {
  const wc = tab.view?.webContents
  if (!wc || wc.isDestroyed()) return
  const enabled = prefs.javascriptFor(allConf(), tab.url)
  if (enabled && !wc.debugger.isAttached()) return
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
    await wc.debugger.sendCommand('Emulation.setScriptExecutionDisabled', { value: !enabled })
    if (enabled) wc.debugger.detach()
  } catch (e) { console.warn('site JavaScript: ' + e.message) }
}

async function applySiteSettings(tab) {
  const contents = tab.view?.webContents
  if (!contents || contents.isDestroyed()) return

  const config = allConf()
  contents.setZoomFactor(prefs.zoomFor(config, tab.url))
  contents.setAudioMuted(!!tab.muted)

  const customUserAgent = prefs.userAgentFor(config, tab.url)
  if (customUserAgent && contents.getUserAgent() !== customUserAgent) {
    contents.setUserAgent(customUserAgent)
  } else if (!customUserAgent && contents.getUserAgent() !== app.userAgentFallback) {
    contents.setUserAgent(app.userAgentFallback)
  }

  const darkMode = prefs.darkModeFor(config, tab.url)
  const isWebPage = /^https?:/.test(tab.url || '')
  if (darkMode === 'on' && isWebPage && !tab.darkCssKey) {
    tab.darkCssKey = 'pending'
    try {
      const cssKey = await contents.insertCSS(privacy.FORCE_DARK_CSS)
      if (tab.darkCssKey === 'pending') {
        tab.darkCssKey = cssKey
      } else {
        contents.removeInsertedCSS(cssKey).catch(() => {})
      }
    } catch {
      if (tab.darkCssKey === 'pending') tab.darkCssKey = null
    }
  } else if ((darkMode !== 'on' || !isWebPage) && tab.darkCssKey) {
    const cssKey = tab.darkCssKey
    tab.darkCssKey = null
    if (cssKey !== 'pending') {
      try {
        await contents.removeInsertedCSS(cssKey)
      } catch {}
    }
  }

  applyJavaScript(tab)
}

function attach(tab) {
  const workspaceId = tab.workspaceId || 'default'
  if (!tab.incog && workspaceId !== 'default') {
    wsSession(workspaceId)
  }
  const partition = tab.incog ? INCOG : (workspaceId !== 'default' ? 'persist:qat-ws-' + workspaceId : undefined)
  const view = tab.view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'tab-preload.js'),
      backgroundThrottling: true,
      spellcheck: false,
      sandbox: true,
      ...(partition && { partition }),
    },
  })
  const wc = view.webContents
  const sync = () => { tab.url = wc.getURL() || tab.url; tab.loading = wc.isLoading(); tab.canGoBack = wc.navigationHistory.canGoBack(); tab.canGoForward = wc.navigationHistory.canGoForward(); sendTabs() }
  wc.on('page-title-updated', (e, t) => { tab.title = t; !tab.incog && hist.title(wc.getURL(), t); sync() })
  wc.on('did-navigate', (event, url) => {
    const useHttpsOnly = conf('httpsOnly') !== false
    const allowedHosts = tab.incog ? incogHttpAllow : httpAllow
    if (tab.httpsTried && url.startsWith('http://') && prefs.hostOf(tab.httpsTried) === prefs.hostOf(url)) {
      const originalUrl = tab.httpsTried
      tab.httpsTried = null
      return wc.loadURL('qat://https-warning?url=' + encodeURIComponent(originalUrl)).catch(() => {})
    }
    const upgradedUrl = useHttpsOnly
      ? upgradeHttpsOnly(url, allowedHosts)
      : (!tab.incog && conf('forceHttps') !== false ? forceHttps(url, site.knownHosts()) : url)
    if (upgradedUrl !== url) {
      tab.httpsTried = url
      return wc.loadURL(upgradedUrl).catch(() => {})
    }
    if (!/^qat:\/\/https-warning/.test(url)) {
      tab.httpsTried = null
    }
    tab.url = url || tab.url
    if (!tab.incog) hist.visit(url, tab.typed)
    tab.typed = false
    applySiteSettings(tab)
    persistSession()
  })
  wc.on('did-start-navigation', event => {
    if (!event.isMainFrame || event.isSameDocument) return
    block.reset(wc.id)
    tab.url = event.url || tab.url
    tab.favicon = ''
    tab.certErr = ''
    tab.reader = false
    tab.darkCssKey = null
    applyJavaScript(tab)
  })
  wc.on('did-fail-load', (event, code, desc, url, isMainFrame) => {
    if (!isMainFrame) return
    if (tab.httpsTried && url && url.startsWith('https://') && desc !== 'ERR_ABORTED') {
      const originalUrl = tab.httpsTried
      tab.httpsTried = null
      wc.loadURL('qat://https-warning?url=' + encodeURIComponent(originalUrl)).catch(() => {})
      return
    }
    if (/^ERR_(CERT|SSL)/.test(desc)) {
      tab.certErr = desc
      sync()
    }
  })
  const check = () => scam && !tab.incog && !tab.certErr && !wc.isDestroyed() && ready() && site.scan(wc, wc.getURL(), ask, sendTabs)
  const injectPrivacy = () => { const u = wc.getURL(); if (/^https?:/.test(u) && !wc.isDestroyed()) wc.executeJavaScript(privacy.stealthScript({ antiFingerprint: conf('antiFingerprint') !== false, blockCookieBanners: conf('blockCookieBanners') !== false })).catch(() => {}) }
  wc.on('dom-ready', () => { applySiteSettings(tab); injectPrivacy(); setTimeout(check, 600) }) // ads can keep a page loading forever, the text is there by now
  wc.on('did-stop-loading', check)
  wc.on('did-navigate-in-page', (e, u, main) => main && setTimeout(check, 1500)) // youtube and co swap pages without loading, big sites get a verdict per page
  wc.on('page-favicon-updated', (e, f) => { tab.favicon = f[0]; sync(); !tab.incog && bm.icon(wc.getURL(), f[0]) && sendBm(); !tab.incog && hist.icon(wc.getURL(), f[0]) })
  wc.on('found-in-page', (e, result) => tab === active() && toBar('find:result', { matches: result.matches, activeMatch: result.activeMatchOrdinal }))
  wc.on('destroyed', () => previews.delete(tab.id))
  for (const ev of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page']) wc.on(ev, sync)
  keys(wc)
  wc.setWindowOpenHandler(({ url }) => { isWebUrl(url) && newTab(url, false, tab.incog); return { action: 'deny' } })
  wc.on('input-event', (e, i) => tab === active() && heat(i.type === 'mouseMove' ? 100 : 700))
  wc.on('context-menu', (e, p) => menu(wc, p))
  wc.on('console-message', e => e.message === '__qat:stop' && ai.stop(true))
  if (!tab.incog && win && !win.isDestroyed()) crx.addTab(wc, win) // extensions throw if handed a tab from a different session
  for (const ev of ['did-stop-loading', 'did-navigate-in-page', 'dom-ready']) wc.on(ev, () => tab === active() && heat(1500))
  wc.on('update-target-url', (e, u) => warm(u, tab.incog))
  const h = tab.hist
  tab.hist = null
  boot.then(async () => {
    if (wc.isDestroyed()) return
    await applyJavaScript(tab)
    applySiteSettings(tab)
    await Promise.resolve(h ? wc.navigationHistory.restore(h) : wc.loadURL(tab.url)).catch(() => {})
  })
}

let lastFrame, snapAt = 0, snapT = 0
function push(image) {
  if (image.isEmpty() || !live(bar) || bar.webContents.isLoading()) return
  const raw = image.toBitmap()
  if (lastFrame?.equals(raw)) return
  lastFrame = raw
  image = image.resize({ width: Math.round(pw / 2), height: STRIP / 2, quality: 'good' })
  const { width, height } = image.getSize()
  toBar('glass:frame', { width, height, data: image.toBitmap() })
}

// capped at 30fps when active, 2fps idle; uncapped ate main thread
function snap() {
  const wc = active()?.view?.webContents
  if (!wc || wc.isDestroyed() || !win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return
  if (busy || snapT) return
  const wait = snapAt + 33 - Date.now()
  if (wait > 0) { snapT = setTimeout(() => { snapT = 0; snap() }, wait); return }
  busy = true
  snapAt = Date.now()
  wc.capturePage({ x: 0, y: 0, width: pw, height: STRIP }).then(push, () => {}).finally(() => { busy = false; if (Date.now() < hot) snap() })
}
const heat = ms => { hot = Math.max(hot, Date.now() + ms); snap(); sideSnap() }

let sideAt = 0, sideBusy = false
function sideSnap() {
  const wc = active()?.view?.webContents
  if (!sidebarOpen || !side || sideBusy || !wc || wc.isDestroyed() || !win || win.isDestroyed() || win.isMinimized() || Date.now() - sideAt < 700) return
  sideBusy = true
  sideAt = Date.now()
  const h = win.getContentBounds().height - STRIP, x = Math.round(pw / 2)
  wc.capturePage({ x, y: 0, width: pw - x, height: h }).then(img => { img = img.resize({ width: 40, quality: 'good' }); const { width, height } = img.getSize(); send('glass:frame', { width, height, data: img.toBitmap() }) }, () => {}).finally(() => { sideBusy = false })
}

const qTab = wc => [...tabs.values()].find(t => t.q?.view && !t.q.view.webContents.isDestroyed() && t.q.view.webContents === wc)
function toggleQuick(open, tab = active()) {
  if (!tab?.view) return
  const q = tab.q ||= { open: false, run: false }
  q.open = open
  if (open && !q.view) {
    q.view = ui()
    q.view.setBackgroundColor('#00000000')
    keys(q.view.webContents)
    q.view.webContents.loadFile(path.join(__dirname, 'ui', 'quick.html'))
    q.view.webContents.once('did-finish-load', () => q.open && tab === active() && !win?.isDestroyed() && showQuick(tab))
  } else if (open && !q.view.webContents.isLoading() && tab === active()) showQuick(tab)
  clearTimeout(q.free)
  if (!open) q.free = setTimeout(() => { // it forgets the chat after 5 min anyway, so its page can go too
    if (q.open || q.run || tab.q !== q || !win || win.isDestroyed()) return
    if (live(q.view)) { win.contentView.removeChildView(q.view); q.view.webContents.close() }
    tab.q = null
  }, 5 * 60000)
  if (tab !== active()) return
  layout()
  if (!open && live(tab.view)) tab.view.webContents.focus()
}
function sendGlass() {
  const intensity = prefs.glassIntensity(allConf()) / 100
  toBar('glass:intensity', intensity)
  send('glass:intensity', intensity)
  for (const tab of tabs.values()) {
    if (live(tab.q?.view)) {
      tab.q.view.webContents.send('glass:intensity', intensity)
    }
  }
}

function showQuick(tab) {
  if (!win || win.isDestroyed() || !live(tab.q?.view)) return
  win.contentView.addChildView(tab.q.view)
  layout()
  sendGlass()
  quickSnap()
  tab.q.view.webContents.focus()
  tab.q.view.webContents.send('quick:open', { title: tab.title, maxH: Math.round((win.getContentBounds().height - STRIP) * .6) })
}
function quickSnap() {
  const t = active(), q = t?.q, wc = t?.view?.webContents
  if (!q?.open || !live(q.view) || quickBusy || !wc || wc.isDestroyed() || !win || win.isDestroyed() || win.isMinimized()) return
  quickBusy = true
  wc.capturePage().then(img => { img = img.resize({ width: Math.round(pw / 3), quality: 'good' }); const { width, height } = img.getSize(); live(q.view) && q.view.webContents.send('glass:frame', { width, height, data: img.toBitmap() }) }, () => {}).finally(() => { quickBusy = false })
}
// pulled-off pages stop drawing, so a working tab stays under active
function moveQuick(from, to) {
  if (!from?.q || from === to) return
  if (to.q) { clearTimeout(to.q.free); if (live(to.q.view)) { win.contentView.removeChildView(to.q.view); to.q.view.webContents.close() } }
  if (to.sleeping) { to.sleeping = false; attach(to) }
  to.q = from.q
  from.q = null
  live(from.view) && from.view.webContents.setBackgroundThrottling(true)
  live(to.view) && to.view.webContents.setBackgroundThrottling(!to.q.run)
  const watching = from === active() || to === active()
  if (from !== active() && live(from.view)) win.contentView.removeChildView(from.view)
  if (watching) activate(to.id)
  else { live(to.view) && win.contentView.addChildView(to.view, 0); layout(); sendTabs() }
}
const onQuick = (ch, f) => ipcMain.on(ch, (e, v) => { const t = qTab(e.sender); t && f(t, v) })
onQuick('quick:close', t => toggleQuick(false, t))
onQuick('quick:focus', t => t === active() && t.q?.open && live(t.q.view) && t.q.view.webContents.focus()) // the agent clicking around leaves focus on the page
onQuick('quick:run', (t, v) => {
  t.q.run = !!v
  live(t.view) && t.view.webContents.setBackgroundThrottling(!v)
  if (!v && t !== active() && live(t.view)) win.contentView.removeChildView(t.view)
  sendTabs()
})
onQuick('quick:move', (t, m) => {
  toggleQuick(false, t)
  if (t !== active()) return
  if (!sidebarOpen) toggleSide()
  side.webContents.isLoading() ? side.webContents.once('did-finish-load', () => send('chat:import', m)) : send('chat:import', m)
})

function purge(tab) {
  const d = tab !== active() && !tab.q?.run && live(tab.view) && tab.view.webContents.debugger
  if (!d || d.isAttached()) return
  try { d.attach() } catch { return }
  d.sendCommand('Memory.simulatePressureNotification', { level: 'critical' }).catch(() => {}).finally(() => d.detach())
}

function layout() {
  if (!win || win.isDestroyed() || !live(bar)) return
  const { width, height } = win.getContentBounds()
  const vtabsW = conf('verticalTabs') ? (vtabsCollapsed ? 52 : 220) : 0
  const sideW = sidebarOpen ? SIDE : 0
  const contentW = Math.max(200, width - vtabsW - sideW)
  const topH = STRIP
  pw = width - sideW
  if (live(vtabs)) { vtabs.setBounds({ x: 0, y: topH, width: vtabsW, height: height - topH }); vtabs.setVisible(!!conf('verticalTabs')) }
  const split = splitId && splitId !== activeId ? tabs.get(splitId) : null
  if (live(split?.view)) {
    const leftW = Math.round(contentW * splitRatio)
    live(active()?.view) && active().view.setBounds({ x: vtabsW, y: topH, width: leftW, height: height - topH })
    split.view.setBounds({ x: vtabsW + leftW, y: topH, width: contentW - leftW, height: height - topH })
    win.contentView.addChildView(split.view)
    win.contentView.addChildView(bar)
  } else {
    live(active()?.view) && active().view.setBounds({ x: vtabsW, y: topH, width: contentW, height: height - topH })
  }
  bar.setBounds({ x: 0, y: 0, width: pw, height: barH })
  side?.setBounds({ x: pw, y: 0, width: SIDE, height })
  side?.setVisible(sidebarOpen)
  const q = active()?.q, box = { x: vtabsW, y: topH, width: contentW, height: height - topH }
  q?.view?.setBounds(box)
  q?.view?.setVisible(q.open)
  for (const t of tabs.values()) {
    if (t !== active() && t !== split && live(t.view)) win.contentView.removeChildView(t.view)
    if (t !== active() && t !== split && t.q?.run) t.view?.setBounds(box)
  }
}

function menu(wc, p) {
  const h = wc.navigationHistory, t = [], tab = tabOf(wc), incog = !!tab?.incog
  if (p.linkURL) t.push({ label: 'Open link in new tab', click: () => newTab(p.linkURL, false, incog) }, { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' })
  if (p.mediaType === 'image') t.push({ label: 'Open image in new tab', click: () => newTab(p.srcURL, false, incog) }, { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) }, { type: 'separator' })
  if (p.isEditable) t.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' })
  else if (p.selectionText) t.push({ role: 'copy' }, { label: 'Search Google for "' + p.selectionText.trim().slice(0, 30) + '"', click: () => newTab(toUrl(p.selectionText), false, incog) })
  else t.push({ label: 'Back', enabled: h.canGoBack(), click: () => h.goBack() }, { label: 'Forward', enabled: h.canGoForward(), click: () => h.goForward() }, { label: 'Reload', click: () => wc.reload() })
  const x = crx.getContextMenuItems(wc, p)
  if (x.length) t.push({ type: 'separator' }, ...x)
  t.push({ type: 'separator' }, { label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) })
  Menu.buildFromTemplate(t).popup()
}

function newTab(url, bg, incog, state = {}) {
  const destination = url || state.url || (incog ? 'qat://incognito' : newTabUrl())
  const routedWorkspace = !incog && !state.workspaceId ? prefs.workspaceFor(allConf(), destination) : ''
  const workspaceId = state.workspaceId || routedWorkspace || activeWorkspace
  if (!bg && routedWorkspace) activeWorkspace = workspaceId
  const tab = { id: nextId++, title: state.title || (incog ? 'New Incognito Tab' : 'New Tab'), url: destination, favicon: state.favicon || '', loading: true, canGoBack: false, canGoForward: false, sleeping: false, incog: !!incog, pinned: !!state.pinned, muted: !!state.muted, groupId: state.groupId || '', workspaceId, hist: state.hist || null, lastActive: Date.now() }
  tabs.set(tab.id, tab)
  reorderTabs()
  quiet = bg // the extensions lib selects every tab it's handed, a background one shouldn't steal the window
  attach(tab)
  quiet = false
  if (bg) { const a = active(); a && !a.incog && a.view && crx.selectTab(a.view.webContents); sendTabs() } else activate(tab.id)
  persistSession()
  return tab
}

function newIncognito(url) {
  spawn(process.execPath, [...(app.isPackaged ? [] : [app.getAppPath()]), INCOG_ARG, ...(url ? [url] : [])], { detached: true, stdio: 'ignore' }).unref()
}

function activate(id) {
  if (!tabs.has(id) || !win || win.isDestroyed()) return
  const prev = active()
  if (prev && prev !== tabs.get(id)) {
    if (live(prev.q?.view)) win.contentView.removeChildView(prev.q.view)
    if (live(prev.view)) { prev.q?.run ? win.contentView.addChildView(prev.view, 0) : win.contentView.removeChildView(prev.view); prev.lastActive = Date.now(); const t = setTimeout(() => { purgeTimers.delete(t); purge(prev) }, 30000); purgeTimers.add(t) }
  }
  activeId = id
  const tab = active()
  tab.lastActive = Date.now()
  if (tab.sleeping) { tab.sleeping = false; attach(tab) }
  if (live(tab.view)) win.contentView.addChildView(tab.view)
  win.contentView.addChildView(bar)
  layout()
  heat(1000)
  if (live(tab.view)) tab.view.webContents.focus()
  if (tab.q?.open && live(tab.q.view) && !tab.q.view.webContents.isLoading()) showQuick(tab)
  !tab.incog && live(tab.view) && crx.selectTab(tab.view.webContents)
  sendTabs()
  persistSession()
}

function closeTab(id, record = true) {
  const tab = tabs.get(id)
  if (!tab) return
  const ids = [...tabs.keys()], i = ids.indexOf(id)
  if (record) closedTabs.push(tab)
  previews.delete(id)
  if (live(tab.q?.view)) { win?.contentView.removeChildView(tab.q.view); tab.q.view.webContents.close(); tab.q = null }
  if (tab.view) { if (live(tab.view)) { block.reset(tab.view.webContents.id); win?.contentView.removeChildView(tab.view); tab.view.webContents.close() } tab.view = null }
  const wasSplit = id === splitId
  if (wasSplit) splitId = null
  tabs.delete(id)
  persistSession()
  if (!tabs.size) return newTab(undefined, false, isIncogWin)
  if (id === activeId) activate([...tabs.keys()][Math.min(i, tabs.size - 1)])
  else { if (wasSplit) layout(); sendTabs() }
}

function reopenClosedTab() {
  const state = closedTabs.pop()
  if (!state) return
  delete state.id
  newTab(state.url, false, false, state)
}

function duplicateTab(id) {
  const t = tabs.get(id)
  if (!t) return
  const state = t.incog ? { url: t.url, title: t.title, favicon: t.favicon, muted: t.muted, groupId: t.groupId, hist: live(t.view) && t.view.webContents.navigationHistory ? { entries: t.view.webContents.navigationHistory.getAllEntries(), index: t.view.webContents.navigationHistory.getActiveIndex() } : t.hist } : tabSnapshot(t)
  newTab(t.url, false, t.incog, { ...state, pinned: false })
}

function toggleMute(id) {
  const t = tabs.get(id)
  if (!t) return
  t.muted = !t.muted
  if (t.view && !t.view.webContents.isDestroyed()) t.view.webContents.setAudioMuted(t.muted)
  sendTabs(); persistSession()
}

function togglePin(id) {
  const t = tabs.get(id)
  if (!t) return
  t.pinned = !t.pinned
  reorderTabs(); sendTabs(); persistSession()
}

function groupTab(id, groupId) {
  const t = tabs.get(id)
  if (!t) return
  t.groupId = groupId || ''
  sendTabs(); persistSession()
}

function closeTabs(ids, except) {
  for (const id of ids) if (id !== except) closeTab(id)
}

function sleep(tab) {
  if (!tab.view || tab.view.webContents.isDestroyed()) { tab.sleeping = true; tab.view = null; return }
  const h = tab.view.webContents.navigationHistory
  tab.hist = { entries: h.getAllEntries(), index: h.getActiveIndex() }
  tab.sleeping = true
  tab.loading = false
  block.reset(tab.view.webContents.id)
  win.contentView.removeChildView(tab.view)
  tab.view.webContents.close()
  tab.view = null
}

const idle = () => [...tabs.values()].filter(t => t.id !== activeId && t.id !== splitId && !t.pinned && !t.sleeping && !t.q?.run && t.view && !t.view.webContents.isDestroyed() && !t.view.webContents.isCurrentlyAudible())

function sleepTabs(all) {
  const threshold = prefs.sleepMilliseconds(allConf())
  for (const t of idle()) if (all || Date.now() - t.lastActive > threshold) sleep(t)
  sendTabs(); persistSession()
}

function meter() {
  const metrics = app.getAppMetrics()
  processMemory = memoryByProcess(metrics)
  const mb = Math.round(metrics.reduce((s, m) => s + (m.memory.privateBytes || 0), 0) / 1024)
  toBar('mem', mb)
  const lru = mb > prefs.memoryBudget(allConf(), os.totalmem()) && idle().sort((a, b) => a.lastActive - b.lastActive)[0]
  if (lru) sleep(lru)
  sendTabs()
}

function createWindow() {
  sessionStore = new SessionStore(path.join(app.getPath('userData'), 'session.json'))
  win = new BaseWindow({
    width: 1280, height: 820, minWidth: 720, minHeight: 480, frame: false, icon: path.join(__dirname, 'ui', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), backgroundColor: '#16171a', // acrylic under a playing video flashed white on windows
    ...(process.platform === 'darwin' && { vibrancy: 'under-window', visualEffectState: 'active' }),
  })
  bar = ui()
  bar.setBackgroundColor('#00000000')
  win.contentView.addChildView(bar)
  bar.webContents.loadFile(path.join(__dirname, 'ui', 'bar.html'))
  if (conf('verticalTabs')) {
    vtabs = ui()
    win.contentView.addChildView(vtabs)
    vtabs.webContents.loadFile(path.join(__dirname, 'ui', 'vtabs.html'))
    keys(vtabs.webContents)
  }
  boot = Promise.all([ext.start().then(sendExts), components.whenReady().catch(e => console.warn('widevine: ' + e.message))])
  keys(bar.webContents)
  win.on('maximize', () => toBar('maximized', true))
  win.on('unmaximize', () => toBar('maximized', false))
  win.on('resize', layout)
  win.on('closed', () => { // timers and messages already in flight from the bar touched the dead window and threw 'Object has been destroyed'
    if (persistTimer && sessionStore) { clearTimeout(persistTimer); persistTimer = null; persistSession(true) }
    timers.forEach(clearInterval); timers = []
    purgeTimers.forEach(clearTimeout); purgeTimers.clear()
    clearTimeout(countTimer); clearTimeout(snapT); snapT = 0
    for (const tab of tabs.values()) { if (tab.q?.free) clearTimeout(tab.q.free); if (live(tab.q?.view)) tab.q.view.webContents.close(); if (live(tab.view)) tab.view.webContents.close() }
    win = bar = side = vtabs = null
  })
  const restored = !wantIncog ? sessionStore.load() : { tabs: [], active: 0, groups: {} }
  groups = restored.groups || {}
  if (restored.tabs.length) {
    const made = restored.tabs.map((state, i) => newTab(state.url, i !== restored.active, false, state))
    activate(made[restored.active]?.id || made[0].id)
  } else newTab(undefined, false, wantIncog)
  wantIncog = false
  meter()
  timers.push(setInterval(meter, 5000), setInterval(sleepTabs, 30000))
}

function showTabMenu(id) {
  const t = tabs.get(id)
  if (!t) return
  const ids = [...tabs.keys()]
  const group = label => ({ label, type: 'radio', checked: (t.groupId || '') === (label === 'None' ? '' : label.toLowerCase()), click: () => groupTab(id, label === 'None' ? '' : label.toLowerCase()) })
  Menu.buildFromTemplate([
    { label: t.muted ? 'Unmute tab' : 'Mute tab', click: () => toggleMute(id) },
    { label: t.pinned ? 'Unpin tab' : 'Pin tab', click: () => togglePin(id) },
    { label: 'Tab group', submenu: [...['None', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink'].map(group), ...(t.groupId ? [{ type: 'separator' }, { label: groups[t.groupId]?.collapsed ? 'Expand group' : 'Collapse group', click: () => { groups[t.groupId] = { ...groups[t.groupId], collapsed: !groups[t.groupId]?.collapsed }; sendTabs(); persistSession() } }] : [])] },
    { type: 'separator' },
    { label: 'Duplicate tab', click: () => duplicateTab(id) },
    { label: 'Reopen closed tab', enabled: !!closedTabs.items.length, click: reopenClosedTab },
    { label: 'Move tab to new window', click: () => moveToNewWindow(id) },
    { type: 'separator' },
    { label: 'Copy tab URL', click: () => clipboard.writeText(t.url) },
    { label: 'Copy tab title', click: () => clipboard.writeText(t.title) },
    { type: 'separator' },
    { label: 'Close tabs to the right', enabled: ids.indexOf(id) < ids.length - 1, click: () => closeTabs(closeRight(ids, id)) },
    { label: 'Close other tabs', enabled: ids.length > 1, click: () => closeTabs(closeOthers(ids, id), id) },
    { label: 'Close tab', click: () => closeTab(id) },
  ]).popup()
}

function moveToNewWindow(id) {
  const t = tabs.get(id)
  if (!t) return
  const bounds = win.getBounds()
  const other = new BaseWindow({ x: bounds.x + 32, y: bounds.y + 32, width: bounds.width, height: bounds.height, frame: true, title: t.title, backgroundColor: '#16171a', icon: path.join(__dirname, 'ui', process.platform === 'win32' ? 'icon.ico' : 'icon.png') })
  const wsId = t.workspaceId || 'default'
  if (!t.incog && wsId !== 'default') wsSession(wsId)
  const part = t.incog ? INCOG : (wsId !== 'default' ? 'persist:qat-ws-' + wsId : undefined)
  const view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'tab-preload.js'), sandbox: true, spellcheck: false, ...(part && { partition: part }) } })
  const wc = view.webContents
  const fit = () => { if (other.isDestroyed()) return; const { width, height } = other.getContentBounds(); view.setBounds({ x: 0, y: 0, width, height }) }
  other.contentView.addChildView(view)
  other.on('resize', fit)
  other.on('closed', () => { if (!wc.isDestroyed()) wc.close(); detachedWindows.delete(other) })
  wc.on('page-title-updated', (e, title) => !other.isDestroyed() && other.setTitle(title))
  wc.on('context-menu', (e, p) => menu(wc, p))
  wc.setWindowOpenHandler(({ url }) => { isWebUrl(url) && newTab(url, false, t.incog); return { action: 'deny' } })
  wc.setAudioMuted(!!t.muted)
  fit(); detachedWindows.add(other)
  wc.loadURL(t.url).catch(() => {})
  closeTab(id, false)
}

const { toggleReader, printPage, savePage, viewSource } = createPageActions({ active, getWin: () => win, sendTabs, sources, nextSourceId: () => sourceId++, newTab })

let cookieFilter = null
function installCookiePolicy(s, requestHeaders) {
  const topUrl = d => {
    if (d.resourceType === 'mainFrame') return d.url
    try { return webContents.fromId(d.webContentsId)?.getURL() || d.referrer || '' } catch { return d.referrer || '' }
  }
  const blocked = (d, url) => {
    const hosts = new Set(Object.entries(allConf().cookiePolicies || {}).filter(([, v]) => v?.blockThirdParty === true).map(([h]) => h))
    return thirdParty(url, topUrl(d), hosts)
  }
  s.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
    let headers = filterCookieHeaders(d.requestHeaders, blocked(d, d.url))
    if (requestHeaders) headers = requestHeaders(d, headers)
    cb({ requestHeaders: headers })
  })
  const onRes = (d, cb) => cb({ responseHeaders: filterSetCookie(d.responseHeaders, blocked(d, d.url)) })
  cookieFilter = onRes
  s.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, onRes)
}

const tokenFile = () => path.join(app.getPath('userData'), 'github-token.json')
function githubToken() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  try {
    const data = JSON.parse(fs.readFileSync(tokenFile(), 'utf8'))
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(data.token, 'base64')) : ''
  } catch { return '' }
}
function syncClient() {
  return new GistSync({ token: githubToken, gistId: () => conf('gistId') || '', saveGistId: id => conf('gistId', id), fetch })
}
const syncStatus = () => ({ configured: !!githubToken(), gistId: conf('gistId') || '' })
const settingKeys = new Set(['homePage', 'newTabPage', 'newTabCustom', 'hibernationMinutes', 'memoryMultiplier', 'bookmarksBar', 'scamCheck', 'offlineScamCheck', 'forceHttps', 'httpsOnly', 'forceDarkMode', 'antiFingerprint', 'blockCookieBanners', 'verticalTabs', 'glassIntensity', 'workspaces', 'workspaceRules'])

ipcMain.on('tab:new', (e, url) => newTab(url, false, ctxTab(e)?.incog))
ipcMain.on('tab:incog', () => newIncognito())
ipcMain.on('tab:close', (e, id) => closeTab(id))
ipcMain.on('tab:activate', (e, id) => activate(id))
const barTab = (e, id) => (e.sender === bar?.webContents || e.sender === vtabs?.webContents) ? tabs.get(id) : null
ipcMain.on('tab:menu', (e, id) => barTab(e, id) && showTabMenu(id))
ipcMain.on('tab:mute', (e, id) => barTab(e, id) && toggleMute(id))
ipcMain.on('tab:pin', (e, id) => barTab(e, id) && togglePin(id))
ipcMain.on('tab:group', (e, id, group) => barTab(e, id) && groupTab(id, group))
ipcMain.on('tab:group-collapse', (event, groupId) => {
  const fromToolbar = event.sender === bar?.webContents || event.sender === vtabs?.webContents
  if (!fromToolbar || !groupId) return
  groups[groupId] = { ...groups[groupId], collapsed: !groups[groupId]?.collapsed }
  sendTabs()
  persistSession()
})

ipcMain.on('https:allow', (event, targetUrl) => {
  if (!qatPage(event) || !/^http:\/\//i.test(String(targetUrl || ''))) return
  const host = prefs.hostOf(targetUrl)
  const tab = tabOf(event.sender) || active()
  if (!host || !tab) return
  const allowedHosts = tab.incog ? incogHttpAllow : httpAllow
  allowedHosts.add(host)
  if (live(tab.view)) {
    tab.view.webContents.loadURL(targetUrl).catch(() => {})
  }
})
ipcMain.on('tab:duplicate', (e, id) => barTab(e, id) && duplicateTab(id))
ipcMain.on('tab:reopen', e => e.sender === bar?.webContents && reopenClosedTab())
ipcMain.on('tab:close-right', (e, id) => { if (barTab(e, id)) closeTabs(closeRight([...tabs.keys()], id)) })
ipcMain.on('tab:close-others', (e, id) => { if (barTab(e, id)) closeTabs(closeOthers([...tabs.keys()], id), id) })
ipcMain.on('tab:copy', (e, id, field) => { const t = barTab(e, id); if (t) clipboard.writeText(field === 'title' ? t.title : t.url) })
ipcMain.on('tab:move-window', (e, id) => barTab(e, id) && moveToNewWindow(id))
ipcMain.handle('tab:preview', async (e, id) => {
  const t = barTab(e, id), wc = t?.view?.webContents
  if (!wc || wc.isDestroyed()) return null
  const cached = previews.get(id)
  if (cached && Date.now() - cached.at < 2000) return cached.data
  try {
    const image = await wc.capturePage()
    const data = image.resize({ width: 320, quality: 'good' }).toDataURL()
    previews.set(id, { at: Date.now(), data })
    return data
  } catch { return null }
})
ipcMain.on('nav:go', (e, text) => {
  const t = active(); if (!live(t?.view)) return
  let url = toUrl(text)
  const cfg = allConf()
  const routedWs = !t.incog ? prefs.workspaceFor(cfg, url) : ''
  if (routedWs && routedWs !== (t.workspaceId || 'default')) {
    activeWorkspace = routedWs
    newTab(url, false, false, { workspaceId: routedWs })
    return
  }
  if (!t.incog && cfg.httpsOnly === false && cfg.forceHttps !== false) url = forceHttps(url, site.knownHosts())
  t.typed = true; t.url = url; t.view.webContents.loadURL(url).catch(() => {})
})
ipcMain.on('bar:height', (e, h) => { if (!win || win.isDestroyed() || !Number.isFinite(Number(h))) return; barH = Math.max(STRIP, Math.min(Number(h), win.getContentBounds().height)); layout() })
ipcMain.on('shield:toggle', () => { const t = active(); if (!t || t.incog || !t.view || t.view.webContents.isDestroyed()) return; block.toggle(t.url); block.reset(t.view.webContents.id); t.view.webContents.reload(); sendTabs() })
ipcMain.handle('shield:info', e => {
  const t = active()
  if (e.sender !== bar?.webContents || !t) return null
  return { deep: block.deep(), scam, enabled: block.enabled(t.url), blocked: t.view ? block.count(t.view.webContents.id) : 0 }
})
ipcMain.handle('block:list', e => { const t = active(); return e.sender === bar?.webContents && t?.view ? block.list(t.view.webContents.id) : [] })
ipcMain.handle('block:set-bar', async (e, value) => { if (e.sender !== bar?.webContents) return false; const result = await block.setDeep(value); sendTabs(); return result })
ipcMain.handle('scam:set-bar', (e, value) => { if (e.sender !== bar?.webContents) return false; scam = !!value; conf('scamCheck', scam); sendTabs(); return scam })
ipcMain.handle('reader:toggle', e => e.sender === bar?.webContents ? toggleReader() : { reader: false })
ipcMain.on('page:print', e => e.sender === bar?.webContents && printPage())
ipcMain.on('page:save', e => e.sender === bar?.webContents && savePage())
ipcMain.on('page:source', e => e.sender === bar?.webContents && viewSource())
ipcMain.on('find:start', (e, text) => { const wc = active()?.view?.webContents; if (e.sender !== bar?.webContents || !wc || wc.isDestroyed()) return; text ? wc.findInPage(String(text), { forward: true, findNext: false }) : wc.stopFindInPage('clearSelection') })
ipcMain.on('find:next', (e, text, forward) => { const wc = active()?.view?.webContents; if (e.sender === bar?.webContents && wc && !wc.isDestroyed() && text) wc.findInPage(String(text), { forward: forward !== false, findNext: true }) })
ipcMain.on('find:stop', e => { const wc = active()?.view?.webContents; if (e.sender === bar?.webContents && wc && !wc.isDestroyed()) wc.stopFindInPage('clearSelection') })
const qatPage = e => !!e.senderFrame?.url.startsWith('qat://')
ipcMain.handle('block:get', e => qatPage(e) ? block.deep() : undefined)
ipcMain.handle('block:set', (e, v) => qatPage(e) ? block.setDeep(v) : undefined)
ipcMain.handle('omni:match', (e, q) => {
  if (/^\s*tab:/i.test(q)) return { inline: '', items: matchTabs([...tabs.values()], q) }
  const incog = !!ctxTab(e)?.incog
  const m = incog ? { inline: '', items: [] } : hist.match(q)
  const b = bm.match(q).map(x => ({ url: x.url, title: x.title, star: true }))
  const strip = u => u.replace(/^https?:\/\/(www\.)?/, '')
  if (!m.inline) m.inline = b.map(x => strip(x.url)).find(u => u.startsWith(q.trim().toLowerCase())) || ''
  m.items = [...b, ...m.items.filter(i => !b.some(x => x.url === i.url))].slice(0, 6)
  warm(m.inline ? toUrl(m.inline) : m.items[0]?.url || homeUrl(), ctxTab(e)?.incog)
  return m
})
ipcMain.on('star:toggle', star)
const qh = (ch, f) => ipcMain.handle(ch, (e, ...a) => qatPage(e) ? f(...a) : undefined)
qh('chrome:profiles', () => chrome.profiles())
qh('bm:list', () => bm.all())
qh('hist:list', () => hist.list())
qh('hist:remove', u => hist.remove(u))
qh('hist:clear', () => hist.clear())
qh('hist:prune', days => hist.prune(days))
qh('hist:export', async () => {
  const picked = await dialog.showSaveDialog(win, { title: 'Export history', defaultPath: 'qat-history.json', filters: [{ name: 'JSON', extensions: ['json'] }] })
  if (picked.canceled || !picked.filePath) return { canceled: true }
  const items = hist.list()
  fs.writeFileSync(picked.filePath, JSON.stringify(items, null, 2))
  return { path: picked.filePath, count: items.length }
})
qh('bm:export-html', async () => {
  const picked = await dialog.showSaveDialog(win, { title: 'Export bookmarks', defaultPath: 'qat-bookmarks.html', filters: [{ name: 'Netscape bookmarks', extensions: ['html'] }] })
  if (picked.canceled || !picked.filePath) return { canceled: true }
  const items = bm.all()
  fs.writeFileSync(picked.filePath, bookmarkIO.toNetscape(items))
  return { path: picked.filePath, count: items.filter(b => b.url !== '__FOLDER__').length }
})
qh('bm:import-html', async () => {
  const picked = await dialog.showOpenDialog(win, { title: 'Import bookmarks', properties: ['openFile'], filters: [{ name: 'Netscape bookmarks', extensions: ['html', 'htm'] }] })
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true }
  const items = bookmarkIO.fromNetscape(fs.readFileSync(picked.filePaths[0], 'utf8'))
  const count = bm.add(items); sendTabs(); sendBm()
  return { count, found: items.length }
})
qh('settings:get', () => ({ ...allConf(), sync: syncStatus() }))
qh('settings:set', values => {
  const s = allConf(), prevVt = !!s.verticalTabs
  for (const key of settingKeys) if (Object.hasOwn(values || {}, key)) s[key] = values[key]
  writeConf(s)
  if (Object.hasOwn(values || {}, 'scamCheck')) scam = s.scamCheck !== false
  if (Object.hasOwn(values || {}, 'glassIntensity')) sendGlass()
  if (!!s.verticalTabs !== prevVt) syncVtabs(!!s.verticalTabs)
  else { sendBm(); sendTabs() }
  return { ...s, sync: syncStatus() }
})
qh('sync:status', syncStatus)
qh('sync:token', token => {
  token = String(token || '')
  if (!token) { fs.rmSync(tokenFile(), { force: true }); return syncStatus() }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure token storage is unavailable on this system')
  put(tokenFile(), JSON.stringify({ token: safeStorage.encryptString(token).toString('base64') }))
  return syncStatus()
})
qh('sync:upload', async () => {
  const result = await syncClient().upload({ bookmarks: bm.all(), settings: allConf() })
  return { ...result, ...syncStatus() }
})
qh('sync:download', async () => {
  const data = await syncClient().download()
  bm.replace(data.bookmarks)
  const s = allConf()
  for (const key of settingKeys) if (Object.hasOwn(data.settings, key)) s[key] = data.settings[key]
  writeConf(s)
  scam = s.scamCheck !== false
  if (Object.hasOwn(data.settings, 'deepScan') && !!data.settings.deepScan !== block.deep()) await block.setDeep(data.settings.deepScan)
  sendTabs(); sendBm()
  return { count: data.bookmarks.length, downloadedAt: data.downloadedAt, ...syncStatus() }
})
qh('site:history', () => site.verdicts())
qh('source:get', id => { const source = sources.get(String(id)); sources.delete(String(id)); return source || null })
qh('tasks:list', () => app.getAppMetrics().map(m => ({ pid: m.pid, type: m.type, memory: Math.round((m.memory?.privateBytes || 0) / 1024), cpu: m.cpu?.percentCPUUsage || 0, tabs: [...tabs.values()].filter(t => { try { return t.view?.webContents.getOSProcessId() === m.pid } catch { return false } }).map(t => ({ id: t.id, title: t.title, url: t.url })) })))
const bh = (ch, f) => ipcMain.handle(ch, (e, ...a) => (qatPage(e) || e.sender === bar?.webContents || e.sender === vtabs?.webContents) ? f(...a) : undefined)
bh('bm:remove', (u, f) => { bm.remove(u, f); sendTabs(); sendBm() })
qh('bm:import', d => { const n = bm.add(chrome.bookmarks(d)); sendTabs(); sendBm(); return n })
bh('bm:create-folder', (name) => { const n = bm.createFolder(name); sendTabs(); sendBm(); return n })
bh('bm:move', (url, folder) => { bm.move(url, folder); sendTabs(); sendBm() })
bh('bm:reorder', (url, before, folder) => { bm.reorder(url, before, folder); sendBm() })
qh('bm:remove-folder', name => { bm.removeFolder(name); sendTabs(); sendBm() })
bh('bm:state', () => { const t = active(); return t ? { url: t.url, title: t.title, icon: t.favicon, starred: bm.has(t.url), folder: bm.all().find(b => b.url === t.url)?.folder || '', folders: bm.folders() } : null })
bh('bm:save', ({ url, title, icon, folder } = {}) => { bm.save(url, title, icon, folder); sendTabs(); sendBm() })
bh('bm:reorder-folder', (name, beforeUrl, beforeFolder) => { bm.reorderFolder(name, beforeUrl, beforeFolder); sendTabs(); sendBm() })
ipcMain.on('bm:ctx', (e, o = {}) => {
  if (e.sender !== bar?.webContents) return
  const tpl = o.url
    ? [{ label: 'Open in new tab', click: () => newTab(o.url, false, active()?.incog ?? isIncogWin) }, { label: 'Remove bookmark', click: () => { bm.remove(o.url, o.folder); sendTabs(); sendBm() } }]
    : o.folder ? [{ label: 'Delete folder', click: () => { bm.removeFolder(o.folder); sendTabs(); sendBm() } }] : []
  if (tpl.length) Menu.buildFromTemplate(tpl).popup({ window: win })
})
qh('scam:get', () => scam)
qh('scam:set', v => { scam = !!v; conf('scamCheck', scam); return scam })
ipcMain.handle('site:info', async e => { const t = active(), cfg = allConf(); return e.sender === bar?.webContents && t?.view && !t.view.webContents.isDestroyed() ? { ...await site.info(t.view.webContents, t.url, t.certErr), scam, ai: ready(), incog: !!t.incog, javascript: prefs.javascriptFor(cfg, t.url), cookiePolicy: prefs.cookiePolicyFor(cfg, t.url), userAgent: prefs.userAgentFor(cfg, t.url), darkMode: prefs.darkModeFor(cfg, t.url), reader: !!t.reader, zoom: prefs.zoomFor(cfg, t.url), permissions: permissions.forHost(t.url) } : null })
ipcMain.handle('site:set-ua', async (event, userAgent) => {
  const tab = active()
  if (event.sender !== bar?.webContents || !tab || tab.incog) return ''
  setSiteValue('siteUserAgent', tab.url, String(userAgent || ''), '')
  await applySiteSettings(tab)
  if (live(tab.view)) {
    tab.view.webContents.reload()
  }
  return prefs.userAgentFor(allConf(), tab.url)
})

ipcMain.handle('site:set-dark', async (event, mode) => {
  const tab = active()
  if (event.sender !== bar?.webContents || !tab || tab.incog) return 'auto'
  const normalizedMode = mode === 'on' || mode === 'off' ? mode : 'auto'
  setSiteValue('siteDarkMode', tab.url, normalizedMode, 'auto')
  await applySiteSettings(tab)
  return prefs.darkModeFor(allConf(), tab.url)
})
ipcMain.handle('site:set-js', async (e, enabled) => {
  const t = active()
  if (e.sender !== bar?.webContents || !t || t.incog) return false
  setSiteValue('siteJavaScript', t.url, !!enabled, true)
  await applyJavaScript(t)
  if (live(t.view)) t.view.webContents.reload()
  return !!enabled
})
ipcMain.handle('site:set-cookie-policy', (e, blockThirdParty) => {
  const t = active()
  if (e.sender !== bar?.webContents || !t || t.incog) return false
  setSiteValue('cookiePolicies', t.url, { blockThirdParty: !!blockThirdParty }, { blockThirdParty: false })
  return prefs.cookiePolicyFor(allConf(), t.url)
})
ipcMain.on('site:view', (e, host) => e.sender === bar?.webContents && !active()?.incog && site.view(host))
ipcMain.handle('site:del-cookies', async (e, host) => { const t = active(); if (e.sender !== bar?.webContents || !t || t.incog || !t.view || t.view.webContents.isDestroyed()) return { error: 'no tab' }; return { removed: await site.deleteCookies(t.view.webContents.session, host) } })
ipcMain.on('site:rescan', e => { const wc = active()?.view?.webContents; if (e.sender !== bar?.webContents || !wc || wc.isDestroyed() || active().incog) return; site.forget(wc.getURL()); scam && ready() && site.scan(wc, wc.getURL(), ask, sendTabs) })
qh('ext:list', () => ext.list())
const then = f => async (...a) => { const r = await f(...a); sendExts(); return r }
qh('ext:toggle', then(id => ext.toggle(id)))
qh('ext:remove', then(id => ext.remove(id)))
qh('ext:import', then(d => ext.import(chrome.extensions(d))))
qh('ext:load', then(async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Pick an unpacked extension folder' }); return r.canceled ? null : ext.add(r.filePaths[0]) }))
ipcMain.handle('ext:toggle-bar', async (e, id) => { if (e.sender !== bar?.webContents) return false; await ext.toggle(id); sendExts(); return true })
ipcMain.on('ext:options-bar', (e, url) => { if (e.sender === bar?.webContents && /^chrome-extension:\/\//.test(url || '') && !active()?.incog) newTab(url) })
const fromBar = f => (e, ...a) => e.sender === bar.webContents && f(...a)
let shutAt = 0, shutId // clicking the icon of an open popup blurs it shut first, that click shouldn't reopen it
ipcMain.on('ext:popup', fromBar((id, r) => { const t = active(); if (t?.incog) return; return (id !== shutId || Date.now() - shutAt > 300) && crx.api.browserAction.activateClick({ extensionId: id, tabId: t?.view?.webContents.id ?? -1, anchorRect: r }) }))
ipcMain.on('ext:pin', fromBar(id => { ext.pin(id); sendExts() }))
ipcMain.on('bar:strip', fromBar(h => { STRIP = h; layout(); heat(500) }))
qh('ext:open', u => /^chrome-extension:\/\//.test(u) && newTab(u))
qh('app:reset', async () => {
  const s = session.defaultSession, ud = app.getPath('userData')
  for (const x of s.extensions.getAllExtensions()) s.extensions.removeExtension(x.id)
  await s.clearStorageData()
  await s.clearCache()
  try { await incogSession().clearStorageData(); await incogSession().clearCache() } catch {} // in-memory, but clear anyway so nothing survives a reset
  for (const f of ['settings.json', 'allow.json', 'history.json', 'bookmarks.json', 'extensions.json', 'adblock.bin', 'adblock-deep.bin', 'adblock-deep2.bin', 'safety.json', 'extensions']) fs.rmSync(path.join(ud, f), { recursive: true, force: true })
  app.relaunch()
  app.exit(0)
})
const updErr = () => ({ error: 'Auto-update is unavailable in this build' })
ipcMain.handle('updater:check', async () => { if (!autoUpdater) return updErr(); try { const r = await autoUpdater.checkForUpdates(); return { available: !!r?.isUpdateAvailable, downloaded: updateReady } } catch (e) { console.error('[updater] Check failed:', e); return { error: e.message } } })
ipcMain.handle('updater:download', async () => { if (!autoUpdater) return updErr(); if (updateReady) return { success: true }; try { await autoUpdater.downloadUpdate(); return { success: true } } catch (e) { console.error('[updater] Download failed:', e); return { error: e.message } } })
ipcMain.handle('updater:install', () => autoUpdater ? autoUpdater.quitAndInstall() : undefined)
ipcMain.handle('omni:search', (e, q) => fetch('https://suggestqueries.google.com/complete/search?client=chrome&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(1500) }).then(r => r.json()).then(j => j[1].slice(0, 5)).catch(() => []))
ipcMain.on('nav:back', () => { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.navigationHistory.goBack() })
ipcMain.on('nav:forward', () => { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.navigationHistory.goForward() })
ipcMain.on('nav:reload', () => { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.isLoading() ? wc.stop() : wc.reload() })
ipcMain.on('side:toggle', () => toggleSide())
function toggleSide() {
  sidebarOpen = !sidebarOpen
  if (!side) {
    side = ui()
    side.setBackgroundColor('#00000000')
    keys(side.webContents)
    side.webContents.loadFile(path.join(__dirname, 'ui', 'index.html'))
    side.webContents.once('did-finish-load', () => {
      send('side', sidebarOpen)
      sendTabs()
      sendGlass()
      sideAt = 0
      sideSnap()
      if (sidebarOpen) side.webContents.focus()
    })
    win.contentView.addChildView(side)
  }
  layout()
  send('side', sidebarOpen)
  toBar('side', sidebarOpen)
  sideAt = 0
  sideSnap()
  if (sidebarOpen) side.webContents.focus()
}
ipcMain.on('mem:sleep-all', () => sleepTabs(true))
const syncVtabs = next => {
  if (next && !live(vtabs)) {
    vtabs = ui()
    win.contentView.addChildView(vtabs)
    vtabs.webContents.loadFile(path.join(__dirname, 'ui', 'vtabs.html'))
    keys(vtabs.webContents)
  } else if (!next && live(vtabs)) {
    win.contentView.removeChildView(vtabs)
    vtabs.webContents.close()
    vtabs = null
    vtabsCollapsed = false
  }
  layout(); sendTabs()
}
const toggleVtabs = () => { const next = !conf('verticalTabs'); conf('verticalTabs', next); syncVtabs(next) }
const toggleSplit = () => {
  if (splitId) splitId = null
  else {
    const other = [...tabs.values()].find(t => t.id !== activeId && t.workspaceId === activeWorkspace) || newTab(undefined, true, active()?.incog ?? isIncogWin)
    if (other.sleeping) { other.sleeping = false; attach(other) }
    splitId = other.id
  }
  layout(); sendTabs()
}

ipcMain.on('menu', (e, a) => {
  const inc = active()?.incog ?? isIncogWin
  ;({
    new: () => newTab(undefined, false, inc), home: () => { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.loadURL(homeUrl()).catch(() => {}) }, reopen: reopenClosedTab, incog: () => newIncognito(), settings: () => newTab('qat://settings', false, inc), bookmarks: () => newTab('qat://bookmarks', false, inc), history: () => newTab('qat://history', false, inc), downloads: () => newTab('qat://downloads', false, inc), passwords: () => newTab('qat://passwords', false, inc), clearData: () => newTab('qat://clear-data', false, inc), safety: () => newTab('qat://safety', false, inc), tasks: () => newTab('qat://tasks', false, inc), bmbar: () => { conf('bookmarksBar', conf('bookmarksBar') === false); sendBm() }, extensions: () => newTab('qat://extensions', false, inc), sleep: () => sleepTabs(true), dev: () => { const wc = active()?.view?.webContents; if (wc && !wc.isDestroyed()) wc.toggleDevTools() },
    find: () => toBar('find:open'), reader: toggleReader, print: printPage, save: savePage, source: viewSource, vtabs: toggleVtabs, split: toggleSplit, translate: () => toBar('translate:open'),
    forceDark: () => { conf('forceDarkMode', !conf('forceDarkMode')); for (const t of tabs.values()) applySiteSettings(t); sendTabs() },
    zin: () => zoom(1), zout: () => zoom(-1), zreset: () => zoom(0), full: () => win && !win.isDestroyed() && win.setFullScreen(!win.isFullScreen()),
  })[a]?.()
})

bh('dl:list', () => downloads.list(isIncogWin))
bh('dl:pause', id => downloads.pause(id))
bh('dl:resume', id => downloads.resume(id))
bh('dl:cancel', id => downloads.cancel(id))
bh('dl:open', id => downloads.open(id))
bh('dl:show', id => downloads.show(id))
bh('dl:clear', () => downloads.clear())

bh('pw:list', () => passwords.list())
bh('pw:save', o => passwords.save(o))
bh('pw:remove', id => passwords.remove(id))
bh('pw:generate', len => passwords.generate(len))
bh('pw:export', () => passwords.exportCsv())
bh('pw:clear', () => passwords.clear())
ipcMain.handle('pw:for-origin', e => { const t = tabOf(e.sender); return (!t || t.incog) ? [] : passwords.forOrigin(e.senderFrame?.url || '') })
ipcMain.on('pw:submitted', (e, { origin, username, password }) => {
  const t = tabOf(e.sender)
  if (!t || t.incog || !origin || !password) return
  if (passwords.forOrigin(origin).some(p => p.username === username && p.password === password)) return
  toBar('pw:save-prompt', { origin, username, password })
})

const pendingPerms = new Map()
let permId = 1
const askPerm = (wc, host, perm) => new Promise(resolve => {
  const id = permId++
  pendingPerms.set(id, { host, perm, resolve })
  toBar('perm:ask', { id, host, perm })
})
ipcMain.on('perm:reply', (e, id, allow, remember) => {
  const p = pendingPerms.get(id)
  if (!p) return
  pendingPerms.delete(id)
  if (remember) permissions.set(p.host, p.perm, allow ? 'allow' : 'block')
  p.resolve(!!allow)
})
bh('perm:for-host', u => permissions.forHost(u))
bh('perm:set', (h, p, s) => permissions.set(h, p, s))

bh('page:translate', lang => live(active()?.view) ? translate.translatePage(active().view.webContents, lang, ask, ready) : { error: 'No active tab' })
bh('page:translate-restore', () => live(active()?.view) ? translate.restorePage(active().view.webContents) : false)

bh('data:clear', async ({ sinceMs, history: h, cookies, cache, storage, downloads: dl, passwords: pw, permissions: pm } = {}) => {
  if (h) hist.clear(sinceMs)
  if (dl) downloads.clear()
  if (pw) passwords.clear()
  if (pm) permissions.clear()
  const storages = []
  if (cookies) storages.push('cookies')
  if (storage) storages.push('localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage')
  for (const s of [session.defaultSession, ...wsSessions.values()]) {
    if (cache) await s.clearCache()
    if (storages.length) await s.clearStorageData({ storages })
  }
  return true
})

ipcMain.on('split:toggle', toggleSplit)
ipcMain.on('split:set', (e, id) => {
  const t = id && tabs.get(id)
  if (t?.sleeping) { t.sleeping = false; attach(t) }
  splitId = t ? id : null
  layout(); sendTabs()
})
ipcMain.on('split:ratio', (e, r) => { splitRatio = Math.max(0.2, Math.min(0.8, Number(r) || 0.5)); layout() })
ipcMain.on('vtabs:toggle', toggleVtabs)
ipcMain.on('vtabs:collapse', (e, v) => { vtabsCollapsed = !!v; layout() })
ipcMain.on('ws:switch', (e, id) => {
  activeWorkspace = id || 'default'
  splitId = null
  const first = [...tabs.values()].find(t => t.workspaceId === activeWorkspace)
  if (first) activate(first.id); else newTab(undefined, false, active()?.incog ?? isIncogWin)
})
bh('ws:create', name => {
  const list = conf('workspaces') || [{ id: 'default', name: 'Default' }]
  const ws = { id: 'ws-' + Date.now(), name: String(name || 'Workspace').trim().slice(0, 30) }
  conf('workspaces', [...list, ws]); sendTabs(); return ws
})
bh('ws:delete', id => {
  if (!id || id === 'default') return false
  const list = (conf('workspaces') || [{ id: 'default', name: 'Default' }]).filter(w => w.id !== id)
  conf('workspaces', list)
  for (const t of tabs.values()) if (t.workspaceId === id) t.workspaceId = 'default'
  if (activeWorkspace === id) activeWorkspace = 'default'
  sendTabs(); persistSession(); return true
})
bh('ws:add-rule', (rawHost, workspaceId) => {
  const host = String(rawHost || '')
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .toLowerCase()
    .trim()
  if (!host || !workspaceId) return []

  const rules = (conf('workspaceRules') || []).filter(rule => rule.host !== host)
  rules.push({ host, workspaceId })
  conf('workspaceRules', rules)
  sendTabs()
  return rules
})

bh('ws:del-rule', rawHost => {
  const host = String(rawHost || '').toLowerCase().trim()
  const rules = (conf('workspaceRules') || []).filter(rule => rule.host !== host)
  conf('workspaceRules', rules)
  sendTabs()
  return rules
})
ipcMain.on('tab:workspace', (e, id, wsId) => { const t = tabs.get(id); if (t) { t.workspaceId = wsId || 'default'; sendTabs(); persistSession() } })
ipcMain.on('win:min', () => win && !win.isDestroyed() && win.minimize())
ipcMain.on('win:max', () => win && !win.isDestroyed() && (win.isMaximized() ? win.unmaximize() : win.maximize()))
ipcMain.on('win:close', () => win && !win.isDestroyed() && win.close())
ipcMain.on('ui:ready', () => { sendTabs(); sendBm(); sendExts(); sendGlass() })

const quickTabs = s => {
  const own = () => qTab(s)
  return own() && {
    wc: () => own()?.view?.webContents,
    list: () => [...tabs.values()].map(t => ({ title: t.title, url: t.url, active: t === own() })),
    open: u => { u = toUrl(u); if (!isWebUrl(u)) throw new Error('Only web pages can be opened'); const o = own(); moveQuick(o, newTab(u, o !== active(), o?.incog)) },
    switchTo: i => { const t = [...tabs.values()][i]; if (!t) throw new Error('No tab ' + i); moveQuick(own(), t) },
    close: i => { const t = [...tabs.values()][i]; if (!t) throw new Error('No tab ' + i); closeTab(t.id) },
  }
}
const ai = require('./ai').setup(ipcMain, () => [side?.webContents, ...[...tabs.values()].flatMap(t => [t.q?.view?.webContents, t.url.startsWith('qat://') ? t.view?.webContents : null])], {
  bind: quickTabs,
  wc: () => active()?.view?.webContents,
  list: () => [...tabs.values()].map(t => ({ title: t.title, url: t.url, active: t.id === activeId })),
  open: u => { u = toUrl(u); if (!isWebUrl(u)) throw new Error('Only web pages can be opened'); newTab(u, false, active()?.incog) },
  switchTo: i => { const t = [...tabs.values()][i]; if (!t) throw new Error('No tab ' + i); activate(t.id) },
  close: i => { const t = [...tabs.values()][i]; if (!t) throw new Error('No tab ' + i); closeTab(t.id) },
})

function qatFile(req) {
  let u, p
  try { u = new URL(req.url); p = decodeURIComponent(u.pathname) } catch { return null }
  const ui = path.join(__dirname, 'ui'), pages = path.join(__dirname, 'pages')
  const shared = p.startsWith('/shared/'), base = shared ? ui : pages
  const f = path.resolve(base, shared ? p.slice(8) : u.hostname + (p === '/' ? '/index.html' : p))
  return f.startsWith(base + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null
}

app.whenReady().then(async () => {
  if (!solo) return
  if (process.platform === 'win32') try { app.setUserTasks([{ program: process.execPath, arguments: INCOG_ARG, iconPath: process.execPath, iconIndex: 0, title: 'New Incognito window', description: 'Open Qat in incognito mode (Ctrl+Shift+N)' }]) } catch (e) { console.warn('jump list: ' + e.message) }
  app.on('second-instance', (e, argv) => {
    const incog = !!argv?.includes(INCOG_ARG)
    if (!win || win.isDestroyed()) { wantIncog ||= incog; return }
    if (win.isMinimized()) win.restore()
    win.focus()
    if (incog) newIncognito()
  })
  installCookiePolicy(session.defaultSession, (d, headers) => /^https:\/\/accounts\.(google|youtube)\.com\//.test(d.url) ? { ...headers, 'User-Agent': NATIVE } : headers) // keep Google sign-in's UA override in the same webRequest listener as cookie policy
  installCookiePolicy(incogSession())
  const sendDl = () => {
    const list = downloads.list(isIncogWin)
    toBar('downloads:list', list)
    for (const t of tabs.values()) if (live(t.view) && t.url.startsWith('qat://downloads')) t.view.webContents.send('downloads:list', list)
  }
  downloads.attach(session.defaultSession, false, sendDl)
  downloads.attach(incogSession(), true, sendDl)
  permissions.attach(session.defaultSession, askPerm)
  permissions.attach(incogSession(), (wc, host, perm) => askPerm(wc, host, perm))
  protocol.handle('qat', req => { const f = qatFile(req); return f ? net.fetch(pathToFileURL(f).toString()) : new Response('Not found', { status: 404 }) })
  crx = new ElectronChromeExtensions({
    createTab: d => { newTab(d.url, false, isIncogWin); return [active().view.webContents, win] },
    selectTab: wc => { const t = tabOf(wc); t && !quiet && activate(t.id) },
    removeTab: wc => { const t = tabOf(wc); t && closeTab(t.id) },
    createWindow: d => { newTab([d.url].flat()[0], false, isIncogWin); return win },
  })
  crx.on('browser-action-popup-created', p => p.browserWindow.once('closed', () => { shutAt = Date.now(); shutId = p.extensionId }))
  createWindow()
  block.start(() => countTimer ||= setTimeout(() => { countTimer = null; sendTabs() }, 400), cookieFilter)
  if (autoUpdater) { autoUpdater.checkForUpdatesAndNotify().catch(e => console.error('[updater] Check failed:', e)); timers.push(setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 4 * 3600 * 1000)) }
})
app.on('before-quit', () => {
  if (persistTimer && sessionStore) { clearTimeout(persistTimer); persistTimer = null; persistSession(true) }
  timers.forEach(clearInterval); clearTimeout(countTimer); clearTimeout(snapT); snapT = 0
  purgeTimers.forEach(clearTimeout); purgeTimers.clear(); warmed.clear()
  ai.stop(true); site.flush(); web.flush()
  for (const tab of tabs.values()) if (tab.q?.free) clearTimeout(tab.q.free)
})
app.on('will-quit', hist.flush)
