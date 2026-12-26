const { toUrl } = require('./navigation')

const DEFAULT_HOME = 'https://www.google.com'
const MIN_ZOOM = 0.25
const MAX_ZOOM = 5
const DEFAULT_ZOOM = 1
const MIN_HIBERNATION_MIN = 1
const MAX_HIBERNATION_MIN = 1440
const DEFAULT_HIBERNATION_MIN = 3
const MS_PER_MIN = 60000
const MIN_MEMORY_MB = 768
const BYTES_PER_MB = 2 ** 20
const MEMORY_DIVISOR = 16
const MIN_MEMORY_MULT = 0.25
const MAX_MEMORY_MULT = 8
const DEFAULT_MEMORY_MULT = 1
const MIN_GLASS = 0
const MAX_GLASS = 100
const DEFAULT_GLASS = 100

function hostOf(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return ''
  }
}

const isAllowedUrl = value => /^(https?:\/\/|qat:\/\/|about:blank$)/i.test(value || '')
const isUnsafeScheme = value => /^\s*(?:javascript|data|file|view-source):/i.test(value || '')

function bounded(value, min, max, fallback) {
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback
}

function resolveUrl(raw, fallback) {
  if (!String(raw || '').trim() || isUnsafeScheme(raw)) return fallback
  const url = toUrl(raw)
  return isAllowedUrl(url) ? url : fallback
}

function homePage(cfg = {}) {
  return resolveUrl(cfg.homePage, DEFAULT_HOME)
}

function newTabTarget(cfg = {}) {
  if (cfg.newTabPage === 'bookmarks') return 'qat://bookmarks'
  if (cfg.newTabPage === 'history') return 'qat://history'
  if (cfg.newTabPage === 'blank') return 'about:blank'
  if (cfg.newTabPage === 'custom') return resolveUrl(cfg.newTabCustom, 'about:blank')
  return homePage(cfg)
}

const zoomFor = (cfg = {}, url) => bounded(cfg.siteZoom?.[hostOf(url)], MIN_ZOOM, MAX_ZOOM, DEFAULT_ZOOM)
const javascriptFor = (cfg = {}, url) => cfg.siteJavaScript?.[hostOf(url)] !== false
const cookiePolicyFor = (cfg = {}, url) => ({ blockThirdParty: cfg.cookiePolicies?.[hostOf(url)]?.blockThirdParty === true })
const userAgentFor = (cfg = {}, url) => String(cfg.siteUserAgent?.[hostOf(url)] || '')

function darkModeFor(cfg = {}, url) {
  const mode = cfg.siteDarkMode?.[hostOf(url)]
  if (mode === 'on' || mode === 'off') return mode
  return cfg.forceDarkMode ? 'on' : 'auto'
}

function workspaceFor(cfg = {}, url) {
  const host = hostOf(url)
  if (!host || !Array.isArray(cfg.workspaceRules)) return ''
  const matched = cfg.workspaceRules.find(rule => {
    const pattern = String(rule?.host || '').replace(/^www\./, '').toLowerCase().trim()
    return pattern && (host === pattern || host.endsWith('.' + pattern))
  })
  return matched?.workspaceId || ''
}

const sleepMilliseconds = (cfg = {}) => bounded(cfg.hibernationMinutes, MIN_HIBERNATION_MIN, MAX_HIBERNATION_MIN, DEFAULT_HIBERNATION_MIN) * MS_PER_MIN
const memoryBudget = (cfg = {}, totalBytes) => Math.max(MIN_MEMORY_MB, totalBytes / BYTES_PER_MB / MEMORY_DIVISOR * bounded(cfg.memoryMultiplier, MIN_MEMORY_MULT, MAX_MEMORY_MULT, DEFAULT_MEMORY_MULT))
const glassIntensity = (cfg = {}) => bounded(cfg.glassIntensity, MIN_GLASS, MAX_GLASS, DEFAULT_GLASS)

module.exports = {
  DEFAULT_HOME,
  hostOf,
  homePage,
  newTabTarget,
  zoomFor,
  javascriptFor,
  cookiePolicyFor,
  userAgentFor,
  darkModeFor,
  workspaceFor,
  sleepMilliseconds,
  memoryBudget,
  glassIntensity,
}
