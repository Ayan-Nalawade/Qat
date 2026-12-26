const $ = s => document.querySelector(s)
const note = $('#note')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
const isFolder = b => b.kind === 'folder' || b.url === '__FOLDER__'

let bookmarks = []
let dragSrc = null
let dragFolder = null
let ctxMenu = null

async function dropTo(folder) {
  if (!dragSrc) return
  if (dragSrc.dataset.folder === folder) return
  await qat.bm.move(dragSrc.dataset.url, folder)
  dragSrc = null
  await draw()
}

function getDragAfterElement(container, y) {
  const draggables = [...container.querySelectorAll('.item:not(.dragging)')]
  return draggables.reduce((closest, child) => {
    const box = child.getBoundingClientRect()
    const offset = y - box.top - box.height / 2
    if (offset < 0 && offset > closest.offset) return { offset, element: child }
    return closest
  }, { offset: Number.NEGATIVE_INFINITY }).element
}

async function draw() {
  bookmarks = await qat.bm.list()
  // folder order follows the first bookmark's drag position rather than alphabetical order
  const folders = [...new Set(bookmarks.map(b => b.folder).filter(Boolean))]
    .sort((a, b) => bookmarks.findIndex(x => x.folder === a) - bookmarks.findIndex(x => x.folder === b))

  const q = $('#q').value.trim().toLowerCase()
  const list = $('#list')
  const groups = new Map(folders.filter(f => !q || f.toLowerCase().includes(q)).map(f => [f, []]))
  // loose bookmarks belong at the top, before folders
  groups.set('', [])

  for (const b of bookmarks) {
    if (isFolder(b)) continue
    if (q && !(b.title + ' ' + b.url).toLowerCase().includes(q)) continue
    const bucket = groups.get(b.folder) || groups.set(b.folder, []).get(b.folder)
    bucket.push(b)
  }

  // omit folders left empty by filtering so they don't render dangling headings
  for (const [f, entries] of groups) {
    if (!entries.length) groups.delete(f)
  }

  list.innerHTML = ''
  if (!groups.size) {
    const emptyMsg = bookmarks.some(b => !isFolder(b))
      ? 'Nothing matches'
      : 'No bookmarks yet. Press Ctrl+D or the star in the address bar to add one.'
    list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">' + emptyMsg + '</div>' }))
    return
  }

  for (const [folderName, entries] of groups) {
    const box = el('div', 'box')
    box.addEventListener('dragover', e => {
      if (!dragFolder || dragFolder === folderName) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      box.classList.add('over')
    })
    box.addEventListener('dragleave', () => box.classList.remove('over'))
    box.addEventListener('drop', async e => {
      if (!dragFolder || dragFolder === folderName) return
      e.preventDefault()
      box.classList.remove('over')
      const src = dragFolder
      dragFolder = null
      await qat.bm.reorderFolder(src, null, folderName || null)
      draw()
    })

    if (folderName) {
      const hd = el('div', 'hd', folderName)
      hd.draggable = true
      hd.title = 'Ctrl+click to open all, drag a bookmark here to file it'
      hd.style.cursor = 'pointer'
      hd.addEventListener('dragstart', e => {
        dragFolder = folderName
        hd.classList.add('dragging')
        e.dataTransfer.effectAllowed = 'move'
      })
      hd.addEventListener('dragend', () => {
        dragFolder = null
        hd.classList.remove('dragging')
      })
      hd.onclick = e => {
        if (!(e.ctrlKey || e.metaKey)) return
        if (!confirm(`Open all ${entries.length} bookmarks in "${folderName}"?`)) return
        for (const b of entries) qat.newTab(b.url)
      }
      hd.addEventListener('dragover', e => {
        if (!dragSrc) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        hd.classList.add('over')
      })
      hd.addEventListener('dragleave', () => hd.classList.remove('over'))
      hd.addEventListener('drop', e => {
        e.preventDefault()
        hd.classList.remove('over')
        dropTo(folderName)
      })
      const del = el('button', 'pill danger', 'Delete folder')
      del.onclick = async e => {
        e.stopPropagation()
        if (!confirm(`Delete the folder "${folderName}"? Its ${entries.length} bookmarks move back to the top level.`)) return
        await qat.bm.removeFolder(folderName)
        draw()
      }
      hd.append(del)
      box.append(hd)
    }

    for (const b of entries) {
      const row = el('div', 'item')
      row.draggable = true
      row.dataset.url = b.url
      row.dataset.folder = b.folder || ''

      const dragHandle = el('span', 'drag-handle', '⋮⋮')
      dragHandle.title = 'Drag to reorder'

      const link = el('a', 'txt')
      link.href = b.url
      link.append(el('b', 'url', b.title), el('small', 'url', b.url))

      const folderSel = el('select', 'folder-sel')
      folderSel.append(new Option('(none)', ''), ...folders.map(f => new Option(f, f, false, f === b.folder)))
      folderSel.onchange = async () => {
        await qat.bm.move(b.url, folderSel.value)
        draw()
      }

      const removeBtn = el('button', 'pill', 'Remove')
      removeBtn.onclick = async () => {
        await qat.bm.remove(b.url, b.folder)
        draw()
      }
      row.oncontextmenu = async e => {
        e.preventDefault()
        e.stopPropagation()
        if (!confirm(`Remove "${b.title || b.url}"?`)) return
        await qat.bm.remove(b.url, b.folder)
        draw()
      }
      row.append(dragHandle, link, folderSel, removeBtn)

      row.addEventListener('dragstart', e => {
        dragSrc = row
        row.classList.add('dragging')
        e.dataTransfer.effectAllowed = 'move'
      })
      row.addEventListener('dragend', () => {
        row.classList.remove('dragging')
        dragSrc = null
      })
      row.addEventListener('dragover', e => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (!dragSrc || dragSrc === row) return
        const parent = row.parentElement
        const after = getDragAfterElement(parent, e.clientY)
        if (after == null) parent.appendChild(dragSrc)
        else parent.insertBefore(dragSrc, after)
      })
      row.addEventListener('drop', async e => {
        e.preventDefault()
        if (!dragSrc || dragSrc === row) return
        const url = dragSrc.dataset.url
        const newFolder = row.dataset.folder
        const next = dragSrc.nextElementSibling
        const before = next?.classList?.contains('item') ? next.dataset.url : null
        await qat.bm.reorder(url, before, newFolder)
        dragSrc = null
        draw()
      })
      box.append(row)
    }
    list.append(box)
  }
}

