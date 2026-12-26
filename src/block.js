const { app, session, webContents, utilityProcess } = require('electron')
const { ElectronBlocker, fullLists } = require('@ghostery/adblocker-electron')
const fs = require('fs')
const path = require('path')
const { hostOf } = require('./browser-settings')
const put = require('./put')

const CACHE_MAX_AGE_MS = 7 * 86400 * 1000
const INCOG_PARTITION = 'qat-incognito'
// ~220k ad, tracker and telemetry hosts that easylist skips
const DNS_LIST = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt'

const dir = () => app.getPath('userData')
const counts = new Map()
const extraBlockers = new WeakMap()
const extraSessions = new Set()

let allow = new Set()
let onCount = () => {}
let onHeadersHook = null
let blocker = null

try {
  const savedAllow = JSON.parse(fs.readFileSync(path.join(dir(), 'allow.json'), 'utf8'))
  if (Array.isArray(savedAllow)) allow = new Set(savedAllow)
} catch (err) {
  if (err.code !== 'ENOENT') console.warn('adblock allow list: ' + err.message)
}

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir(), 'settings.json'), 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('adblock settings: ' + err.message)
    return {}
  }
}

function pageOf(id) {
  const contents = id && webContents.fromId(id)
  return contents && !contents.isDestroyed() ? hostOf(contents.getURL()) : ''
}

const shouldBlock = id => !allow.has(pageOf(id))

// Track unique URLs because some pages retry the same blocked request repeatedly
function recordBlocked(details, result) {
  if ((!result.cancel && !result.redirectURL) || !details.webContentsId) return
  let blockedUrls = counts.get(details.webContentsId)
  if (!blockedUrls) {
    blockedUrls = new Set()
    counts.set(details.webContentsId, blockedUrls)
  }
  const previousSize = blockedUrls.size
  blockedUrls.add(details.url)
  if (blockedUrls.size !== previousSize) {
    onCount()
  }
}

function wrap(blockerInstance, enableCosmetic) {
  const origBeforeRequest = blockerInstance.onBeforeRequest
  const origCosmetic = blockerInstance.onInjectCosmeticFilters
  const origHeadersReceived = blockerInstance.onHeadersReceived

  blockerInstance.onBeforeRequest = (details, callback) => {
    if (!shouldBlock(details.webContentsId)) return callback({})
    return origBeforeRequest(details, result => {
      recordBlocked(details, result)
      callback(result)
    })
  }

  blockerInstance.onHeadersReceived = (details, callback) => {
    const finish = result => {
      if (result?.cancel) return callback(result)
      if (!onHeadersHook) return callback(result || {})
      const mergedHeaders = result?.responseHeaders || details.responseHeaders
      return onHeadersHook({ ...details, responseHeaders: mergedHeaders }, hookResult => {
        callback({ ...result, ...hookResult })
      })
    }
    if (shouldBlock(details.webContentsId) && origHeadersReceived) {
      origHeadersReceived.call(blockerInstance, details, finish)
    } else {
      finish({})
    }
  }

  if (enableCosmetic) {
    blockerInstance.onInjectCosmeticFilters = (event, ...args) => {
      const senderContents = event.sender
      if (!shouldBlock(senderContents.id)) return undefined
      const safeSender = {
        insertCSS: (...cssArgs) => senderContents.insertCSS(...cssArgs).catch(() => {}),
        executeJavaScript: (...jsArgs) => senderContents.executeJavaScript(...jsArgs).catch(() => {}),
      }
      return origCosmetic.call(
        blockerInstance,
        { frameId: event.frameId, processId: event.processId, sender: safeSender },
        ...args
      )
    }
  }

  return blockerInstance
}

function attachSecondary(baseBlocker, targetSession) {
  if (!baseBlocker || !targetSession || targetSession === session.defaultSession) return
  try {
    // Separate network-only engine: cosmetic ipcMain handler throws if registered across multiple sessions
    const sessionBlocker = wrap(ElectronBlocker.deserialize(baseBlocker.serialize()), false)
    sessionBlocker.config.loadCosmeticFilters = false
    extraBlockers.get(targetSession)?.disableBlockingInSession(targetSession)
    sessionBlocker.enableBlockingInSession(targetSession)
    extraBlockers.set(targetSession, sessionBlocker)
  } catch (err) {
    console.warn('adblock session: ' + err.message)
  }
}

function buildDeepLists(binPath) {
  return new Promise((resolve, reject) => {
    let settled = false
    const worker = utilityProcess.fork(path.join(__dirname, 'lists-worker.js'))
    worker.once('message', msg => {
      if (settled) return
      settled = true
      worker.kill()
      if (msg?.error) reject(new Error(msg.error))
      else resolve()
    })
    worker.once('exit', () => {
      if (settled) return
      settled = true
      reject(new Error('Could not build filter lists'))
    })
    worker.postMessage({ bin: binPath, lists: [...fullLists, DNS_LIST] })
  })
}

async function load(deep) {
  const binPath = path.join(dir(), deep ? 'adblock-deep2.bin' : 'adblock.bin')
  try {
    if (Date.now() - fs.statSync(binPath).mtimeMs > CACHE_MAX_AGE_MS) {
      fs.unlinkSync(binPath)
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('adblock cache stat: ' + err.message)
  }

  if (deep && !fs.existsSync(binPath)) {
    await buildDeepLists(binPath)
  }

  let nextBlocker
  try {
    if (deep) {
      nextBlocker = ElectronBlocker.deserialize(await fs.promises.readFile(binPath))
    } else {
      nextBlocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
        path: binPath,
        read: fs.promises.readFile,
        write: async (file, data) => put(file, data),
      })
    }
  } catch (err) {
    // Remove corrupt cache so the next launch can rebuild cleanly
    fs.rmSync(binPath, { force: true })
    throw err
  }

  wrap(nextBlocker, true)
  const defaultSession = session.defaultSession
  blocker?.disableBlockingInSession(defaultSession)
  nextBlocker.enableBlockingInSession(defaultSession)

  const incogSession = session.fromPartition(INCOG_PARTITION)
  attachSecondary(nextBlocker, incogSession)

  blocker = nextBlocker
  for (const extraSession of extraSessions) {
    attachSecondary(nextBlocker, extraSession)
  }
}

module.exports = {
  start(cb, resHook) {
    onCount = typeof cb === 'function' ? cb : () => {}
    onHeadersHook = typeof resHook === 'function' ? resHook : null
    load(!!readSettings().deepScan).catch(err => console.warn('adblock: ' + err.message))
  },
  enableForSession(targetSession) {
    if (!targetSession || targetSession === session.defaultSession) return
    extraSessions.add(targetSession)
    if (blocker && !extraBlockers.has(targetSession)) {
      attachSecondary(blocker, targetSession)
    }
  },
  deep: () => !!readSettings().deepScan,
  async setDeep(enabled) {
    // Save only after loading succeeds so going deep offline does not persist across restarts
    await load(!!enabled)
    const settings = readSettings()
    settings.deepScan = !!enabled
    put(path.join(dir(), 'settings.json'), JSON.stringify(settings, null, 2))
    return settings.deepScan
  },
  count: id => counts.get(id)?.size || 0,
  list: id => [...(counts.get(id) || [])].sort(),
  reset: id => counts.delete(id),
  enabled: url => !allow.has(hostOf(url)),
  toggle(url) {
    const h = hostOf(url)
    if (!h) return
    if (allow.has(h)) allow.delete(h)
    else allow.add(h)
    put(path.join(dir(), 'allow.json'), JSON.stringify([...allow]))
  },
}
