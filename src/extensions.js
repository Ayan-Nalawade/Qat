const { app, session } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const MAX_PINNED_EXTENSIONS = 4
const BAD_KEYS = [
  'app',
  'side_panel',
  'tts_engine',
  'file_browser_handlers',
  'input_components',
  'chrome_url_overrides',
]
const BAD_PERMS = new Set([
  'sidePanel',
  'nativeMessaging',
  'offscreen',
  'vpnProvider',
  'fileSystemProvider',
  'platformKeys',
  'certificateProvider',
  'documentScan',
  'enterprise.platformKeys',
  'enterprise.deviceAttributes',
  'enterprise.hardwarePlatform',
])

const dir = () => path.join(app.getPath('userData'), 'extensions')
const file = () => path.join(app.getPath('userData'), 'extensions.json')
const extSession = () => session.defaultSession.extensions
const loadExtension = extPath => extSession().loadExtension(extPath, { allowFileAccess: true })

function loadStoredExtensions() {
  let raw
  try {
    raw = fs.readFileSync(file(), 'utf8')
  } catch (err) {
    // Missing store file is expected on first boot
    if (err.code !== 'ENOENT') {
      console.error('Failed to read extensions file:', err.message)
    }
    return []
  }

  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch (err) {
    console.error('Failed to parse extensions file:', err.message)
    return []
  }
}

let list = loadStoredExtensions()
const save = () => put(file(), JSON.stringify(list, null, 2))

// Read live from the loaded extension so in-place updates reflect new name and version
function manifestOf(entry) {
  try {
    const liveManifest = extSession().getExtension(entry.id)?.manifest
    if (liveManifest) return liveManifest
  } catch {
    // Session may not be ready before startup finishes
  }

  try {
    return JSON.parse(fs.readFileSync(path.join(entry.path, 'manifest.json'), 'utf8'))
  } catch {
    return entry.manifest || {}
  }
}

function readLocaleMessages(extPath, defaultLocale) {
  if (!defaultLocale) return {}
  try {
    const messagesPath = path.join(extPath, '_locales', defaultLocale, 'messages.json')
    return JSON.parse(fs.readFileSync(messagesPath, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Failed to read extension locale messages:', err.message)
    }
    return {}
  }
}

function readIconDataUrl(extPath, iconRelPath) {
  if (!iconRelPath) return ''
  try {
    const iconBytes = fs.readFileSync(path.join(extPath, iconRelPath))
    return 'data:image/png;base64,' + iconBytes.toString('base64')
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Failed to read extension icon:', err.message)
    }
    return ''
  }
}

function info(entry) {
  const manifest = manifestOf(entry)
  const extPage = rel => rel && `chrome-extension://${entry.id}/${rel.replace(/^\//, '')}`
  const msgs = readLocaleMessages(entry.path, manifest.default_locale)
  const localize = s => (s || '').replace(/__MSG_(\w+)__/g, (_, key) => {
    const found = Object.entries(msgs).find(([name]) => name.toLowerCase() === key.toLowerCase())
    return found?.[1]?.message || ''
  })
  const iconRelPath = Object.entries(manifest.icons || {}).sort((a, b) => b[0] - a[0])[0]?.[1]

  return {
    id: entry.id,
    name: localize(manifest.name),
    version: manifest.version,
    description: localize(manifest.description),
    on: entry.on,
    pin: Boolean(entry.pin),
    error: entry.error || '',
    icon: readIconDataUrl(entry.path, iconRelPath),
    popup: extPage((manifest.action || manifest.browser_action)?.default_popup),
    options: extPage(manifest.options_ui?.page || manifest.options_page),
  }
}

function checkCompat(extPath) {
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf8'))
  } catch {
    return 'missing or invalid manifest.json'
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return 'missing or invalid manifest.json'
  }

  const label = manifest.name && !/^__MSG_/.test(manifest.name)
    ? manifest.name
    : path.basename(String(extPath))

  if (manifest.manifest_version !== 2 && manifest.manifest_version !== 3) {
    return `${label}: unsupported manifest version (${manifest.manifest_version})`
  }

  if (manifest.minimum_chrome_version && process.versions.chrome) {
    const requiredParts = String(manifest.minimum_chrome_version).split('.').map(p => parseInt(p, 10) || 0)
    const currentParts = String(process.versions.chrome).split('.').map(p => parseInt(p, 10) || 0)
    const length = Math.max(requiredParts.length, currentParts.length)
    for (let i = 0; i < length; i++) {
      const reqPart = requiredParts[i] || 0
      const curPart = currentParts[i] || 0
      if (reqPart !== curPart) {
        if (reqPart > curPart) {
          return `${label}: requires Chrome ${manifest.minimum_chrome_version} (Qat has ${process.versions.chrome})`
        }
        break
      }
    }
  }

  const badKey = BAD_KEYS.find(
    k => manifest[k] && (typeof manifest[k] !== 'object' || Object.keys(manifest[k]).length > 0)
  )
  if (badKey) return `${label}: uses unsupported feature "${badKey}"`

  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : []
  const badPerm = perms.find(x => typeof x === 'string' && BAD_PERMS.has(x))
  if (badPerm) return `${label}: requires unsupported permission "${badPerm}"`

  return null
}

