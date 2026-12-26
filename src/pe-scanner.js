// Pure static PE/script malware scanner: reads raw bytes only, NEVER executes or loads files
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const PE_EXT = /\.(exe|dll|msi|scr|sys|cpl|ocx)$/i
const SCRIPT_EXT = /\.(ps1|bat|cmd|vbs|vbe|js|jse|hta|wsf)$/i

const MAX_FULL_READ_BYTES = 64 * 1024 * 1024
const HEADER_SAMPLE_BYTES = 4 * 1024 * 1024
const SCRIPT_SAMPLE_BYTES = 256 * 1024
const SECTION_ENTROPY_BYTES = 256 * 1024
const STRING_SAMPLE_BYTES = 2 * 1024 * 1024
const LOOKUP_TIMEOUT_MS = 3000

const DOS_HEADER_MIN_BYTES = 64
const PE_PTR_OFFSET = 60
const MZ_BYTE_0 = 0x4d
const MZ_BYTE_1 = 0x5a
const PE_SIGNATURE = 0x00004550
const COFF_HEADER_BYTES = 24
const OPT_HEADER_MIN_BYTES = 24
const PE32_PLUS_MAGIC = 0x20b
const MAX_SECTIONS = 32
const SECTION_HEADER_BYTES = 40

const DLL_CHAR_DYNAMIC_BASE = 0x0040
const DLL_CHAR_NX_COMPAT = 0x0100
const FILE_CHAR_DLL = 0x2000
const SCN_MEM_EXECUTE = 0x20000000
const SCN_RWX_MASK = 0xe0000000

const HIGH_SECTION_ENTROPY = 7.2
const HIGH_AVG_ENTROPY = 6.6
const OVERLAY_RATIO_THRESHOLD = 0.5
const API_SATURATION_COUNT = 2
const SIGMOID_CLAMP = 20
const DANGEROUS_THRESHOLD = 0.72
const SUSPICIOUS_THRESHOLD = 0.42
const MIN_HIT_WEIGHT = 0.3
const MAX_REPORTED_REASONS = 2

const KEYS = [
  'unsigned',
  'noAslr',
  'noDep',
  'highEnt',
  'avgHighEnt',
  'rwx',
  'zeroRaw',
  'packedName',
  'epOutsideCode',
  'bigOverlay',
  'injApis',
  'netApis',
  'evApis',
  'isDll',
]
const BIAS = -7.857
const W = [0.94, 2.96, 0.765, 3.962, 1.268, 3.258, 0.062, 1.387, 1.768, 1.204, 6.092, 3.183, 1.429, -5.399]
const LABELS = {
  unsigned: 'no digital signature',
  noAslr: 'ASLR disabled',
  noDep: 'DEP disabled',
  highEnt: 'packed/encrypted section',
  avgHighEnt: 'high overall entropy',
  rwx: 'writable+executable section',
  zeroRaw: 'hollow/zero-raw section',
  packedName: 'known packer section',
  epOutsideCode: 'entry point outside code section',
  bigOverlay: 'oversized binary overlay',
  injApis: 'process-injection APIs',
  netApis: 'network/downloader APIs',
  evApis: 'anti-debug/keylogger/crypto APIs',
}

function entropy(bytes) {
  if (!bytes.length) return 0
  const counts = new Uint32Array(256)
  for (let i = 0; i < bytes.length; i++) {
    counts[bytes[i]]++
  }
  let total = 0
  for (let i = 0; i < 256; i++) {
    if (!counts[i]) continue
    const p = counts[i] / bytes.length
    total -= p * Math.log2(p)
  }
  return total
}

