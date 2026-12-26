const $ = s => document.querySelector(s)
const list = $('#list')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
const GLOBE = '<svg class="glo" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>'
const globe = () => Object.assign(document.createElement('span'), { innerHTML: GLOBE }).firstChild

const INITIAL_LIMIT = 200
const LOAD_MORE_STEP = 300
const MS_PER_DAY = 864e5
const PRUNE_DAYS = 30

let all = []
let shown = INITIAL_LIMIT

const dayOf = ts => {
  const d = new Date(ts)
  const now = new Date()
  const yesterday = new Date(now - MS_PER_DAY)
  const sameDay = (a, b) => a.toDateString() === b.toDateString()
  const prefix = sameDay(d, now) ? 'Today - ' : sameDay(d, yesterday) ? 'Yesterday - ' : ''
  return prefix + d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

const hostOf = url => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function draw() {
  const words = $('#q').value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = all.filter(e => words.every(w => (e.title + ' ' + e.url).toLowerCase().includes(w)))
  list.replaceChildren()
  if (!hits.length) {
    const msg = all.length ? 'Nothing matches' : 'No history yet. Pages you visit show up here.'
    list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">' + msg + '</div>' }))
    return
  }

  let box
  let currentDay
  for (const entry of hits.slice(0, shown)) {
    const d = dayOf(entry.at)
    if (d !== currentDay) {
      currentDay = d
      box = el('div', 'box')
      list.append(box)
      box.append(el('div', 'hd', d))
    }

    const row = el('div', 'item')
    const link = el('a', 'txt')
    const rm = el('button', 'pill', 'Remove')
    const dayBox = box

    if (entry.icon) {
      const fav = el('img', 'fav')
      fav.src = entry.icon
      fav.onerror = () => fav.replaceWith(globe())
      row.append(fav)
    } else {
      row.append(globe())
    }

    link.href = entry.url
    link.title = entry.url + (entry.visits > 1 ? '\n' + entry.visits + ' visits' : '')
    link.append(el('b', 'url', entry.title || hostOf(entry.url)), el('small', 'url', hostOf(entry.url)))
    rm.onclick = async () => {
      await qat.hist.remove(entry.url)
      all = all.filter(y => y !== entry)
      row.remove()
      if (dayBox.children.length < 2) draw()
    }

    const time = el('time', '', new Date(entry.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))
    row.append(link, time, rm)
    box.append(row)
  }

  if (hits.length > shown) {
    const more = el('button', 'pill', 'Show more')
    more.id = 'more'
    more.onclick = () => {
      shown += LOAD_MORE_STEP
      draw()
    }
    list.append(more)
  }
}

$('#q').oninput = () => {
  shown = INITIAL_LIMIT
  draw()
}
$('#exp').onclick = () => qat.hist.export()
$('#prune').onclick = async () => {
  if (!confirm(`Delete history older than ${PRUNE_DAYS} days?`)) return
  await qat.hist.prune(PRUNE_DAYS)
  all = await qat.hist.list()
  draw()
}
$('#clear').onclick = async () => {
  if (!confirm("Clear all of your browsing history? This can't be undone.")) return
  await qat.hist.clear()
  all = []
  draw()
}

qat.hist.list().then(history => {
  all = history
  draw()
})
