const msgsEl = $('#chat-msgs')
const pickEl = $('#chat-pick')
const input = $('#chat-in')
const sendBtn = $('#chat-send')
const agentBtn = $('#agent')
const working = $('#working')
const filesEl = $('#files')
const fileIn = $('#file-in')
const composer = $('#chat-composer')
const side = $('#side')
const slash = $('#slash')
const sel = Object.assign(document.createElement('select'), { className: 'ctl' })

const MAX_INPUT_HEIGHT = 160
const MAX_ATTACHMENTS = 10
const MAX_TEXT_CHARS = 150_000
const MAX_IMAGE_DIM = 1600
const JPEG_QUALITY = 0.85
const MAX_HISTORY_MSGS = 30
const STICK_BOTTOM_PX = 40
const COPY_FEEDBACK_MS = 1200
const FLASH_DURATION_MS = 1600
const BYTES_PER_MB = 1048576
const BYTES_PER_KB = 1024

let cache = {}
let cfg
let msgs = []
let files = []
let busy = false
let rid = 0
let err = ''
let stick = true
let tab = {}
let agent = true
let hi = 0
let shown = []
let hush = false
let flashTimer = null

try {
  agent = localStorage.agent !== '0'
} catch {
  // localStorage may be unavailable in restricted contexts
}

const I = {
  ok: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  err: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg>',
  cursor: '<svg viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.5L10 19z"/></svg>',
  think: '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/></svg>',
}
const SICO = [
  '<path d="M5 7h14M5 12h14M5 17h9"/>',
  '<path d="M7 4h10v16l-5-3.5L7 20z"/>',
  '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
]
const SUGG = [
  ['Summarise this page', 'Summarise this page in a few bullet points.'],
  ['What matters on this page?', 'What are the most important things on this page?'],
  ['Look something up', 'Search the web and find '],
  ['Help me fill in this form', 'Help me fill in the form on this page. Ask me for anything you need.'],
]
const DOC = '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>'
const TEXTY = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|toml|ini|log|html?|css|s?js|mjs|cjs|jsx|tsx?|py|rb|go|rs|java|kt|c|h|cc|cpp|hpp|cs|php|swift|sh|ps1|bat|sql|lua|r|vue|svelte)$/i

const kb = n => (
  n > BYTES_PER_MB
    ? (n / BYTES_PER_MB).toFixed(1) + ' MB'
    : Math.max(1, Math.round(n / BYTES_PER_KB)) + ' KB'
)

function steps(part, live) {
  const details = document.createElement('details')
  const anyFailed = part.steps.some(s => s.state === 'err')
  const webOnly = part.steps.every(s => s.web)
  details.className = 'card lg' + (live ? ' live' : '')
  details.open = live || part.open
  const verbText = webOnly
    ? (live ? 'Searching the web' : 'Searched the web')
    : (live ? 'Using the browser' : 'Used the browser')
  const stepUnit = ' step' + (part.steps.length > 1 ? 's' : '')
  const failedNote = anyFailed && !live ? ', some failed' : ''
  details.innerHTML = '<summary>' + (webOnly ? I.globe : I.cursor) + '<span>' + verbText + ', ' + part.steps.length + stepUnit + failedNote + '</span>' + I.chev + '</summary><ol></ol>'

  for (const s of part.steps) {
    const li = document.createElement('li')
    li.className = 'step ' + s.state
    li.innerHTML = '<span class="ic">' + (s.state === 'run' ? '<i class="spin"></i>' : I[s.state]) + '</span><span class="l"></span>'
    li.querySelector('.l').textContent = s.label
    if (s.detail) li.querySelector('.l').append(Object.assign(document.createElement('small'), { textContent: s.detail }))
    details.querySelector('ol').append(li)
  }
  details.querySelector('summary').onclick = () => {
    part.open = !details.open
  }
  return details
}

function thought(part, live) {
  const details = document.createElement('details')
  const secs = Math.max(1, Math.round(((part.end || Date.now()) - part.start) / 1000))
  details.className = 'card lg' + (live ? ' live' : '')
  details.open = live || part.open
  details.innerHTML = '<summary>' + I.think + '<span>' + (live ? 'Thinking' : 'Thought for ' + secs + 's') + '</span>' + I.chev + '</summary><pre class="think-body"></pre>'
  details.querySelector('pre').textContent = part.text.trim()
  details.querySelector('summary').onclick = () => {
    part.open = !details.open
  }
  if (live) {
    requestAnimationFrame(() => {
      const body = details.querySelector('pre')
      body.scrollTop = body.scrollHeight
    })
  }
  return details
}

