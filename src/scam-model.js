// Hybrid URL char-ngram model (trained on URLhaus + OpenPhish) + page/TLS classifier
const urlModel = require('./url-weights.json')

const BRANDS = {
  paypal: ['paypal.com'], amazon: ['amazon.com', 'amazon.co.uk', 'amazon.ca'], apple: ['apple.com', 'icloud.com'],
  microsoft: ['microsoft.com', 'live.com', 'outlook.com'], google: ['google.com', 'accounts.google.com'],
  netflix: ['netflix.com'], coinbase: ['coinbase.com'], binance: ['binance.com'], steam: ['steampowered.com', 'steamcommunity.com'],
  chase: ['chase.com'], bankofamerica: ['bankofamerica.com'], wellsfargo: ['wellsfargo.com'], discord: ['discord.com'],
  roblox: ['roblox.com'], dhl: ['dhl.com'], fedex: ['fedex.com'], usps: ['usps.com'], irs: ['irs.gov'],
  adobe: ['adobe.com'], nvidia: ['nvidia.com'],
}

const BIAS = -4.512
const W = [2.2, 2.083, 2.083, 2.4, 2.083, 0.8, 0.933, 2.46, 2.585, -1.138, 2.537, 0.246, 2.548, 1.062, 1.692, 0.697, 2.7, 2.297, 5.054, 2.505, 4.089, 1.425, -5.702]
const REASONS = [
  'uses a punycode lookalike domain', 'uses a raw IP address', 'uses an unencrypted connection', 'uses a high-risk domain ending',
  'uses excessive subdomains', 'uses an unusually long domain', 'uses lookalike digits in the domain', 'has a brand-new SSL certificate',
  'impersonates a known brand on an unrelated domain', 'asks for a password', 'asks for payment card details', 'submits forms to another domain',
  'uses urgent account-suspension wording', 'promotes a crypto giveaway', 'pushes a prize giveaway', 'mimics a tech-support virus alert',
  'distributes cracked software or keygens', 'asks you to disable antivirus', 'pushes a fake software or browser update', 'offers game cheats or generators',
  'hosts direct executable downloads', 'uses a zip password to bypass scanners', '',
]

function urlProb(url) {
  const u = String(url || '').toLowerCase().replace(/^https?:\/\//, ''), idx = []
  for (let n = 3; n <= 4; n++) for (let i = 0; i <= u.length - n; i++) {
    let h = 2166136261, s = u.slice(i, i + n)
    for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619) }
    idx.push((h >>> 0) % urlModel.d)
  }
  if (!idx.length) return 0
  let z = urlModel.b
  const scale = urlModel.s / 127
  for (const k of idx) z += urlModel.w[k] * scale
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z / Math.max(1, Math.sqrt(idx.length))))))
}

function extract(f = {}) {
  f ||= {}
  const h = (f.host || '').toLowerCase(), u = (f.url || '').toLowerCase(), txt = ((f.title || '') + ' ' + (f.desc || '') + ' ' + (f.text || '')).toLowerCase()
  const brandMismatch = Object.entries(BRANDS).some(([b, ok]) => (new RegExp('(^|[.-])' + b + '([.-]|$)').test(h) || txt.includes(b + ' account') || txt.includes(b + ' login') || txt.includes('official ' + b)) && !ok.some(d => h === d || h.endsWith('.' + d))) ? 1 : 0
  return [
    f.punycode ? 1 : 0, f.ipHost ? 1 : 0, f.https === false ? 1 : 0,
    /\.(xyz|top|tk|ml|ga|cf|gq|click|buzz|work|icu|monster|loan|win|bid|cc|ru|su|pw|club|site|online|fun|pro|store|vip)$/i.test(h) ? 1 : 0,
    h.split('.').length >= 4 ? 1 : 0, h.length > 35 ? 1 : 0, /[a-z][01345][a-z]/i.test(h.split('.')[0]) ? 1 : 0,
    f.certAgeDays != null && f.certAgeDays < 14 ? 1 : 0, brandMismatch,
    f.password ? 1 : 0, f.card ? 1 : 0, (f.forms || []).length > 0 ? 1 : 0,
    /(verify your account|account (has been )?(limited|suspended|locked)|unusual activity|confirm your (identity|account)|update (your )?payment)/i.test(txt) ? 1 : 0,
    /(double your|send [\d.]+ ?(btc|eth|usdt|sol)|crypto giveaway|btc giveaway|airdrop claim)/i.test(txt) ? 1 : 0,
    /(you have won|claim your (free )?prize|congratulations winner|gift card giveaway|free iphone)/i.test(txt) ? 1 : 0,
    /(virus detected|windows defender alert|call (microsoft |apple )?support|toll[- ]?free|your pc is infected)/i.test(txt) ? 1 : 0,
    /(free crack|cracked|keygen|serial key|license key|activated|full version free|repack|pre-activated|activator|kms ?pico|patcher|warez|nulled|mod apk)/i.test(txt + ' ' + h + ' ' + u) ? 1 : 0,
    /(disable (your )?(antivirus|windows defender|firewall)|turn off (antivirus|defender|smartscreen)|false positive|run as administrator)/i.test(txt) ? 1 : 0,
    /(browser (is )?out of date|update (your )?(browser|chrome|flash|player|driver)s? (now|required)|critical security update|driver updater|pc cleaner|speed up your pc)/i.test(txt) ? 1 : 0,
    /(robux generator|free robux|v-bucks generator|aimbot|wallhack|esp hack|roblox executor|synapse|krnl|mod menu|unlimited coins|hack tool)/i.test(txt + ' ' + h) ? 1 : 0,
    (f.execLinks || 0) > 0 || /\.(exe|msi|bat|cmd|ps1|vbs|scr|hta|apk)(\?|$)/i.test(u) ? 1 : 0,
    /(zip password|password[: ]*(1234|infected|crack|setup)|extract with password)/i.test(txt) ? 1 : 0,
    /(documentation|open source|tutorial|article|programming|news|community|forum|wikipedia|recipes|api reference|release notes)/i.test(txt) ? 1 : 0,
  ]
}

function classify(facts = {}) {
  facts ||= {}
  const x = extract(facts), up = urlProb(facts.url)
  const z = x.reduce((s, v, i) => s + v * W[i], BIAS)
  const fp = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))))
  const p = Math.max(fp, up * 0.92)
  const hits = x.map((v, i) => (v && REASONS[i] && W[i] > 0.2 ? { r: REASONS[i], w: W[i] } : null)).filter(Boolean).sort((a, b) => b.w - a.w)
  if (up >= 0.78 && !hits.length) hits.push({ r: 'matches URLhaus/OpenPhish malware URL patterns', w: 4 })
  if (p >= 0.72) return { level: 'dangerous', reason: 'Likely scam/malware: ' + (hits.slice(0, 2).map(h => h.r).join(' and ') || 'matches known malware URL patterns') + '.' }
  if (p >= 0.44) return { level: 'suspicious', reason: 'Caution: ' + (hits[0]?.r || 'URL resembles phishing/malware patterns') + '.' }
  return { level: 'safe', reason: 'No scam or malware signs detected.' }
}

module.exports = { classify }
