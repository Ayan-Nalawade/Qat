const { app, safeStorage } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')
const scamModel = require('./scam-model')

const { run } = require('./agent')
const PROVIDERS = {
  nvidia: { name: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1', model: 'meta/llama-3.3-70b-instruct' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', headers: { 'HTTP-Referer': 'https://github.com/Ayan-Nalawade/Qat', 'X-Title': 'Qat' } },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { name: 'Custom / Ollama', base: 'http://localhost:11434/v1', model: 'llama3.2' },
}

const file = () => path.join(app.getPath('userData'), 'settings.json')
const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')) } catch { return {} } }
const lock = k => safeStorage.isEncryptionAvailable() ? { key: safeStorage.encryptString(k).toString('base64'), enc: true } : { key: k }
const unlock = p => { try { return !p.key ? '' : p.enc ? safeStorage.decryptString(Buffer.from(p.key, 'base64')) : p.key } catch { return '' } }

function conf(id) {
  const s = read().providers?.[id] || {}, d = PROVIDERS[id] || PROVIDERS.nvidia
  return { base: s.base || d.base, model: s.model || d.model, key: unlock(s) }
}

function pub() {
  const providers = {}, cur = read().provider
  for (const id in PROVIDERS) { const c = conf(id); providers[id] = { name: PROVIDERS[id].name, defBase: PROVIDERS[id].base, base: c.base, model: c.model, hasKey: !!c.key } }
  return { provider: PROVIDERS[cur] ? cur : 'nvidia', providers, version: app.getVersion() }
}

const headers = (id, c) => ({ 'Content-Type': 'application/json', ...(c.key && { Authorization: 'Bearer ' + c.key }), ...PROVIDERS[id]?.headers })

function setup(ipcMain, ui, browser) {
  const runs = new Map()
  let last = Promise.resolve() // new chat waits for stopped run overlay cleanup so it won't wipe new refs
  const uis = () => [].concat(ui()).filter(w => w && !w.isDestroyed()), ok = e => uis().includes(e.sender) || !!e.senderFrame?.url.startsWith('qat://')
  const handle = (ch, f) => ipcMain.handle(ch, (e, ...a) => ok(e) ? f(e, ...a) : undefined)
  const on = (ch, f) => ipcMain.on(ch, (e, ...a) => ok(e) && f(e, ...a))
  const changed = () => { const p = pub(); uis().forEach(w => w.send('ai:changed', p)); return p }

  handle('ai:settings', () => pub())

  handle('ai:pdf', async (e, bytes) => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true }), doc = await task.promise
    let text = ''
    let pages = 0
    try {
      for (let i = 1; i <= doc.numPages && text.length < 150000; i++) {
        const page = await doc.getPage(i)
        const content = await page.getTextContent()
        text += content.items.map(item => item.str + (item.hasEOL ? '\n' : '')).join('') + '\n\n'
      }
      pages = doc.numPages
    } finally {
      task.destroy()
    }
    return { text: text.trim(), pages }
  })

  handle('ai:pick', (e, { provider, model }) => {
    const s = read()
    s.provider = provider
    s.providers = { ...s.providers, [provider]: { ...s.providers?.[provider], model } }
    put(file(), JSON.stringify(s, null, 2))
    return changed()
  })

  handle('ai:save', (e, { provider, id, base, model, key }) => {
    const s = read(), old = s.providers?.[id] || {}, d = PROVIDERS[id]
    if (!d) return changed()
    if (provider) s.provider = provider // an edit to one card must not clear which provider is active
    s.providers ||= {}
    s.providers[id] = { base: String(base || '').trim().replace(/\/+$/, '') || d.base, model: String(model || '').trim() || d.model, ...(key === null ? {} : key ? lock(key) : { key: old.key, enc: old.enc }) }
    put(file(), JSON.stringify(s, null, 2))
    return changed()
  })

  handle('ai:models', async (e, id) => {
    const c = conf(id)
    let r
    try { r = await fetch(c.base + '/models', { headers: headers(id, c) }) } catch (err) { throw new Error('Could not reach ' + c.base) }
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
    const j = await r.json()
    return (j.data || j).map(m => m.id).sort()
  })

  on('ai:chat', async (e, { rid, messages, agent, quick }) => {
    const id = pub().provider, c = conf(id), ac = new AbortController(), out = (ch, d) => e.sender.isDestroyed() || e.sender.send(ch, { rid, ...d }), key = e.sender.id + ':' + rid, prev = quick ? null : last
    const b = quick ? browser.bind(e.sender) : browser
    if (quick && !b) { out('ai:error', { message: 'Tab closed' }); return }
    runs.set(key, Object.assign(ac, { quick }))
    const job = (async () => {
      await prev
      try { await run({ base: c.base, model: c.model, headers: headers(id, c), history: messages, agent, quick, signal: ac.signal, browser: b, out }) }
      catch (err) { out('ai:error', { message: err.message }) }
      finally { runs.delete(key) }
    })()
    if (!quick) last = job // quick asks never touch the page, no need to queue them behind the sidebar
  })

  on('ai:stop', (e, rid) => runs.get(e.sender.id + ':' + rid)?.abort())
  return { stop: sideOnly => runs.forEach(a => (!sideOnly || !a.quick) && a.abort()) } // the page's stop pill is the sidebar's, quick asks have their own button
}

