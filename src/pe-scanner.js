// Pure static PE/script malware scanner: reads raw bytes only, NEVER executes or loads files
const crypto = require('crypto'), fs = require('fs'), path = require('path')

const PE_EXT = /\.(exe|dll|msi|scr|sys|cpl|ocx)$/i
const SCRIPT_EXT = /\.(ps1|bat|cmd|vbs|vbe|js|jse|hta|wsf)$/i
const KEYS = ['unsigned', 'noAslr', 'noDep', 'highEnt', 'avgHighEnt', 'rwx', 'zeroRaw', 'packedName', 'epOutsideCode', 'bigOverlay', 'injApis', 'netApis', 'evApis', 'isDll']
const BIAS = -7.857
const W = [0.94, 2.96, 0.765, 3.962, 1.268, 3.258, 0.062, 1.387, 1.768, 1.204, 6.092, 3.183, 1.429, -5.399]
const LABELS = {
  unsigned: 'no digital signature', noAslr: 'ASLR disabled', noDep: 'DEP disabled', highEnt: 'packed/encrypted section',
  avgHighEnt: 'high overall entropy', rwx: 'writable+executable section', zeroRaw: 'hollow/zero-raw section', packedName: 'known packer section',
  epOutsideCode: 'entry point outside code section', bigOverlay: 'oversized binary overlay', injApis: 'process-injection APIs',
  netApis: 'network/downloader APIs', evApis: 'anti-debug/keylogger/crypto APIs',
}

function entropy(b) {
  if (!b.length) return 0
  const c = new Uint32Array(256)
  for (let i = 0; i < b.length; i++) c[b[i]]++
  let e = 0
  for (let i = 0; i < 256; i++) if (c[i]) { const p = c[i] / b.length; e -= p * Math.log2(p) }
  return e
}

function parsePE(buf) {
  if (buf.length < 64 || buf[0] !== 0x4d || buf[1] !== 0x5a) return null
  const peOff = buf.readUInt32LE(60)
  if (peOff + 24 > buf.length || buf.readUInt32LE(peOff) !== 0x00004550) return null
  const nSec = buf.readUInt16LE(peOff + 6), optSz = buf.readUInt16LE(peOff + 20), chars = buf.readUInt16LE(peOff + 22), optOff = peOff + 24
  if (optOff + optSz > buf.length || optSz < 24) return null
  const is64 = buf.readUInt16LE(optOff) === 0x20b, ep = buf.readUInt32LE(optOff + 16), dllChars = optSz >= 72 ? buf.readUInt16LE(optOff + 70) : 0
  const ddOff = optOff + (is64 ? 112 : 96), numDd = optOff + (is64 ? 108 : 92) + 4 <= optOff + optSz ? buf.readUInt32LE(optOff + (is64 ? 108 : 92)) : 0
  const secDirSize = numDd > 4 && ddOff + 40 <= optOff + optSz ? buf.readUInt32LE(ddOff + 36) : 0
  let secOff = optOff + optSz, maxRawEnd = 0, rwx = 0, maxEnt = 0, sumEnt = 0, zeroRaw = 0
  const secs = []
  for (let i = 0; i < Math.min(nSec, 32) && secOff + 40 <= buf.length; i++, secOff += 40) {
    const name = buf.toString('ascii', secOff, secOff + 8).replace(/\0.*$/, '')
    const vSize = buf.readUInt32LE(secOff + 8), vAddr = buf.readUInt32LE(secOff + 12), rSize = buf.readUInt32LE(secOff + 16), rPtr = buf.readUInt32LE(secOff + 20), sChars = buf.readUInt32LE(secOff + 36)
    if (rPtr + rSize > maxRawEnd) maxRawEnd = Math.min(buf.length, rPtr + rSize)
    if (((sChars & 0xe0000000) >>> 0) === 0xe0000000) rwx++
    if (rSize === 0 && vSize > 0) zeroRaw++
    const ent = entropy(rSize > 0 && rPtr < buf.length ? buf.subarray(rPtr, Math.min(buf.length, rPtr + Math.min(rSize, 262144))) : Buffer.alloc(0))
    if (ent > maxEnt) maxEnt = ent
    sumEnt += ent
    secs.push({ name, vSize, vAddr, rSize, sChars })
  }
  const sample = buf.subarray(0, Math.min(buf.length, 2 * 1024 * 1024)).toString('latin1')
  const injApis = ['VirtualAllocEx', 'WriteProcessMemory', 'CreateRemoteThread', 'NtUnmapViewOfSection', 'QueueUserAPC', 'SetWindowsHookEx'].filter(a => sample.includes(a)).length
  const netApis = ['URLDownloadToFile', 'InternetOpen', 'WinHttpOpen', 'ShellExecute', 'WinExec'].filter(a => sample.includes(a)).length
  const evApis = ['IsDebuggerPresent', 'CheckRemoteDebuggerPresent', 'GetAsyncKeyState', 'CryptEncrypt'].filter(a => sample.includes(a)).length
  return {
    unsigned: secDirSize === 0 ? 1 : 0, noAslr: (dllChars & 0x0040) === 0 ? 1 : 0, noDep: (dllChars & 0x0100) === 0 ? 1 : 0,
    highEnt: maxEnt > 7.2 ? 1 : 0, avgHighEnt: (secs.length ? sumEnt / secs.length : 0) > 6.6 ? 1 : 0, rwx: rwx > 0 ? 1 : 0, zeroRaw: zeroRaw > 0 ? 1 : 0,
    packedName: secs.some(s => /^(upx|aspack|mpress|themida|vmp|\.packed)/i.test(s.name)) ? 1 : 0,
    epOutsideCode: ep && secs.length && !secs.some(s => ep >= s.vAddr && ep < s.vAddr + Math.max(s.vSize, s.rSize) && (s.sChars & 0x20000000)) ? 1 : 0,
    bigOverlay: buf.length > 0 && maxRawEnd > 0 && (buf.length - maxRawEnd) / buf.length > 0.5 ? 1 : 0,
    injApis: Math.min(1, injApis / 2), netApis: Math.min(1, netApis / 2), evApis: Math.min(1, evApis / 2), isDll: (chars & 0x2000) ? 1 : 0,
  }
}