function parsePE(buf) {
  if (!Buffer.isBuffer(buf)) return null
  if (buf.length < DOS_HEADER_MIN_BYTES || buf[0] !== MZ_BYTE_0 || buf[1] !== MZ_BYTE_1) return null

  const peOff = buf.readUInt32LE(PE_PTR_OFFSET)
  if (peOff + COFF_HEADER_BYTES > buf.length || buf.readUInt32LE(peOff) !== PE_SIGNATURE) return null

  const nSec = buf.readUInt16LE(peOff + 6)
  const optSz = buf.readUInt16LE(peOff + 20)
  const chars = buf.readUInt16LE(peOff + 22)
  const optOff = peOff + COFF_HEADER_BYTES
  if (optOff + optSz > buf.length || optSz < OPT_HEADER_MIN_BYTES) return null

  const is64 = buf.readUInt16LE(optOff) === PE32_PLUS_MAGIC
  const ep = buf.readUInt32LE(optOff + 16)
  const dllChars = optSz >= 72 ? buf.readUInt16LE(optOff + 70) : 0
  const ddOff = optOff + (is64 ? 112 : 96)
  const numDdOff = optOff + (is64 ? 108 : 92)
  const numDd = numDdOff + 4 <= optOff + optSz ? buf.readUInt32LE(numDdOff) : 0
  const secDirSize = numDd > 4 && ddOff + 40 <= optOff + optSz ? buf.readUInt32LE(ddOff + 36) : 0

  let secOff = optOff + optSz
  let maxRawEnd = 0
  let rwx = 0
  let maxEnt = 0
  let sumEnt = 0
  let zeroRaw = 0
  const sections = []

  const sectionLimit = Math.min(nSec, MAX_SECTIONS)
  for (let i = 0; i < sectionLimit && secOff + SECTION_HEADER_BYTES <= buf.length; i++, secOff += SECTION_HEADER_BYTES) {
    const name = buf.toString('ascii', secOff, secOff + 8).replace(/\0.*$/, '')
    const vSize = buf.readUInt32LE(secOff + 8)
    const vAddr = buf.readUInt32LE(secOff + 12)
    const rSize = buf.readUInt32LE(secOff + 16)
    const rPtr = buf.readUInt32LE(secOff + 20)
    const sChars = buf.readUInt32LE(secOff + 36)

    if (rPtr + rSize > maxRawEnd) maxRawEnd = Math.min(buf.length, rPtr + rSize)
    if (((sChars & SCN_RWX_MASK) >>> 0) === SCN_RWX_MASK) rwx++
    if (rSize === 0 && vSize > 0) zeroRaw++

    const slice = rSize > 0 && rPtr < buf.length
      ? buf.subarray(rPtr, Math.min(buf.length, rPtr + Math.min(rSize, SECTION_ENTROPY_BYTES)))
      : Buffer.alloc(0)
    const ent = entropy(slice)
    if (ent > maxEnt) maxEnt = ent
    sumEnt += ent
    sections.push({ name, vSize, vAddr, rSize, sChars })
  }

  const sample = buf.subarray(0, Math.min(buf.length, STRING_SAMPLE_BYTES)).toString('latin1')
  const injApis = ['VirtualAllocEx', 'WriteProcessMemory', 'CreateRemoteThread', 'NtUnmapViewOfSection', 'QueueUserAPC', 'SetWindowsHookEx'].filter(a => sample.includes(a)).length
  const netApis = ['URLDownloadToFile', 'InternetOpen', 'WinHttpOpen', 'ShellExecute', 'WinExec'].filter(a => sample.includes(a)).length
  const evApis = ['IsDebuggerPresent', 'CheckRemoteDebuggerPresent', 'GetAsyncKeyState', 'CryptEncrypt'].filter(a => sample.includes(a)).length

  const epInCode = sections.some(s => ep >= s.vAddr && ep < s.vAddr + Math.max(s.vSize, s.rSize) && (s.sChars & SCN_MEM_EXECUTE))

  return {
    unsigned: secDirSize === 0 ? 1 : 0,
    noAslr: (dllChars & DLL_CHAR_DYNAMIC_BASE) === 0 ? 1 : 0,
    noDep: (dllChars & DLL_CHAR_NX_COMPAT) === 0 ? 1 : 0,
    highEnt: maxEnt > HIGH_SECTION_ENTROPY ? 1 : 0,
    avgHighEnt: (sections.length ? sumEnt / sections.length : 0) > HIGH_AVG_ENTROPY ? 1 : 0,
    rwx: rwx > 0 ? 1 : 0,
    zeroRaw: zeroRaw > 0 ? 1 : 0,
    packedName: sections.some(s => /^(upx|aspack|mpress|themida|vmp|\.packed)/i.test(s.name)) ? 1 : 0,
    epOutsideCode: ep && sections.length && !epInCode ? 1 : 0,
    bigOverlay: buf.length > 0 && maxRawEnd > 0 && (buf.length - maxRawEnd) / buf.length > OVERLAY_RATIO_THRESHOLD ? 1 : 0,
    injApis: Math.min(1, injApis / API_SATURATION_COUNT),
    netApis: Math.min(1, netApis / API_SATURATION_COUNT),
    evApis: Math.min(1, evApis / API_SATURATION_COUNT),
    isDll: (chars & FILE_CHAR_DLL) ? 1 : 0,
  }
}