async function add(extPath) {
  if (!extPath) return 'No folder selected'
  const compatError = checkCompat(extPath)
  if (compatError) return 'Incompatible - ' + compatError

  try {
    const loaded = await loadExtension(extPath)
    const prev = list.find(x => x.id === loaded.id)
    list = list.filter(x => x.id !== loaded.id)
    // Manifest is read live from the loaded extension so stored copies never go stale
    const pinnedCount = list.filter(x => x.pin).length
    list.push({
      id: loaded.id,
      path: extPath,
      on: true,
      pin: prev ? Boolean(prev.pin) : pinnedCount < MAX_PINNED_EXTENSIONS,
    })
    save()
    return null
  } catch (err) {
    return `${path.basename(String(extPath))}: ${err.message}`
  }
}

// Partial MV2/MV3 support: record load errors instead of blocking startup
function start() {
  return Promise.all(
    list.filter(entry => entry.on).map(entry => (
      loadExtension(entry.path).then(
        () => {
          entry.error = ''
        },
        (err) => {
          entry.on = false
          entry.error = err.message
          save()
        }
      )
    ))
  )
}

async function toggle(id) {
  const entry = list.find(x => x.id === id)
  if (!entry) return

  if (entry.on) {
    entry.on = false
    // Broken extensions are absent from the session, and removeExtension throws for missing IDs
    if (extSession().getExtension(id)) extSession().removeExtension(id)
    save()
    return
  }

  const compatError = checkCompat(entry.path)
  if (compatError) {
    entry.on = false
    entry.error = 'Incompatible - ' + compatError
    save()
    return
  }

  try {
    await loadExtension(entry.path)
    if (!list.includes(entry)) {
      if (extSession().getExtension(id)) extSession().removeExtension(id)
      return
    }
    entry.on = true
    entry.error = ''
  } catch (err) {
    entry.on = false
    entry.error = err.message
  }
  save()
}

// Toolbar holds up to 4 pinned extensions; the rest live behind the puzzle button
function pin(id) {
  const entry = list.find(x => x.id === id)
  if (!entry) return
  if (entry.pin || list.filter(x => x.pin).length < MAX_PINNED_EXTENSIONS) {
    entry.pin = !entry.pin
    save()
  }
}

function remove(id) {
  const entry = list.find(x => x.id === id)
  if (extSession().getExtension(id)) extSession().removeExtension(id)
  if (entry?.path?.startsWith(dir() + path.sep)) {
    try {
      fs.rmSync(entry.path, { recursive: true, force: true })
    } catch (err) {
      console.error('Failed to remove extension folder:', err.message)
    }
  }
  list = list.filter(x => x !== entry)
  save()
}

// Copy imported extensions so Chrome updating or uninstalling does not break ours
async function importExtensions(found) {
  if (!Array.isArray(found)) return []
  const errs = []

  for (const candidate of found) {
    if (!candidate?.id || !candidate.path) continue
    if (list.some(x => x.id === candidate.id)) continue

    const compatError = checkCompat(candidate.path)
    if (compatError) {
      errs.push('Incompatible - ' + compatError)
      continue
    }

    const dest = path.join(dir(), candidate.id)
    try {
      fs.cpSync(candidate.path, dest, { recursive: true })
      // Chrome's _metadata signature folder causes Electron to refuse loading the extension
      fs.rmSync(path.join(dest, '_metadata'), { recursive: true, force: true })
      const loadErr = await add(dest)
      if (loadErr) {
        errs.push(loadErr)
        fs.rmSync(dest, { recursive: true, force: true })
      }
    } catch (err) {
      errs.push(`${candidate.id}: ${err.message}`)
      try {
        fs.rmSync(dest, { recursive: true, force: true })
      } catch (cleanupErr) {
        console.error('Failed to clean up failed extension import:', cleanupErr.message)
      }
    }
  }

  return errs
}

module.exports = {
  start,
  list: () => list.map(info),
  add,
  toggle,
  pin,
  remove,
  import: importExtensions,
  checkCompat,
  dir,
}
