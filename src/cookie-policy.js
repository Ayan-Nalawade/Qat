const host = value => { try { return new URL(value).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' } }

function thirdParty(requestUrl, topUrl, blockedHosts) {
  const top = host(topUrl), request = host(requestUrl)
  return !!top && !!request && blockedHosts.has(top) && request !== top && !request.endsWith('.' + top) && !top.endsWith('.' + request)
}

const without = (headers, name) => Object.fromEntries(Object.entries(headers || {}).filter(([key]) => key.toLowerCase() !== name))
const filterCookieHeaders = (headers, blocked) => blocked ? without(headers, 'cookie') : headers
const filterSetCookie = (headers, blocked) => blocked ? without(headers, 'set-cookie') : headers

module.exports = { thirdParty, filterCookieHeaders, filterSetCookie }
