const {
  app,
  components,
  BaseWindow,
  WebContentsView,
  ipcMain,
  protocol,
  net,
  dialog,
  session,
  Menu,
  clipboard,
  safeStorage,
  webContents,
} = require('electron')
const { ElectronChromeExtensions } = require('electron-chrome-extensions')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')
const { spawn } = require('child_process')
const put = require('./put')
const block = require('./block')
const site = require('./site')
const aiModule = require('./ai')
const { ask, ready } = aiModule
const hist = require('./history')
const bm = require('./bookmarks')
const ext = require('./extensions')
const chrome = require('./chrome')
const web = require('./web')
const downloads = require('./downloads')
const passwords = require('./passwords')
const permissions = require('./permissions')
const privacy = require('./privacy')
const translate = require('./translate')
const { toUrl, forceHttps, upgradeHttpsOnly } = require('./navigation')
const prefs = require('./browser-settings')
const { createPageActions } = require('./page-actions')
const {
  tabSnapshot,
  sessionData,
  ClosedTabs,
  closeRight,
  closeOthers,
  orderPinned,
  matchTabs,
  memoryByProcess,
} = require('./tab-state')
const SessionStore = require('./session-store')
const bookmarkIO = require('./bookmark-io')
const { GistSync } = require('./gist')
const { thirdParty, filterCookieHeaders, filterSetCookie } = require('./cookie-policy')

const INCOG = 'qat-incognito' // no "persist:" prefix, so the whole session lives in memory and dies with the app
const INCOG_ARG = '--incognito'
const SIDEBAR_WIDTH = 376
const DEFAULT_STRIP_HEIGHT = 88
const WARM_TTL_MS = 10000
const MAX_WARMED_ORIGINS = 300
const FRAME_INTERVAL_MS = 33
const SIDE_SNAP_INTERVAL_MS = 700
const SIDE_SNAP_THUMB_WIDTH = 40
const QUICK_FREE_DELAY_MS = 5 * 60000
const QUICK_MAX_HEIGHT_RATIO = 0.6
const QUICK_SNAP_DIVISOR = 3
const VTABS_EXPANDED_WIDTH = 220
const VTABS_COLLAPSED_WIDTH = 52
const MIN_CONTENT_WIDTH = 200
const PURGE_DELAY_MS = 30000
const SESSION_DEBOUNCE_MS = 500
const METER_INTERVAL_MS = 5000
const SLEEP_INTERVAL_MS = 30000
const PREVIEW_TTL_MS = 2000
const PREVIEW_WIDTH = 320
const MAX_OMNI_ITEMS = 6
const MAX_SEARCH_SUGGESTIONS = 5
const SEARCH_TIMEOUT_MS = 1500
const EXT_POPUP_DEBOUNCE_MS = 300
const BLOCK_COUNT_DEBOUNCE_MS = 400
const UPDATER_POLL_MS = 4 * 3600 * 1000
const SPLIT_MIN_RATIO = 0.2
const SPLIT_MAX_RATIO = 0.8
const DEFAULT_SPLIT_RATIO = 0.5
const MAX_WORKSPACE_NAME_LEN = 30
const SCAN_INITIAL_DELAY_MS = 600
const SCAN_SPA_DELAY_MS = 1500
const MENU_SEARCH_PREVIEW_LEN = 30
const DETACHED_WINDOW_OFFSET = 32
const DEFAULT_WIN_WIDTH = 1280
const DEFAULT_WIN_HEIGHT = 820
const MIN_WIN_WIDTH = 720
const MIN_WIN_HEIGHT = 480
const KB_BYTES = 1024
const HEAT_MOVE_MS = 100
const HEAT_INPUT_MS = 700
const HEAT_NAV_MS = 1500
const HEAT_ACTIVATE_MS = 1000
const HEAT_STRIP_MS = 500
const ZOOM_STEP_TOLERANCE = 0.001
const WINDOW_ICON = path.join(__dirname, 'ui', process.platform === 'win32' ? 'icon.ico' : 'icon.png')
const DEFAULT_WORKSPACES = [{ id: 'default', name: 'Default' }]
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]

const live = view => Boolean(view && !view.webContents.isDestroyed())
const liveWc = wc => Boolean(wc && !wc.isDestroyed())
const isLiveWin = () => Boolean(win && !win.isDestroyed())
const toBar = (ch, ...args) => live(bar) && bar.webContents.send(ch, ...args)
const send = (ch, ...args) => live(side) && side.webContents.send(ch, ...args)

protocol.registerSchemesAsPrivileged([
  { scheme: 'qat', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

let autoUpdater = null
let updateReady = false // optional: missing module must not block boot
try {
  const log = require('electron-log')
  log.transports.file.level = 'info'
  autoUpdater = require('electron-updater').autoUpdater
  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
} catch (err) {
  console.error('[updater] unavailable: ' + err.message)
}

if (autoUpdater) {
  autoUpdater.on('checking-for-update', () => console.log('[updater] Checking for update...'))
  autoUpdater.on('update-available', info => {
    updateReady = false
    console.log('[updater] Update available:', info.version)
    toBar('updater:available', {
      version: info.version,
      releaseNotes: info.releaseNotes,
      releaseDate: info.releaseDate,
    })
  })
  autoUpdater.on('update-not-available', info => console.log('[updater] Up to date:', info.version))
  autoUpdater.on('error', err => console.error('[updater] Error:', err))
  autoUpdater.on('download-progress', progress => {
    toBar('updater:progress', {
      percent: progress.percent,
      transferred: progress.transferred,
      total: progress.total,
    })
  })
  autoUpdater.on('update-downloaded', info => {
    updateReady = true
    console.log('[updater] Update downloaded:', info.version)
    toBar('updater:downloaded', { version: info.version, releaseNotes: info.releaseNotes })
  })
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
process.on('warning', w => {
  if (/Failed to load URL/.test(w.message) || w.name === 'ExtensionLoadWarning') return
  console.warn(w.name + ': ' + w.message)
})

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
    toBar('downloads:list', downloads.list(isIncogWin))
  })
  permissions.attach(workspaceSession, askPerm)
  wsSessions.set(workspaceId, workspaceSession)
  return workspaceSession
}

function partitionFor(workspaceId, incog) {
  if (incog) return INCOG
  if (workspaceId !== 'default') {
    wsSession(workspaceId)
    return 'persist:qat-ws-' + workspaceId
  }
  return undefined
}

const isIncogWin = process.argv.includes(INCOG_ARG)
let wantIncog = isIncogWin
const solo = wantIncog ? true : app.requestSingleInstanceLock() // hand second launch args to existing window instead of rival copy
if (!solo) app.quit()

const tabs = new Map()
const closedTabs = new ClosedTabs()
const detachedWindows = new Set()
const sources = new Map()
const previews = new Map()
let sessionStore
let processMemory = new Map()
let persistTimer = null
let sourceId = 1
let stripHeight = DEFAULT_STRIP_HEIGHT
let crx
let timers = []
let countTimer = null
const purgeTimers = new Set()
let win = null
let bar = null
let side = null
let vtabs = null
let vtabsCollapsed = false
let quickBusy = false
let quiet = false
let barH = DEFAULT_STRIP_HEIGHT
let activeId = null
let splitId = null
let splitRatio = DEFAULT_SPLIT_RATIO
let activeWorkspace = 'default'
let nextId = 1
let sidebarOpen = false
let pw = 0
let hot = 0
let busy = false

function ui() {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })
  view.webContents.on('will-navigate', e => e.preventDefault())
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return view
}

function keys(wc) {
  wc.on('before-input-event', (e, input) => {
    if (shortcut(input)) e.preventDefault()
  })
}

const active = () => tabs.get(activeId)
const activeWc = () => {
  const wc = active()?.view?.webContents
  return liveWc(wc) ? wc : null
}
const tabOf = wc => [...tabs.values()].find(t => t.view?.webContents === wc)
const ctxTab = e => {
  const wc = e.sender
  return tabOf(wc)
    || [...tabs.values()].find(t => t.q?.view?.webContents === wc)
    || (wc === bar?.webContents || wc === side?.webContents || wc === vtabs?.webContents ? active() : null)
}

function sendTabs() {
  if (!isLiveWin()) return
  const workspaces = conf('workspaces') || DEFAULT_WORKSPACES
  const workspaceRules = conf('workspaceRules') || []
  const payload = {
    activeId,
    splitId,
    splitRatio,
    verticalTabs: !!conf('verticalTabs'),
    workspaces,
    activeWorkspace,
    workspaceRules,
    groups,
    tabs: [...tabs.values()].map(t => {
      const wc = t.view?.webContents
      const wcAlive = liveWc(wc)
      let pid = 0
      try {
        pid = wcAlive ? wc.getOSProcessId() : 0
      } catch {
        // WebContents may be tearing down while enumerating tabs
      }
      return {
        id: t.id,
        title: t.title,
        ai: !!t.q?.run,
        url: t.url,
        favicon: t.favicon,
        loading: t.loading,
        canGoBack: t.canGoBack,
        canGoForward: t.canGoForward,
        sleeping: t.sleeping,
        incog: !!t.incog,
        pinned: !!t.pinned,
        muted: !!t.muted,
        audible: Boolean(wcAlive && wc.isCurrentlyAudible()),
        groupId: t.groupId || '',
        workspaceId: t.workspaceId || 'default',
        reader: !!t.reader,
        memory: processMemory.get(pid) || 0,
        sec: site.sec(t.url, t.certErr),
        risk: scam && !t.incog ? site.risk(t.url) : null,
        starred: !t.incog && bm.has(t.url),
        blocked: wcAlive ? block.count(wc.id) : 0,
        shield: !t.incog && block.enabled(t.url),
        zoom: wcAlive ? Math.round(wc.getZoomFactor() * 100) : 100,
      }
    }),
  }
  send('ai:tab', {
    title: active()?.title,
    url: active()?.url,
    favicon: active()?.favicon,
    incog: !!active()?.incog,
  })
  toBar('tabs', payload)
  if (live(vtabs)) vtabs.webContents.send('tabs', payload)
}

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
function allConf() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[settings] read failed: ' + err.message)
    return {}
  }
}
const writeConf = cfg => put(settingsFile(), JSON.stringify(cfg, null, 2))
function conf(k, v) {
  const cfg = allConf()
  if (v === undefined) return cfg[k]
  cfg[k] = v
  writeConf(cfg)
}
const homeUrl = () => prefs.homePage(allConf())
const newTabUrl = () => prefs.newTabTarget(allConf())

