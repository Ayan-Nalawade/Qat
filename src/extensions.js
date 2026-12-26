const { app, session } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const dir = () => path.join(app.getPath('userData'), 'extensions')
const file = () => path.join(app.getPath('userData'), 'extensions.json')
let list = []
try { list = JSON.parse(fs.readFileSync(file(), 'utf8')) } catch {}
const save = () => put(file(), JSON.stringify(list, null, 2))
const ext = () => session.defaultSession.extensions
const load = p => ext().loadExtension(p, { allowFileAccess: true })

function manifestOf(e) { // live from the loaded extension, so an extension that updated in place shows its new name and version
  try { const m = ext().getExtension(e.id)?.manifest; if (m) return m } catch {}
  try { return JSON.parse(fs.readFileSync(path.join(e.path, 'manifest.json'), 'utf8')) } catch { return e.manifest || {} }
}

function info(e) {
  const m = manifestOf(e), page = p => p && 'chrome-extension://' + e.id + '/' + p.replace(/^\//, '')
  let msgs = {}
  try { msgs = JSON.parse(fs.readFileSync(path.join(e.path, '_locales', m.default_locale, 'messages.json'), 'utf8')) } catch {}
  const t = s => (s || '').replace(/__MSG_(\w+)__/g, (x, k) => Object.entries(msgs).find(([n]) => n.toLowerCase() === k.toLowerCase())?.[1]?.message || '')
  const icon = Object.entries(m.icons || {}).sort((a, b) => b[0] - a[0])[0]?.[1]
  let img = ''
  try { img = icon && 'data:image/png;base64,' + fs.readFileSync(path.join(e.path, icon)).toString('base64') } catch {}
  return { id: e.id, name: t(m.name), version: m.version, description: t(m.description), on: e.on, pin: !!e.pin, error: e.error || '', icon: img, popup: page((m.action || m.browser_action)?.default_popup), options: page(m.options_ui?.page || m.options_page) }
}

const BAD_KEYS = ['app', 'side_panel', 'tts_engine', 'file_browser_handlers', 'input_components', 'chrome_url_overrides']
const BAD_PERMS = new Set(['sidePanel', 'nativeMessaging', 'offscreen', 'vpnProvider', 'fileSystemProvider', 'platformKeys', 'certificateProvider', 'documentScan', 'enterprise.platformKeys', 'enterprise.deviceAttributes', 'enterprise.hardwarePlatform'])

function checkCompat(p) {
  let m
  try { m = JSON.parse(fs.readFileSync(path.join(p, 'manifest.json'), 'utf8')) } catch { return 'missing or invalid manifest.json' }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'missing or invalid manifest.json'
  const label = m.name && !/^__MSG_/.test(m.name) ? m.name : path.basename(String(p))
  if (m.manifest_version !== 2 && m.manifest_version !== 3) return `${label}: unsupported manifest version (${m.manifest_version})`
  if (m.minimum_chrome_version && process.versions.chrome) {
    const requiredParts = String(m.minimum_chrome_version).split('.').map(part => parseInt(part, 10) || 0)
    const currentParts = String(process.versions.chrome).split('.').map(part => parseInt(part, 10) || 0)
    const length = Math.max(requiredParts.length, currentParts.length)
    for (let index = 0; index < length; index++) {
      const requiredPart = requiredParts[index] || 0
      const currentPart = currentParts[index] || 0
      if (requiredPart !== currentPart) {
        if (requiredPart > currentPart) {
          return `${label}: requires Chrome ${m.minimum_chrome_version} (Qat has ${process.versions.chrome})`
        }
        break
      }
    }
  }
  const badKey = BAD_KEYS.find(k => m[k] && (typeof m[k] !== 'object' || Object.keys(m[k]).length > 0))
  if (badKey) return `${label}: uses unsupported feature "${badKey}"`
  const badPerm = (Array.isArray(m.permissions) ? m.permissions : []).find(x => typeof x === 'string' && BAD_PERMS.has(x))
  if (badPerm) return `${label}: requires unsupported permission "${badPerm}"`
  return null
}

async function add(p) {
  if (!p) return 'No folder selected'
  const bad = checkCompat(p)
  if (bad) return 'Incompatible - ' + bad
  try {
    const e = await load(p), prev = list.find(x => x.id === e.id)
    list = list.filter(x => x.id !== e.id)
    list.push({ id: e.id, path: p, on: true, pin: prev ? !!prev.pin : list.filter(x => x.pin).length < 4 }) // the manifest is read live from the loaded extension, a stored copy went stale after updates
    save()
    return null
  } catch (err) { return path.basename(String(p)) + ': ' + err.message }
}

module.exports = {
  // partial MV2/MV3 support: show load errors instead of blocking startup
  start: () => Promise.all(list.filter(e => e.on).map(e => load(e.path).then(() => { e.error = '' }, err => { e.on = false; e.error = err.message; save() }))),
  list: () => list.map(info),
  add,
  async toggle(id) {
    const e = list.find(x => x.id === id)
    if (!e) return
    if (e.on) {
      e.on = false
      // a broken extension is not loaded in the session, and removeExtension throws for it, so only remove what is there
      if (ext().getExtension(id)) ext().removeExtension(id)
    } else {
      const compatError = checkCompat(e.path)
      if (compatError) {
        e.on = false
        e.error = 'Incompatible - ' + compatError
        save()
        return
      }
      try { await load(e.path); if (!list.includes(e)) { if (ext().getExtension(id)) ext().removeExtension(id); return } e.on = true; e.error = '' }
      catch (err) { e.on = false; e.error = err.message }
    }
    save()
  },
  pin(id) { // the toolbar holds 4, the rest live behind the puzzle button
    const e = list.find(x => x.id === id)
    if (!e) return
    if (e.pin || list.filter(x => x.pin).length < 4) { e.pin = !e.pin; save() }
  },
  remove(id) {
    const e = list.find(x => x.id === id)
    if (ext().getExtension(id)) ext().removeExtension(id)
    if (e?.path?.startsWith(dir() + path.sep)) try { fs.rmSync(e.path, { recursive: true, force: true }) } catch {}
    list = list.filter(x => x !== e)
    save()
  },
  async import(found) { // copied so chrome updating or uninstalling it doesn't break ours
    const errs = []
    for (const f of found) {
      if (list.some(x => x.id === f.id)) continue
      const bad = checkCompat(f.path)
      if (bad) { errs.push('Incompatible - ' + bad); continue }
      const to = path.join(dir(), f.id)
      try {
        fs.cpSync(f.path, to, { recursive: true })
        fs.rmSync(path.join(to, '_metadata'), { recursive: true, force: true }) // chrome's signature folder, electron refuses to load with it
        const err = await add(to)
        if (err) { errs.push(err); fs.rmSync(to, { recursive: true, force: true }) }
      } catch (err) { errs.push(f.id + ': ' + err.message); try { fs.rmSync(to, { recursive: true, force: true }) } catch {} }
    }
    return errs
  },
  checkCompat,
  dir,
}
