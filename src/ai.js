const { app, safeStorage } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')
const scamModel = require('./scam-model')
const { run } = require('./agent')

const MAX_PDF_CHARS = 150000
const ASK_TIMEOUT_MS = 60000
const ASK_TEMPERATURE = 0
const ASK_MAX_TOKENS = 1500
const ERR_BODY_PREVIEW_CHARS = 200

const PROVIDERS = {
  nvidia: { name: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1', model: 'meta/llama-3.3-70b-instruct' },
  openrouter: {
    name: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    model: 'openrouter/auto',
    headers: { 'HTTP-Referer': 'https://github.com/Ayan-Nalawade/Qat', 'X-Title': 'Qat' },
  },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { name: 'Custom / Ollama', base: 'http://localhost:11434/v1', model: 'llama3.2' },
}

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('ai settings read: ' + err.message)
    return {}
  }
}

function lockKey(key) {
  if (!safeStorage.isEncryptionAvailable()) return { key }
  return { key: safeStorage.encryptString(key).toString('base64'), enc: true }
}

function unlockKey(entry) {
  if (!entry?.key) return ''
  try {
    return entry.enc ? safeStorage.decryptString(Buffer.from(entry.key, 'base64')) : entry.key
  } catch (err) {
    console.warn('ai key decrypt: ' + err.message)
    return ''
  }
}

function conf(id) {
  const saved = readSettings().providers?.[id] || {}
  const def = PROVIDERS[id] || PROVIDERS.nvidia
  return { base: saved.base || def.base, model: saved.model || def.model, key: unlockKey(saved) }
}

function pub() {
  const providers = {}
  const cur = readSettings().provider
  for (const id in PROVIDERS) {
    const c = conf(id)
    providers[id] = {
      name: PROVIDERS[id].name,
      defBase: PROVIDERS[id].base,
      base: c.base,
      model: c.model,
      hasKey: !!c.key,
    }
  }
  return { provider: PROVIDERS[cur] ? cur : 'nvidia', providers, version: app.getVersion() }
}

function headers(id, c) {
  return {
    'Content-Type': 'application/json',
    ...(c.key && { Authorization: 'Bearer ' + c.key }),
    ...PROVIDERS[id]?.headers,
  }
}

