function toUrl(value) {
  const s = String(value || '').trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(about|data|file|view-source):/i.test(s)) return s
  if (/^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|\[::1\])(:\d+)?([/?#]|$)/i.test(s)) return 'http://' + s
  if (!/\s/.test(s) && s.includes('.')) return 'https://' + s
  return 'https://www.google.com/search?q=' + encodeURIComponent(s)
}

function isLocalHost(host) {
  return /^(localhost|127\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|\[::1\]|.*\.(localhost|test|local)$)/.test(host)
}

function forceHttps(value, knownHosts) {
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    if (url.protocol !== 'http:' || isLocalHost(host) || !knownHosts.has(host)) return value
    url.protocol = 'https:'
    return url.toString()
  } catch {
    return value
  }
}

function upgradeHttpsOnly(value, allowSet = new Set()) {
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    if (url.protocol !== 'http:' || isLocalHost(host) || allowSet.has(host)) return value
    url.protocol = 'https:'
    return url.toString()
  } catch {
    return value
  }
}

module.exports = { toUrl, forceHttps, upgradeHttpsOnly, isLocalHost }
