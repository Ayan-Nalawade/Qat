const list = document.getElementById('list')
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
async function load() {
  const rows = await qat.tasks.list().catch(() => [])
  list.innerHTML = rows.length ? rows.map(m => `<div class="row"><div><b>${esc(m.type)} (PID ${m.pid})</b><div class="sub">${m.tabs?.length ? m.tabs.map(t => esc(t.title || t.url)).join(', ') : 'System process'}</div></div><span class="sub">${Math.round((m.memory || 0) / 1024)} MB · ${Math.round(m.cpu || 0)}% CPU</span></div>`).join('') : '<div class="empty">No active processes.</div>'
}
load()
setInterval(load, 2000)