function setup(ipcMain, ui, browser) {
  const runs = new Map()
  // New chat waits for stopped run overlay cleanup so it won't wipe new refs
  let lastRun = Promise.resolve()

  const uis = () => [].concat(ui()).filter(w => w && !w.isDestroyed())
  const isAuthorized = event => uis().includes(event.sender) || !!event.senderFrame?.url.startsWith('qat://')
  const handle = (ch, fn) => ipcMain.handle(ch, (event, ...args) => (isAuthorized(event) ? fn(event, ...args) : undefined))
  const on = (ch, fn) => ipcMain.on(ch, (event, ...args) => { if (isAuthorized(event)) fn(event, ...args) })
  const notifyChanged = () => {
    const state = pub()
    uis().forEach(w => w.send('ai:changed', state))
    return state
  }

  handle('ai:settings', () => pub())

  handle('ai:pdf', async (event, bytes) => {
    if (!bytes || typeof bytes.byteLength !== 'number') throw new Error('Invalid PDF data')
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true })
    const doc = await task.promise
    let text = ''
    let pages = 0
    try {
      for (let i = 1; i <= doc.numPages && text.length < MAX_PDF_CHARS; i++) {
        const page = await doc.getPage(i)
        const content = await page.getTextContent()
        text += content.items.map(it => it.str + (it.hasEOL ? '\n' : '')).join('') + '\n\n'
      }
      pages = doc.numPages
    } finally {
      task.destroy()
    }
    return { text: text.trim(), pages }
  })

  handle('ai:pick', (event, payload) => {
    const { provider, model } = payload || {}
    if (!PROVIDERS[provider] || typeof model !== 'string') return pub()
    const settings = readSettings()
    settings.provider = provider
    settings.providers = { ...settings.providers, [provider]: { ...settings.providers?.[provider], model } }
    put(settingsFile(), JSON.stringify(settings, null, 2))
    return notifyChanged()
  })

  handle('ai:save', (event, payload) => {
    const { provider, id, base, model, key } = payload || {}
    const def = PROVIDERS[id]
    if (!def) return notifyChanged()
    const settings = readSettings()
    const old = settings.providers?.[id] || {}
    // Editing an inactive card must not clear the active provider
    if (provider && PROVIDERS[provider]) settings.provider = provider
    settings.providers ||= {}
    const keyFields = key === null ? {} : key ? lockKey(String(key)) : { key: old.key, enc: old.enc }
    settings.providers[id] = {
      base: String(base || '').trim().replace(/\/+$/, '') || def.base,
      model: String(model || '').trim() || def.model,
      ...keyFields,
    }
    put(settingsFile(), JSON.stringify(settings, null, 2))
    return notifyChanged()
  })

  handle('ai:models', async (event, id) => {
    if (!PROVIDERS[id]) throw new Error('Unknown provider')
    const c = conf(id)
    let resp
    try {
      resp = await fetch(c.base + '/models', { headers: headers(id, c) })
    } catch {
      throw new Error('Could not reach ' + c.base)
    }
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ${(await resp.text()).slice(0, ERR_BODY_PREVIEW_CHARS)}`)
    }
    const body = await resp.json()
    return (body.data || body).map(m => m.id).sort()
  })

  on('ai:chat', async (event, payload) => {
    const { rid, messages, agent, quick } = payload || {}
    if (!rid || !Array.isArray(messages)) return
    const id = pub().provider
    const c = conf(id)
    const ac = new AbortController()
    const out = (ch, d) => {
      if (!event.sender.isDestroyed()) event.sender.send(ch, { rid, ...d })
    }
    const key = event.sender.id + ':' + rid
    const prevRun = quick ? null : lastRun
    const targetBrowser = quick ? browser.bind(event.sender) : browser
    if (quick && !targetBrowser) {
      out('ai:error', { message: 'Tab closed' })
      return
    }

    runs.set(key, Object.assign(ac, { quick }))
    const job = (async () => {
      await prevRun
      try {
        await run({
          base: c.base,
          model: c.model,
          headers: headers(id, c),
          history: messages,
          agent,
          quick,
          signal: ac.signal,
          browser: targetBrowser,
          out,
        })
      } catch (err) {
        out('ai:error', { message: err.message })
      } finally {
        runs.delete(key)
      }
    })()

    // Quick asks never touch the page, so they do not queue behind the sidebar
    if (!quick) lastRun = job
  })

  on('ai:stop', (event, rid) => {
    if (!rid) return
    runs.get(event.sender.id + ':' + rid)?.abort()
  })

  return {
    // Page stop pill only stops sidebar runs; quick asks have their own stop button
    stop: sideOnly => runs.forEach(ac => (!sideOnly || !ac.quick) && ac.abort()),
  }
}

const useBuiltInScam = () => readSettings().offlineScamCheck !== false

function ready() {
  const id = pub().provider
  return useBuiltInScam() || id === 'custom' || !!conf(id).key
}

// Models that reject the reasoning_effort parameter
const plainModels = new Set()

function emitAskDelta(delta, onDelta) {
  if (!delta) return ''
  const think = delta.reasoning_content || delta.reasoning
  if (think) onDelta({ think })
  if (delta.content) onDelta({ text: delta.content })
  return delta.content || ''
}

async function ask(messages, onDelta = () => {}) {
  const id = pub().provider
  const c = conf(id)
  const chatMessages = typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages
  if (!Array.isArray(chatMessages)) throw new Error('Invalid messages payload')

  const userMsg = chatMessages.find(m => m.role === 'user') || chatMessages[chatMessages.length - 1]
  const pageMatch = String(userMsg?.content || '').match(/<page>([\s\S]*)<\/page>/)
  if (pageMatch && (useBuiltInScam() || (id !== 'custom' && !c.key))) {
    const verdict = await scamModel.classify(JSON.parse(pageMatch[1]))
    return JSON.stringify(verdict)
  }

  if (id !== 'custom' && !c.key) throw new Error('No AI key configured')

  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), ASK_TIMEOUT_MS)
  const sendRequest = useLowReasoning => fetch(c.base + '/chat/completions', {
    method: 'POST',
    headers: headers(id, c),
    signal: ac.signal,
    body: JSON.stringify({
      model: c.model,
      messages: chatMessages,
      temperature: ASK_TEMPERATURE,
      max_tokens: ASK_MAX_TOKENS,
      stream: true,
      ...(useLowReasoning && { reasoning_effort: 'low' }),
    }),
  })

  try {
    let resp = await sendRequest(!plainModels.has(c.model))
    if (resp.status === 400 && !plainModels.has(c.model)) {
      plainModels.add(c.model)
      resp = await sendRequest(false)
    }
    if (!resp.ok) throw new Error('HTTP ' + resp.status)

    const decoder = new TextDecoder()
    let buf = ''
    let out = ''

    for await (const chunk of resp.body) {
      buf += decoder.decode(chunk, { stream: true })
      const lines = buf.split(/\r?\n/)
      buf = lines.pop()
      let done = false

      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const raw = line.slice(5).trim()
        if (!raw.startsWith('{')) continue
        let delta
        try {
          delta = JSON.parse(raw).choices?.[0]?.delta
        } catch {
          continue
        }
        out += emitAskDelta(delta, onDelta)
        const trimmed = out.trim()
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            JSON.parse(trimmed)
            done = true
            break
          } catch {}
        }
      }
      if (done) break
    }

    if (buf.startsWith('data:')) {
      const raw = buf.slice(5).trim()
      if (raw.startsWith('{')) {
        try {
          const delta = JSON.parse(raw).choices?.[0]?.delta
          out += emitAskDelta(delta, onDelta)
        } catch {}
      }
    }
    return out
  } finally {
    clearTimeout(timer)
    ac.abort()
  }
}

ask.model = () => (useBuiltInScam() ? 'Qat Built-in Scam Checker' : conf(pub().provider).model)

module.exports = { setup, ask, ready }