function persistSession(now = false) {
  if (isIncogWin) return
  clearTimeout(persistTimer)
  const save = () => sessionStore.save(sessionData(tabs.values(), activeId, groups))
  if (now) save()
  else persistTimer = setTimeout(save, SESSION_DEBOUNCE_MS)
}

function reorderTabs() {
  const ordered = orderPinned([...tabs.values()])
  tabs.clear()
  for (const t of ordered) tabs.set(t.id, t)
}

function setSiteValue(key, url, value, defaultValue) {
  const host = prefs.hostOf(url)
  if (!host) return
  const cfg = allConf()
  cfg[key] ||= {}
  if (JSON.stringify(value) === JSON.stringify(defaultValue)) delete cfg[key][host]
  else cfg[key][host] = value
  writeConf(cfg)
}

const isWebUrl = u => /^(https?|qat|chrome-extension):/i.test(u)
let boot = Promise.resolve()
const warmed = new Map()
let scam = conf('scamCheck') !== false

// incognito preconnects on its own session to avoid leaking hostnames to persistent pool
function warm(url, incog) {
  let origin
  try {
    origin = new URL(url).origin
  } catch {
    return
  }
  if (!/^https?:/.test(origin)) return
  const cacheKey = (incog ? 'i:' : '') + origin
  if (Date.now() - (warmed.get(cacheKey) || 0) < WARM_TTL_MS) return
  if (warmed.size > MAX_WARMED_ORIGINS) warmed.clear()
  warmed.set(cacheKey, Date.now())
  ;(incog ? incogSession() : session.defaultSession).preconnect({ url: origin, numSockets: 1 })
}

function sendBm() {
  const items = []
  const folders = new Map()
  const other = []
  const toEntry = ({ url, title, icon, folder }) => ({ url, title, icon, folder: folder || '' })
  for (const b of bm.all()) {
    if (b.folder?.startsWith('Bookmarks bar/')) {
      const name = b.folder.slice('Bookmarks bar/'.length).split('/')[0]
      if (!folders.has(name)) {
        const entry = { name, folder: 'Bookmarks bar/' + name, items: [] }
        folders.set(name, entry)
        items.push(entry)
      }
      if (!bm.isFolder(b)) folders.get(name).items.push(toEntry(b))
    } else if (!bm.isFolder(b)) {
      if (!b.folder || b.folder === 'Bookmarks bar') items.push(toEntry(b))
      else other.push(toEntry(b))
    }
  }
  toBar('bookmarks', {
    show: conf('bookmarksBar') !== false && (items.length > 0 || other.length > 0),
    items,
    other,
  })
}

const sendExts = () => {
  const list = ext.list().map(({ id, name, icon, pin, on, popup, options }) => ({
    id,
    name,
    icon,
    pin,
    on,
    popup: !!(popup || options),
    options,
  }))
  toBar('exts', list)
}

function shortcut(input) {
  if (input.type !== 'keyDown') return false
  const c = input.control || input.meta
  const k = input.key.toLowerCase()
  const incog = active()?.incog ?? isIncogWin
  const wc = activeWc()

  if (c && !input.shift && !input.alt && k === ' ') {
    if (active()?.q?.open && live(active().q.view)) {
      active().q.view.webContents.send('quick:shut') // closing goes through the page so it can fade out
    } else {
      toggleQuick(true)
    }
  } else if (c && input.shift && !input.alt && k === 't') reopenClosedTab()
  else if (c && !input.shift && !input.alt && k === 't') newTab(undefined, false, active()?.incog)
  else if (c && input.shift && !input.alt && k === 'n') newIncognito()
  else if ((c && k === 'w') || (c && k === 'f4')) closeTab(activeId)
  else if ((c && k === 'l') || (input.alt && k === 'd')) focusOmnibox()
  else if (c && k === 'k') toBar('palette:open')
  else if (c && k === 'd') star()
  else if (c && input.shift && k === 'o') newTab('qat://bookmarks', false, incog)
  else if (c && !input.shift && !input.alt && k === 'h') newTab('qat://history', false, incog)
  else if (c && !input.shift && k === 'j') newTab('qat://downloads', false, incog)
  else if (c && input.shift && k === 'delete') newTab('qat://clear-data', false, incog)
  else if (c && input.shift && k === 'b') {
    conf('bookmarksBar', conf('bookmarksBar') === false)
    sendBm()
  } else if ((c && k === 'r') || k === 'f5') {
    if (wc) input.shift ? wc.reloadIgnoringCache() : wc.reload()
  } else if (c && k === 'tab') cycle(input.shift ? -1 : 1)
  else if (c && /^[1-9]$/.test(k)) {
    const ids = [...tabs.keys()]
    const idx = k === '9' ? ids.length - 1 : Number(k) - 1
    if (ids[idx]) activate(ids[idx])
  } else if (input.alt && k === 'arrowleft') {
    if (wc) wc.navigationHistory.goBack()
  } else if (input.alt && k === 'arrowright') {
    if (wc) wc.navigationHistory.goForward()
  } else if (input.alt && k === 'home') {
    if (wc) wc.loadURL(homeUrl()).catch(() => {})
  } else if ((c && input.shift && k === 'i') || k === 'f12') {
    if (wc) wc.toggleDevTools()
  } else if (c && k === 'f') toBar('find:open')
  else if ((c && k === 'g') || k === 'f3') toBar('find:step', !input.shift)
  else if (c && k === 'u') viewSource()
  else if (c && k === 'p') printPage()
  else if (c && k === 's') savePage()
  else if (input.shift && k === 'escape') newTab('qat://tasks', false, incog)
  else if (c && (k === '=' || k === '+')) zoom(1)
  else if (c && k === '-') zoom(-1)
  else if (c && k === '0') zoom(0)
  else if (k === 'f11') isLiveWin() && win.setFullScreen(!win.isFullScreen())
  else return false
  return true
}

function zoom(delta) {
  const tab = active()
  const wc = activeWc()
  if (!wc) return
  let i = ZOOMS.findIndex(z => z >= wc.getZoomFactor() - ZOOM_STEP_TOLERANCE)
  if (i < 0) i = ZOOMS.length - 1
  const factor = delta ? ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + delta))] : 1
  wc.setZoomFactor(factor)
  if (!tab.incog) setSiteValue('siteZoom', wc.getURL() || tab.url, factor, 1)
  sendTabs()
}

function star() {
  const tab = active()
  if (tab && !tab.incog && /^https?:/.test(tab.url)) toBar('star:open')
}

function focusOmnibox() {
  if (!live(bar)) return
  bar.webContents.focus()
  toBar('focus-omnibox')
}

function cycle(delta) {
  const ids = [...tabs.keys()]
  activate(ids[(ids.indexOf(activeId) + delta + ids.length) % ids.length])
}

async function applyJavaScript(tab) {
  const wc = tab.view?.webContents
  if (!liveWc(wc)) return
  const enabled = prefs.javascriptFor(allConf(), tab.url)
  if (enabled && !wc.debugger.isAttached()) return
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
    await wc.debugger.sendCommand('Emulation.setScriptExecutionDisabled', { value: !enabled })
    if (enabled && liveWc(wc) && wc.debugger.isAttached()) wc.debugger.detach()
  } catch (err) {
    console.warn('site JavaScript: ' + err.message)
  }
}

async function applySiteSettings(tab) {
  const contents = tab.view?.webContents
  if (!liveWc(contents)) return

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
  if (darkMode === 'on' && isWebPage && !tab.darkCssKey && !tab.darkCssPending) {
    tab.darkCssPending = true
    try {
      const cssKey = await contents.insertCSS(privacy.FORCE_DARK_CSS)
      const stillEnabled = !contents.isDestroyed()
        && tab.darkCssPending
        && /^https?:/.test(tab.url || '')
        && prefs.darkModeFor(allConf(), tab.url) === 'on'
      if (stillEnabled) {
        tab.darkCssKey = cssKey
      } else if (!contents.isDestroyed()) {
        contents.removeInsertedCSS(cssKey).catch(() => {})
      }
    } catch (err) {
      if (!contents.isDestroyed()) console.warn('dark mode CSS failed: ' + err.message)
    } finally {
      tab.darkCssPending = false
    }
  } else if ((darkMode !== 'on' || !isWebPage) && (tab.darkCssKey || tab.darkCssPending)) {
    const cssKey = tab.darkCssKey
    tab.darkCssKey = null
    tab.darkCssPending = false
    if (cssKey && !contents.isDestroyed()) {
      await contents.removeInsertedCSS(cssKey).catch(() => {})
    }
  }

  applyJavaScript(tab)
}

