const $ = s => document.querySelector(s)
const note = $('#note')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })

const say = (text, bad) => {
  note.textContent = text
  note.className = 'note' + (bad ? ' bad' : '')
}

async function draw() {
  const list = $('#list')
  const exts = await qat.ext.list()
  list.innerHTML = ''
  if (!exts.length) {
    list.append(el('div', 'empty', 'No extensions yet. Import them from Chrome or load an unpacked folder.'))
    return
  }

  for (const ext of exts) {
    const row = el('div', 'item')
    const txt = el('span', 'txt')
    const sw = el('input', 'sw')
    const img = el('img', 'ico')
    img.src = ext.icon || 'qat://settings/shared/icon.png'
    txt.append(el('b', '', ext.name + '  ' + ext.version), el('small', '', ext.description))
    if (ext.error) txt.append(el('small', 'bad', ext.error))
    row.append(img, txt)

    for (const [label, url] of [['Open', ext.popup], ['Options', ext.options]]) {
      if (!url || !ext.on) continue
      const btn = el('button', 'pill', label)
      btn.onclick = () => qat.ext.open(url)
      row.append(btn)
    }

    const rm = el('button', 'pill', 'Remove')
    rm.onclick = async () => {
      if (!confirm('Remove ' + ext.name + '?')) return
      await qat.ext.remove(ext.id)
      draw()
    }
    sw.type = 'checkbox'
    sw.checked = ext.on
    sw.title = ext.on ? 'Turn off' : 'Turn on'
    sw.onchange = () => qat.ext.toggle(ext.id).catch(err => say(err.message, true)).finally(draw)
    row.append(rm, sw)
    list.append(row)
  }
}

qat.profiles().then(profiles => {
  $('#prof').replaceChildren(...profiles.map(p => Object.assign(document.createElement('option'), { value: p.dir, textContent: p.name })))
  $('#prof').hidden = $('#imp').hidden = !profiles.length
})

$('#imp').onclick = async () => {
  say('Importing...')
  try {
    const errs = await qat.ext.import($('#prof').value)
    if (errs.length) say('Skipped incompatible extensions: ' + errs.join('; '), true)
    else say('Done')
  } catch {
    say('That Chrome profile has no extensions', true)
  }
  draw()
}

$('#load').onclick = async () => {
  const err = await qat.ext.load()
  if (err) say(err, true)
  draw()
}

draw()
