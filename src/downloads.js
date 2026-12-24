const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const put = require('./put');
const pe = require('./pe-scanner');

const file = () => path.join(app.getPath('userData'), 'downloads.json');
const active = new Map();
let items;
let nextId = 1;

const load = () => {
  if (items) return items;
  try {
    items = JSON.parse(fs.readFileSync(file(), 'utf8'));
    for (const r of items) if (r.id >= nextId) nextId = r.id + 1;
  } catch {
    items = [];
  }
  return items;
};

const save = () => put(file(), JSON.stringify(load().filter((r) => !r.incog && r.state !== 'progressing' && r.state !== 'paused')));

const attach = (ses, incog, onUpdate) => {
  ses.on('will-download', (_, item) => {
    const id = nextId++;
    const rec = {
      id,
      filename: item.getFilename(),
      url: item.getURL(),
      savePath: item.getSavePath(),
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      incog: !!incog,
      startTime: Date.now()
    };
    load().unshift(rec);
    active.set(id, item);
    item.on('updated', (_, state) => {
      rec.savePath = item.getSavePath();
      rec.receivedBytes = item.getReceivedBytes();
      rec.totalBytes = item.getTotalBytes();
      rec.state = item.isPaused() ? 'paused' : state;
      onUpdate();
    });
    item.once('done', (_, state) => {
      rec.savePath = item.getSavePath();
      rec.receivedBytes = item.getReceivedBytes();
      rec.totalBytes = item.getTotalBytes();
      rec.state = state;
      active.delete(id);
      if (state === 'completed') {
        rec.scan = { level: 'scanning', reason: 'Scanning file...' };
        onUpdate();
        pe.scanFile(rec.savePath).then((res) => {
          if (res) rec.scan = res;
          else delete rec.scan;
          if (!incog) save();
          onUpdate();
        }).catch(() => {});
      }
      if (!incog) save();
      onUpdate();
    });
    onUpdate();
  });
};

const list = () => load();
const pause = (id) => active.get(id)?.pause();
const resume = (id) => active.get(id)?.resume();
const cancel = (id) => active.get(id)?.cancel();
const open = (id) => {
  const r = load().find((x) => x.id === id);
  if (r?.scan?.level === 'dangerous') return { blocked: true, reason: r.scan.reason };
  if (r?.savePath) shell.openPath(r.savePath);
};
const show = (id) => { const r = load().find((x) => x.id === id); if (r?.savePath) shell.showItemInFolder(r.savePath); };
const clear = () => { items = load().filter((r) => r.state === 'progressing' || r.state === 'paused'); save(); };

module.exports = { attach, list, pause, resume, cancel, open, show, clear };