function bubble(msg, isLast) {
  const el = document.createElement('div')
  el.className = 'msg ' + msg.role + (msg.role === 'user' ? ' lg' : '')
  if (msg.role === 'user') {
    if (!msg.files?.length) {
      el.textContent = msg.content
      return el
    }
    const row = Object.assign(document.createElement('div'), { className: 'ufiles' })
    row.append(...msg.files.map(f => chip(f)))
    el.append(row, msg.content)
    return el
  }
  for (const part of msg.parts) {
    if (part.type === 'text') el.append(Object.assign(document.createElement('div'), { className: 'txt', innerHTML: md(part.text) }))
    else if (part.type === 'steps') el.append(steps(part, isLast && busy))
    else if (part.type === 'think') el.append(thought(part, isLast && busy && !part.end))
    else el.append(Object.assign(document.createElement('div'), { className: 'note', textContent: part.text }))
  }
  if (isLast && busy && msg.parts.at(-1)?.type !== 'text') {
    el.append(Object.assign(document.createElement('div'), { className: 'typing', innerHTML: '<i></i><i></i><i></i>' }))
  }
  return el
}

function empty() {
  const el = document.createElement('div')
  const provider = cfg.providers[cfg.provider]
  el.className = 'empty'
  el.innerHTML = '<div class="hd"><img src="icon.png" alt=""><h3>' + (tab.title ? 'Ask about this page' : 'Ask Qat anything') + '</h3></div>'
  if (!provider.hasKey && cfg.provider !== 'custom') {
    el.insertAdjacentHTML('beforeend', '<p>Add an API key for ' + esc(provider.name) + ' to start.</p><button class="pill">Open settings</button>')
    el.querySelector('button').onclick = openSettings
    return el
  }
  const intro = agent
    ? 'Or tell it what to do. It can click and type in this tab while you watch, and looks things up in the background without touching your tabs.'
    : 'Browser control is off. It can still search the web for you in the background.'
  el.insertAdjacentHTML('beforeend', '<p>' + intro + '</p><div class="sugg lg"></div>')
  SUGG.forEach(([title, query], i) => {
    const btn = document.createElement('button')
    btn.innerHTML = '<svg viewBox="0 0 24 24">' + SICO[i] + '</svg><span></span><svg class="go" viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg>'
    btn.querySelector('span').textContent = title
    btn.onclick = () => {
      input.value = query
      grow()
      input.focus()
      if (!query.endsWith(' ')) ask(query.trim())
    }
    el.querySelector('.sugg').append(btn)
  })
  return el
}

function draw() {
  if (!cfg) return
  msgsEl.innerHTML = ''
  if (!msgs.length) msgsEl.append(empty())
  msgs.forEach((m, i) => msgsEl.append(bubble(m, i === msgs.length - 1)))
  if (err) msgsEl.append(Object.assign(document.createElement('div'), { className: 'err', textContent: err }))
  if (stick) msgsEl.scrollTop = msgsEl.scrollHeight
}

const redrawLast = () => {
  const el = msgsEl.lastElementChild
  if (el?.classList.contains('assistant')) el.replaceWith(bubble(msgs.at(-1), true))
  else draw()
  if (stick) msgsEl.scrollTop = msgsEl.scrollHeight
}

function setBusy(active) {
  busy = active
  sendBtn.classList.toggle('streaming', active)
  sendBtn.title = active ? 'Stop' : 'Send'
  working.hidden = !(active && agent)
  working.querySelector('span').textContent = 'Working in ' + (tab.title || 'this tab')
}

function grow() {
  input.style.height = 'auto'
  input.style.height = Math.min(input.scrollHeight, MAX_INPUT_HEIGHT) + 'px'
}

const said = m => m.parts.filter(p => p.type === 'text').map(p => p.text).join('\n\n')
// preserve tool usage summary in history when an assistant turn had no prose text
const textOf = m => (
  m.role === 'user'
    ? m.content
    : said(m) || m.parts.filter(p => p.type === 'steps').map(p => '(used the browser: ' + p.steps.map(s => s.label).join(', ') + ')').join('\n')
)

function chip(file, onRemove) {
  const el = Object.assign(document.createElement('div'), {
    className: 'att' + (file.kind === 'image' ? ' img' : ''),
    title: file.name,
  })
  if (file.kind === 'image') {
    el.append(Object.assign(document.createElement('img'), { src: file.url, alt: file.name }))
  } else {
    el.insertAdjacentHTML('beforeend', '<span class="doc">' + DOC + '</span><div><b></b><small></small></div>')
    el.querySelector('b').textContent = file.name
    el.querySelector('small').textContent = file.info
  }
  if (onRemove) {
    const closeBtn = Object.assign(document.createElement('button'), {
      className: 'x',
      title: 'Remove',
      innerHTML: I.err,
    })
    closeBtn.onclick = onRemove
    el.append(closeBtn)
  }
  return el
}