qat.profiles().then(profiles => {
  $('#prof').replaceChildren(...profiles.map(p => Object.assign(document.createElement('option'), { value: p.dir, textContent: p.name })))
  $('#prof').hidden = $('#imp').hidden = !profiles.length
})

$('#imp').onclick = async () => {
  try {
    const count = await qat.bm.import($('#prof').value)
    note.textContent = count ? 'Imported ' + count + ' bookmarks' : 'Nothing new to import'
  } catch {
    note.textContent = 'That Chrome profile has no bookmarks file'
  }
  draw()
}

$('#imp-html').onclick = async () => {
  const summary = await qat.bm.importHtml()
  if (!summary?.canceled) {
    note.textContent = `Imported ${summary.count} of ${summary.found} bookmarks`
    draw()
  }
}

$('#exp-html').onclick = async () => {
  const summary = await qat.bm.exportHtml()
  if (!summary?.canceled) note.textContent = `Exported ${summary.count} bookmarks`
}

$('#q').oninput = draw
draw()

document.addEventListener('contextmenu', e => {
  if (!(e.target.closest('#list') || e.target.closest('.box') || e.target.closest('.hd'))) return
  e.preventDefault()
  if (ctxMenu) ctxMenu.remove()
  ctxMenu = el('div', 'ctx-menu')
  const createBtn = el('button', 'ctx-item', 'New folder')
  createBtn.onclick = async () => {
    const name = prompt('Folder name:')
    if (name) {
      await qat.bm.createFolder(name)
      draw()
    }
    ctxMenu.remove()
    ctxMenu = null
  }
  ctxMenu.append(createBtn)
  ctxMenu.style.left = e.clientX + 'px'
  ctxMenu.style.top = e.clientY + 'px'
  document.body.append(ctxMenu)
})

document.addEventListener('click', () => {
  if (!ctxMenu) return
  ctxMenu.remove()
  ctxMenu = null
})
