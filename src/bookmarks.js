const { app } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const MAX_MATCH_RESULTS = 3
const HTTP_URL_RE = /^https?:\/\//i

const file = () => path.join(app.getPath('userData'), 'bookmarks.json')
const stripScheme = url => String(url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
const isFolder = entry => Boolean(entry && (entry.kind === 'folder' || entry.url === '__FOLDER__'))

function normalizeFolder(entry) {
  const folder = String(entry.folder || entry.title || '').trim()
  if (!folder) return null
  return {
    kind: 'folder',
    title: String(entry.title || folder),
    folder,
  }
}

function normalizeImported(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (isFolder(entry)) return normalizeFolder(entry)
  if (!HTTP_URL_RE.test(entry.url || '')) return null
  return {
    url: entry.url,
    title: entry.title || entry.url,
    folder: entry.folder || '',
    icon: entry.icon || '',
  }
}

function bookmarkKey(entry) {
  return isFolder(entry) ? `folder:${entry.folder || ''}` : entry.url
}

function loadBookmarks() {
  let raw
  try {
    raw = fs.readFileSync(file(), 'utf8')
  } catch (err) {
    // Missing store file is expected on first boot
    if (err.code === 'ENOENT') return []
    console.error('Failed to read bookmarks file:', err.message)
    return []
  }

  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(entry => (isFolder(entry) ? normalizeFolder(entry) : entry))
      .filter(Boolean)
  } catch (err) {
    console.error('Failed to parse bookmarks file:', err.message)
    return []
  }
}

let list = loadBookmarks()
const save = () => put(file(), JSON.stringify(list))

function collectUnique(items, seen) {
  if (!Array.isArray(items)) return []
  const collected = []
  for (const item of items) {
    const normalized = normalizeImported(item)
    if (!normalized) continue
    const key = bookmarkKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    collected.push(normalized)
  }
  return collected
}

module.exports = {
  isFolder,
  // Return a shallow copy so callers sorting it do not mutate the backing list
  all: () => [...list],
  has: url => list.some(b => !isFolder(b) && b.url === url),
  reorder(url, before, folder) {
    const idx = list.findIndex(b => !isFolder(b) && b.url === url)
    if (idx < 0) return
    const [entry] = list.splice(idx, 1)
    if (folder !== undefined) entry.folder = folder
    const targetIdx = before ? list.findIndex(b => !isFolder(b) && b.url === before) : -1
    list.splice(targetIdx < 0 ? list.length : targetIdx, 0, entry)
    save()
  },
  toggle(url, title, icon, folder = '') {
    const idx = list.findIndex(b => !isFolder(b) && b.url === url)
    if (idx < 0) {
      list.push({ url, title: title || url, folder, icon })
    } else {
      list.splice(idx, 1)
    }
    save()
  },
  save(url, title, icon, folder = '') {
    const existing = list.find(b => !isFolder(b) && b.url === url)
    if (existing) {
      existing.title = title || url
      existing.folder = folder
      existing.icon = icon
    } else {
      list.push({ url, title: title || url, folder, icon })
    }
    save()
  },
  folders() {
    const out = []
    const seen = new Set()
    for (const b of list) {
      if (b.folder && !seen.has(b.folder)) {
        seen.add(b.folder)
        out.push(b.folder)
      }
    }
    return out
  },
  reorderFolder(name, beforeUrl, beforeFolder) {
    const inFolder = b => b.folder === name || b.folder?.startsWith(name + '/')
    const moved = list.filter(inFolder)
    if (!moved.length) return
    list = list.filter(b => !inFolder(b))

    let targetIndex = -1
    if (beforeUrl) {
      targetIndex = list.findIndex(b => (
        !isFolder(b) &&
        b.url === beforeUrl &&
        (beforeFolder == null || (b.folder || '') === (beforeFolder || ''))
      ))
    } else if (beforeFolder) {
      targetIndex = list.findIndex(b => (
        b.folder === beforeFolder || b.folder?.startsWith(beforeFolder + '/')
      ))
    }

    list.splice(targetIndex < 0 ? list.length : targetIndex, 0, ...moved)
    save()
  },
  icon(url, iconUrl) {
    const entry = list.find(b => !isFolder(b) && b.url === url)
    if (!entry || entry.icon === iconUrl) return false
    entry.icon = iconUrl
    save()
    return true
  },
  remove(url, folder) {
    list = list.filter(b => (
      isFolder(b) ||
      b.url !== url ||
      (folder !== undefined && (b.folder || '') !== (folder || ''))
    ))
    save()
  },
  move(url, folder) {
    const entry = list.find(b => !isFolder(b) && b.url === url)
    if (!entry) return
    entry.folder = folder || ''
    save()
  },
  add(items) {
    const seen = new Set(list.map(bookmarkKey))
    const fresh = collectUnique(items, seen)
    list.push(...fresh)
    save()
    return fresh.length
  },
  replace(items) {
    list = collectUnique(items, new Set())
    save()
    return list.length
  },
  match(query) {
    const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const firstWord = words[0]
    return list
      .filter(b => (
        !isFolder(b) &&
        words.every(w => (stripScheme(b.url) + ' ' + (b.title || '')).toLowerCase().includes(w))
      ))
      .sort((a, b) => (
        stripScheme(b.url).toLowerCase().startsWith(firstWord) -
        stripScheme(a.url).toLowerCase().startsWith(firstWord)
      ))
      .slice(0, MAX_MATCH_RESULTS)
  },
  createFolder(name) {
    const trimmed = String(name || '').trim()
    if (!trimmed) return 0
    if (list.some(b => isFolder(b) && b.folder === trimmed)) return 0
    list.push({ kind: 'folder', title: trimmed, folder: trimmed })
    save()
    return 1
  },
  // Drop the folder row while keeping its bookmarks at top level
  removeFolder(name) {
    const inFolder = b => b.folder === name || b.folder?.startsWith(name + '/')
    list = list.filter(b => !(isFolder(b) && inFolder(b)))
    for (const b of list) {
      if (inFolder(b)) b.folder = ''
    }
    save()
  },
}