const paintFiles = () => {
  filesEl.replaceChildren(...files.map((f, i) => chip(f, () => {
    files.splice(i, 1)
    paintFiles()
  })))
}

// shrink phone photos before sending to keep payload size reasonable for models
function shrink(file) {
  return createImageBitmap(file).then(bm => {
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(bm.width, bm.height))
    const canvas = Object.assign(document.createElement('canvas'), {
      width: Math.round(bm.width * scale),
      height: Math.round(bm.height * scale),
    })
    canvas.getContext('2d').drawImage(bm, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  })
}

async function attach(fileList) {
  for (const file of fileList) {
    if (files.length >= MAX_ATTACHMENTS) return flash('10 files at most')
    try {
      if (file.type.startsWith('image/')) {
        files.push({ kind: 'image', name: file.name || 'pasted image', url: await shrink(file) })
      } else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        const { text, pages } = await qat.ai.pdf(new Uint8Array(await file.arrayBuffer()))
        if (!text) {
          flash(file.name + ' has no text, it might be scanned')
          continue
        }
        files.push({
          kind: 'text',
          name: file.name,
          text: text.slice(0, MAX_TEXT_CHARS),
          info: pages + ' page' + (pages > 1 ? 's' : ''),
        })
      } else if (file.type.startsWith('text/') || /json|xml|javascript/.test(file.type) || TEXTY.test(file.name)) {
        const content = await file.text()
        files.push({ kind: 'text', name: file.name, text: content.slice(0, MAX_TEXT_CHARS), info: kb(file.size) })
      } else {
        flash("Can't read " + (file.name.split('.').pop() || 'that kind of') + ' files yet')
      }
    } catch {
      flash("Couldn't open " + file.name)
    }
    paintFiles()
  }
  input.focus()
}

fileIn.onchange = () => {
  attach([...fileIn.files])
  fileIn.value = ''
}
$('#attach').onclick = () => fileIn.click()
input.addEventListener('paste', e => {
  const pasted = [...e.clipboardData.files]
  if (!pasted.length) return
  e.preventDefault()
  attach(pasted)
})

side.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  composer.classList.add('drag')
})
side.addEventListener('dragleave', e => {
  if (!side.contains(e.relatedTarget)) composer.classList.remove('drag')
})
side.addEventListener('drop', e => {
  e.preventDefault()
  composer.classList.remove('drag')
  attach([...e.dataTransfer.files])
})

function apiMessage(m) {
  if (m.role !== 'user' || !m.files?.length) return { role: m.role, content: textOf(m) }
  const textBody = [
    ...m.files.filter(f => f.kind === 'text').map(f => 'Attached file ' + f.name + ':\n"""\n' + f.text + '\n"""'),
    m.content,
  ].filter(Boolean).join('\n\n')
  const imgs = m.files.filter(f => f.kind === 'image')
  if (!imgs.length) return { role: 'user', content: textBody }
  return {
    role: 'user',
    content: [
      { type: 'text', text: textBody || 'Look at the attached image.' },
      ...imgs.map(f => ({ type: 'image_url', image_url: { url: f.url } })),
    ],
  }
}

function send() {
  const raw = input.value.trim()
  const cmdMatch = raw.match(/^\/(\w+)(?:\s+([\s\S]*))?$/) // avoid treating paths like /etc/hosts as slash commands
  if (cmdMatch) {
    const cmd = CMDS.find(c => c[0] === cmdMatch[1].toLowerCase())
    input.value = ''
    grow()
    menu()
    if (!cmd) {
      err = 'There is no /' + cmdMatch[1] + ' command. Type / to see them all.'
      draw()
      return
    }
    err = ''
    if (cmd[2]((cmdMatch[2] || '').trim()) === false) {
      input.value = raw
      grow()
    }
    return
  }
  ask(raw, files)
}

function ask(promptText, attachments = []) {
  if (!promptText && !attachments.length) return
  if (busy) {
    flash('Still replying, wait for it or use /stop')
    return false
  }
  err = ''
  stick = true
  msgs.push({ role: 'user', content: promptText, files: attachments }, { role: 'assistant', parts: [] })
  if (attachments === files) {
    files = []
    paintFiles()
  }
  input.value = ''
  grow()
  setBusy(true)
  draw()
  qat.ai.chat(++rid, msgs.slice(0, -1).slice(-MAX_HISTORY_MSGS).map(apiMessage).filter(m => m.content), agent)
}

