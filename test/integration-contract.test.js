const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', 'src')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

test('main process exposes every new feature IPC route', () => {
  const main = read('main.js')
  const channels = [
    'tab:menu', 'tab:mute', 'tab:pin', 'tab:group', 'tab:duplicate', 'tab:reopen',
    'tab:close-right', 'tab:close-others', 'tab:copy', 'tab:move-window', 'tab:preview',
    'block:list', 'site:history', 'site:set-js', 'site:set-cookie-policy', 'reader:toggle',
    'bm:export-html', 'bm:import-html', 'hist:export', 'hist:prune',
    'sync:upload', 'sync:download', 'sync:status', 'sync:token',
    'settings:get', 'settings:set', 'find:start', 'find:next', 'find:stop',
    'page:print', 'page:save', 'page:source', 'tasks:list', 'ext:toggle-bar', 'ext:options-bar',
  ]
  for (const channel of channels) assert.ok(main.includes(`'${channel}'`), `missing IPC channel ${channel}`)
})

test('new internal pages and toolbar controls exist', () => {
  for (const file of ['pages/safety/index.html', 'pages/safety/safety.js', 'pages/tasks/index.html', 'pages/tasks/tasks.js', 'pages/source/index.html', 'pages/source/source.js']) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing ${file}`)
  }
  const bar = read('ui/bar.html')
  for (const id of ['shieldpop', 'findpop', 'tab-preview']) assert.ok(bar.includes(`id="${id}"`), `missing #${id}`)
  for (const action of ['print', 'save', 'source', 'tasks', 'zreset', 'reopen']) assert.ok(bar.includes(`data-a="${action}"`), `missing menu action ${action}`)
})
