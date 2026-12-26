const $ = s => document.querySelector(s)
const RANGE_MS = { '1h': 36e5, '24h': 864e5, '7d': 6048e5, all: 0 }

$('#clear').onclick = async () => {
  const types = new Set([...document.querySelectorAll('input.sw:checked')].map(c => c.value))
  if (!types.size) {
    $('#status').textContent = 'Select at least one data type.'
    return
  }
  $('#status').textContent = 'Clearing...'
  await qat.data.clear({
    sinceMs: RANGE_MS[$('#range').value] || 0,
    history: types.has('history'),
    cookies: types.has('cookies'),
    storage: types.has('cookies'),
    cache: types.has('cache'),
    downloads: types.has('downloads'),
    passwords: types.has('passwords'),
    permissions: types.has('permissions'),
  })
  $('#status').textContent = 'Selected data cleared.'
}
