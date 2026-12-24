const list = document.getElementById('list')
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
async function load() {
  const rows = await qat.site.history().catch(() => [])
  list.innerHTML = rows.length ? rows.map(r => `<div class="row"><div><b>${esc(r.host)}</b><div class="sub">${esc(r.level)} · ${esc(r.reason)}</div></div></div>`).join('') : '<div class="empty">No scanned sites yet.</div>'
}
load()