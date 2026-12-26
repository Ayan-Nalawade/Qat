;(async () => {
  const id = location.hash.slice(1)
  if (!id) {
    document.getElementById('code').textContent = 'Source unavailable.'
    return
  }

  try {
    const pageSource = await qat.source.get(id)
    if (!pageSource) {
      document.getElementById('code').textContent = 'Source unavailable.'
      return
    }
    document.getElementById('title').textContent = pageSource.title || 'Page source'
    document.getElementById('url').textContent = pageSource.url || ''
    document.getElementById('code').textContent = pageSource.html || ''
  } catch (err) {
    document.getElementById('code').textContent = 'Source unavailable: ' + err.message
  }
})()
