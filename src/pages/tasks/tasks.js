const list = document.getElementById('list')
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = s => String(s || '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch])

const REFRESH_INTERVAL_MS = 2000
const KB_PER_MB = 1024

async function load() {
  try {
    const rows = await qat.tasks.list()
    if (!rows.length) {
      list.innerHTML = '<div class="empty">No active processes.</div>'
      return
    }
    list.innerHTML = rows.map(proc => {
      const tabLabel = proc.tabs?.length
        ? proc.tabs.map(t => esc(t.title || t.url)).join(', ')
        : 'System process'
      const memMb = Math.round((proc.memory || 0) / KB_PER_MB)
      const cpuPct = Math.round(proc.cpu || 0)
      return `<div class="row"><div><b>${esc(proc.type)} (PID ${proc.pid})</b><div class="sub">${tabLabel}</div></div><span class="sub">${memMb} MB · ${cpuPct}% CPU</span></div>`
    }).join('')
  } catch (err) {
    list.innerHTML = `<div class="empty">Failed to load active processes: ${esc(err.message)}</div>`
  }
}

load()
setInterval(load, REFRESH_INTERVAL_MS)
