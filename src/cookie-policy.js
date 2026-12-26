const { getDomain } = require('tldts-experimental')
const { hostOf } = require('./browser-settings')

const siteOf = host => getDomain(host, { allowPrivateDomains: true }) || host

function thirdParty(requestUrl, topUrl, blockedHosts) {
  if (!blockedHosts?.has) return false
  const top = hostOf(topUrl)
  const request = hostOf(requestUrl)
  if (!top || !request || !blockedHosts.has(top)) return false
  return siteOf(request) !== siteOf(top)
}

function withoutHeader(headers, targetName) {
  return Object.fromEntries(
    Object.entries(headers || {}).filter(([key]) => key.toLowerCase() !== targetName)
  )
}

function filterCookieHeaders(headers, blocked) {
  return blocked ? withoutHeader(headers, 'cookie') : headers
}

function filterSetCookie(headers, blocked) {
  return blocked ? withoutHeader(headers, 'set-cookie') : headers
}

module.exports = { thirdParty, filterCookieHeaders, filterSetCookie }
