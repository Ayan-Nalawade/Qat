const { app } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS
const MAX_HISTORY_ENTRIES = 5000
const FLUSH_DELAY_MS = 4000
const TYPED_VISIT_WEIGHT = 3
const PREFIX_SCORE_MULTIPLIER = 3
const MAX_MATCH_ITEMS = 5
const HTTP_URL_RE = /^https?:/

const file = () => path.join(app.getPath('userData'), 'history.json')
const stripScheme = url => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
// Typed navigations carry more weight and scores halve after a week
const scoreEntry = entry => (entry.n + TYPED_VISIT_WEIGHT * (entry.k || 0)) / (1 + (Date.now() - entry.v) / WEEK_MS)

function loadHistory() {
  let raw
  try {
    raw = fs.readFileSync(file(), 'utf8')
  } catch (err) {
    // Missing store file is expected on first boot
    if (err.code === 'ENOENT') return new Map()
    console.error('Failed to read history file:', err.message)
    return new Map()
  }

  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Map()
    return new Map(parsed.map(entry => [entry.u, entry]))
  } catch (err) {
    console.error('Failed to parse history file:', err.message)
    return new Map()
  }
}

let entries = loadHistory()
let flushTimer = null

function flush() {
  if (!flushTimer) return
  clearTimeout(flushTimer)
  flushTimer = null
  const recent = [...entries.values()]
    .sort((a, b) => b.v - a.v)
    .slice(0, MAX_HISTORY_ENTRIES)
  entries = new Map(recent.map(entry => [entry.u, entry]))
  put(file(), JSON.stringify(recent))
}

function scheduleSave() {
  clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, FLUSH_DELAY_MS)
}

module.exports = {
  flush,
  visit(url, typed) {
    if (typeof url !== 'string' || !HTTP_URL_RE.test(url)) return
    const entry = entries.get(url) || { u: url, t: '', n: 0 }
    entry.n += 1
    entry.v = Date.now()
    if (typed) entry.k = (entry.k || 0) + 1
    entries.set(url, entry)
    scheduleSave()
  },
  title(url, title) {
    const entry = entries.get(url)
    if (!entry || !title) return
    entry.t = title
    scheduleSave()
  },
  icon(url, iconUrl) {
    const entry = entries.get(url)
    if (!entry || !iconUrl || entry.f === iconUrl) return
    entry.f = iconUrl
    scheduleSave()
  },
  list: () => [...entries.values()]
    .sort((a, b) => b.v - a.v)
    .map(e => ({ url: e.u, title: e.t, icon: e.f || '', at: e.v, visits: e.n })),
  remove(urls) {
    if (!urls) return
    for (const url of [].concat(urls)) {
      entries.delete(url)
    }
    scheduleSave()
    flush()
  },
  clear(sinceMs) {
    const windowMs = Number(sinceMs)
    if (windowMs > 0) {
      const cutoff = Date.now() - windowMs
      for (const [url, entry] of entries) {
        if (entry.v >= cutoff) entries.delete(url)
      }
    } else {
      entries.clear()
    }
    scheduleSave()
    flush()
  },
  prune(days) {
    const ageDays = Number(days)
    if (!Number.isFinite(ageDays) || ageDays < 1) return 0
    const cutoff = Date.now() - ageDays * DAY_MS
    let removed = 0
    for (const [url, entry] of entries) {
      if (entry.v < cutoff) {
        entries.delete(url)
        removed += 1
      }
    }
    if (removed) {
      scheduleSave()
      flush()
    }
    return removed
  },
  // Inline completion matches a visited host first, or a full URL once typed past the host
  match(query) {
    const normalized = String(query || '').trim().toLowerCase()
    if (!normalized) return { inline: '', items: [] }

    const words = normalized.split(/\s+/)
    const hosts = new Map()
    const matches = []
    const bareQuery = normalized.replace(/^www\./, '')

    for (const entry of entries.values()) {
      const stripped = stripScheme(entry.u).toLowerCase()
      const host = stripped.split('/')[0]
      const sc = scoreEntry(entry)
      if (!/\s/.test(normalized) && host.startsWith(bareQuery)) {
        hosts.set(host, (hosts.get(host) || 0) + sc)
      }
      const haystack = stripped + ' ' + (entry.t || '').toLowerCase()
      if (words.every(w => haystack.includes(w))) {
        matches.push({
          entry,
          sc: sc * (stripped.startsWith(normalized) ? PREFIX_SCORE_MULTIPLIER : 1),
        })
      }
    }

    matches.sort((a, b) => b.sc - a.sc)
    let inline = [...hosts].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    // Hosts are stored without www, so restore it before the length check drops the match
    if (inline && normalized.startsWith('www.')) {
      inline = 'www.' + inline
    }
    if (!inline || normalized.length > inline.length) {
      inline = matches
        .map(m => stripScheme(m.entry.u).toLowerCase())
        .find(s => s.startsWith(bareQuery)) || ''
    }

    return {
      inline,
      items: matches.slice(0, MAX_MATCH_ITEMS).map(({ entry }) => ({ url: entry.u, title: entry.t })),
    }
  },
}
