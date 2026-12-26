const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const put = require('./put')

const PERMS = ['media', 'geolocation', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'midi', 'fullscreen', 'openExternal', 'window-management']
const file = () => path.join(app.getPath('userData'), 'permissions.json')

let cache = null
const load = () => {
  if (cache) return cache
  try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')) } catch { cache = {} }
  return cache
}
const save = () => { try { put(file(), JSON.stringify(cache, null, 2)) } catch {} }

const hostOf = u => {
  const s = String(u || '').trim()
  if (!s) return ''
  if (s.includes('://')) {
    try { return new URL(s).host.toLowerCase() } catch { return '' }
  }
  if (/^[^:/]+:(?!\d{1,5}(?:\/|$))/.test(s)) return ''
  return s.toLowerCase().split('/')[0]
}

const get = (url, perm) => {
  const h = hostOf(url)
  return (h && load()[h]?.[perm]) || 'ask'
}

const set = (url, perm, decision) => {
  const h = hostOf(url)
  if (!h) return
  const db = load()
  if (decision === 'ask') {
    if (db[h]) {
      delete db[h][perm]
      if (!Object.keys(db[h]).length) delete db[h]
    }
  } else {
    db[h] = db[h] || {}
    db[h][perm] = decision
  }
  save()
}

const forHost = url => ({ ...(load()[hostOf(url)] || {}) })
const all = () => JSON.parse(JSON.stringify(load()))
const clear = () => { cache = {}; save() }

const attach = (ses, promptFn) => {
  ses.setPermissionCheckHandler((wc, perm, origin) => get(origin || wc?.getURL(), perm) !== 'block')
  ses.setPermissionRequestHandler(async (wc, perm, cb, details) => {
    const url = details?.requestingUrl || wc?.getURL() || ''
    const d = get(url, perm)
    if (d === 'allow') return cb(true)
    if (d === 'block') return cb(false)
    try { cb(Boolean(await promptFn(wc, hostOf(url), perm))) } catch { cb(false) }
  })
}

module.exports = { PERMS, hostOf, get, set, forHost, all, clear, attach }