function attach(tab) {
  const workspaceId = tab.workspaceId || 'default'
  const partition = partitionFor(workspaceId, tab.incog)
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'tab-preload.js'),
      backgroundThrottling: true,
      spellcheck: false,
      sandbox: true,
      ...(partition && { partition }),
    },
  })
  tab.view = view
  const wc = view.webContents
  const sync = () => {
    tab.url = wc.getURL() || tab.url
    tab.loading = wc.isLoading()
    tab.canGoBack = wc.navigationHistory.canGoBack()
    tab.canGoForward = wc.navigationHistory.canGoForward()
    sendTabs()
  }

  wc.on('page-title-updated', (e, title) => {
    tab.title = title
    if (!tab.incog) hist.title(wc.getURL(), title)
    sync()
  })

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
    tab.darkCssPending = false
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

  const check = () => {
    if (scam && !tab.incog && !tab.certErr && liveWc(wc) && ready()) {
      site.scan(wc, wc.getURL(), ask, sendTabs)
    }
  }
  const injectPrivacy = () => {
    const url = wc.getURL()
    if (!/^https?:/.test(url) || !liveWc(wc)) return
    const script = privacy.stealthScript({
      antiFingerprint: conf('antiFingerprint') !== false,
      blockCookieBanners: conf('blockCookieBanners') !== false,
    })
    wc.executeJavaScript(script).catch(() => {})
  }

  wc.on('dom-ready', () => {
    applySiteSettings(tab)
    injectPrivacy()
    setTimeout(check, SCAN_INITIAL_DELAY_MS) // ads can keep a page loading forever, the text is there by now
  })
  wc.on('did-stop-loading', check)
  wc.on('did-navigate-in-page', (e, u, main) => {
    if (main) setTimeout(check, SCAN_SPA_DELAY_MS) // youtube and co swap pages without loading, big sites get a verdict per page
  })
  wc.on('page-favicon-updated', (e, icons) => {
    tab.favicon = icons[0]
    sync()
    if (!tab.incog && bm.icon(wc.getURL(), icons[0])) sendBm()
    if (!tab.incog) hist.icon(wc.getURL(), icons[0])
  })
  wc.on('found-in-page', (e, rv) => {
    if (tab === active()) {
      toBar('find:result', { matches: rv.matches, activeMatch: rv.activeMatchOrdinal })
    }
  })
  wc.on('destroyed', () => previews.delete(tab.id))
  for (const ev of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page']) {
    wc.on(ev, sync)
  }
  keys(wc)
  wc.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) newTab(url, false, tab.incog)
    return { action: 'deny' }
  })
  wc.on('input-event', (e, i) => {
    if (tab === active()) heat(i.type === 'mouseMove' ? HEAT_MOVE_MS : HEAT_INPUT_MS)
  })
  wc.on('context-menu', (e, p) => menu(wc, p))
  wc.on('console-message', e => {
    if (e.message === '__qat:stop') ai.stop(true)
  })
  if (!tab.incog && isLiveWin()) crx.addTab(wc, win) // extensions throw if handed a tab from a different session
  for (const ev of ['did-stop-loading', 'did-navigate-in-page', 'dom-ready']) {
    wc.on(ev, () => {
      if (tab === active()) heat(HEAT_NAV_MS)
    })
  }
  wc.on('update-target-url', (e, u) => warm(u, tab.incog))

  const savedHist = tab.hist
  tab.hist = null
  boot.then(async () => {
    if (!liveWc(wc)) return
    await applyJavaScript(tab)
    applySiteSettings(tab)
    await Promise.resolve(savedHist ? wc.navigationHistory.restore(savedHist) : wc.loadURL(tab.url)).catch(() => {})
  })
}

let lastFrame
let snapAt = 0
let snapT = 0

function push(image) {
  if (image.isEmpty() || !live(bar) || bar.webContents.isLoading()) return
  const raw = image.toBitmap()
  if (lastFrame?.equals(raw)) return
  lastFrame = raw
  const resized = image.resize({ width: Math.round(pw / 2), height: stripHeight / 2, quality: 'good' })
  const { width, height } = resized.getSize()
  toBar('glass:frame', { width, height, data: resized.toBitmap() })
}

// capped at 30fps when active, 2fps idle; uncapped ate main thread
function snap() {
  const wc = activeWc()
  if (!wc || !isLiveWin() || win.isMinimized() || !win.isVisible()) return
  if (busy || snapT) return
  const wait = snapAt + FRAME_INTERVAL_MS - Date.now()
  if (wait > 0) {
    snapT = setTimeout(() => {
      snapT = 0
      snap()
    }, wait)
    return
  }
  busy = true
  snapAt = Date.now()
  wc.capturePage({ x: 0, y: 0, width: pw, height: stripHeight })
    .then(push, () => {})
    .finally(() => {
      busy = false
      if (Date.now() < hot) snap()
    })
}

function heat(ms) {
  hot = Math.max(hot, Date.now() + ms)
  snap()
  sideSnap()
}

let sideAt = 0
let sideBusy = false

function sideSnap() {
  const wc = activeWc()
  if (!sidebarOpen || !side || sideBusy || !wc || !isLiveWin() || win.isMinimized()) return
  if (Date.now() - sideAt < SIDE_SNAP_INTERVAL_MS) return
  sideBusy = true
  sideAt = Date.now()
  const h = win.getContentBounds().height - stripHeight
  const x = Math.round(pw / 2)
  wc.capturePage({ x, y: 0, width: pw - x, height: h })
    .then(img => {
      const thumb = img.resize({ width: SIDE_SNAP_THUMB_WIDTH, quality: 'good' })
      const { width, height } = thumb.getSize()
      send('glass:frame', { width, height, data: thumb.toBitmap() })
    }, () => {})
    .finally(() => {
      sideBusy = false
    })
}

const qTab = wc => [...tabs.values()].find(t => live(t.q?.view) && t.q.view.webContents === wc)

function toggleQuick(open, tab = active()) {
  if (!tab?.view) return
  const q = tab.q ||= { open: false, run: false }
  q.open = open
  if (open && !q.view) {
    q.view = ui()
    q.view.setBackgroundColor('#00000000')
    keys(q.view.webContents)
    q.view.webContents.loadFile(path.join(__dirname, 'ui', 'quick.html'))
    q.view.webContents.once('did-finish-load', () => {
      if (q.open && tab === active() && isLiveWin()) showQuick(tab)
    })
  } else if (open && !q.view.webContents.isLoading() && tab === active()) {
    showQuick(tab)
  }

  clearTimeout(q.free)
  if (!open) {
    q.free = setTimeout(() => { // it forgets the chat after 5 min anyway, so its page can go too
      if (q.open || q.run || tab.q !== q || !isLiveWin()) return
      if (live(q.view)) {
        win.contentView.removeChildView(q.view)
        q.view.webContents.close()
      }
      tab.q = null
    }, QUICK_FREE_DELAY_MS)
  }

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
  if (!isLiveWin() || !live(tab.q?.view)) return
  win.contentView.addChildView(tab.q.view)
  layout()
  sendGlass()
  quickSnap()
  tab.q.view.webContents.focus()
  tab.q.view.webContents.send('quick:open', {
    title: tab.title,
    maxH: Math.round((win.getContentBounds().height - stripHeight) * QUICK_MAX_HEIGHT_RATIO),
  })
}

function quickSnap() {
  const tab = active()
  const q = tab?.q
  const wc = tab?.view?.webContents
  if (!q?.open || !live(q.view) || quickBusy || !liveWc(wc) || !isLiveWin() || win.isMinimized()) return
  quickBusy = true
  wc.capturePage()
    .then(img => {
      const thumb = img.resize({ width: Math.round(pw / QUICK_SNAP_DIVISOR), quality: 'good' })
      const { width, height } = thumb.getSize()
      if (live(q.view)) q.view.webContents.send('glass:frame', { width, height, data: thumb.toBitmap() })
    }, () => {})
    .finally(() => {
      quickBusy = false
    })
}

// pulled-off pages stop drawing, so a working tab stays under active
function moveQuick(from, to) {
  if (!from?.q || from === to) return
  if (to.q) {
    clearTimeout(to.q.free)
    if (live(to.q.view)) {
      win.contentView.removeChildView(to.q.view)
      to.q.view.webContents.close()
    }
  }
  if (to.sleeping) {
    to.sleeping = false
    attach(to)
  }
  to.q = from.q
  from.q = null
  if (live(from.view)) from.view.webContents.setBackgroundThrottling(true)
  if (live(to.view)) to.view.webContents.setBackgroundThrottling(!to.q.run)
  const watching = from === active() || to === active()
  if (from !== active() && live(from.view)) win.contentView.removeChildView(from.view)
  if (watching) {
    activate(to.id)
  } else {
    if (live(to.view)) win.contentView.addChildView(to.view, 0)
    layout()
    sendTabs()
  }
}

const onQuick = (ch, handler) => ipcMain.on(ch, (e, v) => {
  const tab = qTab(e.sender)
  if (tab) handler(tab, v)
})
onQuick('quick:close', t => toggleQuick(false, t))
onQuick('quick:focus', t => {
  if (t === active() && t.q?.open && live(t.q.view)) t.q.view.webContents.focus() // the agent clicking around leaves focus on the page
})
onQuick('quick:run', (t, v) => {
  t.q.run = !!v
  if (live(t.view)) t.view.webContents.setBackgroundThrottling(!v)
  if (!v && t !== active() && live(t.view)) win.contentView.removeChildView(t.view)
  sendTabs()
})
onQuick('quick:move', (t, m) => {
  if (t.q) t.q.run = false
  if (live(t.view)) t.view.webContents.setBackgroundThrottling(true)
  toggleQuick(false, t)
  sendTabs()
  if (t !== active()) return
  if (!sidebarOpen) toggleSide()
  if (side.webContents.isLoading()) {
    side.webContents.once('did-finish-load', () => send('chat:import', m))
  } else {
    send('chat:import', m)
  }
})

function purge(tab) {
  const dbg = tab !== active() && !tab.q?.run && live(tab.view) && tab.view.webContents.debugger
  if (!dbg || dbg.isAttached()) return
  try {
    dbg.attach()
  } catch {
    return
  }
  dbg.sendCommand('Memory.simulatePressureNotification', { level: 'critical' })
    .catch(() => {})
    .finally(() => {
      if (live(tab.view) && dbg.isAttached()) {
        try {
          dbg.detach()
        } catch {
          // tab may close concurrently with pressure notification
        }
      }
    })
}