const mine = payload => payload.rid === rid
const endThink = parts => {
  const lastThink = parts.findLast(p => p.type === 'think')
  if (lastThink && !lastThink.end) lastThink.end = Date.now()
}

qat.on('ai:think', payload => {
  if (!mine(payload)) return
  const parts = msgs.at(-1).parts
  if (parts.at(-1)?.type !== 'think') parts.push({ type: 'think', text: '', start: Date.now() })
  parts.at(-1).text += payload.text
  redrawLast()
})

qat.on('ai:chunk', payload => {
  if (!mine(payload)) return
  const parts = msgs.at(-1).parts
  endThink(parts)
  if (parts.at(-1)?.type !== 'text') parts.push({ type: 'text', text: '' })
  parts.at(-1).text += payload.text
  redrawLast()
})

qat.on('chat:import', imported => {
  if (busy) qat.ai.stop(rid)
  rid++
  setBusy(false)
  msgs = imported
  err = ''
  closePick()
  draw()
})

qat.on('ai:step', payload => {
  if (!mine(payload)) return
  const parts = msgs.at(-1).parts
  endThink(parts)
  let block = parts.at(-1)
  if (block?.type !== 'steps') parts.push(block = { type: 'steps', steps: [] })
  const existing = block.steps.find(s => s.id === payload.id)
  if (existing) Object.assign(existing, payload)
  else block.steps.push({ id: payload.id, label: payload.label, state: payload.state, web: payload.web })
  redrawLast()
})

qat.on('ai:note', payload => {
  if (!mine(payload)) return
  msgs.at(-1).parts.push({ type: 'note', text: payload.text })
  redrawLast()
})

qat.on('ai:done', payload => {
  if (!mine(payload)) return
  endThink(msgs.at(-1).parts)
  setBusy(false)
  if (!msgs.at(-1).parts.length) msgs.pop()
  draw()
})

qat.on('ai:error', payload => {
  if (!mine(payload)) return
  setBusy(false)
  err = payload.message
  if (!msgs.at(-1).parts.length) msgs.pop()
  draw()
})

qat.on('ai:tab', nextTab => {
  tab = nextTab || {}
  const ctxEl = $('#ctx')
  const img = ctxEl.querySelector('img')
  ctxEl.querySelector('span').textContent = tab.title || 'No tab'
  ctxEl.title = 'The assistant sees: ' + (tab.url || '')
  img.hidden = !tab.favicon
  if (tab.favicon) img.src = tab.favicon
  if (busy) setBusy(true)
})

msgsEl.addEventListener('scroll', () => {
  stick = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < STICK_BOTTOM_PX
})

msgsEl.addEventListener('click', e => {
  const link = e.target.closest('a')
  const copyBtn = e.target.closest('.copy')
  if (link) {
    e.preventDefault()
    qat.newTab(link.dataset.u)
  }
  if (copyBtn) {
    navigator.clipboard.writeText(copyBtn.nextElementSibling.textContent)
    copyBtn.textContent = 'Copied'
    setTimeout(() => {
      copyBtn.textContent = 'Copy'
    }, COPY_FEEDBACK_MS)
  }
})

input.addEventListener('input', () => {
  grow()
  hush = false
  menu()
})

input.addEventListener('keydown', e => {
  if (e.isComposing) return
  if (!slash.hidden) {
    const delta = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (delta) {
      e.preventDefault()
      hi = (hi + delta + shown.length) % shown.length
      menu()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      hush = true
      menu()
      return
    }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault()
      run(shown[hi], e.key === 'Tab')
      return
    }
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    send()
  }
})

sendBtn.onclick = () => {
  if (busy) qat.ai.stop(rid)
  else send()
}
$('#stop').onclick = () => qat.ai.stop(rid)

const paintAgent = () => {
  agentBtn.classList.toggle('on', agent)
  agentBtn.title = agent
    ? 'The assistant can click, type and browse in the current tab. Click to turn off'
    : 'Chat only. Click to let the assistant use the browser'
}

agentBtn.onclick = () => {
  agent = !agent
  try {
    localStorage.agent = agent ? '1' : '0'
  } catch {
    // localStorage may be unavailable in restricted contexts
  }
  paintAgent()
  if (!msgs.length) draw()
}

function newChat() {
  if (busy) qat.ai.stop(rid)
  rid++
  setBusy(false)
  msgs = []
  err = ''
  closePick()
  draw()
  input.focus()
}
$('#chat-new').onclick = newChat

