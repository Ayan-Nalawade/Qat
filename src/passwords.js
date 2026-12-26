const { app, safeStorage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const put = require('./put');

const file = () => path.join(app.getPath('userData'), 'passwords.json');
let cache = null, locked = false;

function load() {
  if (cache) return cache;
  let text;
  try {
    text = fs.readFileSync(file(), 'utf8');
  } catch {
    cache = [];
    return cache;
  }
  try {
    const raw = JSON.parse(text);
    if (raw.enc && safeStorage.isEncryptionAvailable()) {
      cache = JSON.parse(safeStorage.decryptString(Buffer.from(raw.data, 'base64')));
    } else if (!raw.enc) {
      cache = JSON.parse(raw.data);
    } else {
      locked = true;
      cache = [];
    }
  } catch {
    locked = true;
    cache = [];
  }
  return cache;
}

function persist() {
  if (locked) return;
  const json = JSON.stringify(cache);
  const enc = safeStorage.isEncryptionAvailable();
  const data = enc ? safeStorage.encryptString(json).toString('base64') : json;
  put(file(), JSON.stringify({ enc, data }));
}

function list() {
  return load().map(e => ({ ...e }));
}

function save({ origin, username, password } = {}) {
  if (!origin) return list();
  let norm;
  try {
    norm = new URL(origin).origin;
  } catch {
    try {
      norm = new URL('https://' + origin).origin;
    } catch {
      return list();
    }
  }
  const entries = load();
  if (locked) return list();
  const existing = entries.find(e => e.origin === norm && e.username === username);
  const updatedAt = Date.now();
  if (existing) {
    existing.password = password;
    existing.updatedAt = updatedAt;
  } else {
    entries.push({ id: crypto.randomUUID(), origin: norm, username, password, updatedAt });
  }
  persist();
  return list();
}

function remove(id) {
  load();
  if (locked) return;
  cache = cache.filter(e => e.id !== id);
  persist();
}

function forOrigin(url) {
  try {
    const norm = new URL(url).origin;
    return load().filter(e => e.origin === norm).map(e => ({ ...e }));
  } catch {
    return [];
  }
}

function generate(len = 16) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

function exportCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = load().map(e => `${q(e.origin)},${q(e.username)},${q(e.password)}`);
  return ['url,username,password', ...rows].join('\n');
}

function clear() {
  load();
  if (locked) return;
  cache = [];
  persist();
}

module.exports = { list, save, remove, forOrigin, generate, exportCsv, clear };