function layout() {
  if (!isLiveWin() || !live(bar)) return
  const { width, height } = win.getContentBounds()
  const vtabsEnabled = !!conf('verticalTabs')
  const vtabsW = vtabsEnabled ? (vtabsCollapsed ? VTABS_COLLAPSED_WIDTH : VTABS_EXPANDED_WIDTH) : 0
  const sideW = sidebarOpen ? SIDEBAR_WIDTH : 0
  const contentW = Math.max(MIN_CONTENT_WIDTH, width - vtabsW - sideW)
  const topH = stripHeight
  pw = width - sideW

  if (live(vtabs)) {
    vtabs.setBounds({ x: 0, y: topH, width: vtabsW, height: height - topH })
    vtabs.setVisible(vtabsEnabled)
  }

  const split = splitId && splitId !== activeId ? tabs.get(splitId) : null
  if (live(split?.view)) {
    const leftW = Math.round(contentW * splitRatio)
    if (live(active()?.view)) active().view.setBounds({ x: vtabsW, y: topH, width: leftW, height: height - topH })
    split.view.setBounds({ x: vtabsW + leftW, y: topH, width: contentW - leftW, height: height - topH })
    win.contentView.addChildView(split.view)
    win.contentView.addChildView(bar)
  } else if (live(active()?.view)) {
    active().view.setBounds({ x: vtabsW, y: topH, width: contentW, height: height - topH })
  }

  bar.setBounds({ x: 0, y: 0, width: pw, height: barH })
  side?.setBounds({ x: pw, y: 0, width: SIDEBAR_WIDTH, height })
  side?.setVisible(sidebarOpen)

  const q = active()?.q
  const box = { x: vtabsW, y: topH, width: contentW, height: height - topH }
  q?.view?.setBounds(box)
  q?.view?.setVisible(q.open)

  for (const t of tabs.values()) {
    if (t !== active() && t !== split && live(t.view)) win.contentView.removeChildView(t.view)
    if (t !== active() && t !== split && t.q?.run) t.view?.setBounds(box)
  }
}

function menu(wc, p) {
  const nav = wc.navigationHistory
  const template = []
  const tab = tabOf(wc)
  const incog = !!tab?.incog

  if (p.linkURL) {
    template.push(
      { label: 'Open link in new tab', click: () => newTab(p.linkURL, false, incog) },
      { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
      { type: 'separator' }
    )
  }
  if (p.mediaType === 'image') {
    template.push(
      { label: 'Open image in new tab', click: () => newTab(p.srcURL, false, incog) },
      { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) },
      { type: 'separator' }
    )
  }
  if (p.isEditable) {
    template.push(
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' }
    )
  } else if (p.selectionText) {
    template.push(
      { role: 'copy' },
      {
        label: 'Search Google for "' + p.selectionText.trim().slice(0, MENU_SEARCH_PREVIEW_LEN) + '"',
        click: () => newTab(toUrl(p.selectionText), false, incog),
      }
    )
  } else {
    template.push(
      { label: 'Back', enabled: nav.canGoBack(), click: () => nav.goBack() },
      { label: 'Forward', enabled: nav.canGoForward(), click: () => nav.goForward() },
      { label: 'Reload', click: () => wc.reload() }
    )
  }

  const extItems = crx.getContextMenuItems(wc, p)
  if (extItems.length) template.push({ type: 'separator' }, ...extItems)
  template.push({ type: 'separator' }, { label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) })
  Menu.buildFromTemplate(template).popup()
}

function newTab(url, bg, incog, state = {}) {
  const destination = url || state.url || (incog ? 'qat://incognito' : newTabUrl())
  const routedWorkspace = !incog && !state.workspaceId ? prefs.workspaceFor(allConf(), destination) : ''
  const workspaceId = state.workspaceId || routedWorkspace || activeWorkspace
  if (!bg && routedWorkspace) activeWorkspace = workspaceId

  const tab = {
    id: nextId++,
    title: state.title || (incog ? 'New Incognito Tab' : 'New Tab'),
    url: destination,
    favicon: state.favicon || '',
    loading: true,
    canGoBack: false,
    canGoForward: false,
    sleeping: false,
    incog: !!incog,
    pinned: !!state.pinned,
    muted: !!state.muted,
    groupId: state.groupId || '',
    workspaceId,
    hist: state.hist || null,
    darkCssKey: null,
    darkCssPending: false,
    lastActive: Date.now(),
  }
  tabs.set(tab.id, tab)
  reorderTabs()
  quiet = bg // the extensions lib selects every tab it's handed, a background one shouldn't steal the window
  attach(tab)
  quiet = false
  if (bg) {
    const cur = active()
    if (cur && !cur.incog && cur.view) crx.selectTab(cur.view.webContents)
    sendTabs()
  } else {
    activate(tab.id)
  }
  persistSession()
  return tab
}

function newIncognito(url) {
  const args = [...(app.isPackaged ? [] : [app.getAppPath()]), INCOG_ARG, ...(url ? [url] : [])]
  spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref()
}

function activate(id) {
  if (!tabs.has(id) || !isLiveWin()) return
  const prev = active()
  if (prev && prev !== tabs.get(id)) {
    if (live(prev.q?.view)) win.contentView.removeChildView(prev.q.view)
    if (live(prev.view)) {
      if (prev.q?.run) win.contentView.addChildView(prev.view, 0)
      else win.contentView.removeChildView(prev.view)
      prev.lastActive = Date.now()
      const timer = setTimeout(() => {
        purgeTimers.delete(timer)
        purge(prev)
      }, PURGE_DELAY_MS)
      purgeTimers.add(timer)
    }
  }

  activeId = id
  const tab = active()
  activeWorkspace = tab.workspaceId || 'default'
  if (splitId && (tabs.get(splitId)?.workspaceId || 'default') !== activeWorkspace) {
    splitId = null
  }
  tab.lastActive = Date.now()
  if (tab.sleeping) {
    tab.sleeping = false
    attach(tab)
  }
  if (live(tab.view)) win.contentView.addChildView(tab.view)
  win.contentView.addChildView(bar)
  layout()
  heat(HEAT_ACTIVATE_MS)
  if (live(tab.view)) tab.view.webContents.focus()
  if (tab.q?.open && live(tab.q.view) && !tab.q.view.webContents.isLoading()) showQuick(tab)
  if (!tab.incog && live(tab.view)) crx.selectTab(tab.view.webContents)
  sendTabs()
  persistSession()
}

function closeTab(id, record = true) {
  const tab = tabs.get(id)
  if (!tab) return
  const ids = [...tabs.keys()]
  const idx = ids.indexOf(id)
  if (record) closedTabs.push(tab)
  previews.delete(id)

  if (live(tab.q?.view)) {
    win?.contentView.removeChildView(tab.q.view)
    tab.q.view.webContents.close()
    tab.q = null
  }
  if (tab.view) {
    if (live(tab.view)) {
      block.reset(tab.view.webContents.id)
      win?.contentView.removeChildView(tab.view)
      tab.view.webContents.close()
    }
    tab.view = null
  }

  const wasSplit = id === splitId
  if (wasSplit) splitId = null
  tabs.delete(id)
  persistSession()

  if (!tabs.size) return newTab(undefined, false, isIncogWin)
  if (id === activeId) {
    activate([...tabs.keys()][Math.min(idx, tabs.size - 1)])
  } else {
    if (wasSplit) layout()
    sendTabs()
  }
}

function reopenClosedTab() {
  const state = closedTabs.pop()
  if (!state) return
  delete state.id
  newTab(state.url, false, false, state)
}

function duplicateTab(id) {
  const tab = tabs.get(id)
  if (!tab) return
  const nav = live(tab.view) ? tab.view.webContents.navigationHistory : null
  const state = tab.incog
    ? {
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
        muted: tab.muted,
        groupId: tab.groupId,
        hist: nav ? { entries: nav.getAllEntries(), index: nav.getActiveIndex() } : tab.hist,
      }
    : tabSnapshot(tab)
  newTab(tab.url, false, tab.incog, { ...state, pinned: false })
}

function toggleMute(id) {
  const tab = tabs.get(id)
  if (!tab) return
  tab.muted = !tab.muted
  if (live(tab.view)) tab.view.webContents.setAudioMuted(tab.muted)
  sendTabs()
  persistSession()
}

function togglePin(id) {
  const tab = tabs.get(id)
  if (!tab) return
  tab.pinned = !tab.pinned
  reorderTabs()
  sendTabs()
  persistSession()
}

function groupTab(id, groupId) {
  const tab = tabs.get(id)
  if (!tab) return
  tab.groupId = groupId || ''
  sendTabs()
  persistSession()
}

function closeTabs(ids, except) {
  for (const id of ids) {
    if (id !== except) closeTab(id)
  }
}

function sleep(tab) {
  if (!live(tab.view)) {
    tab.sleeping = true
    tab.view = null
    return
  }
  const nav = tab.view.webContents.navigationHistory
  tab.hist = { entries: nav.getAllEntries(), index: nav.getActiveIndex() }
  tab.sleeping = true
  tab.loading = false
  block.reset(tab.view.webContents.id)
  win.contentView.removeChildView(tab.view)
  tab.view.webContents.close()
  tab.view = null
}

const idle = () => [...tabs.values()].filter(t => {
  return t.id !== activeId
    && t.id !== splitId
    && !t.pinned
    && !t.sleeping
    && !t.q?.run
    && live(t.view)
    && !t.view.webContents.isCurrentlyAudible()
})

function sleepTabs(all) {
  const threshold = prefs.sleepMilliseconds(allConf())
  for (const t of idle()) {
    if (all || Date.now() - t.lastActive > threshold) sleep(t)
  }
  sendTabs()
  persistSession()
}

function meter() {
  const metrics = app.getAppMetrics()
  processMemory = memoryByProcess(metrics)
  const mb = Math.round(metrics.reduce((sum, m) => sum + (m.memory.privateBytes || 0), 0) / KB_BYTES)
  toBar('mem', mb)
  const lru = mb > prefs.memoryBudget(allConf(), os.totalmem())
    && idle().sort((a, b) => a.lastActive - b.lastActive)[0]
  if (lru) sleep(lru)
  sendTabs()
}

function createVerticalTabsView() {
  vtabs = ui()
  win.contentView.addChildView(vtabs)
  vtabs.webContents.loadFile(path.join(__dirname, 'ui', 'vtabs.html'))
  keys(vtabs.webContents)
}