const useBuiltInScam = () => read().offlineScamCheck !== false
const ready = () => { const id = pub().provider; return useBuiltInScam() || id === 'custom' || !!conf(id).key }
const plain = new Set() // models that reject reasoning_effort

async function ask(messages, on = () => {}) {
  const id = pub().provider, c = conf(id)
  if (typeof messages === 'string') messages = [{ role: 'user', content: messages }]
  const userMsg = messages.find(m => m.role === 'user') || messages[messages.length - 1]
  const pageMatch = String(userMsg?.content || '').match(/<page>([\s\S]*)<\/page>/)
  if (pageMatch && (useBuiltInScam() || (id !== 'custom' && !c.key))) {
    const res = await scamModel.classify(JSON.parse(pageMatch[1]))
    return JSON.stringify(res)
  }
  if (id !== 'custom' && !c.key) throw new Error('No AI key configured')
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 60000)
  const go = low => fetch(c.base + '/chat/completions', { method: 'POST', headers: headers(id, c), signal: ac.signal, body: JSON.stringify({ model: c.model, messages, temperature: 0, max_tokens: 1500, stream: true, ...(low && { reasoning_effort: 'low' }) }) })
  try {
    let r = await go(!plain.has(c.model))
    if (r.status === 400 && !plain.has(c.model)) { plain.add(c.model); r = await go(false) }
    if (!r.ok) throw new Error('HTTP ' + r.status)
    const dec = new TextDecoder()
    let buf = '', out = ''
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true })
      const lines = buf.split(/\r?\n/)
      buf = lines.pop()
      let done = false
      for (const l of lines) { // accept "data:{" or "data: {" and skip malformed lines
        if (!l.startsWith('data:')) continue
        const j = l.slice(5).trim()
        if (!j.startsWith('{')) continue
        let d
        try { d = JSON.parse(j).choices?.[0]?.delta } catch { continue }
        if (!d) continue
        const think = d.reasoning_content || d.reasoning
        think && on({ think }); d.content && on({ text: d.content }); out += d.content || ''
        const t = out.trim()
        if (t.startsWith('{') && t.endsWith('}')) { try { JSON.parse(t); done = true; break } catch {} } // hang up once reply is a complete json object
      }
      if (done) break
    }
    if (buf.startsWith('data:')) {
      const j = buf.slice(5).trim()
      if (j.startsWith('{')) try { const d = JSON.parse(j).choices?.[0]?.delta; d?.content && (on({ text: d.content }), out += d.content) } catch {}
    }
    return out
  } finally { clearTimeout(t); ac.abort() }
}

ask.model = () => useBuiltInScam() ? 'Qat Built-in Scam Checker' : conf(pub().provider).model
module.exports = { setup, ask, ready }
