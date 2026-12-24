const $ = s => document.querySelector(s), list = $('#list')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
const fmt = b => { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB'], i = Math.min(3, Math.floor(Math.log(b) / Math.log(1024))); return (b / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i] }
let items = []

function draw() {
  list.replaceChildren()
  if (!items.length) return list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">No downloads yet.</div>' }))
  const box = el('div', 'box')
  for (const d of items) {
    const row = el('div', 'item'), txt = el('div', 'txt'), acts = el('div', 'dl-acts')
    const pct = d.totalBytes > 0 ? Math.min(100, Math.round(d.receivedBytes / d.totalBytes * 100)) : 0
    const meta = el('div', 'dl-meta')
    if (d.state === 'progressing' || d.state === 'paused') {
      const bar = el('div', 'dl-bar'), fill = el('i')
      fill.style.width = pct + '%'
      bar.append(fill)
      meta.append(bar)
    }
    const bytes = d.totalBytes > 0 ? `${fmt(d.receivedBytes)} / ${fmt(d.totalBytes)}` : fmt(d.receivedBytes)
    meta.append(el('span', '', `${d.state || 'unknown'} · ${bytes}` + (d.scan?.reason ? ` · ${d.scan.reason}` : '')))
    txt.append(el('b', 'url', d.filename || 'download'), el('small', 'url', d.url || ''), meta)

    const btn = (label, fn, cls = 'pill') => { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b }
    if (d.state === 'progressing') acts.append(btn('Pause', () => qat.dl.pause(d.id)), btn('Cancel', () => qat.dl.cancel(d.id), 'pill danger'))
    else if (d.state === 'paused') acts.append(btn('Resume', () => qat.dl.resume(d.id)), btn('Cancel', () => qat.dl.cancel(d.id), 'pill danger'))
    else if (d.state === 'completed') {
      if (d.scan?.level !== 'dangerous' && d.scan?.level !== 'scanning') acts.append(btn('Open', () => qat.dl.open(d.id)))
      acts.append(btn('Show in folder', () => qat.dl.show(d.id)))
    }
    row.append(txt, acts)
    box.append(row)
  }
  list.append(box)
}

$('#clear').onclick = async () => { await qat.dl.clear(); items = await qat.dl.list(); draw() }
qat.on('downloads:list', d => { items = d || []; draw() })
qat.dl.list().then(d => { items = d || []; draw() })