function clearRuntimeTimers() {
  if (persistTimer && sessionStore) {
    clearTimeout(persistTimer)
    persistTimer = null
    persistSession(true)
  }
  for (const timer of timers) clearInterval(timer)
  timers = []
  clearTimeout(countTimer)
  countTimer = null
  clearTimeout(snapT)
  snapT = 0
  for (const timer of purgeTimers) clearTimeout(timer)
  purgeTimers.clear()
  for (const tab of tabs.values()) {
    if (tab.q?.free) clearTimeout(tab.q.free)
  }
}

function createWindow() {
  sessionStore = new SessionStore(path.join(app.getPath('userData'), 'session.json'))
  win = new BaseWindow({
    width: DEFAULT_WIN_WIDTH,
    height: DEFAULT_WIN_HEIGHT,
    minWidth: MIN_WIN_WIDTH,
    minHeight: MIN_WIN_HEIGHT,
    frame: false,
    icon: WINDOW_ICON,
    backgroundColor: '#16171a', // acrylic under a playing video flashed white on windows
    ...(process.platform === 'darwin' && { vibrancy: 'under-window', visualEffectState: 'active' }),
  })

  bar = ui()
  bar.setBackgroundColor('#00000000')
  win.contentView.addChildView(bar)
  bar.webContents.loadFile(path.join(__dirname, 'ui', 'bar.html'))
  if (conf('verticalTabs')) createVerticalTabsView()

  boot = Promise.all([
    ext.start().then(sendExts),
    components.whenReady().catch(err => console.warn('widevine: ' + err.message)),
  ])
  keys(bar.webContents)
  win.on('maximize', () => toBar('maximized', true))
  win.on('unmaximize', () => toBar('maximized', false))
  win.on('resize', layout)
  win.on('closed', () => { // timers and messages already in flight from the bar touched the dead window and threw 'Object has been destroyed'
    clearRuntimeTimers()
    for (const tab of tabs.values()) {
      if (live(tab.q?.view)) tab.q.view.webContents.close()
      if (live(tab.view)) tab.view.webContents.close()
    }
    win = bar = side = vtabs = null
  })

  const restored = !wantIncog ? sessionStore.load() : { tabs: [], active: 0, groups: {} }
  groups = restored.groups || {}
  if (restored.tabs.length) {
    const made = restored.tabs.map((state, i) => newTab(state.url, i !== restored.active, false, state))
    activate(made[restored.active]?.id || made[0].id)
  } else {
    newTab(undefined, false, wantIncog)
  }
  wantIncog = false
  meter()
  timers.push(setInterval(meter, METER_INTERVAL_MS), setInterval(sleepTabs, SLEEP_INTERVAL_MS))
}

function showTabMenu(id) {
  const tab = tabs.get(id)
  if (!tab) return
  const ids = [...tabs.keys()]
  const groupItem = label => {
    const nextGroup = label === 'None' ? '' : label.toLowerCase()
    return {
      label,
      type: 'radio',
      checked: (tab.groupId || '') === nextGroup,
      click: () => groupTab(id, nextGroup),
    }
  }
  const groupColors = ['None', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink']
  const collapseItems = tab.groupId
    ? [
        { type: 'separator' },
        {
          label: groups[tab.groupId]?.collapsed ? 'Expand group' : 'Collapse group',
          click: () => {
            groups[tab.groupId] = { ...groups[tab.groupId], collapsed: !groups[tab.groupId]?.collapsed }
            sendTabs()
            persistSession()
          },
        },
      ]
    : []

  Menu.buildFromTemplate([
    { label: tab.muted ? 'Unmute tab' : 'Mute tab', click: () => toggleMute(id) },
    { label: tab.pinned ? 'Unpin tab' : 'Pin tab', click: () => togglePin(id) },
    { label: 'Tab group', submenu: [...groupColors.map(groupItem), ...collapseItems] },
    { type: 'separator' },
    { label: 'Duplicate tab', click: () => duplicateTab(id) },
    { label: 'Reopen closed tab', enabled: !!closedTabs.items.length, click: reopenClosedTab },
    { label: 'Move tab to new window', click: () => moveToNewWindow(id) },
    { type: 'separator' },
    { label: 'Copy tab URL', click: () => clipboard.writeText(tab.url) },
    { label: 'Copy tab title', click: () => clipboard.writeText(tab.title) },
    { type: 'separator' },
    { label: 'Close tabs to the right', enabled: ids.indexOf(id) < ids.length - 1, click: () => closeTabs(closeRight(ids, id)) },
    { label: 'Close other tabs', enabled: ids.length > 1, click: () => closeTabs(closeOthers(ids, id), id) },
    { label: 'Close tab', click: () => closeTab(id) },
  ]).popup()
}

function moveToNewWindow(id) {
  const tab = tabs.get(id)
  if (!tab || !isLiveWin()) return
  const bounds = win.getBounds()
  const other = new BaseWindow({
    x: bounds.x + DETACHED_WINDOW_OFFSET,
    y: bounds.y + DETACHED_WINDOW_OFFSET,
    width: bounds.width,
    height: bounds.height,
    frame: true,
    title: tab.title,
    backgroundColor: '#16171a',
    icon: WINDOW_ICON,
  })
  const partition = partitionFor(tab.workspaceId || 'default', tab.incog)
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'tab-preload.js'),
      sandbox: true,
      spellcheck: false,
      ...(partition && { partition }),
    },
  })
  const wc = view.webContents
  const fit = () => {
    if (other.isDestroyed()) return
    const { width, height } = other.getContentBounds()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  other.contentView.addChildView(view)
  other.on('resize', fit)
  other.on('closed', () => {
    if (liveWc(wc)) wc.close()
    detachedWindows.delete(other)
  })
  wc.on('page-title-updated', (e, title) => {
    if (!other.isDestroyed()) other.setTitle(title)
  })
  wc.on('context-menu', (e, p) => menu(wc, p))
  wc.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) newTab(url, false, tab.incog)
    return { action: 'deny' }
  })
  wc.setAudioMuted(!!tab.muted)
  fit()
  detachedWindows.add(other)
  wc.loadURL(tab.url).catch(() => {})
  closeTab(id, false)
}

const { toggleReader, printPage, savePage, viewSource } = createPageActions({
  active,
  getWin: () => win,
  sendTabs,
  sources,
  nextSourceId: () => sourceId++,
  newTab,
})

let cookieFilter = null

function installCookiePolicy(targetSession, requestHeaders) {
  const topUrl = details => {
    if (details.resourceType === 'mainFrame') return details.url
    try {
      return webContents.fromId(details.webContentsId)?.getURL() || details.referrer || ''
    } catch {
      return details.referrer || ''
    }
  }
  const blocked = (details, url) => {
    const hosts = new Set(
      Object.entries(allConf().cookiePolicies || {})
        .filter(([, policy]) => policy?.blockThirdParty === true)
        .map(([host]) => host)
    )
    return thirdParty(url, topUrl(details), hosts)
  }
  targetSession.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    let headers = filterCookieHeaders(details.requestHeaders, blocked(details, details.url))
    if (requestHeaders) headers = requestHeaders(details, headers)
    cb({ requestHeaders: headers })
  })
  const onHeadersReceived = (details, cb) => {
    cb({ responseHeaders: filterSetCookie(details.responseHeaders, blocked(details, details.url)) })
  }
  cookieFilter = onHeadersReceived
  targetSession.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, onHeadersReceived)
}

const tokenFile = () => path.join(app.getPath('userData'), 'github-token.json')

function githubToken() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) {
    return process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  }
  try {
    const stored = JSON.parse(fs.readFileSync(tokenFile(), 'utf8'))
    if (!safeStorage.isEncryptionAvailable()) return ''
    return safeStorage.decryptString(Buffer.from(stored.token, 'base64'))
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[sync] token read failed: ' + err.message)
    return ''
  }
}

function syncClient() {
  return new GistSync({
    token: githubToken,
    gistId: () => conf('gistId') || '',
    saveGistId: id => conf('gistId', id),
    fetch,
  })
}

const syncStatus = () => ({ configured: !!githubToken(), gistId: conf('gistId') || '' })

const settingKeys = new Set([
  'homePage',
  'newTabPage',
  'newTabCustom',
  'hibernationMinutes',
  'memoryMultiplier',
  'bookmarksBar',
  'scamCheck',
  'offlineScamCheck',
  'forceHttps',
  'httpsOnly',
  'forceDarkMode',
  'antiFingerprint',
  'blockCookieBanners',
  'verticalTabs',
  'glassIntensity',
  'workspaces',
  'workspaceRules',
])

const qatPage = e => Boolean(e.senderFrame?.url.startsWith('qat://'))
const barTab = (e, id) => (e.sender === bar?.webContents || e.sender === vtabs?.webContents ? tabs.get(id) : null)
const qh = (ch, handler) => ipcMain.handle(ch, (e, ...args) => (qatPage(e) ? handler(...args) : undefined))
const bh = (ch, handler) => ipcMain.handle(ch, (e, ...args) => {
  const fromUi = qatPage(e) || e.sender === bar?.webContents || e.sender === vtabs?.webContents
  return fromUi ? handler(...args) : undefined
})
const fromBar = handler => (e, ...args) => {
  if (e.sender === bar?.webContents) handler(...args)
}

ipcMain.on('tab:new', (e, url) => newTab(url, false, ctxTab(e)?.incog ?? isIncogWin))
ipcMain.on('tab:incog', () => newIncognito())
ipcMain.on('tab:close', (e, id) => closeTab(id))
ipcMain.on('tab:activate', (e, id) => activate(id))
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
ipcMain.on('tab:close-right', (e, id) => {
  if (barTab(e, id)) closeTabs(closeRight([...tabs.keys()], id))
})
ipcMain.on('tab:close-others', (e, id) => {
  if (barTab(e, id)) closeTabs(closeOthers([...tabs.keys()], id), id)
})
ipcMain.on('tab:copy', (e, id, field) => {
  const tab = barTab(e, id)
  if (tab) clipboard.writeText(field === 'title' ? tab.title : tab.url)
})
ipcMain.on('tab:move-window', (e, id) => barTab(e, id) && moveToNewWindow(id))

