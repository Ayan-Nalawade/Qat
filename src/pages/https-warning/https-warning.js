const params = new URLSearchParams(location.search)
const targetUrl = params.get('url') || ''

try {
  document.getElementById('host').textContent = new URL(targetUrl).hostname
} catch {
  // keep fallback "this site" label when url param is missing or invalid
}

document.getElementById('back').onclick = () => {
  if (history.length > 2) {
    history.go(-2)
  } else {
    location.href = 'about:blank'
  }
}

document.getElementById('go').onclick = () => {
  qat.https.allow(targetUrl)
}
