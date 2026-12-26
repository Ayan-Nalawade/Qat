function qatPicker(box, { load, current, onPick, onClose, lead, action }) {
  box.classList.add('pk')
  box.innerHTML = '<div class="pk-row"><input class="ctl pk-q" placeholder="Search models" spellcheck="false" autocomplete="off"></div><div class="pk-list"><div class="pk-msg">Loading...</div></div><div class="pk-count"></div>'
  const queryInput = box.querySelector('.pk-q')
  const listEl = box.querySelector('.pk-list')
  const countEl = box.querySelector('.pk-count')
  let modelIds = []
  let visibleIds = []
  let selectedIdx = 0

  if (lead) queryInput.before(lead)
  queryInput.focus()

  const moveHighlight = (idx, block = 'nearest') => {
    listEl.children[selectedIdx]?.classList.remove('hi')
    selectedIdx = Math.max(0, Math.min(visibleIds.length - 1, idx))
    const row = listEl.children[selectedIdx]
    row?.classList.add('hi')
    row?.scrollIntoView({ block })
  }

  const paint = isFirst => {
    const q = queryInput.value.trim().toLowerCase()
    visibleIds = modelIds.filter(id => id.toLowerCase().includes(q))
    listEl.innerHTML = ''
    for (const id of visibleIds) {
      const row = document.createElement('div')
      row.className = 'pk-item' + (id === current ? ' cur' : '')
      row.textContent = row.title = id
      row.onclick = () => onPick(id)
      listEl.append(row)
    }
    countEl.textContent = visibleIds.length + ' models'
    moveHighlight(isFirst ? visibleIds.indexOf(current) : 0, isFirst ? 'center' : 'nearest')
  }

  load().then(
    models => {
      modelIds = models
      paint(true)
    },
    err => {
      listEl.innerHTML = ''
      const msgEl = document.createElement('div')
      msgEl.className = 'pk-msg bad'
      msgEl.textContent = err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      listEl.append(msgEl)
      if (!action) return
      const btn = document.createElement('button')
      btn.className = 'pill'
      btn.textContent = action.label
      btn.onclick = action.run
      listEl.append(btn)
    }
  )

  queryInput.oninput = () => paint(false)
  box.onkeydown = e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.target !== queryInput) return
    if (e.key === 'ArrowDown') moveHighlight(selectedIdx + 1)
    else if (e.key === 'ArrowUp') moveHighlight(selectedIdx - 1)
    else if (e.key === 'Enter' && visibleIds[selectedIdx]) onPick(visibleIds[selectedIdx])
    else return
    e.preventDefault()
  }
}