ipcMain.handle('tab:preview', async (e, id) => {
  const tab = barTab(e, id)
  const wc = tab?.view?.webContents
  if (!liveWc(wc)) return null
  const cached = previews.get(id)
  if (cached && Date.now() - cached.at < PREVIEW_TTL_MS) return cached.data
  try {
    const image = await wc.capturePage()
    const preview = image.resize({ width: PREVIEW_WIDTH, quality: 'good' }).toDataURL()
    previews.set(id, { at: Date.now(), data: preview })
    return preview
  } catch {
    return null
  }
})

ipcMain.on('nav:go', (e, text) => {
  const tab = active()
  if (!live(tab?.view)) return
  let url = toUrl(text)
  const cfg = allConf()
  const routedWs = !tab.incog ? prefs.workspaceFor(cfg, url) : ''
  if (routedWs && routedWs !== (tab.workspaceId || 'default')) {
    activeWorkspace = routedWs
    newTab(url, false, false, { workspaceId: routedWs })
    return
  }
  if (!tab.incog && cfg.httpsOnly === false && cfg.forceHttps !== false) {
    url = forceHttps(url, site.knownHosts())
  }
  tab.typed = true
  tab.url = url
  tab.view.webContents.loadURL(url).catch(() => {})
})

ipcMain.on('bar:height', (e, h) => {
  const nextHeight = Number(h)
  if (!isLiveWin() || !Number.isFinite(nextHeight)) return
  barH = Math.max(stripHeight, Math.min(nextHeight, win.getContentBounds().height))
  layout()
})

ipcMain.on('shield:toggle', () => {
  const tab = active()
  if (!tab || tab.incog || !live(tab.view)) return
  block.toggle(tab.url)
  block.reset(tab.view.webContents.id)
  tab.view.webContents.reload()
  sendTabs()
})

ipcMain.handle('shield:info', e => {
  const tab = active()
  if (e.sender !== bar?.webContents || !tab) return null
  return {
    deep: block.deep(),
    scam,
    enabled: block.enabled(tab.url),
    blocked: tab.view ? block.count(tab.view.webContents.id) : 0,
  }
})

ipcMain.handle('block:list', e => {
  const tab = active()
  return e.sender === bar?.webContents && tab?.view ? block.list(tab.view.webContents.id) : []
})

ipcMain.handle('block:set-bar', async (e, value) => {
  if (e.sender !== bar?.webContents) return false
  const deep = await block.setDeep(value)
  sendTabs()
  return deep
})

ipcMain.handle('scam:set-bar', (e, value) => {
  if (e.sender !== bar?.webContents) return false
  scam = !!value
  conf('scamCheck', scam)
  sendTabs()
  return scam
})

ipcMain.handle('reader:toggle', e => (e.sender === bar?.webContents ? toggleReader() : { reader: false }))
ipcMain.on('page:print', e => e.sender === bar?.webContents && printPage())
ipcMain.on('page:save', e => e.sender === bar?.webContents && savePage())
ipcMain.on('page:source', e => e.sender === bar?.webContents && viewSource())

ipcMain.on('find:start', (e, text) => {
  const wc = activeWc()
  if (e.sender !== bar?.webContents || !wc) return
  if (text) wc.findInPage(String(text), { forward: true, findNext: false })
  else wc.stopFindInPage('clearSelection')
})

ipcMain.on('find:next', (e, text, forward) => {
  const wc = activeWc()
  if (e.sender === bar?.webContents && wc && text) {
    wc.findInPage(String(text), { forward: forward !== false, findNext: true })
  }
})

ipcMain.on('find:stop', e => {
  const wc = activeWc()
  if (e.sender === bar?.webContents && wc) wc.stopFindInPage('clearSelection')
})

ipcMain.handle('block:get', e => (qatPage(e) ? block.deep() : undefined))
ipcMain.handle('block:set', (e, v) => (qatPage(e) ? block.setDeep(v) : undefined))

ipcMain.handle('omni:match', (e, rawQuery) => {
  const query = String(rawQuery || '')
  if (/^\s*tab:/i.test(query)) return { inline: '', items: matchTabs([...tabs.values()], query) }
  const incog = !!ctxTab(e)?.incog
  const matched = incog ? { inline: '', items: [] } : hist.match(query)
  const bookmarks = bm.match(query).map(x => ({ url: x.url, title: x.title, star: true }))
  const strip = u => u.replace(/^https?:\/\/(www\.)?/, '')
  if (!matched.inline) {
    matched.inline = bookmarks.map(x => strip(x.url)).find(u => u.startsWith(query.trim().toLowerCase())) || ''
  }
  matched.items = [
    ...bookmarks,
    ...matched.items.filter(entry => !bookmarks.some(b => b.url === entry.url)),
  ].slice(0, MAX_OMNI_ITEMS)
  warm(matched.inline ? toUrl(matched.inline) : matched.items[0]?.url || homeUrl(), incog)
  return matched
})

ipcMain.on('star:toggle', star)

qh('chrome:profiles', () => chrome.profiles())
qh('bm:list', () => bm.all())
qh('hist:list', () => hist.list())
qh('hist:remove', u => hist.remove(u))
qh('hist:clear', () => hist.clear())
qh('hist:prune', days => hist.prune(days))

qh('hist:export', async () => {
  if (!isLiveWin()) return { canceled: true }
  const picked = await dialog.showSaveDialog(win, {
    title: 'Export history',
    defaultPath: 'qat-history.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (picked.canceled || !picked.filePath) return { canceled: true }
  const items = hist.list()
  fs.writeFileSync(picked.filePath, JSON.stringify(items, null, 2))
  return { path: picked.filePath, count: items.length }
})

qh('bm:export-html', async () => {
  if (!isLiveWin()) return { canceled: true }
  const picked = await dialog.showSaveDialog(win, {
    title: 'Export bookmarks',
    defaultPath: 'qat-bookmarks.html',
    filters: [{ name: 'Netscape bookmarks', extensions: ['html'] }],
  })
  if (picked.canceled || !picked.filePath) return { canceled: true }
  const items = bm.all()
  fs.writeFileSync(picked.filePath, bookmarkIO.toNetscape(items))
  return { path: picked.filePath, count: items.filter(b => !bm.isFolder(b)).length }
})

qh('bm:import-html', async () => {
  if (!isLiveWin()) return { canceled: true }
  const picked = await dialog.showOpenDialog(win, {
    title: 'Import bookmarks',
    properties: ['openFile'],
    filters: [{ name: 'Netscape bookmarks', extensions: ['html', 'htm'] }],
  })
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true }
  const items = bookmarkIO.fromNetscape(fs.readFileSync(picked.filePaths[0], 'utf8'))
  const count = bm.add(items)
  sendTabs()
  sendBm()
  return { count, found: items.length }
})

qh('settings:get', () => ({ ...allConf(), sync: syncStatus() }))

qh('settings:set', values => {
  const cfg = allConf()
  const prevVt = !!cfg.verticalTabs
  for (const key of settingKeys) {
    if (Object.hasOwn(values || {}, key)) cfg[key] = values[key]
  }
  writeConf(cfg)
  if (Object.hasOwn(values || {}, 'scamCheck')) scam = cfg.scamCheck !== false
  if (Object.hasOwn(values || {}, 'glassIntensity')) sendGlass()
  if (!!cfg.verticalTabs !== prevVt) syncVtabs(!!cfg.verticalTabs)
  else {
    sendBm()
    sendTabs()
  }
  return { ...cfg, sync: syncStatus() }
})

qh('sync:status', syncStatus)

qh('sync:token', token => {
  const raw = String(token || '')
  if (!raw) {
    fs.rmSync(tokenFile(), { force: true })
    return syncStatus()
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure token storage is unavailable on this system')
  }
  put(tokenFile(), JSON.stringify({ token: safeStorage.encryptString(raw).toString('base64') }))
  return syncStatus()
})

qh('sync:upload', async () => {
  const uploadInfo = await syncClient().upload({ bookmarks: bm.all(), settings: allConf() })
  return { ...uploadInfo, ...syncStatus() }
})

qh('sync:download', async () => {
  const remote = await syncClient().download()
  bm.replace(remote.bookmarks)
  const cfg = allConf()
  for (const key of settingKeys) {
    if (Object.hasOwn(remote.settings, key)) cfg[key] = remote.settings[key]
  }
  writeConf(cfg)
  scam = cfg.scamCheck !== false
  if (Object.hasOwn(remote.settings, 'deepScan') && !!remote.settings.deepScan !== block.deep()) {
    await block.setDeep(remote.settings.deepScan)
  }
  sendTabs()
  sendBm()
  return { count: remote.bookmarks.length, downloadedAt: remote.downloadedAt, ...syncStatus() }
})

qh('site:history', () => site.verdicts())
qh('source:get', id => {
  const source = sources.get(String(id))
  sources.delete(String(id))
  return source || null
})

qh('tasks:list', () => {
  return app.getAppMetrics().map(m => ({
    pid: m.pid,
    type: m.type,
    memory: Math.round((m.memory?.privateBytes || 0) / KB_BYTES),
    cpu: m.cpu?.percentCPUUsage || 0,
    tabs: [...tabs.values()]
      .filter(t => {
        try {
          return t.view?.webContents.getOSProcessId() === m.pid
        } catch {
          return false
        }
      })
      .map(t => ({ id: t.id, title: t.title, url: t.url })),
  }))
})

bh('bm:remove', (u, f) => {
  bm.remove(u, f)
  sendTabs()
  sendBm()
})
qh('bm:import', d => {
  const n = bm.add(chrome.bookmarks(d))
  sendTabs()
  sendBm()
  return n
})
bh('bm:create-folder', name => {
  const n = bm.createFolder(name)
  sendTabs()
  sendBm()
  return n
})
bh('bm:move', (url, folder) => {
  bm.move(url, folder)
  sendTabs()
  sendBm()
})
bh('bm:reorder', (url, before, folder) => {
  bm.reorder(url, before, folder)
  sendTabs()
  sendBm()
})
qh('bm:remove-folder', name => {
  bm.removeFolder(name)
  sendTabs()
  sendBm()
})
bh('bm:state', () => {
  const tab = active()
  if (!tab) return null
  return {
    url: tab.url,
    title: tab.title,
    icon: tab.favicon,
    starred: bm.has(tab.url),
    folder: bm.all().find(b => b.url === tab.url)?.folder || '',
    folders: bm.folders(),
  }
})
bh('bm:save', ({ url, title, icon, folder } = {}) => {
  bm.save(url, title, icon, folder)
  sendTabs()
  sendBm()
})
bh('bm:reorder-folder', (name, beforeUrl, beforeFolder) => {
  bm.reorderFolder(name, beforeUrl, beforeFolder)
  sendTabs()
  sendBm()
})

ipcMain.on('bm:ctx', (e, opts = {}) => {
  if (e.sender !== bar?.webContents) return
  let tpl = []
  if (opts.url) {
    tpl = [
      { label: 'Open in new tab', click: () => newTab(opts.url, false, active()?.incog ?? isIncogWin) },
      { label: 'Remove bookmark', click: () => { bm.remove(opts.url, opts.folder); sendTabs(); sendBm() } },
    ]
  } else if (opts.folder) {
    tpl = [{ label: 'Delete folder', click: () => { bm.removeFolder(opts.folder); sendTabs(); sendBm() } }]
  }
  if (tpl.length) Menu.buildFromTemplate(tpl).popup({ window: win })
})

qh('scam:get', () => scam)
qh('scam:set', v => {
  scam = !!v
  conf('scamCheck', scam)
  return scam
})

ipcMain.handle('site:info', async e => {
  const tab = active()
  if (e.sender !== bar?.webContents || !live(tab?.view)) return null
  const cfg = allConf()
  return {
    ...await site.info(tab.view.webContents, tab.url, tab.certErr),
    scam,
    ai: ready(),
    incog: !!tab.incog,
    javascript: prefs.javascriptFor(cfg, tab.url),
    cookiePolicy: prefs.cookiePolicyFor(cfg, tab.url),
    userAgent: prefs.userAgentFor(cfg, tab.url),
    darkMode: prefs.darkModeFor(cfg, tab.url),
    reader: !!tab.reader,
    zoom: prefs.zoomFor(cfg, tab.url),
    permissions: permissions.forHost(tab.url),
  }
})

ipcMain.handle('site:set-ua', async (event, userAgent) => {
  const tab = active()
  if (event.sender !== bar?.webContents || !tab || tab.incog) return ''
  setSiteValue('siteUserAgent', tab.url, String(userAgent || ''), '')
  await applySiteSettings(tab)
  if (live(tab.view)) tab.view.webContents.reload()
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
  const tab = active()
  if (e.sender !== bar?.webContents || !tab || tab.incog) return false
  setSiteValue('siteJavaScript', tab.url, !!enabled, true)
  await applyJavaScript(tab)
  if (live(tab.view)) tab.view.webContents.reload()
  return !!enabled
})

ipcMain.handle('site:set-cookie-policy', (e, blockThirdParty) => {
  const tab = active()
  if (e.sender !== bar?.webContents || !tab || tab.incog) return false
  setSiteValue('cookiePolicies', tab.url, { blockThirdParty: !!blockThirdParty }, { blockThirdParty: false })
  return prefs.cookiePolicyFor(allConf(), tab.url)
})

ipcMain.on('site:view', (e, host) => {
  if (e.sender === bar?.webContents && !active()?.incog) site.view(host)
})

ipcMain.handle('site:del-cookies', async (e, host) => {
  const tab = active()
  if (e.sender !== bar?.webContents || !tab || tab.incog || !live(tab.view)) {
    return { error: 'no tab' }
  }
  return { removed: await site.deleteCookies(tab.view.webContents.session, host) }
})

ipcMain.on('site:rescan', e => {
  const wc = activeWc()
  if (e.sender !== bar?.webContents || !wc || active().incog) return
  site.forget(wc.getURL())
  if (scam && ready()) site.scan(wc, wc.getURL(), ask, sendTabs)
})

qh('ext:list', () => ext.list())
const refreshExts = fn => async (...args) => {
  const rv = await fn(...args)
  sendExts()
  return rv
}
qh('ext:toggle', refreshExts(id => ext.toggle(id)))
qh('ext:remove', refreshExts(id => ext.remove(id)))
qh('ext:import', refreshExts(d => ext.import(chrome.extensions(d))))
qh('ext:load', refreshExts(async () => {
  if (!isLiveWin()) return null
  const picked = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
    title: 'Pick an unpacked extension folder',
  })
  return picked.canceled ? null : ext.add(picked.filePaths[0])
}))

