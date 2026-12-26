const { WebContentsView, session } = require('electron')

const BG_PARTITION = 'qat-web-bg'
const IDLE_CLOSE_MS = 60000
const LOAD_TIMEOUT_MS = 15000
const GOOGLE_SETTLE_MS = 300
const DDG_SETTLE_MS = 100
const READ_SETTLE_MS = 900
const READ_CHUNK_CHARS = 12000
const MAX_RESULTS = 8
const SNIPPET_MAX_CHARS = 320
const ANSWER_MAX_CHARS = 600
const MIN_MAIN_TEXT_CHARS = 600

let view = null
let idleTimer = null
let downloadHooked = false
let lastReadUrl = ''
let queue = Promise.resolve()

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function enqueue(fn, signal) {
  const run = async () => {
    if (signal?.aborted) throw new Error('Stopped')
    return fn()
  }
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

function page() {
  clearTimeout(idleTimer)
  // Free the background renderer a minute after the last lookup
  idleTimer = setTimeout(close, IDLE_CLOSE_MS)
  if (view && !view.webContents.isDestroyed()) return view.webContents

  const bgSession = session.fromPartition(BG_PARTITION)
  view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      partition: BG_PARTITION,
      backgroundThrottling: false,
      images: false,
      spellcheck: false,
    },
  })
  const contents = view.webContents
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (!downloadHooked) {
    bgSession.on('will-download', (event, item, from) => {
      if (from === view?.webContents) item.cancel()
    })
    downloadHooked = true
  }
  return contents
}

function close() {
  if (view && !view.webContents.isDestroyed()) {
    view.webContents.close()
  }
  view = null
}

async function load(url, signal, settleMs) {
  if (signal?.aborted) throw new Error('Stopped')
  const contents = page()
  const onAbort = () => {
    if (!contents.isDestroyed()) contents.stop()
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const loadPromise = contents.loadURL(url).catch(err => {
      if (!/ERR_ABORTED/.test(err.message)) {
        throw new Error('Could not open ' + url + ' (' + err.message.split(' loading')[0] + ')')
      }
    })
    await Promise.race([loadPromise, sleep(LOAD_TIMEOUT_MS)])
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  if (signal?.aborted) throw new Error('Stopped')
  await sleep(settleMs)
  return contents
}

const GOOGLE_SCRAPE = `(() => {
  const out = []
  const seen = new Set()
  for (const heading of document.querySelectorAll('#search a h3, #rso a h3')) {
    const link = heading.closest('a')
    if (!link || !/^https?:/.test(link.href) || /(^|\\.)google\\./.test(new URL(link.href).hostname) || seen.has(link.href)) continue
    seen.add(link.href)
    const box = link.closest('.MjjYud, .g, [data-hveid]') || link.parentElement
    const snippet = (box.innerText || '').replace(heading.innerText, '').replace(/\\s+/g, ' ').trim().slice(0, ${SNIPPET_MAX_CHARS})
    out.push({ t: heading.innerText.trim(), u: link.href, s: snippet })
    if (out.length === ${MAX_RESULTS}) break
  }
  const ans = document.querySelector('.kno-rdesc, .hgKElc, .IZ6rdc, .Z0LcW, [data-attrid="wa:/description"], #wob_wc')
  return { ans: ans ? ans.innerText.replace(/\\s+/g, ' ').trim().slice(0, ${ANSWER_MAX_CHARS}) : '', out }
})()`

const DDG_SCRAPE = `({
  ans: '',
  out: [...document.querySelectorAll('.result')].map(row => {
    const link = row.querySelector('.result__a')
    if (!link) return null
    let href = link.href
    try {
      href = new URL(href).searchParams.get('uddg') || href
    } catch {}
    return {
      t: link.innerText.trim(),
      u: href,
      s: (row.querySelector('.result__snippet')?.innerText || '').trim(),
    }
  }).filter(Boolean).slice(0, ${MAX_RESULTS}),
})`

const READ_PAGE_SCRAPE = `(() => {
  const main = document.querySelector('main, article, [role=main]')
  const body = document.body?.innerText || ''
  return main && main.innerText.length > ${MIN_MAIN_TEXT_CHARS} ? main.innerText : body
})()`

async function search(query, signal) {
  const cleanQuery = String(query || '').trim()
  if (!cleanQuery) throw new Error('Give a search query')

  let contents = await load('https://www.google.com/search?hl=en&q=' + encodeURIComponent(cleanQuery), signal, GOOGLE_SETTLE_MS)
  let res = /\/sorry\/|consent\./.test(contents.getURL()) ? null : await contents.executeJavaScript(GOOGLE_SCRAPE)

  // Fall back to DuckDuckGo when Google serves a consent or captcha gate
  if (!res?.out.length) {
    contents = await load('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(cleanQuery), signal, DDG_SETTLE_MS)
    res = await contents.executeJavaScript(DDG_SCRAPE)
  }

  if (!res?.out?.length) return 'No results for "' + cleanQuery + '".'
  const header = res.ans ? 'Quick answer: ' + res.ans + '\n\n' : ''
  return header + res.out.map((entry, i) => `${i + 1}. ${entry.t}\n${entry.u}\n${entry.s}`).join('\n\n')
}

async function read(url, offset, signal) {
  let targetUrl = String(url || '').trim()
  if (!targetUrl) throw new Error('Give a URL to read')
  if (!/^https?:\/\//i.test(targetUrl)) {
    if (/^[a-z][\w+.-]*:/i.test(targetUrl) && !/^[\w.-]+:\d/.test(targetUrl)) {
      throw new Error('I can only read http and https pages')
    }
    targetUrl = 'https://' + targetUrl
  }

  const start = Math.max(0, Math.floor(Number(offset) || 0))
  const reuseLoaded = start > 0 && lastReadUrl === targetUrl && view && !view.webContents.isDestroyed()
  const contents = reuseLoaded ? page() : await load(targetUrl, signal, READ_SETTLE_MS)
  if (signal?.aborted) throw new Error('Stopped')
  lastReadUrl = targetUrl

  const rawText = await contents.executeJavaScript(READ_PAGE_SCRAPE)
  const text = rawText.replace(/\n{3,}/g, '\n\n')
  if (!text.trim()) return 'The page at ' + contents.getURL() + ' has no readable text.'
  const end = Math.min(text.length, start + READ_CHUNK_CHARS)
  return `${contents.getTitle()} (${contents.getURL()})\nchars ${start}-${end} of ${text.length}:\n` + text.slice(start, end)
}

module.exports = {
  search: (query, signal) => enqueue(() => search(query, signal), signal),
  read: (url, offset, signal) => enqueue(() => read(url, offset, signal), signal),
  close,
  flush: () => {
    clearTimeout(idleTimer)
    close()
  },
}
