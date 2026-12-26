const { app, shell } = require('electron')
const fs = require('fs')
const path = require('path')
const put = require('./put')
const pe = require('./pe-scanner')

const file = () => path.join(app.getPath('userData'), 'downloads.json')
const active = new Map()
let items = null
let nextId = 1

function load() {
  if (items) return items

  let raw
  try {
    raw = fs.readFileSync(file(), 'utf8')
  } catch (err) {
    // Missing store file is expected on first boot
    if (err.code !== 'ENOENT') {
      console.error('Failed to read downloads file:', err.message)
    }
    items = []
    return items
  }

  try {
    const parsed = JSON.parse(raw)
    items = Array.isArray(parsed) ? parsed : []
    for (const rec of items) {
      if (rec.id >= nextId) nextId = rec.id + 1
      if (rec.scan?.level === 'scanning') delete rec.scan
    }
  } catch (err) {
    console.error('Failed to parse downloads file:', err.message)
    items = []
  }

  return items
}

function save() {
  const persisted = load().filter(
    r => !r.incog && r.state !== 'progressing' && r.state !== 'paused'
  )
  put(file(), JSON.stringify(persisted))
}

function syncProgress(rec, dlItem) {
  rec.savePath = dlItem.getSavePath()
  rec.receivedBytes = dlItem.getReceivedBytes()
  rec.totalBytes = dlItem.getTotalBytes()
}

function attach(ses, incog, onUpdate) {
  if (!ses || typeof onUpdate !== 'function') return

  ses.on('will-download', (_, dlItem) => {
    const id = nextId++
    const rec = {
      id,
      filename: dlItem.getFilename(),
      url: dlItem.getURL(),
      savePath: dlItem.getSavePath(),
      totalBytes: dlItem.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      incog: Boolean(incog),
      startTime: Date.now(),
    }
    load().unshift(rec)
    active.set(id, dlItem)

    dlItem.on('updated', (_, state) => {
      syncProgress(rec, dlItem)
      rec.state = dlItem.isPaused() ? 'paused' : state
      onUpdate()
    })

    dlItem.on('done', (_, state) => {
      syncProgress(rec, dlItem)
      rec.state = state
      if (state !== 'interrupted' || !dlItem.canResume()) {
        active.delete(id)
      }

      if (state !== 'completed') {
        if (!incog) save()
        onUpdate()
        return
      }

      rec.scan = { level: 'scanning', reason: 'Scanning file...' }
      onUpdate()
      pe.scanFile(rec.savePath).then((verdict) => {
        if (verdict) rec.scan = verdict
        else delete rec.scan
        if (!incog) save()
        onUpdate()
      }).catch((err) => {
        console.error('Download scan failed:', err.message)
        rec.scan = { level: 'unknown', reason: 'Scan failed' }
        if (!incog) save()
        onUpdate()
      })
    })

    onUpdate()
  })
}

const list = (incog = false) => load().filter(r => (incog ? true : !r.incog))

function pause(id) {
  const dlItem = active.get(id)
  if (!dlItem) return
  dlItem.pause()
  const rec = load().find(r => r.id === id)
  if (rec) rec.state = 'paused'
}

function resume(id) {
  const dlItem = active.get(id)
  if (!dlItem?.canResume()) return
  dlItem.resume()
  const rec = load().find(r => r.id === id)
  if (rec) rec.state = 'progressing'
}

const cancel = id => active.get(id)?.cancel()

function open(id) {
  const rec = load().find(r => r.id === id)
  if (!rec || rec.state !== 'completed') return
  if (rec.scan?.level === 'dangerous' || rec.scan?.level === 'scanning') {
    return { blocked: true, reason: rec.scan.reason }
  }
  if (rec.savePath) shell.openPath(rec.savePath)
}

function show(id) {
  const rec = load().find(r => r.id === id)
  if (rec?.savePath) shell.showItemInFolder(rec.savePath)
}

function clear() {
  items = load().filter(r => r.state === 'progressing' || r.state === 'paused')
  save()
}

module.exports = { attach, list, pause, resume, cancel, open, show, clear }