ipcMain.handle('ext:toggle-bar', async (e, id) => {
  if (e.sender !== bar?.webContents) return false
  await ext.toggle(id)
  sendExts()
  return true
})

ipcMain.on('ext:options-bar', (e, url) => {
  if (e.sender === bar?.webContents && /^chrome-extension:\/\//.test(url || '') && !active()?.incog) {
    newTab(url)
  }
})

let shutAt = 0
let shutId // clicking the icon of an open popup blurs it shut first, that click shouldn't reopen it

ipcMain.on('ext:popup', fromBar((id, r) => {
  const tab = active()
  if (tab?.incog) return
  if (id === shutId && Date.now() - shutAt <= EXT_POPUP_DEBOUNCE_MS) return
  return crx.api.browserAction.activateClick({
    extensionId: id,
    tabId: tab?.view?.webContents.id ?? -1,
    anchorRect: r,
  })
}))
ipcMain.on('ext:pin', fromBar(id => {
  ext.pin(id)
  sendExts()
}))
ipcMain.on('bar:strip', fromBar(h => {
  stripHeight = h
  layout()
  heat(HEAT_STRIP_MS)
}))

qh('ext:open', u => /^chrome-extension:\/\//.test(u) && newTab(u))

qh('app:reset', async () => {
  const defSession = session.defaultSession
  const userData = app.getPath('userData')
  for (const x of defSession.extensions.getAllExtensions()) {
    defSession.extensions.removeExtension(x.id)
  }
  await defSession.clearStorageData()
  await defSession.clearCache()
  try {
    await incogSession().clearStorageData()
    await incogSession().clearCache()
  } catch {
    // incognito session is in-memory only and may not be initialized
  }
  const files = [
    'settings.json',
    'allow.json',
    'history.json',
    'bookmarks.json',
    'extensions.json',
    'adblock.bin',
    'adblock-deep.bin',
    'adblock-deep2.bin',
    'safety.json',
    'extensions',
  ]
  for (const f of files) {
    fs.rmSync(path.join(userData, f), { recursive: true, force: true })
  }
  app.relaunch()
  app.exit(0)
})

const updaterUnavailable = () => ({ error: 'Auto-update is unavailable in this build' })

ipcMain.handle('updater:check', async () => {
  if (!autoUpdater) return updaterUnavailable()
  try {
    const check = await autoUpdater.checkForUpdates()
    return { available: !!check?.isUpdateAvailable, downloaded: updateReady }
  } catch (err) {
    console.error('[updater] Check failed:', err)
    return { error: err.message }
  }
})

ipcMain.handle('updater:download', async () => {
  if (!autoUpdater) return updaterUnavailable()
  if (updateReady) return { success: true }
  try {
    await autoUpdater.downloadUpdate()
    return { success: true }
  } catch (err) {
    console.error('[updater] Download failed:', err)
    return { error: err.message }
  }
})

ipcMain.handle('updater:install', () => (autoUpdater ? autoUpdater.quitAndInstall() : undefined))

ipcMain.handle('omni:search', (e, rawQuery) => {
  const url = 'https://suggestqueries.google.com/complete/search?client=chrome&q=' + encodeURIComponent(String(rawQuery || ''))
  return fetch(url, { signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) })
    .then(r => r.json())
    .then(json => json[1].slice(0, MAX_SEARCH_SUGGESTIONS))
    .catch(() => [])
})

ipcMain.on('nav:back', () => activeWc()?.navigationHistory.goBack())
ipcMain.on('nav:forward', () => activeWc()?.navigationHistory.goForward())
ipcMain.on('nav:reload', () => {
  const wc = activeWc()
  if (!wc) return
  if (wc.isLoading()) wc.stop()
  else wc.reload()
})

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

function syncVtabs(next) {
  if (next && !live(vtabs)) {
    createVerticalTabsView()
  } else if (!next && live(vtabs)) {
    win.contentView.removeChildView(vtabs)
    vtabs.webContents.close()
    vtabs = null
    vtabsCollapsed = false
  }
  layout()
  sendTabs()
}

function toggleVtabs() {
  const next = !conf('verticalTabs')
  conf('verticalTabs', next)
  syncVtabs(next)
}

function toggleSplit() {
  if (splitId) {
    splitId = null
  } else {
    const other = [...tabs.values()].find(t => t.id !== activeId && t.workspaceId === activeWorkspace)
      || newTab(undefined, true, active()?.incog ?? isIncogWin)
    if (other.sleeping) {
      other.sleeping = false
      attach(other)
    }
    splitId = other.id
  }
  layout()
  sendTabs()
}

