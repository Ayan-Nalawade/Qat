const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', 'src')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

test('existing menu shortcuts remain wired', () => {
  const main = read('main.js'), bar = read('ui/bar.html')
  assert.match(main, /k === '0'\) zoom\(0\)/)
  assert.match(main, /incog: \(\) => newIncognito\(\)/)
  assert.match(main, /dev: \(\) => active\(\)\.view\?\.webContents\.toggleDevTools\(\)/)
  assert.match(main, /full: \(\) => win\.setFullScreen/)
  assert.match(main, /bmbar: \(\)/)
  assert.match(bar, /data-a="incog"/)
  assert.match(bar, /data-a="bmbar"/)
})

test('existing extension management and site cookie deletion remain wired', () => {
  const extPage = read('pages/extensions/extensions.js')
  const main = read('main.js')
  assert.match(extPage, /Options/, 'extension options link')
  assert.match(extPage, /confirm\('Remove '/, 'extension removal confirmation')
  assert.match(extPage, /qat\.ext\.load\(\)/, 'load unpacked')
  assert.match(extPage, /qat\.ext\.import\(/, 'Chrome extension import')
  assert.match(main, /site:del-cookies/)
  assert.match(read('ui/bar.js'), /Delete cookies for this site/)
})
