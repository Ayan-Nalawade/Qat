const $ = s => document.querySelector(s)
const list = $('#list')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })

const BYTES_PER_UNIT = 1024
const MAX_UNIT_IDX = 3
const UNITS = ['B', 'KB', 'MB', 'GB']

let downloads = []

const fmt = bytes => {
  if (!bytes) return '0 B'
  const idx = Math.min(MAX_UNIT_IDX, Math.floor(Math.log(bytes) / Math.log(BYTES_PER_UNIT)))
  return (bytes / BYTES_PER_UNIT ** idx).toFixed(idx ? 1 : 0) + ' ' + UNITS[idx]
}

function draw() {
  list.replaceChildren()
  if (!downloads.length) {
    list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">No downloads yet.</div>' }))
    return
  }

  const box = el('div', 'box')
  const makeBtn = (label, fn, cls = 'pill') => {
    const btn = el('button', cls, label)
    btn.type = 'button'
    btn.onclick = fn
    return btn
  }

  for (const dl of downloads) {
    const row = el('div', 'item')
    const txt = el('div', 'txt')
    const acts = el('div', 'dl-acts')
    const pct = dl.totalBytes > 0 ? Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100)) : 0
    const meta = el('div', 'dl-meta')

    if (dl.state === 'progressing' || dl.state === 'paused') {
      const bar = el('div', 'dl-bar')
      const fill = el('i')
      fill.style.width = pct + '%'
      bar.append(fill)
      meta.append(bar)
    }

    const bytes = dl.totalBytes > 0
      ? `${fmt(dl.receivedBytes)} / ${fmt(dl.totalBytes)}`
      : fmt(dl.receivedBytes)
    const reason = dl.scan?.reason ? ` · ${dl.scan.reason}` : ''
    meta.append(el('span', '', `${dl.state || 'unknown'} · ${bytes}${reason}`))
    txt.append(el('b', 'url', dl.filename || 'download'), el('small', 'url', dl.url || ''), meta)

    if (dl.state === 'progressing') {
      acts.append(makeBtn('Pause', () => qat.dl.pause(dl.id)), makeBtn('Cancel', () => qat.dl.cancel(dl.id), 'pill danger'))
    } else if (dl.state === 'paused') {
      acts.append(makeBtn('Resume', () => qat.dl.resume(dl.id)), makeBtn('Cancel', () => qat.dl.cancel(dl.id), 'pill danger'))
    } else if (dl.state === 'completed') {
      if (dl.scan?.level !== 'dangerous' && dl.scan?.level !== 'scanning') {
        acts.append(makeBtn('Open', () => qat.dl.open(dl.id)))
      }
      acts.append(makeBtn('Show in folder', () => qat.dl.show(dl.id)))
    }

    row.append(txt, acts)
    box.append(row)
  }
  list.append(box)
}

$('#clear').onclick = async () => {
  await qat.dl.clear()
  downloads = await qat.dl.list()
  draw()
}
qat.on('downloads:list', listItems => {
  downloads = listItems || []
  draw()
})
qat.dl.list().then(listItems => {
  downloads = listItems || []
  draw()
})