ipcMain.on('menu', (e, action) => {
  const incog = active()?.incog ?? isIncogWin
  const actions = {
    new: () => newTab(undefined, false, incog),
    home: () => activeWc()?.loadURL(homeUrl()).catch(() => {}),
    reopen: reopenClosedTab,
    incog: () => newIncognito(),
    settings: () => newTab('qat://settings', false, incog),
    bookmarks: () => newTab('qat://bookmarks', false, incog),
    history: () => newTab('qat://history', false, incog),
    downloads: () => newTab('qat://downloads', false, incog),
    passwords: () => newTab('qat://passwords', false, incog),
    clearData: () => newTab('qat://clear-data', false, incog),
    safety: () => newTab('qat://safety', false, incog),
    tasks: () => newTab('qat://tasks', false, incog),
    bmbar: () => {
      conf('bookmarksBar', conf('bookmarksBar') === false)
      sendBm()
    },
    extensions: () => newTab('qat://extensions', false, incog),
    sleep: () => sleepTabs(true),
    dev: () => activeWc()?.toggleDevTools(),
    find: () => toBar('find:open'),
    reader: toggleReader,
    print: printPage,
    save: savePage,
    source: viewSource,
    vtabs: toggleVtabs,
    split: toggleSplit,
    translate: () => toBar('translate:open'),
    forceDark: () => {
      conf('forceDarkMode', !conf('forceDarkMode'))
      for (const t of tabs.values()) applySiteSettings(t)
      sendTabs()
    },
    zin: () => zoom(1),
    zout: () => zoom(-1),
    zreset: () => zoom(0),
    full: () => isLiveWin() && win.setFullScreen(!win.isFullScreen()),
  }
  actions[action]?.()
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

ipcMain.handle('pw:for-origin', e => {
  const tab = tabOf(e.sender)
  return !tab || tab.incog ? [] : passwords.forOrigin(e.senderFrame?.url || '')
})

ipcMain.on('pw:submitted', (e, { origin, username, password } = {}) => {
  const tab = tabOf(e.sender)
  if (!tab || tab.incog || !origin || !password) return
  if (passwords.forOrigin(origin).some(p => p.username === username && p.password === password)) return
  toBar('pw:save-prompt', { origin, username, password })
})

const pendingPerms = new Map()
let permId = 1

function askPerm(wc, host, perm) {
  return new Promise(resolve => {
    if (!live(bar)) return resolve(false)
    const id = permId++
    pendingPerms.set(id, { host, perm, resolve })
    toBar('perm:ask', { id, host, perm })
  })
}

ipcMain.on('perm:reply', (e, id, allow, remember) => {
  const pending = pendingPerms.get(id)
  if (!pending) return
  pendingPerms.delete(id)
  if (remember) permissions.set(pending.host, pending.perm, allow ? 'allow' : 'block')
  pending.resolve(!!allow)
})

bh('perm:for-host', u => permissions.forHost(u))
bh('perm:set', (h, p, s) => permissions.set(h, p, s))

bh('page:translate', lang => (
  live(active()?.view) ? translate.translatePage(active().view.webContents, lang, ask, ready) : { error: 'No active tab' }
))
bh('page:translate-restore', () => (
  live(active()?.view) ? translate.restorePage(active().view.webContents) : false
))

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
  const tab = id && tabs.get(id)
  if (tab?.sleeping) {
    tab.sleeping = false
    attach(tab)
  }
  splitId = tab ? id : null
  layout()
  sendTabs()
})
ipcMain.on('split:ratio', (e, r) => {
  splitRatio = Math.max(SPLIT_MIN_RATIO, Math.min(SPLIT_MAX_RATIO, Number(r) || DEFAULT_SPLIT_RATIO))
  layout()
})
ipcMain.on('vtabs:toggle', toggleVtabs)
ipcMain.on('vtabs:collapse', (e, v) => {
  vtabsCollapsed = !!v
  layout()
})
ipcMain.on('ws:switch', (e, id) => {
  activeWorkspace = id || 'default'
  splitId = null
  const first = [...tabs.values()].find(t => t.workspaceId === activeWorkspace)
  if (first) activate(first.id)
  else newTab(undefined, false, active()?.incog ?? isIncogWin)
})

bh('ws:create', name => {
  const list = conf('workspaces') || DEFAULT_WORKSPACES
  const ws = { id: 'ws-' + Date.now(), name: String(name || 'Workspace').trim().slice(0, MAX_WORKSPACE_NAME_LEN) }
  conf('workspaces', [...list, ws])
  sendTabs()
  return ws
})

bh('ws:delete', id => {
  if (!id || id === 'default') return false
  const list = (conf('workspaces') || DEFAULT_WORKSPACES).filter(w => w.id !== id)
  conf('workspaces', list)
  conf('workspaceRules', (conf('workspaceRules') || []).filter(rule => rule.workspaceId !== id))
  for (const t of tabs.values()) {
    if (t.workspaceId === id) t.workspaceId = 'default'
  }
  if (activeWorkspace === id) activeWorkspace = 'default'
  sendTabs()
  persistSession()
  return true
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

ipcMain.on('tab:workspace', (e, id, wsId) => {
  const tab = tabs.get(id)
  if (!tab) return
  tab.workspaceId = wsId || 'default'
  sendTabs()
  persistSession()
})

ipcMain.on('win:min', () => isLiveWin() && win.minimize())
ipcMain.on('win:max', () => isLiveWin() && (win.isMaximized() ? win.unmaximize() : win.maximize()))
ipcMain.on('win:close', () => isLiveWin() && win.close())
ipcMain.on('ui:ready', () => {
  sendTabs()
  sendBm()
  sendExts()
  sendGlass()
})

const tabAtIndex = i => [...tabs.values()][i]

function quickTabs(sender) {
  const own = () => qTab(sender)
  return own() && {
    wc: () => own()?.view?.webContents,
    list: () => [...tabs.values()].map(t => ({ title: t.title, url: t.url, active: t === own() })),
    open: u => {
      const target = toUrl(u)
      if (!isWebUrl(target)) throw new Error('Only web pages can be opened')
      const owner = own()
      moveQuick(owner, newTab(target, owner !== active(), owner?.incog))
    },
    switchTo: i => {
      const tab = tabAtIndex(i)
      if (!tab) throw new Error('No tab ' + i)
      moveQuick(own(), tab)
    },
    close: i => {
      const tab = tabAtIndex(i)
      if (!tab) throw new Error('No tab ' + i)
      closeTab(tab.id)
    },
  }
}

const ai = aiModule.setup(
  ipcMain,
  () => [
    side?.webContents,
    ...[...tabs.values()].flatMap(t => [t.q?.view?.webContents, t.url.startsWith('qat://') ? t.view?.webContents : null]),
  ],
  {
    bind: quickTabs,
    wc: () => active()?.view?.webContents,
    list: () => [...tabs.values()].map(t => ({ title: t.title, url: t.url, active: t.id === activeId })),
    open: u => {
      const target = toUrl(u)
      if (!isWebUrl(target)) throw new Error('Only web pages can be opened')
      newTab(target, false, active()?.incog)
    },
    switchTo: i => {
      const tab = tabAtIndex(i)
      if (!tab) throw new Error('No tab ' + i)
      activate(tab.id)
    },
    close: i => {
      const tab = tabAtIndex(i)
      if (!tab) throw new Error('No tab ' + i)
      closeTab(tab.id)
    },
  }
)

function qatFile(req) {
  let parsed
  let decodedPath
  try {
    parsed = new URL(req.url)
    decodedPath = decodeURIComponent(parsed.pathname)
  } catch {
    return null
  }
  const uiDir = path.join(__dirname, 'ui')
  const pagesDir = path.join(__dirname, 'pages')
  const isShared = decodedPath.startsWith('/shared/')
  const baseDir = isShared ? uiDir : pagesDir
  const filePath = path.resolve(
    baseDir,
    isShared ? decodedPath.slice('/shared/'.length) : parsed.hostname + (decodedPath === '/' ? '/index.html' : decodedPath)
  )
  return filePath.startsWith(baseDir + path.sep) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()
    ? filePath
    : null
}

app.whenReady().then(async () => {
  if (!solo) return
  if (process.platform === 'win32') {
    try {
      app.setUserTasks([{
        program: process.execPath,
        arguments: INCOG_ARG,
        iconPath: process.execPath,
        iconIndex: 0,
        title: 'New Incognito window',
        description: 'Open Qat in incognito mode (Ctrl+Shift+N)',
      }])
    } catch (err) {
      console.warn('jump list: ' + err.message)
    }
  }

  app.on('second-instance', (e, argv) => {
    const incog = !!argv?.includes(INCOG_ARG)
    if (!isLiveWin()) {
      wantIncog ||= incog
      return
    }
    if (win.isMinimized()) win.restore()
    win.focus()
    if (incog) newIncognito()
  })

  // keep Google sign-in's UA override in the same webRequest listener as cookie policy
  installCookiePolicy(session.defaultSession, (details, headers) => (
    /^https:\/\/accounts\.(google|youtube)\.com\//.test(details.url) ? { ...headers, 'User-Agent': NATIVE } : headers
  ))
  installCookiePolicy(incogSession())

  const sendDl = () => {
    const list = downloads.list(isIncogWin)
    toBar('downloads:list', list)
    for (const t of tabs.values()) {
      if (live(t.view) && t.url.startsWith('qat://downloads')) t.view.webContents.send('downloads:list', list)
    }
  }
  downloads.attach(session.defaultSession, false, sendDl)
  downloads.attach(incogSession(), true, sendDl)
  permissions.attach(session.defaultSession, askPerm)
  permissions.attach(incogSession(), (wc, host, perm) => askPerm(wc, host, perm))

  protocol.handle('qat', req => {
    const filePath = qatFile(req)
    return filePath ? net.fetch(pathToFileURL(filePath).toString()) : new Response('Not found', { status: 404 })
  })

  crx = new ElectronChromeExtensions({
    createTab: d => {
      newTab(d.url, false, isIncogWin)
      return [active().view.webContents, win]
    },
    selectTab: wc => {
      const tab = tabOf(wc)
      if (tab && !quiet) activate(tab.id)
    },
    removeTab: wc => {
      const tab = tabOf(wc)
      if (tab) closeTab(tab.id)
    },
    createWindow: d => {
      newTab([d.url].flat()[0], false, isIncogWin)
      return win
    },
  })
  crx.on('browser-action-popup-created', popup => {
    popup.browserWindow.once('closed', () => {
      shutAt = Date.now()
      shutId = popup.extensionId
    })
  })

  createWindow()
  block.start(() => {
    countTimer ||= setTimeout(() => {
      countTimer = null
      sendTabs()
    }, BLOCK_COUNT_DEBOUNCE_MS)
  }, cookieFilter)

  if (autoUpdater) {
    autoUpdater.checkForUpdatesAndNotify().catch(err => console.error('[updater] Check failed:', err))
    timers.push(setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), UPDATER_POLL_MS))
  }
})

app.on('before-quit', () => {
  clearRuntimeTimers()
  warmed.clear()
  ai.stop(true)
  site.flush()
  web.flush()
})

app.on('will-quit', hist.flush)
