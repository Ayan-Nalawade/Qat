const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

function load(name, userData) {
  const original = Module._load
  Module._load = function (request, parent, main) {
    if (request === 'electron') return { app: { getPath: () => userData } }
    return original.call(this, request, parent, main)
  }
  const file = require.resolve(`../src/${name}`)
  delete require.cache[file]
  try { return require(file) } finally { Module._load = original }
}

test('history prune deletes exactly entries older than the requested age', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qat-history-'))
  const hist = load('history', dir)
  const now = Date.now()
  hist.visit('https://new.example')
  hist.list()[0].at = now
  const old = now - 10 * 864e5
  const file = path.join(dir, 'history.json')
  hist.flush()
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
  rows.push({ u: 'https://old.example', t: 'Old', n: 1, v: old })
  fs.writeFileSync(file, JSON.stringify(rows))
  const fresh = load('history', dir)
  assert.equal(fresh.prune(7), 1)
  assert.deepEqual(fresh.list().map(e => e.url), ['https://new.example'])
  assert.equal(fresh.prune(0), 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('bookmark replace is used for exact gist restores', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qat-bookmarks-'))
  const bm = load('bookmarks', dir)
  bm.add([{ url: 'https://old.example', title: 'Old' }])
  bm.replace([{ url: 'https://new.example', title: 'New', folder: 'Work', icon: '' }])
  assert.deepEqual(bm.all(), [{ url: 'https://new.example', title: 'New', folder: 'Work', icon: '' }])
  fs.rmSync(dir, { recursive: true, force: true })
})

test('bookmark reorderFolder places folder before top-level bookmark when beforeFolder is null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qat-bookmarks-order-'))
  const bm = load('bookmarks', dir)
  bm.replace([
    { url: 'https://top.example', title: 'Top', folder: '', icon: '' },
    { url: 'https://work.example', title: 'Work', folder: 'Work', icon: '' },
  ])
  bm.reorderFolder('Work', 'https://top.example', null)
  assert.deepEqual(bm.all().map(b => b.url), ['https://work.example', 'https://top.example'])
  fs.rmSync(dir, { recursive: true, force: true })
})
