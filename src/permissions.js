const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const put = require('./put')

const PERMS = [
  'media',
  'geolocation',
  'notifications',
  'clipboard-read',
  'clipboard-sanitized-write',
  'midi',
  'fullscreen',
  'openExternal',
  'window-management',
]
const VALID_DECISIONS = new Set(['allow', 'block', 'ask'])

const filePath = () => path.join(app.getPath('userData'), 'permissions.json')

let cache = null

function load() {
  if (cache) return cache
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath(), 'utf8'))
    cache = parsed && typeof parsed === 'object' ? parsed : {}
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('permissions load: ' + err.message)
    cache = {}
  }
  return cache
}

function save() {
  try {
    put(filePath(), JSON.stringify(cache, null, 2))
  } catch (err) {
    console.warn('permissions save: ' + err.message)
  }
}

function hostOf(url) {
  const s = String(url || '').trim()
  if (!s) return ''
  if (s.includes('://')) {
    try {
      return new URL(s).host.toLowerCase()
    } catch {
      return ''
    }
  }
  // Reject non-URL schemes (e.g. "data:", "javascript:") while keeping "host:port"
  if (/^[^:/]+:(?!\d{1,5}(?:\/|$))/.test(s)) return ''
  return s.toLowerCase().split('/')[0]
}

function get(url, perm) {
  const host = hostOf(url)
  if (!host || typeof perm !== 'string') return 'ask'
  return load()[host]?.[perm] || 'ask'
}

function set(url, perm, decision) {
  const host = hostOf(url)
  if (!host || typeof perm !== 'string' || !perm || !VALID_DECISIONS.has(decision)) return
  const db = load()
  if (decision === 'ask') {
    if (db[host]) {
      delete db[host][perm]
      if (!Object.keys(db[host]).length) delete db[host]
    }
  } else {
    db[host] ||= {}
    db[host][perm] = decision
  }
  save()
}

function forHost(url) {
  return { ...(load()[hostOf(url)] || {}) }
}

function all() {
  return JSON.parse(JSON.stringify(load()))
}

function clear() {
  cache = {}
  save()
}

function attach(ses, promptFn) {
  ses.setPermissionCheckHandler((contents, perm, origin) => get(origin || contents?.getURL(), perm) !== 'block')
  ses.setPermissionRequestHandler(async (contents, perm, callback, details) => {
    const url = details?.requestingUrl || contents?.getURL() || ''
    const decision = get(url, perm)
    if (decision === 'allow') return callback(true)
    if (decision === 'block') return callback(false)
    try {
      callback(Boolean(await promptFn(contents, hostOf(url), perm)))
    } catch (err) {
      console.warn('permissions prompt: ' + err.message)
      callback(false)
    }
  })
}

module.exports = { PERMS, hostOf, get, set, forHost, all, clear, attach }
