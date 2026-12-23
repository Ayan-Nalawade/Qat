function toUrl(value) {
  const s = String(value || '').trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(about|data|file|view-source):/i.test(s)) return s
  if (/^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|\[::1\])(:\d+)?([/?#]|$)/i.test(s)) return 'http://' + s
  if (!/\s/.test(s) && s.includes('.')) return 'https://' + s
  return 'https://www.google.com/search?q=' + encodeURIComponent(s)
}

function forceHttps(value, knownHosts) {
  try {
    const u = new URL(value)
    const host = u.hostname.replace(/^www\./, '').toLowerCase()
    const local = /^(localhost|127\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|\[::1\])/.test(host)
    if (u.protocol !== 'http:' || local || !knownHosts.has(host)) return value
    u.protocol = 'https:'
    return u.toString()
  } catch { return value }
}

module.exports = { toUrl, forceHttps }
