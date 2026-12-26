const { app, safeStorage } = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const DEFAULT_PASSWORD_LENGTH = 16
const PASSWORD_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+'

const file = () => path.join(app.getPath('userData'), 'passwords.json')
let cache = null
let locked = false

function load() {
  if (cache) return cache

  let text
  try {
    text = fs.readFileSync(file(), 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') {
      cache = []
      return cache
    }
    console.error('Failed to read passwords file:', err.message)
    locked = true
    cache = []
    return cache
  }

  try {
    const raw = JSON.parse(text)
    if (raw.enc && safeStorage.isEncryptionAvailable()) {
      const decrypted = JSON.parse(safeStorage.decryptString(Buffer.from(raw.data, 'base64')))
      cache = Array.isArray(decrypted) ? decrypted : []
    } else if (!raw.enc) {
      const plain = JSON.parse(raw.data)
      cache = Array.isArray(plain) ? plain : []
    } else {
      locked = true
      cache = []
    }
  } catch (err) {
    console.error('Failed to decrypt passwords file:', err.message)
    locked = true
    cache = []
  }

  return cache
}

function persist() {
  if (locked) return
  const json = JSON.stringify(cache)
  const enc = safeStorage.isEncryptionAvailable()
  const payload = enc ? safeStorage.encryptString(json).toString('base64') : json
  put(file(), JSON.stringify({ enc, data: payload }))
}

function normalizeOrigin(raw) {
  if (!raw) return ''
  try {
    return new URL(raw).origin
  } catch {
    try {
      return new URL('https://' + raw).origin
    } catch {
      return ''
    }
  }
}

function list() {
  return load().map(e => ({ ...e }))
}

function save({ origin, username, password } = {}) {
  const norm = normalizeOrigin(origin)
  if (!norm) return list()

  const entries = load()
  if (locked) return list()

  const existing = entries.find(e => e.origin === norm && e.username === username)
  const updatedAt = Date.now()
  if (existing) {
    existing.password = password
    existing.updatedAt = updatedAt
  } else {
    entries.push({ id: crypto.randomUUID(), origin: norm, username, password, updatedAt })
  }
  persist()
  return list()
}

function remove(id) {
  load()
  if (locked) return
  cache = cache.filter(e => e.id !== id)
  persist()
}

function forOrigin(url) {
  try {
    const norm = new URL(url).origin
    return load().filter(e => e.origin === norm).map(e => ({ ...e }))
  } catch {
    return []
  }
}

function generate(len = DEFAULT_PASSWORD_LENGTH) {
  const parsed = Number(len)
  const length = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_PASSWORD_LENGTH
  let out = ''
  for (let i = 0; i < length; i++) {
    out += PASSWORD_CHARS[crypto.randomInt(PASSWORD_CHARS.length)]
  }
  return out
}

function exportCsv() {
  const quote = v => `"${String(v ?? '').replace(/"/g, '""')}"`
  const rows = load().map(e => `${quote(e.origin)},${quote(e.username)},${quote(e.password)}`)
  return ['url,username,password', ...rows].join('\n')
}

function clear() {
  load()
  if (locked) return
  cache = []
  persist()
}

module.exports = { list, save, remove, forOrigin, generate, exportCsv, clear }
