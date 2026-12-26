const $ = s => document.querySelector(s)
const list = $('#list')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })

const COPY_FEEDBACK_MS = 1200

let entries = []
const shownIds = new Set()

function draw() {
  const q = $('#q').value.trim().toLowerCase()
  const hits = entries.filter(p => !q || `${p.origin} ${p.username}`.toLowerCase().includes(q))
  list.replaceChildren()
  if (!hits.length) {
    const msg = entries.length ? 'Nothing matches' : 'No saved passwords yet.'
    list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">' + msg + '</div>' }))
    return
  }

  const box = el('div', 'box')
  const makeBtn = (label, fn, cls = 'pill') => {
    const btn = el('button', cls, label)
    btn.type = 'button'
    btn.onclick = fn
    return btn
  }

  for (const entry of hits) {
    const row = el('div', 'item')
    const txt = el('div', 'txt')
    const acts = el('div', 'pw-acts')
    const visible = shownIds.has(entry.id)
    const val = el('span', 'pw-val', visible ? entry.password : '••••••••')
    txt.append(el('b', 'url', entry.origin), el('small', 'url', entry.username))

    const toggleBtn = makeBtn(visible ? 'Hide' : 'Show', () => {
      if (visible) shownIds.delete(entry.id)
      else shownIds.add(entry.id)
      draw()
    })
    const copyBtn = makeBtn('Copy', async () => {
      await navigator.clipboard.writeText(entry.password)
      copyBtn.textContent = 'Copied'
      setTimeout(() => {
        copyBtn.textContent = 'Copy'
      }, COPY_FEEDBACK_MS)
    })
    const deleteBtn = makeBtn('Delete', async () => {
      await qat.pw.remove(entry.id)
      entries = entries.filter(x => x.id !== entry.id)
      draw()
    }, 'pill danger')

    acts.append(val, toggleBtn, copyBtn, deleteBtn)
    row.append(txt, acts)
    box.append(row)
  }
  list.append(box)
}

$('#q').oninput = draw
$('#gen').onclick = async () => {
  $('#f-pass').value = await qat.pw.generate()
}

$('#add-form').onsubmit = async e => {
  e.preventDefault()
  const entry = {
    origin: $('#f-url').value.trim(),
    username: $('#f-user').value.trim(),
    password: $('#f-pass').value,
  }
  await qat.pw.save(entry)
  e.target.reset()
  entries = await qat.pw.list()
  draw()
}

$('#export').onclick = () => {
  const escCsv = s => '"' + String(s ?? '').replace(/"/g, '""') + '"'
  const csv = ['origin,username,password', ...entries.map(p => [p.origin, p.username, p.password].map(escCsv).join(','))].join('\n')
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })),
    download: 'passwords.csv',
  })
  a.click()
  URL.revokeObjectURL(a.href)
}

qat.pw.list().then(saved => {
  entries = saved || []
  draw()
})