function retry() {
  const i = msgs.findLastIndex(m => m.role === 'user')
  if (i < 0) return
  if (busy) return ask(msgs[i].content)
  const { content, files: prevFiles } = msgs[i]
  msgs = msgs.slice(0, i)
  ask(content, prevFiles)
}

function copyLast() {
  const lastAssistant = msgs.findLast(m => m.role === 'assistant' && said(m))
  if (!lastAssistant) return flash('Nothing to copy yet')
  navigator.clipboard.writeText(said(lastAssistant))
  flash('Copied the last answer')
}

const DEFAULT_PLACEHOLDER = input.placeholder
function flash(message) {
  input.placeholder = message
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => {
    input.placeholder = DEFAULT_PLACEHOLDER
  }, FLASH_DURATION_MS)
}

const CMDS = [
  ['new', 'Start a new chat', newChat],
  ['clear', 'Clear this chat', newChat],
  ['retry', 'Ask your last message again', retry],
  ['copy', 'Copy the last answer', copyLast],
  ['stop', 'Stop the current reply', () => busy && qat.ai.stop(rid)],
  ['browser', 'Turn browser control on or off', () => agentBtn.click()],
  ['model', 'Choose a model', () => openPick()],
  ['settings', 'Open AI settings', () => openSettings()],
  ['summarise', 'Summarise this page', a => ask('Summarise this page in a few bullet points.' + (a ? ' ' + a : ''))],
  ['explain', 'Explain this page simply', a => ask('Explain what this page is about in simple words.' + (a ? ' ' + a : ''))],
  ['translate', 'Translate this page, like /translate French', a => ask('Translate the main content of this page into ' + (a || 'English') + '.'), true],
  ['help', 'Show every command', () => {
    input.value = '/'
    menu()
    input.focus()
  }],
  ['close', 'Close the assistant', () => qat.toggleSide()],
]

function menu() {
  const match = input.value.match(/^\/(\w*)$/)
  const prev = shown
  shown = match && !hush ? CMDS.filter(c => c[0].startsWith(match[1].toLowerCase())) : []
  if (shown.length !== prev.length || shown.some((c, i) => c !== prev[i])) hi = 0
  slash.hidden = !shown.length
  slash.replaceChildren(...shown.map((cmd, i) => {
    const btn = document.createElement('button')
    btn.className = i === hi ? 'hi' : ''
    btn.append(
      Object.assign(document.createElement('b'), { textContent: '/' + cmd[0] }),
      Object.assign(document.createElement('small'), { textContent: cmd[1] })
    )
    btn.onmousedown = e => {
      e.preventDefault()
      run(cmd)
    }
    btn.onmouseenter = () => {
      hi = i
      slash.querySelector('.hi')?.classList.remove('hi')
      btn.classList.add('hi')
    }
    return btn
  }))
  slash.querySelector('.hi')?.scrollIntoView({ block: 'nearest' })
}

function run(cmd, fillOnly) {
  if (fillOnly || cmd[3]) {
    input.value = '/' + cmd[0] + ' '
    hush = true
    menu()
    input.focus()
    return
  }
  input.value = ''
  grow()
  menu()
  cmd[2]('')
}

paintAgent()

const openSettings = () => qat.newTab('qat://settings#ai')

function showPick() {
  const id = sel.value
  qatPicker(pickEl, {
    lead: sel,
    current: cfg.providers[id].model,
    load: async () => (cache[id] ||= await qat.ai.models(id)),
    onPick: async model => {
      cfg = await qat.ai.pick({ provider: id, model })
      closePick()
      label()
      draw()
    },
    onClose: closePick,
    action: { label: 'Open settings', run: openSettings },
  })
}

function openPick() {
  sel.innerHTML = Object.entries(cfg.providers)
    .map(([id, p]) => '<option value="' + id + '">' + esc(p.name) + (!p.hasKey && id !== 'custom' ? ' (no key)' : '') + '</option>')
    .join('')
  sel.value = cfg.provider
  msgsEl.hidden = true
  pickEl.hidden = false
  showPick()
}

function closePick() {
  pickEl.hidden = true
  msgsEl.hidden = false
}

const label = () => {
  $('#chat-prov span').textContent = cfg.providers[cfg.provider].model
}

sel.onchange = showPick
$('#chat-prov').onclick = () => {
  if (pickEl.hidden) openPick()
  else closePick()
}
$('#chat-set').onclick = openSettings
$('#chat-close').onclick = () => qat.toggleSide()
$('#ctx').onclick = () => input.focus()
qat.on('ai:changed', nextCfg => {
  cfg = nextCfg
  cache = {}
  label()
  draw()
})

qat.ai.settings().then(initialCfg => {
  cfg = initialCfg
  label()
  draw()
})
