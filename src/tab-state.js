const MAX_TABS = 100
const MAX_TITLE_LEN = 500
const MAX_HISTORY_ENTRIES = 200
const DEFAULT_CLOSED_LIMIT = 50
const MAX_TAB_MATCHES = 8
const BYTES_PER_KB = 1024

const validUrl = value => /^(https?:\/\/|qat:\/\/|about:blank$)/i.test(value || '')
const cleanUrl = value => (validUrl(value) ? value : 'about:blank')
const normalizeGroups = groups => (groups && typeof groups === 'object' && !Array.isArray(groups) ? groups : {})

function historyOf(tab) {
  try {
    const nav = tab.view?.webContents.navigationHistory
    if (nav) return { entries: nav.getAllEntries(), index: nav.getActiveIndex() }
  } catch {
    // webContents may already be destroyed when snapshotting closing tabs
  }
  return tab.hist || null
}

function normalizeTab(tab, url, hist) {
  return {
    url,
    title: String(tab.title || 'New Tab').slice(0, MAX_TITLE_LEN),
    favicon: String(tab.favicon || ''),
    pinned: !!tab.pinned,
    muted: !!tab.muted,
    groupId: String(tab.groupId || ''),
    workspaceId: String(tab.workspaceId || 'default'),
    hist,
  }
}

function tabSnapshot(tab) {
  if (!tab || tab.incog) return null
  return normalizeTab(tab, cleanUrl(tab.url), historyOf(tab))
}

function sessionData(tabs, activeId, groups = {}) {
  const tabList = [...tabs]
  const states = tabList.map(tabSnapshot).filter(Boolean).slice(0, MAX_TABS)
  const activeIndex = tabList.filter(t => !t.incog).findIndex(t => t.id === activeId)
  return {
    version: 1,
    active: Math.max(0, activeIndex),
    tabs: states,
    groups: normalizeGroups(groups),
  }
}

function cleanHistory(hist) {
  if (!hist || !Array.isArray(hist.entries)) return null
  const entries = hist.entries
    .slice(-MAX_HISTORY_ENTRIES)
    .filter(e => e && validUrl(e.url))
    .map(e => ({ ...e, url: e.url }))
  if (!entries.length) return null
  const index = Number.isInteger(hist.index) ? hist.index : entries.length - 1
  return { entries, index: Math.max(0, Math.min(entries.length - 1, index)) }
}

function parseSession(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    const rawTabs = Array.isArray(parsed?.tabs) ? parsed.tabs : []
    const tabs = rawTabs
      .slice(0, MAX_TABS)
      .filter(t => t && validUrl(t.url))
      .map(t => normalizeTab(t, t.url, cleanHistory(t.hist)))
    const active = Number.isInteger(parsed?.active) ? parsed.active : 0
    return {
      version: 1,
      active: Math.max(0, Math.min(tabs.length - 1, active)),
      tabs,
      groups: normalizeGroups(parsed?.groups),
    }
  } catch {
    return { version: 1, active: 0, tabs: [], groups: {} }
  }
}

class ClosedTabs {
  constructor(limit = DEFAULT_CLOSED_LIMIT) {
    this.limit = limit
    this.items = []
  }

  push(tab) {
    const state = tabSnapshot(tab)
    if (!state) return
    this.items.push({ state, id: tab.id })
    this.items = this.items.slice(-this.limit)
  }

  pop() {
    const entry = this.items.pop()
    return entry ? { ...entry.state, id: entry.id } : null
  }
}

function closeRight(ids, id) {
  const idx = ids.indexOf(id)
  if (idx < 0) return []
  return ids.slice(idx + 1).filter(x => x !== id)
}

const closeOthers = (ids, id) => ids.filter(x => x !== id)
const orderPinned = tabs => [...tabs].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))

function matchTabs(tabs, query) {
  const m = String(query || '').match(/^\s*tab:\s*(.*)$/i)
  if (!m) return []
  const words = m[1].toLowerCase().split(/\s+/).filter(Boolean)
  return tabs
    .filter(t => words.every(w => `${t.title} ${t.url}`.toLowerCase().includes(w)))
    .slice(0, MAX_TAB_MATCHES)
    .map(t => ({ kind: 'tab', tabId: t.id, title: t.title || t.url, text: t.url, url: t.url }))
}

function memoryByProcess(metrics) {
  const out = new Map()
  for (const metric of metrics || []) {
    if (Number.isFinite(metric.memory?.privateBytes)) {
      out.set(metric.pid, Math.round(metric.memory.privateBytes / BYTES_PER_KB))
    }
  }
  return out
}

module.exports = {
  tabSnapshot,
  sessionData,
  parseSession,
  ClosedTabs,
  closeRight,
  closeOthers,
  orderPinned,
  matchTabs,
  memoryByProcess,
}
