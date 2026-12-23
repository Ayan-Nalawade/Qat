const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { toNetscape, fromNetscape } = require('../src/bookmark-io')
const { GistSync } = require('../src/gist')

test('Netscape bookmark export preserves titles, URLs and folders', () => {
  const html = toNetscape([{ url: 'https://example.com/?a=1&b=2', title: 'A <B>', folder: 'Work', icon: '' }])
  assert.match(html, /<!DOCTYPE NETSCAPE-Bookmark-file-1>/)
  assert.match(html, /A &lt;B&gt;/)
  assert.match(html, /HREF="https:\/\/example.com\/\?a=1&amp;b=2"/)
  assert.match(html, /<H3[^>]*>Work<\/H3>/)
  assert.deepEqual(fromNetscape(html), [{ url: 'https://example.com/?a=1&b=2', title: 'A <B>', folder: 'Work', icon: '' }])
})

test('Netscape import handles nested folders and ignores non-web links', () => {
  const html = `<DL><p><DT><H3>Outer</H3><DL><p><DT><H3>Inner</H3><DL><p><DT><A HREF="https://example.com" ICON="data:image/png;base64,x">Example</A><DT><A HREF="javascript:alert(1)">Bad</A></DL><p></DL><p><DT><A HREF="http://other.example">Other</A></DL><p>`
  assert.deepEqual(fromNetscape(html), [
    { url: 'https://example.com', title: 'Example', folder: 'Outer/Inner', icon: 'data:image/png;base64,x' },
    { url: 'http://other.example', title: 'Other', folder: '', icon: '' },
  ])
})

test('gist sync uploads bookmarks and settings to separate files', async () => {
  const calls = []
  const fetch = async (url, options) => {
    calls.push({ url, options })
    if (options.method === 'GET') return { ok: true, status: 200, json: async () => ({ id: 'g1', files: {} }) }
    return { ok: true, status: 200, json: async () => ({ id: 'g1' }) }
  }
  const sync = new GistSync({ token: () => 'secret', gistId: () => 'g1', saveGistId: () => {}, fetch })
  await sync.upload({ bookmarks: [{ url: 'https://example.com' }], settings: { homePage: 'https://example.com' } })
  const patch = calls.at(-1)
  assert.equal(patch.options.method, 'PATCH')
  assert.equal(patch.options.headers.Authorization, 'Bearer secret')
  const body = JSON.parse(patch.options.body)
  assert.ok(body.files['qat-bookmarks.json'])
  assert.ok(body.files['qat-settings.json'])
})

test('gist sync creates a private gist on first upload', async () => {
  let saved = '', request
  const sync = new GistSync({ token: () => 'secret', gistId: () => '', saveGistId: id => { saved = id }, fetch: async (url, options) => { request = { url, options }; return { ok: true, status: 201, json: async () => ({ id: 'new-id' }) } } })
  await sync.upload({ bookmarks: [], settings: {} })
  assert.equal(request.options.method, 'POST')
  assert.equal(JSON.parse(request.options.body).public, false)
  assert.equal(saved, 'new-id')
})

test('gist sync downloads and validates both payloads', async () => {
  const sync = new GistSync({ token: () => 'secret', gistId: () => 'g1', saveGistId: () => {}, fetch: async () => ({ ok: true, status: 200, json: async () => ({ files: {
    'qat-bookmarks.json': { content: JSON.stringify([{ url: 'https://example.com', title: 'Example' }]) },
    'qat-settings.json': { content: JSON.stringify({ homePage: 'https://example.com' }) },
  } }) }) })
  const data = await sync.download()
  assert.equal(data.bookmarks[0].url, 'https://example.com')
  assert.equal(data.settings.homePage, 'https://example.com')
  await assert.rejects(() => new GistSync({ token: () => '', gistId: () => 'g1', saveGistId: () => {}, fetch }).upload({ bookmarks: [], settings: {} }), /GitHub token/)
})
