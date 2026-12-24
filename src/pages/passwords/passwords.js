const $ = s => document.querySelector(s), list = $('#list')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
let all = [], shownIds = new Set()

function draw() {
  const q = $('#q').value.trim().toLowerCase()
  const hits = all.filter(p => !q || `${p.origin} ${p.username}`.toLowerCase().includes(q))
  list.replaceChildren()
  if (!hits.length) return list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">' + (all.length ? 'Nothing matches' : 'No saved passwords yet.') + '</div>' }))
  const box = el('div', 'box')
  for (const p of hits) {
    const row = el('div', 'item'), txt = el('div', 'txt'), acts = el('div', 'pw-acts')
    const vis = shownIds.has(p.id), val = el('span', 'pw-val', vis ? p.password : '••••••••')
    txt.append(el('b', 'url', p.origin), el('small', 'url', p.username))

    const btn = (label, fn, cls = 'pill') => { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b }
    const tog = btn(vis ? 'Hide' : 'Show', () => { vis ? shownIds.delete(p.id) : shownIds.add(p.id); draw() })
    const cpy = btn('Copy', async () => { await navigator.clipboard.writeText(p.password); cpy.textContent = 'Copied'; setTimeout(() => { cpy.textContent = 'Copy' }, 1200) })
    const del = btn('Delete', async () => { await qat.pw.remove(p.id); all = all.filter(x => x.id !== p.id); draw() }, 'pill danger')
    acts.append(val, tog, cpy, del)
    row.append(txt, acts)
    box.append(row)
  }
  list.append(box)
}

$('#q').oninput = draw
$('#gen').onclick = async () => { $('#f-pass').value = await qat.pw.generate() }
$('#add-form').onsubmit = async e => {
  e.preventDefault()
  const entry = { origin: $('#f-url').value.trim(), username: $('#f-user').value.trim(), password: $('#f-pass').value }
  await qat.pw.save(entry)
  e.target.reset()
  all = await qat.pw.list()
  draw()
}
$('#export').onclick = () => {
  const esc = s => '"' + String(s ?? '').replace(/"/g, '""') + '"'
  const csv = ['origin,username,password', ...all.map(p => [p.origin, p.username, p.password].map(esc).join(','))].join('\n')
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'passwords.csv' })
  a.click()
  URL.revokeObjectURL(a.href)
}
qat.pw.list().then(p => { all = p || []; draw() })
