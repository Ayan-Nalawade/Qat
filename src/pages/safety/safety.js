const list = document.getElementById('list')
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = s => String(s || '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch])

async function load() {
  try {
    const rows = await qat.site.history()
    if (!rows.length) {
      list.innerHTML = '<div class="empty">No scanned sites yet.</div>'
      return
    }
    list.innerHTML = rows.map(r => (
      `<div class="row"><div><b>${esc(r.host || r.key)}</b><div class="sub">${esc(r.level)} · ${esc(r.reason)}</div></div></div>`
    )).join('')
  } catch (err) {
    list.innerHTML = `<div class="empty">Failed to load site safety history: ${esc(err.message)}</div>`
  }
}

load()
