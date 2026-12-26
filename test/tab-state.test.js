const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  tabSnapshot, sessionData, parseSession, ClosedTabs,
  closeRight, closeOthers, orderPinned, matchTabs, memoryByProcess,
} = require('../src/tab-state')
const SessionStore = require('../src/session-store')

const tab = (id, extra = {}) => ({ id, title: 'Tab ' + id, url: 'https://example.com/' + id, favicon: '', incog: false, pinned: false, muted: false, groupId: '', ...extra })

test('tab snapshots include navigation, mute, pin and group state', () => {
  const t = tab(2, { pinned: true, muted: true, groupId: 'blue', view: { webContents: { navigationHistory: { getAllEntries: () => [{ url: 'https://example.com/a' }], getActiveIndex: () => 0 } } } })
  assert.deepEqual(tabSnapshot(t), {
    url: t.url, title: t.title, favicon: '', pinned: true, muted: true, groupId: 'blue', workspaceId: 'default',
    hist: { entries: [{ url: 'https://example.com/a' }], index: 0 },
  })
  assert.equal(tabSnapshot(tab(3, { incog: true })), null, 'incognito is never persisted')
})

test('session restore keeps the active tab and validates persisted data', () => {
  const data = sessionData([tab(1), tab(2, { pinned: true, groupId: 'blue', workspaceId: 'ws-1' }), tab(3, { incog: true })], 2, { blue: { collapsed: true } })
  assert.equal(data.tabs.length, 2)
  assert.equal(data.active, 1)
  assert.deepEqual(parseSession(JSON.stringify(data)), data)
  assert.deepEqual(parseSession('{bad'), { version: 1, active: 0, tabs: [], groups: {} })
  assert.deepEqual(parseSession(JSON.stringify({ tabs: [{ url: 'javascript:alert(1)' }] })), { version: 1, active: 0, tabs: [], groups: {} })
})

test('session store round-trips atomically and survives missing files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qat-session-'))
  const store = new SessionStore(path.join(dir, 'session.json'))
  assert.deepEqual(store.load(), { version: 1, active: 0, tabs: [], groups: {} })
  const data = sessionData([tab(1)], 1)
  store.save(data)
  assert.deepEqual(store.load(), data)
  assert.equal(fs.existsSync(path.join(dir, 'session.json.tmp')), false)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('closed tabs reopen most recently closed first and skip incognito', () => {
  const stack = new ClosedTabs(2)
  stack.push(tab(1))
  stack.push(tab(2, { incog: true }))
  stack.push(tab(3))
  stack.push(tab(4))
  assert.equal(stack.pop().id, 4)
  assert.equal(stack.pop().id, 3)
  assert.equal(stack.pop(), null)
})

test('tab bulk close operations preserve the requested tabs', () => {
  assert.deepEqual(closeRight([1, 2, 3, 4], 2), [3, 4])
  assert.deepEqual(closeRight([1, 2, 3], 3), [])
  assert.deepEqual(closeOthers([1, 2, 3, 4], 3), [1, 2, 4])
})

test('pinned tabs render first without changing their relative order', () => {
  const ordered = orderPinned([tab(1), tab(2, { pinned: true }), tab(3), tab(4, { pinned: true })])
  assert.deepEqual(ordered.map(t => t.id), [2, 4, 1, 3])
})

test('tab: omnibox search returns activation targets only for the prefix', () => {
  const tabs = [tab(1, { title: 'Qat project', url: 'https://github.com/Ayan-Nalawade/Qat' }), tab(2, { title: 'News' })]
  assert.deepEqual(matchTabs(tabs, 'github'), [])
  const hits = matchTabs(tabs, 'tab: qat')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].tabId, 1)
  assert.equal(hits[0].kind, 'tab')
  assert.equal(matchTabs(tabs, 'tab:').length, 2)
})

test('process metrics provide per-tab memory without using block counts', () => {
  const memory = memoryByProcess([{ pid: 10, memory: { privateBytes: 2048 } }, { pid: 11, memory: { privateBytes: 1024 } }])
  assert.equal(memory.get(10), 2)
  assert.equal(memory.get(11), 1)
})
