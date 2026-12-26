const fs = require('fs')
const path = require('path')

const CHROME_EXT_ID_RE = /^[a-p]{32}$/

// Read straight from Chrome's profile folder so it works while Chrome is open
const userDataRoot = () => path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'User Data')
const readJson = filePath => JSON.parse(fs.readFileSync(filePath, 'utf8'))

function profiles() {
  try {
    const infoCache = readJson(path.join(userDataRoot(), 'Local State'))?.profile?.info_cache
    if (!infoCache || typeof infoCache !== 'object') return []
    return Object.entries(infoCache).map(([dir, profile]) => ({ dir, name: profile.name }))
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Failed to read Chrome profiles:', err.message)
    }
    return []
  }
}

function bookmarks(dir) {
  if (!dir) return []
  const out = []

  function walk(node, folder) {
    if (node.type === 'url') {
      out.push({ url: node.url, title: node.name, folder })
      return
    }
    const nextFolder = folder ? `${folder}/${node.name}` : node.name
    for (const child of node.children || []) {
      walk(child, nextFolder)
    }
  }

  const roots = readJson(path.join(userDataRoot(), dir, 'Bookmarks'))?.roots || {}
  for (const root of Object.values(roots)) {
    if (root.children) walk(root, '')
  }
  return out
}

function extensions(dir) {
  if (!dir) return []
  const base = path.join(userDataRoot(), dir, 'Extensions')
  if (!fs.existsSync(base)) return []

  const out = []
  for (const id of fs.readdirSync(base)) {
    if (!CHROME_EXT_ID_RE.test(id)) continue

    const versions = fs.readdirSync(path.join(base, id))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    const latest = versions.at(-1)
    if (!latest) continue

    const extPath = path.join(base, id, latest)
    try {
      const manifest = readJson(path.join(extPath, 'manifest.json'))
      if (!manifest.theme) out.push({ id, path: extPath })
    } catch (err) {
      // Half-uninstalled extensions leave empty or manifest-less version folders
      if (err.code !== 'ENOENT') {
        console.error(`Failed to read Chrome extension manifest (${id}):`, err.message)
      }
    }
  }
  return out
}

module.exports = { profiles, bookmarks, extensions }
