const test = require('node:test')
const assert = require('node:assert/strict')

const { thirdParty, filterCookieHeaders, filterSetCookie } = require('../src/cookie-policy')
const { extractArticle, readerHtml } = require('../src/reader')

test('third-party cookie policy compares the request with the top-level site', () => {
  assert.equal(thirdParty('https://cdn.example.net/a', 'https://example.com/page', new Set(['example.com'])), true)
  assert.equal(thirdParty('https://api.example.com/a', 'https://example.com/page', new Set(['example.com'])), false)
  assert.equal(thirdParty('https://cdn.example.net/a', 'https://other.example/page', new Set(['example.com'])), false)
  assert.equal(thirdParty('https://cdn.example.net/a', '', new Set(['example.com'])), false)
})

test('cookie policy removes request cookies and response set-cookie only when blocked', () => {
  assert.deepEqual(filterCookieHeaders({ Cookie: 'a=1', Accept: '*/*' }, true), { Accept: '*/*' })
  assert.deepEqual(filterCookieHeaders({ Cookie: 'a=1' }, false), { Cookie: 'a=1' })
  assert.deepEqual(filterSetCookie({ 'Set-Cookie': ['a=1'], 'Content-Type': 'text/html' }, true), { 'Content-Type': 'text/html' })
  assert.deepEqual(filterSetCookie({ 'Set-Cookie': ['a=1'] }, false), { 'Set-Cookie': ['a=1'] })
})

test('reader extraction prefers substantial article content and escapes source HTML', () => {
  const source = `<html><head><title>A & B</title></head><body><nav>Menu</nav><article><h1>Heading</h1><p>${'Readable text. '.repeat(20)}</p><script>alert(1)</script></article></body></html>`
  const article = extractArticle(source)
  assert.equal(article.title, 'A & B')
  assert.match(article.html, /<article>/)
  assert.doesNotMatch(article.html, /<script>/)
  const out = readerHtml(article)
  assert.match(out, /A &amp; B/)
  assert.doesNotMatch(out, /<script>/)
})
