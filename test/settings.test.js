const test = require('node:test')
const assert = require('node:assert/strict')

const {
  hostOf, zoomFor, javascriptFor, cookiePolicyFor,
  homePage, newTabTarget, sleepMilliseconds, memoryBudget, glassIntensity,
} = require('../src/browser-settings')
const { toUrl, forceHttps } = require('../src/navigation')

test('site settings use a normalized host and safe defaults', () => {
  assert.equal(hostOf('https://WWW.Example.COM:443/a'), 'example.com')
  assert.equal(zoomFor({}, 'https://example.com'), 1)
  assert.equal(javascriptFor({}, 'https://example.com'), true)
  assert.deepEqual(cookiePolicyFor({}, 'https://example.com'), { blockThirdParty: false })
})

test('site zoom and JavaScript settings are per host, not per URL', () => {
  const cfg = { siteZoom: { 'example.com': 1.25 }, siteJavaScript: { 'example.com': false } }
  assert.equal(zoomFor(cfg, 'https://example.com/other'), 1.25)
  assert.equal(zoomFor(cfg, 'https://other.example'), 1)
  assert.equal(javascriptFor(cfg, 'https://example.com/other'), false)
  assert.equal(javascriptFor(cfg, 'https://other.example'), true)
})

test('invalid per-site values cannot create unsafe zoom or cookie state', () => {
  assert.equal(zoomFor({ siteZoom: { 'example.com': 900 } }, 'https://example.com'), 1)
  assert.deepEqual(cookiePolicyFor({ cookiePolicies: { 'example.com': { blockThirdParty: 1 } } }, 'https://example.com'), { blockThirdParty: false })
  assert.deepEqual(cookiePolicyFor({ cookiePolicies: { 'example.com': { blockThirdParty: true } } }, 'https://example.com'), { blockThirdParty: true })
})

test('home and new-tab destinations accept only supported URLs', () => {
  assert.equal(homePage({}), 'https://www.google.com')
  assert.equal(homePage({ homePage: 'javascript:alert(1)' }), 'https://www.google.com')
  assert.equal(homePage({ homePage: 'example.com' }), 'https://example.com')
  assert.equal(newTabTarget({ newTabPage: 'bookmarks' }), 'qat://bookmarks')
  assert.equal(newTabTarget({ newTabPage: 'history' }), 'qat://history')
  assert.equal(newTabTarget({ newTabPage: 'blank' }), 'about:blank')
  assert.equal(newTabTarget({ newTabPage: 'custom', newTabCustom: 'example.com' }), 'https://example.com')
  assert.equal(newTabTarget({ newTabPage: 'home', homePage: 'qat://bookmarks' }), 'qat://bookmarks')
})

test('hibernation and memory limits are configurable and bounded', () => {
  assert.equal(sleepMilliseconds({}), 180000)
  assert.equal(sleepMilliseconds({ hibernationMinutes: 10 }), 600000)
  assert.equal(sleepMilliseconds({ hibernationMinutes: -2 }), 180000)
  const total = 16 * 1024 ** 3
  assert.equal(memoryBudget({}, total), 1024)
  assert.equal(memoryBudget({ memoryMultiplier: 2 }, total), 2048)
  assert.equal(memoryBudget({ memoryMultiplier: 0 }, total), 1024)
})

test('URL parsing preserves development HTTP and searches other text', () => {
  assert.equal(toUrl('localhost:3000/x'), 'http://localhost:3000/x')
  assert.equal(toUrl('example.com'), 'https://example.com')
  assert.equal(toUrl('two words'), 'https://www.google.com/search?q=two%20words')
})

test('force HTTPS upgrades only known non-local HTTP hosts', () => {
  const known = new Set(['github.com', 'google.com'])
  assert.equal(forceHttps('http://github.com/a', known), 'https://github.com/a')
  assert.equal(forceHttps('http://www.github.com/a', known), 'https://www.github.com/a')
  assert.equal(forceHttps('http://unknown.example/a', known), 'http://unknown.example/a')
  assert.equal(forceHttps('https://github.com/a', known), 'https://github.com/a')
  assert.equal(forceHttps('http://localhost:3000', known), 'http://localhost:3000')
})

test('liquid glass intensity defaults to 100 and clamps invalid values', () => {
  assert.equal(glassIntensity({}), 100)
  assert.equal(glassIntensity({ glassIntensity: 0 }), 0)
  assert.equal(glassIntensity({ glassIntensity: 45 }), 45)
  assert.equal(glassIntensity({ glassIntensity: -10 }), 100)
  assert.equal(glassIntensity({ glassIntensity: 200 }), 100)
})