async function lookupHash(sha256) {
  try {
    const resp = await fetch('https://mb-api.abuse.ch/api/v1/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'query=get_info&hash=' + sha256,
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    })
    if (!resp.ok) return null
    const body = await resp.json()
    if (body?.query_status === 'ok' && body.data?.[0]) {
      return body.data[0].signature || 'known malware'
    }
  } catch {
    // MalwareBazaar lookup is best-effort; offline or timed-out scans fall back to static checks
  }
  return null
}

function readSample(filePath, size) {
  const sample = Buffer.alloc(Math.min(size, HEADER_SAMPLE_BYTES))
  const fd = fs.openSync(filePath, 'r')
  try {
    fs.readSync(fd, sample, 0, sample.length, 0)
  } finally {
    fs.closeSync(fd)
  }
  return sample
}

async function hashFile(filePath, fullBuffer) {
  const hash = crypto.createHash('sha256')
  if (fullBuffer) {
    hash.update(fullBuffer)
    return hash.digest('hex')
  }
  await new Promise((resolve, reject) => {
    fs.createReadStream(filePath)
      .on('data', chunk => hash.update(chunk))
      .on('end', resolve)
      .on('error', reject)
  })
  return hash.digest('hex')
}

function scanScript(buf, sha256) {
  const isUtf16 = (buf[0] === 0xff && buf[1] === 0xfe) || (buf.length > 4 && buf[1] === 0 && buf[3] === 0)
  const start = isUtf16 && buf[0] === 0xff ? 2 : 0
  const text = buf.toString(isUtf16 ? 'utf16le' : 'utf8', start, Math.min(buf.length, SCRIPT_SAMPLE_BYTES))
  const hits = [
    /-e(nc|ncodedcommand)\s+[A-Za-z0-9+/=]{20,}/i.test(text) && 'encoded PowerShell payload',
    /(DownloadString|Invoke-WebRequest|curl\s+http|certutil\s+-urlcache|bitsadmin)/i.test(text) && 'remote payload downloader',
    /(Invoke-Expression|\biex\b|mshta\s+http|wscript\.shell|powershell\s+-w\s+hidden)/i.test(text) && 'hidden script execution',
  ].filter(Boolean)

  if (hits.length >= 2) return { level: 'dangerous', reason: 'Blocked: ' + hits.join(' and '), sha256 }
  if (hits.length === 1) return { level: 'suspicious', reason: 'Caution: ' + hits[0], sha256 }
  return { level: 'safe', reason: 'No malicious script patterns found', sha256 }
}

async function scanFile(filePath) {
  if (typeof filePath !== 'string' || !filePath || !fs.existsSync(filePath)) return null
  const ext = path.extname(filePath)
  if (!PE_EXT.test(ext) && !SCRIPT_EXT.test(ext)) return null

  const stat = fs.statSync(filePath)
  const readAll = stat.size <= MAX_FULL_READ_BYTES
  const buf = readAll ? fs.readFileSync(filePath) : readSample(filePath, stat.size)
  const sha256 = await hashFile(filePath, readAll ? buf : null)

  const known = await lookupHash(sha256)
  if (known) {
    return { level: 'dangerous', reason: `Blocked: matches MalwareBazaar signature (${known})`, sha256 }
  }

  if (SCRIPT_EXT.test(ext)) return scanScript(buf, sha256)

  const feats = parsePE(buf)
  if (!feats) return { level: 'safe', reason: 'Non-PE binary', sha256 }

  const logit = KEYS.reduce((sum, key, i) => sum + feats[key] * W[i], BIAS)
  const score = 1 / (1 + Math.exp(-Math.max(-SIGMOID_CLAMP, Math.min(SIGMOID_CLAMP, logit))))
  const hits = KEYS
    .map((key, i) => (feats[key] > 0 && W[i] > MIN_HIT_WEIGHT && LABELS[key] ? { reason: LABELS[key], weight: feats[key] * W[i] } : null))
    .filter(Boolean)
    .sort((a, b) => b.weight - a.weight)

  const topReasons = hits.slice(0, MAX_REPORTED_REASONS).map(h => h.reason).join(', ')
  if (score >= DANGEROUS_THRESHOLD) return { level: 'dangerous', reason: 'Blocked: ' + topReasons, sha256 }
  if (score >= SUSPICIOUS_THRESHOLD) return { level: 'suspicious', reason: 'Caution: ' + topReasons, sha256 }
  return { level: 'safe', reason: 'PE binary passed static checks', sha256 }
}

module.exports = { scanFile, parsePE }
