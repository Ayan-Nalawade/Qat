const validUrl = value => /^(https?:\/\/|qat:\/\/|about:blank$)/i.test(value || '')
const cleanUrl = value => validUrl(value) ? value : 'about:blank'

function historyOf(tab) {
  try {
    const h = tab.view?.webContents.navigationHistory
    if (h) return { entries: h.getAllEntries(), index: h.getActiveIndex() }
  } catch {}
  return tab.hist || null
}

function tabSnapshot(tab) {
  if (!tab || tab.incog) return null
  return { url: cleanUrl(tab.url), title: String(tab.title || 'New Tab').slice(0, 500), favicon: String(tab.favicon || ''), pinned: !!tab.pinned, muted: !!tab.muted, groupId: String(tab.groupId || ''), workspaceId: String(tab.workspaceId || 'default'), hist: historyOf(tab) }
}

function sessionData(tabs, activeId, groups = {}) {
  const states = [...tabs].map(tabSnapshot).filter(Boolean).slice(0, 100)
  const activeIndex = [...tabs].filter(t => !t.incog).findIndex(t => t.id === activeId)
  const validGroups = groups && typeof groups === 'object' && !Array.isArray(groups) ? groups : {}
  return { version: 1, active: Math.max(0, activeIndex), tabs: states, groups: validGroups }
}

function cleanHistory(hist) {
  if (!hist || !Array.isArray(hist.entries)) return null
  const entries = hist.entries.slice(-200).filter(e => e && validUrl(e.url)).map(e => ({ ...e, url: e.url }))
  if (!entries.length) return null
  return { entries, index: Math.max(0, Math.min(entries.length - 1, Number.isInteger(hist.index) ? hist.index : entries.length - 1)) }
}

function parseSession(raw) {
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw
    const tabs = (Array.isArray(data?.tabs) ? data.tabs : []).slice(0, 100).filter(t => t && validUrl(t.url)).map(t => ({
      url: t.url, title: String(t.title || 'New Tab').slice(0, 500), favicon: String(t.favicon || ''), pinned: !!t.pinned, muted: !!t.muted, groupId: String(t.groupId || ''), workspaceId: String(t.workspaceId || 'default'), hist: cleanHistory(t.hist),
    }))
    const groups = data?.groups && typeof data.groups === 'object' && !Array.isArray(data.groups) ? data.groups : {}
    return { version: 1, active: Math.max(0, Math.min(tabs.length - 1, Number.isInteger(data?.active) ? data.active : 0)), tabs, groups }
  } catch { return { version: 1, active: 0, tabs: [], groups: {} } }
}

class ClosedTabs {
  constructor(limit = 50) { this.limit = limit; this.items = [] }
  push(tab) { const state = tabSnapshot(tab); if (state) { this.items.push({ state, id: tab.id }); this.items = this.items.slice(-this.limit) } }
  pop() { const item = this.items.pop(); return item ? { ...item.state, id: item.id } : null }
}

const closeRight = (ids, id) => ids.slice(ids.indexOf(id) + 1).filter(x => x !== id && ids.indexOf(id) >= 0)
const closeOthers = (ids, id) => ids.filter(x => x !== id)
const orderPinned = tabs => [...tabs].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))

function matchTabs(tabs, query) {
  const m = String(query || '').match(/^\s*tab:\s*(.*)$/i)
  if (!m) return []
  const words = m[1].toLowerCase().split(/\s+/).filter(Boolean)
  return tabs.filter(t => words.every(w => `${t.title} ${t.url}`.toLowerCase().includes(w))).slice(0, 8).map(t => ({ kind: 'tab', tabId: t.id, title: t.title || t.url, text: t.url, url: t.url }))
}

function memoryByProcess(metrics) {
  const out = new Map()
  for (const metric of metrics || []) if (Number.isFinite(metric.memory?.privateBytes)) out.set(metric.pid, Math.round(metric.memory.privateBytes / 1024))
  return out
}

module.exports = { tabSnapshot, sessionData, parseSession, ClosedTabs, closeRight, closeOthers, orderPinned, matchTabs, memoryByProcess }
