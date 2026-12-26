const { app } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const file = () => path.join(app.getPath('userData'), 'bookmarks.json')
let list = []
try { list = JSON.parse(fs.readFileSync(file(), 'utf8')) } catch {}
const save = () => put(file(), JSON.stringify(list))
const strip = u => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

module.exports = {
  all: () => [...list], // copy, so a caller sorting it can't reorder the real thing
  has: u => list.some(b => b.url === u),
  reorder(url, before, folder) { // splice dragged row into drop position
    const i = list.findIndex(b => b.url === url)
    if (i < 0) return
    const [b] = list.splice(i, 1)
    if (folder !== undefined) b.folder = folder
    const j = before ? list.findIndex(x => x.url === before) : -1
    list.splice(j < 0 ? list.length : j, 0, b)
    save()
  },
  toggle(url, title, icon, folder = '') {
    const i = list.findIndex(b => b.url === url)
    if (i < 0) list.push({ url, title: title || url, folder, icon })
    else list.splice(i, 1)
    save()
  },
  save(url, title, icon, folder = '') {
    const b = list.find(x => x.url === url)
    if (b) { b.title = title || url; b.folder = folder; b.icon = icon }
    else list.push({ url, title: title || url, folder, icon })
    save()
  },
  folders() {
    const out = [], seen = new Set()
    for (const b of list) if (b.folder && !seen.has(b.folder) && seen.add(b.folder)) out.push(b.folder)
    return out
  },
  reorderFolder(name, beforeUrl, beforeFolder) {
    const inF = b => b.folder === name || b.folder?.startsWith(name + '/')
    const moved = list.filter(inF)
    if (!moved.length) return
    list = list.filter(b => !inF(b))
    const j = beforeUrl ? list.findIndex(b => b.url === beforeUrl && (beforeFolder === undefined || b.folder === beforeFolder)) : beforeFolder ? list.findIndex(b => b.folder === beforeFolder || b.folder?.startsWith(beforeFolder + '/')) : -1
    list.splice(j < 0 ? list.length : j, 0, ...moved)
    save()
  },
  icon(url, f) { const b = list.find(x => x.url === url); if (!b || b.icon === f) return false; b.icon = f; save(); return true },
  remove(url, folder) { list = list.filter(b => b.url !== url || (folder !== undefined && (b.folder || '') !== (folder || ''))); save() },
  move(url, folder) { const b = list.find(x => x.url === url); if (b) { b.folder = folder || ''; save() } },
  add(items) {
    const bookmarkKey = item => (item.url === '__FOLDER__' ? '__FOLDER__:' + (item.folder || '') : item.url)
    const seen = new Set(list.map(bookmarkKey))
    const fresh = []
    for (const item of items) {
      if (!item) continue
      const isValid = item.url === '__FOLDER__' || /^https?:\/\//i.test(item.url || '')
      const key = bookmarkKey(item)
      if (!isValid || seen.has(key)) continue
      seen.add(key)
      fresh.push({ url: item.url, title: item.title || item.url, folder: item.folder || '', icon: item.icon || '' })
    }
    list.push(...fresh)
    save()
    return fresh.length
  },
  replace(items) {
    const bookmarkKey = item => (item.url === '__FOLDER__' ? '__FOLDER__:' + (item.folder || '') : item.url)
    const seen = new Set()
    const nextList = []
    for (const item of items) {
      if (!item) continue
      const isValid = item.url === '__FOLDER__' || /^https?:\/\//i.test(item.url || '')
      const key = bookmarkKey(item)
      if (!isValid || seen.has(key)) continue
      seen.add(key)
      nextList.push({ url: item.url, title: item.title || item.url, folder: item.folder || '', icon: item.icon || '' })
    }
    list = nextList
    save()
    return list.length
  },
  match(q) {
    const words = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return list.filter(b => b.url !== '__FOLDER__' && words.every(w => (strip(b.url) + ' ' + (b.title || '')).toLowerCase().includes(w))) // folder rows are not places to go
      .sort((a, b) => strip(b.url).toLowerCase().startsWith(words[0]) - strip(a.url).toLowerCase().startsWith(words[0])).slice(0, 3)
  },
  createFolder(name) {
    name = (name || '').trim()
    if (!name) return 0
    if (list.some(b => b.folder === name && b.url === '__FOLDER__')) return 0
    list.push({ url: '__FOLDER__', title: name, folder: name, icon: '' })
    save()
    return 1
  },
  removeFolder(name) { // the folder row goes, its bookmarks stay and drop back to the top level
    const sub = b => b.folder === name || b.folder?.startsWith(name + '/')
    list = list.filter(b => !(b.url === '__FOLDER__' && sub(b)))
    list.forEach(b => { if (sub(b)) b.folder = '' })
    save()
  },
}
