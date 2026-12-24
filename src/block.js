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
try { allow = new Set(JSON.parse(fs.readFileSync(path.join(dir(), 'allow.json'), 'utf8'))) } catch {}

const pageOf = id => { const wc = id && webContents.fromId(id); return wc ? host(wc.getURL()) : '' }
const on = id => !allow.has(pageOf(id))

async function load(deep) {
  const bin = path.join(dir(), deep ? 'adblock-deep2.bin' : 'adblock.bin')
  try { if (Date.now() - fs.statSync(bin).mtimeMs > 7 * 864e5) fs.unlinkSync(bin) } catch {}
  if (deep && !fs.existsSync(bin)) await new Promise((ok, no) => { const w = utilityProcess.fork(path.join(__dirname, 'lists-worker.js')); w.once('message', m => { w.kill(); m ? no(new Error(m)) : ok() }); w.once('exit', () => no(new Error('Could not build filter lists'))); w.postMessage({ bin, lists: [...fullLists, DNS] }) })
  let b
  try { b = deep ? ElectronBlocker.deserialize(await fs.promises.readFile(bin)) : await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, { path: bin, read: fs.promises.readFile, write: async (f, d) => put(f, d) }) }
  catch (e) { fs.rmSync(bin, { force: true }); throw e } // a broken cache would fail every launch for a week otherwise
  const count = (d, r) => { if ((r.cancel || r.redirectURL) && d.webContentsId) { const c = counts.get(d.webContentsId) || counts.set(d.webContentsId, new Set()).get(d.webContentsId); c.size !== c.add(d.url).size && onCount() } } // unique urls: some pages retry one blocked url thousands of times
  const wrap = b => {
    const req = b.onBeforeRequest, css = b.onInjectCosmeticFilters, hdr = b.onHeadersReceived
    b.onBeforeRequest = (d, cb) => on(d.webContentsId) ? req(d, r => { count(d, r); cb(r) }) : cb({})
    b.onHeadersReceived = (d, cb) => {
      const done = r => onHeadersHook ? onHeadersHook({ ...d, responseHeaders: r?.responseHeaders || d.responseHeaders }, cb2 => cb({ ...r, ...cb2 })) : cb(r || {})
      on(d.webContentsId) && hdr ? hdr.call(b, d, done) : done({})
    }
    b.onInjectCosmeticFilters = (e, ...a) => { // ghostery doesn't await these, a page that breaks a scriptlet would spam unhandled rejections
      const w = e.sender
      return on(w.id) ? css.call(b, { frameId: e.frameId, processId: e.processId, sender: { insertCSS: (...x) => w.insertCSS(...x).catch(() => {}), executeJavaScript: (...x) => w.executeJavaScript(...x).catch(() => {}) } }, ...a) : undefined
    }
    return b
  }
  wrap(b)
  const s = session.defaultSession
  blocker?.disableBlockingInSession(s)
  b.enableBlockingInSession(s)
  try {
    const i = session.fromPartition('qat-incognito')
    if (i !== s) {
      const ib = ElectronBlocker.deserialize(b.serialize()) // separate network-only engine: cosmetic ipcMain handler throws if shared across sessions
      ib.config.loadCosmeticFilters = false // must be off before enable(), or it hits the same global handler
      const req = ib.onBeforeRequest, hdr = ib.onHeadersReceived
      ib.onBeforeRequest = (d, cb) => on(d.webContentsId) ? req(d, r => { count(d, r); cb(r) }) : cb({})
      ib.onHeadersReceived = (d, cb) => {
        const done = r => onHeadersHook ? onHeadersHook({ ...d, responseHeaders: r?.responseHeaders || d.responseHeaders }, cb2 => cb({ ...r, ...cb2 })) : cb(r || {})
        on(d.webContentsId) && hdr ? hdr.call(ib, d, done) : done({})
      }
      incogBlocker?.disableBlockingInSession(i)
      ib.enableBlockingInSession(i)
      incogBlocker = ib
    }
  } catch (e) { console.warn('adblock incognito: ' + e.message) }
  blocker = b
}

module.exports = {
  start: (cb, resHook) => { onCount = cb; onHeadersHook = resHook || null; load(!!conf().deepScan).catch(e => console.warn('adblock: ' + e.message)) },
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
