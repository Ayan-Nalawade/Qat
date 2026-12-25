const $ = s => document.querySelector(s), note = $('#note')
const el = (tag, cls, txt) => Object.assign(document.createElement(tag), { className: cls || '', textContent: txt || '' })
let all = []
let dragSrc = null, dragFolder = null

async function dropTo(folder) {
  if (!dragSrc) return
  if (dragSrc.dataset.folder === folder) return
  await qat.bm.move(dragSrc.dataset.url, folder)
  dragSrc = null
  await draw()
}

async function draw() {
  all = await qat.bm.list()
  // folder order follows first bookmark's drag position, not alphabet
  const folders = [...new Set(all.map(b => b.folder).filter(Boolean))].sort((a, b) => all.findIndex(x => x.folder === a) - all.findIndex(x => x.folder === b))
  const q = $('#q').value.trim().toLowerCase(), list = $('#list')
  const groups = new Map(folders.filter(f => !q || f.toLowerCase().includes(q)).map(f => [f, []]))
  // loose bookmarks belong at the top, before folders
  groups.set('', [])
  for (const b of all) if (b.url !== '__FOLDER__' && (!q || (b.title + ' ' + b.url).toLowerCase().includes(q))) (groups.get(b.folder) || groups.set(b.folder, []).get(b.folder)).push(b)
  for (const [f, items] of groups) if (!items.length) groups.delete(f) // a folder with nothing left in it is just an empty heading
  list.innerHTML = ''
  if (!groups.size) return list.append(Object.assign(el('div', 'box'), { innerHTML: '<div class="empty">' + (all.some(b => b.url !== '__FOLDER__') ? 'Nothing matches' : 'No bookmarks yet. Press Ctrl+D or the star in the address bar to add one.') + '</div>' }))
  for (const [f, items] of groups) {
    const box = el('div', 'box')
    box.addEventListener('dragover', e => { if (dragFolder && dragFolder !== f) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; box.classList.add('over') } })
    box.addEventListener('dragleave', () => box.classList.remove('over'))
    box.addEventListener('drop', async e => {
      if (!dragFolder || dragFolder === f) return
      e.preventDefault(); box.classList.remove('over')
      const src = dragFolder; dragFolder = null
      await qat.bm.reorderFolder(src, null, f || null)
      draw()
    })
    if (f) {
      const hd = el('div', 'hd', f)
      hd.draggable = true
      hd.title = 'Ctrl+click to open all, drag a bookmark here to file it'
      hd.style.cursor = 'pointer'
      hd.addEventListener('dragstart', e => { dragFolder = f; hd.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move' })
      hd.addEventListener('dragend', () => { dragFolder = null; hd.classList.remove('dragging') })
      hd.onclick = e => {
        if (e.ctrlKey || e.metaKey) {
          if (confirm(`Open all ${items.length} bookmarks in "${f}"?`)) {
            for (const b of items) qat.newTab(b.url)
          }
        }
      }
      hd.addEventListener('dragover', e => { if (dragSrc) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; hd.classList.add('over') } })
      hd.addEventListener('dragleave', () => hd.classList.remove('over'))
      hd.addEventListener('drop', e => { e.preventDefault(); hd.classList.remove('over'); dropTo(f) })
      const del = el('button', 'pill danger', 'Delete folder')
      del.onclick = async e => {
        e.stopPropagation()
        if (!confirm(`Delete the folder "${f}"? Its ${items.length} bookmarks move back to the top level.`)) return
        await qat.bm.removeFolder(f)
        draw()
      }
      hd.append(del)
      box.append(hd)
    }
    for (const b of items) {
      const row = el('div', 'item')
      row.draggable = true
      row.dataset.url = b.url
      row.dataset.folder = b.folder || ''
      const dragHandle = el('span', 'drag-handle', '⋮⋮')
      dragHandle.title = 'Drag to reorder'
      const a = el('a', 'txt')
      a.href = b.url
      a.append(el('b', 'url', b.title), el('small', 'url', b.url))
      const folderSel = el('select', 'folder-sel')
      folderSel.append(new Option('(none)', ''), ...folders.map(ff => new Option(ff, ff, false, ff === b.folder)))
      folderSel.onchange = async () => {
        await qat.bm.move(b.url, folderSel.value)
        draw()
      }
      const x = el('button', 'pill', 'Remove')
      x.onclick = async () => { await qat.bm.remove(b.url, b.folder); draw() }
      row.oncontextmenu = async e => { e.preventDefault(); e.stopPropagation(); if (confirm(`Remove "${b.title || b.url}"?`)) { await qat.bm.remove(b.url, b.folder); draw() } }
      row.append(dragHandle, a, folderSel, x)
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
        if (dragSrc && dragSrc !== row) {
          const url = dragSrc.dataset.url
          const newFolder = row.dataset.folder
          const next = dragSrc.nextElementSibling
          const before = next?.classList?.contains('item') ? next.dataset.url : null
          await qat.bm.reorder(url, before, newFolder)
          dragSrc = null
          draw()
        }
      })
      box.append(row)
    }
    list.append(box)
  }
}

function getDragAfterElement(container, y) {
  const draggableElements = [...container.querySelectorAll('.item:not(.dragging)')]
  return draggableElements.reduce((closest, child) => {
    const box = child.getBoundingClientRect()
    const offset = y - box.top - box.height / 2
    if (offset < 0 && offset > closest.offset) return { offset, element: child }
    return closest
  }, { offset: Number.NEGATIVE_INFINITY }).element
}

qat.profiles().then(p => { $('#prof').replaceChildren(...p.map(x => Object.assign(document.createElement('option'), { value: x.dir, textContent: x.name }))); $('#prof').hidden = $('#imp').hidden = !p.length })
$('#imp').onclick = async () => {
  try { const n = await qat.bm.import($('#prof').value); note.textContent = n ? 'Imported ' + n + ' bookmarks' : 'Nothing new to import' } catch { note.textContent = 'That Chrome profile has no bookmarks file' }
  draw()
}
$('#imp-html').onclick = async () => {
  const r = await qat.bm.importHtml()
  if (!r?.canceled) { note.textContent = `Imported ${r.count} of ${r.found} bookmarks`; draw() }
}
$('#exp-html').onclick = async () => {
  const r = await qat.bm.exportHtml()
  if (!r?.canceled) note.textContent = `Exported ${r.count} bookmarks`
}
$('#q').oninput = draw
draw()

let ctxMenu = null
document.addEventListener('contextmenu', e => {
  if (e.target.closest('#list') || e.target.closest('.box') || e.target.closest('.hd')) {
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
  }
})
document.addEventListener('click', () => { if (ctxMenu) { ctxMenu.remove(); ctxMenu = null } })
