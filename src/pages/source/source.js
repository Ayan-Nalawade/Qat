(async () => {
  const id = location.hash.slice(1)
  const data = id ? await qat.source.get(id).catch(() => null) : null
  if (!data) { document.getElementById('code').textContent = 'Source unavailable.'; return }
  document.getElementById('title').textContent = data.title || 'Page source'
  document.getElementById('url').textContent = data.url || ''
  document.getElementById('code').textContent = data.html || ''
})()