async function lookupHash(sha256) {
  try {
    const r = await fetch('https://mb-api.abuse.ch/api/v1/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'query=get_info&hash=' + sha256, signal: AbortSignal.timeout(3000) })
    const j = await r.json()
    if (j?.query_status === 'ok' && j.data?.[0]) return j.data[0].signature || 'known malware'
  } catch {}
  return null
}

async function scanFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null
  const ext = path.extname(filePath)
  if (!PE_EXT.test(ext) && !SCRIPT_EXT.test(ext)) return null
  const st = fs.statSync(filePath), hash = crypto.createHash('sha256')
  const buf = st.size <= 64 * 1024 * 1024 ? fs.readFileSync(filePath) : (() => { const b = Buffer.alloc(Math.min(st.size, 4 * 1024 * 1024)), fd = fs.openSync(filePath, 'r'); try { fs.readSync(fd, b, 0, b.length, 0) } finally { fs.closeSync(fd) } return b })()
  if (st.size <= 64 * 1024 * 1024) hash.update(buf); else await new Promise((ok, no) => fs.createReadStream(filePath).on('data', d => hash.update(d)).on('end', ok).on('error', no))
  const sha256 = hash.digest('hex')
  const known = await lookupHash(sha256)
  if (known) return { level: 'dangerous', reason: `Blocked: matches MalwareBazaar signature (${known})`, sha256 }

  if (SCRIPT_EXT.test(ext)) {
    const isU16 = (buf[0] === 0xff && buf[1] === 0xfe) || (buf.length > 4 && buf[1] === 0 && buf[3] === 0)
    const txt = buf.toString(isU16 ? 'utf16le' : 'utf8', isU16 && buf[0] === 0xff ? 2 : 0, Math.min(buf.length, 256 * 1024))
    const hits = [
      /-e(nc|ncodedcommand)\s+[A-Za-z0-9+/=]{20,}/i.test(txt) && 'encoded PowerShell payload',
      /(DownloadString|Invoke-WebRequest|curl\s+http|certutil\s+-urlcache|bitsadmin)/i.test(txt) && 'remote payload downloader',
      /(Invoke-Expression|\biex\b|mshta\s+http|wscript\.shell|powershell\s+-w\s+hidden)/i.test(txt) && 'hidden script execution',
    ].filter(Boolean)
    if (hits.length >= 2) return { level: 'dangerous', reason: 'Blocked: ' + hits.join(' and '), sha256 }
    if (hits.length === 1) return { level: 'suspicious', reason: 'Caution: ' + hits[0], sha256 }
    return { level: 'safe', reason: 'No malicious script patterns found', sha256 }
  }

  const feats = parsePE(buf)
  if (!feats) return { level: 'safe', reason: 'Non-PE binary', sha256 }
  const z = KEYS.reduce((s, k, i) => s + feats[k] * W[i], BIAS)
  const p = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))))
  const hits = KEYS.map((k, i) => (feats[k] > 0 && W[i] > 0.3 && LABELS[k] ? { r: LABELS[k], w: feats[k] * W[i] } : null)).filter(Boolean).sort((a, b) => b.w - a.w)
  if (p >= 0.72) return { level: 'dangerous', reason: 'Blocked: ' + hits.slice(0, 2).map(h => h.r).join(', '), sha256 }
  if (p >= 0.42) return { level: 'suspicious', reason: 'Caution: ' + hits.slice(0, 2).map(h => h.r).join(', '), sha256 }
  return { level: 'safe', reason: 'PE binary passed static checks', sha256 }
}

module.exports = { scanFile, parsePE }
