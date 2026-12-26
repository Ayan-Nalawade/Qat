const { toUrl } = require('./navigation')

const DEFAULT_HOME = 'https://www.google.com'
const hostOf = value => { try { return new URL(value).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' } }
const allowed = value => /^(https?:\/\/|qat:\/\/|about:blank$)/i.test(value || '')
const unsafe = value => /^\s*(?:javascript|data|file|view-source):/i.test(value || '')
const bounded = (value, min, max, fallback) => Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max ? Number(value) : fallback

function homePage(cfg = {}) {
  if (!cfg.homePage || unsafe(cfg.homePage)) return DEFAULT_HOME
  const url = toUrl(cfg.homePage)
  return allowed(url) ? url : DEFAULT_HOME
}

function newTabTarget(cfg = {}) {
  if (cfg.newTabPage === 'bookmarks') return 'qat://bookmarks'
  if (cfg.newTabPage === 'history') return 'qat://history'
  if (cfg.newTabPage === 'blank') return 'about:blank'
  if (cfg.newTabPage === 'custom') {
    if (!cfg.newTabCustom?.trim() || unsafe(cfg.newTabCustom)) return 'about:blank'
    const url = toUrl(cfg.newTabCustom)
    return allowed(url) ? url : 'about:blank'
  }
  return homePage(cfg)
}

const zoomFor = (cfg, url) => bounded(cfg.siteZoom?.[hostOf(url)], .25, 5, 1)
const javascriptFor = (cfg, url) => cfg.siteJavaScript?.[hostOf(url)] !== false
const cookiePolicyFor = (cfg, url) => ({ blockThirdParty: cfg.cookiePolicies?.[hostOf(url)]?.blockThirdParty === true })
const userAgentFor = (cfg, url) => String(cfg.siteUserAgent?.[hostOf(url)] || '')

function darkModeFor(cfg, url) {
  const mode = cfg.siteDarkMode?.[hostOf(url)]
  if (mode === 'on' || mode === 'off') return mode
  return cfg.forceDarkMode ? 'on' : 'auto'
}

function workspaceFor(cfg, url) {
  const host = hostOf(url)
  if (!host || !Array.isArray(cfg.workspaceRules)) return ''
  const matched = cfg.workspaceRules.find(rule => {
    const pattern = String(rule?.host || '').replace(/^www\./, '').toLowerCase().trim()
    return pattern && (host === pattern || host.endsWith('.' + pattern))
  })
  return matched?.workspaceId || ''
}
const sleepMilliseconds = cfg => bounded(cfg.hibernationMinutes, 1, 1440, 3) * 60000
const memoryBudget = (cfg, totalBytes) => Math.max(768, totalBytes / 2 ** 20 / 16 * bounded(cfg.memoryMultiplier, .25, 8, 1))
const glassIntensity = (cfg = {}) => bounded(cfg.glassIntensity, 0, 100, 100)

module.exports = { DEFAULT_HOME, hostOf, homePage, newTabTarget, zoomFor, javascriptFor, cookiePolicyFor, userAgentFor, darkModeFor, workspaceFor, sleepMilliseconds, memoryBudget, glassIntensity }
