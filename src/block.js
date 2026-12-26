const { app, session, webContents, utilityProcess } = require('electron')
const { ElectronBlocker, fullLists } = require('@ghostery/adblocker-electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const dir = () => app.getPath('userData')
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
const conf = () => { try { return JSON.parse(fs.readFileSync(path.join(dir(), 'settings.json'), 'utf8')) } catch { return {} } }
const DNS = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.txt' // ~220k ad, tracker and telemetry hosts that easylist skips
const counts = new Map()
let allow = new Set(), onCount = () => {}, onHeadersHook = null, blocker, incogBlocker
const extraBlockers = new WeakMap()
const extraSessions = new Set()
try { allow = new Set(JSON.parse(fs.readFileSync(path.join(dir(), 'allow.json'), 'utf8'))) } catch {}

function pageOf(id) {
  const contents = id && webContents.fromId(id)
  return contents && !contents.isDestroyed() ? host(contents.getURL()) : ''
}
const on = id => !allow.has(pageOf(id))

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
    if (!on(details.webContentsId)) return callback({})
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
    if (on(details.webContentsId) && origHeadersReceived) {
      origHeadersReceived.call(blockerInstance, details, finish)
    } else {
      finish({})
    }
  }

  if (enableCosmetic) {
    blockerInstance.onInjectCosmeticFilters = (event, ...args) => {
      const senderContents = event.sender
      if (!on(senderContents.id)) return undefined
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

function attachExtra(targetSession) {
  if (!blocker || !targetSession || targetSession === session.defaultSession) return
  try {
    const sessionBlocker = wrap(ElectronBlocker.deserialize(blocker.serialize()), false)
    sessionBlocker.config.loadCosmeticFilters = false
    extraBlockers.get(targetSession)?.disableBlockingInSession(targetSession)
    sessionBlocker.enableBlockingInSession(targetSession)
    extraBlockers.set(targetSession, sessionBlocker)
  } catch (error) {
    console.warn('adblock session: ' + error.message)
  }
}

async function load(deep) {
  const bin = path.join(dir(), deep ? 'adblock-deep2.bin' : 'adblock.bin')
  try { if (Date.now() - fs.statSync(bin).mtimeMs > 7 * 864e5) fs.unlinkSync(bin) } catch {}
  if (deep && !fs.existsSync(bin)) await new Promise((ok, no) => { const w = utilityProcess.fork(path.join(__dirname, 'lists-worker.js')); w.once('message', m => { w.kill(); m ? no(new Error(m)) : ok() }); w.once('exit', () => no(new Error('Could not build filter lists'))); w.postMessage({ bin, lists: [...fullLists, DNS] }) })
  let b
  try { b = deep ? ElectronBlocker.deserialize(await fs.promises.readFile(bin)) : await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, { path: bin, read: fs.promises.readFile, write: async (f, d) => put(f, d) }) }
  catch (e) { fs.rmSync(bin, { force: true }); throw e } // a broken cache would fail every launch for a week otherwise
  wrap(b, true)
  const s = session.defaultSession
  blocker?.disableBlockingInSession(s)
  b.enableBlockingInSession(s)
  try {
    const i = session.fromPartition('qat-incognito')
    if (i !== s) {
      const ib = wrap(ElectronBlocker.deserialize(b.serialize()), false) // separate network-only engine: cosmetic ipcMain handler throws if shared across sessions
      ib.config.loadCosmeticFilters = false // must be off before enable(), or it hits the same global handler
      incogBlocker?.disableBlockingInSession(i)
      ib.enableBlockingInSession(i)
      incogBlocker = ib
    }
  } catch (e) { console.warn('adblock incognito: ' + e.message) }
  blocker = b
  for (const extraSession of extraSessions) {
    attachExtra(extraSession)
  }
}

module.exports = {
  start: (cb, resHook) => { onCount = cb; onHeadersHook = resHook || null; load(!!conf().deepScan).catch(e => console.warn('adblock: ' + e.message)) },
  enableForSession(targetSession) {
    if (!targetSession || targetSession === session.defaultSession) return
    extraSessions.add(targetSession)
    if (blocker && !extraBlockers.has(targetSession)) {
      attachExtra(targetSession)
    }
  },
  deep: () => !!conf().deepScan,
  async setDeep(v) {
    await load(!!v) // only saved once it actually loaded, going deep offline used to stay on after a restart
    const s = conf()
    s.deepScan = !!v
    put(path.join(dir(), 'settings.json'), JSON.stringify(s, null, 2))
    return s.deepScan
  },
  count: id => counts.get(id)?.size || 0,
  list: id => [...(counts.get(id) || [])].sort(),
  reset: id => counts.delete(id),
  enabled: url => !allow.has(host(url)),
  toggle(url) {
    const h = host(url)
    if (!h) return
    allow.has(h) ? allow.delete(h) : allow.add(h)
    put(path.join(dir(), 'allow.json'), JSON.stringify([...allow]))
  },
}
