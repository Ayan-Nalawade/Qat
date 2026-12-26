const $ = s => document.querySelector(s)
const input = $('#q-in')
const card = $('#card')
const out = $('#ans-body')
const meta = $('#meta')
const modeBtn = $('#mode')
const bodyEl = document.body

const MEMORY_TTL_MS = 5 * 60_000
const TITLE_PREVIEW_LEN = 34
const COPY_FEEDBACK_MS = 1200
const MAX_HISTORY_MSGS = 12

let msgs = []
let rid = 0
let busy = false
let text = ''
let lastDoneAt = 0
let raf = 0
let steps = 0
let agent = true
let t0 = 0
let verb = ''
let closing = null

try {
  agent = localStorage.quickAgent !== '0'
} catch {
  // localStorage may be unavailable in restricted contexts
}

// glass.js only updates slab rects on DOM/window events, so trigger resize ticks during transitions
const follow = ms => {
  const end = performance.now() + ms
  const step = () => {
    dispatchEvent(new Event('resize'))
    if (performance.now() < end) requestAnimationFrame(step)
  }
  step()
}

const shut = () => {
  if (closing) return
  bodyEl.classList.remove('in')
  follow(250)
  closing = setTimeout(() => {
    closing = null
    qat.quick.close()
  }, 220)
}

function line() {
  const secs = Math.floor((Date.now() - t0) / 1000)
  const timer = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0')
  const nextLine = busy
    ? 'Qat is ' + verb + (steps ? ' · step ' + steps : '') + ' · ' + timer
    : 'Quick ask · browser control ' + (agent ? 'on' : 'off')
  if (meta.textContent === nextLine) return

  const swap = !meta.textContent.startsWith(nextLine.slice(0, 12))
  meta.textContent = nextLine
  if (swap) {
    meta.classList.remove('in')
    void meta.offsetWidth
    meta.classList.add('in')
  }
}

setInterval(() => {
  if (busy) line()
}, 1000)

const paintMode = () => {
  modeBtn.classList.toggle('on', agent)
  modeBtn.title = agent
    ? 'Browser control on: it can click and type in this tab (Tab)'
    : 'Browser control off: it only searches in the background (Tab)'
  line()
}

paintMode()

function reset() {
  msgs = []
  text = ''
  card.hidden = true
  out.replaceChildren()
  follow(50)
}

function paint() {
  raf = 0
  card.hidden = !text
  out.innerHTML = md(text)
  const scrollBox = $('#ans-scroll')
  if (busy) scrollBox.scrollTop = scrollBox.scrollHeight
  follow(500)
}

const repaint = () => {
  raf ||= requestAnimationFrame(paint)
}

function setBusy(active) {
  busy = active
  bodyEl.classList.toggle('busy', active)
  $('#go span').textContent = active ? 'Stop' : 'Ask'
  qat.quick.run(active)
  if (!active) {
    input.placeholder = 'Ask a follow up or tell Qat what to do'
    qat.quick.focus()
    input.focus()
  }
  line()
  follow(1100)
}

function ask(rawQuery) {
  const query = rawQuery.trim()
  if (!query || busy) return
  msgs.push({ role: 'user', content: query })
  text = ''
  steps = 0
  t0 = Date.now()
  verb = 'thinking'
  $('#ans-q').textContent = query
  card.hidden = true
  input.value = ''
  input.placeholder = query
  setBusy(true)
  follow(300)
  qat.ai.chat(++rid, msgs.slice(-MAX_HISTORY_MSGS), agent, true)
}

qat.on('quick:open', tab => {
  if (!busy && Date.now() - lastDoneAt > MEMORY_TTL_MS) reset()
  const preview = tab.title && tab.title.length > TITLE_PREVIEW_LEN
    ? tab.title.slice(0, TITLE_PREVIEW_LEN) + '...'
    : tab.title
  input.placeholder = preview
    ? 'Ask about ' + preview + ' or tell Qat what to do'
    : 'Ask or tell Qat what to do'
  clearTimeout(closing)
  closing = null
  bodyEl.classList.remove('in')

  // wait until the shown view actually draws a frame before running the entrance animation
  const show = () => {
    if (bodyEl.classList.contains('in')) return
    bodyEl.classList.add('in')
    follow(1100)
  }
  requestAnimationFrame(() => requestAnimationFrame(show))
  setTimeout(show, 150)
  input.focus()
  input.select()
  follow(600)
})

qat.on('quick:shut', shut)
const mine = payload => payload.rid === rid

qat.on('ai:think', payload => {
  if (!mine(payload) || text) return
  verb = 'thinking'
  line()
})

qat.on('ai:step', payload => {
  if (!mine(payload) || payload.state !== 'run') return
  steps++
  verb = payload.web ? (/^Read/.test(payload.label) ? 'reading' : 'searching') : 'browsing'
  input.placeholder = payload.label
  line()
})

qat.on('ai:chunk', payload => {
  if (!mine(payload)) return
  verb = 'answering'
  text += payload.text
  repaint()
})

qat.on('ai:note', payload => {
  if (!mine(payload)) return
  text += '\n\n*' + payload.text + '*'
  repaint()
})

qat.on('ai:done', payload => {
  if (!mine(payload)) return
  text ||= 'Done.'
  msgs.push({ role: 'assistant', content: text })
  lastDoneAt = Date.now()
  setBusy(false)
  paint()
})

qat.on('ai:error', payload => {
  if (!mine(payload)) return
  msgs.pop()
  setBusy(false)
  text = ' '
  card.hidden = false
  out.innerHTML = '<p class="err"></p>'
  out.firstChild.textContent = /key|401|403/i.test(payload.message)
    ? 'Add an API key in Settings first. ' + payload.message
    : payload.message
  follow(500)
})

$('#pill').onsubmit = e => {
  e.preventDefault()
  if (busy) qat.ai.stop(rid)
  else ask(input.value)
}

modeBtn.onclick = () => {
  agent = !agent
  try {
    localStorage.quickAgent = agent ? '1' : '0'
  } catch {
    // localStorage may be unavailable in restricted contexts
  }
  paintMode()
  input.focus()
}

input.onkeydown = e => {
  if (e.key !== 'Tab') return
  e.preventDefault()
  modeBtn.click()
}

$('#fresh').onclick = () => {
  reset()
  input.focus()
}

$('#copy').onclick = () => {
  navigator.clipboard.writeText(text)
  $('#copy span').textContent = 'Copied'
  setTimeout(() => {
    $('#copy span').textContent = 'Copy'
  }, COPY_FEEDBACK_MS)
}

$('#move').onclick = () => {
  if (busy) {
    qat.ai.stop(rid)
    setBusy(false)
  }
  const exported = msgs.map(m => (
    m.role === 'user'
      ? { role: 'user', content: m.content, files: [] }
      : { role: 'assistant', parts: [{ type: 'text', text: m.content }] }
  ))
  qat.quick.move(exported)
}

out.onclick = e => {
  const link = e.target.closest('a')
  if (!link) return
  e.preventDefault()
  qat.newTab(link.dataset.u)
  shut()
}

addEventListener('keydown', e => {
  if (
    e.key.length === 1 &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    document.activeElement !== input &&
    !getSelection().toString()
  ) {
    input.focus()
  }
}, true)

addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  e.preventDefault()
  shut()
})

addEventListener('mousedown', e => {
  if (!e.target.closest('#q')) shut()
})
