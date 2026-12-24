const { getDomain } = require('tldts-experimental')
const host = value => { try { return new URL(value).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' } }
const site = h => getDomain(h, { allowPrivateDomains: true }) || h

function thirdParty(requestUrl, topUrl, blockedHosts) {
  const top = host(topUrl), request = host(requestUrl)
  if (!top || !request || !blockedHosts.has(top)) return false
  return site(request) !== site(top)
}

const without = (headers, name) => Object.fromEntries(Object.entries(headers || {}).filter(([key]) => key.toLowerCase() !== name))
const filterCookieHeaders = (headers, blocked) => blocked ? without(headers, 'cookie') : headers
const filterSetCookie = (headers, blocked) => blocked ? without(headers, 'set-cookie') : headers

module.exports = { thirdParty, filterCookieHeaders, filterSetCookie }
