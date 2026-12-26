// Hybrid URL char-ngram model (trained on URLhaus + OpenPhish) + page/TLS classifier
const urlModel = require('./url-weights.json')

const FNV_OFFSET = 2166136261
const FNV_PRIME = 16777619
const NGRAM_MIN = 3
const NGRAM_MAX = 4
const QUANT_SCALE_DIVISOR = 127
const SIGMOID_CLAMP = 20

const MIN_EXCESSIVE_SUBDOMAINS = 4
const LONG_HOST_CHARS = 35
const NEW_CERT_DAYS = 14

const URL_MODEL_WEIGHT = 0.92
const URL_HIT_THRESHOLD = 0.78
const URL_HIT_WEIGHT = 4
const DANGEROUS_THRESHOLD = 0.72
const SUSPICIOUS_THRESHOLD = 0.44
const MIN_REASON_WEIGHT = 0.2
const MAX_REPORTED_REASONS = 2

const BRANDS = {
  paypal: ['paypal.com'],
  amazon: ['amazon.com', 'amazon.co.uk', 'amazon.ca'],
  apple: ['apple.com', 'icloud.com'],
  microsoft: ['microsoft.com', 'live.com', 'outlook.com'],
  google: ['google.com', 'accounts.google.com'],
  netflix: ['netflix.com'],
  coinbase: ['coinbase.com'],
  binance: ['binance.com'],
  steam: ['steampowered.com', 'steamcommunity.com'],
  chase: ['chase.com'],
  bankofamerica: ['bankofamerica.com'],
  wellsfargo: ['wellsfargo.com'],
  discord: ['discord.com'],
  roblox: ['roblox.com'],
  dhl: ['dhl.com'],
  fedex: ['fedex.com'],
  usps: ['usps.com'],
  irs: ['irs.gov'],
  adobe: ['adobe.com'],
  nvidia: ['nvidia.com'],
}

const BIAS = -4.512
const W = [2.2, 2.083, 2.083, 2.4, 2.083, 0.8, 0.933, 2.46, 2.585, -1.138, 2.537, 0.246, 2.548, 1.062, 1.692, 0.697, 2.7, 2.297, 5.054, 2.505, 4.089, 1.425, -5.702]
const REASONS = [
  'uses a punycode lookalike domain',
  'uses a raw IP address',
  'uses an unencrypted connection',
  'uses a high-risk domain ending',
  'uses excessive subdomains',
  'uses an unusually long domain',
  'uses lookalike digits in the domain',
  'has a brand-new SSL certificate',
  'impersonates a known brand on an unrelated domain',
  'asks for a password',
  'asks for payment card details',
  'submits forms to another domain',
  'uses urgent account-suspension wording',
  'promotes a crypto giveaway',
  'pushes a prize giveaway',
  'mimics a tech-support virus alert',
  'distributes cracked software or keygens',
  'asks you to disable antivirus',
  'pushes a fake software or browser update',
  'offers game cheats or generators',
  'hosts direct executable downloads',
  'uses a zip password to bypass scanners',
  '',
]

function sigmoid(z) {
  const clamped = Math.max(-SIGMOID_CLAMP, Math.min(SIGMOID_CLAMP, z))
  return 1 / (1 + Math.exp(-clamped))
}

function urlProb(url) {
  const normalized = String(url || '').toLowerCase().replace(/^https?:\/\//, '')
  const indices = []
  for (let n = NGRAM_MIN; n <= NGRAM_MAX; n++) {
    for (let i = 0; i <= normalized.length - n; i++) {
      let hash = FNV_OFFSET
      const gram = normalized.slice(i, i + n)
      for (let k = 0; k < gram.length; k++) {
        hash ^= gram.charCodeAt(k)
        hash = Math.imul(hash, FNV_PRIME)
      }
      indices.push((hash >>> 0) % urlModel.d)
    }
  }
  if (!indices.length) return 0
  let score = urlModel.b
  const scale = urlModel.s / QUANT_SCALE_DIVISOR
  for (const idx of indices) {
    score += urlModel.w[idx] * scale
  }
  return sigmoid(score / Math.max(1, Math.sqrt(indices.length)))
}

function hasBrandMismatch(host, text) {
  return Object.entries(BRANDS).some(([brand, officialHosts]) => {
    const mentionsBrand =
      new RegExp('(^|[.-])' + brand + '([.-]|$)').test(host) ||
      text.includes(brand + ' account') ||
      text.includes(brand + ' login') ||
      text.includes('official ' + brand)
    const isOfficial = officialHosts.some(domain => host === domain || host.endsWith('.' + domain))
    return mentionsBrand && !isOfficial
  })
}

function extractFeatures(facts) {
  const host = String(facts.host || '').toLowerCase()
  const url = String(facts.url || '').toLowerCase()
  const text = (String(facts.title || '') + ' ' + String(facts.desc || '') + ' ' + String(facts.text || '')).toLowerCase()

  return [
    facts.punycode ? 1 : 0,
    facts.ipHost ? 1 : 0,
    facts.https === false ? 1 : 0,
    /\.(xyz|top|tk|ml|ga|cf|gq|click|buzz|work|icu|monster|loan|win|bid|cc|ru|su|pw|club|site|online|fun|pro|store|vip)$/i.test(host) ? 1 : 0,
    host.split('.').length >= MIN_EXCESSIVE_SUBDOMAINS ? 1 : 0,
    host.length > LONG_HOST_CHARS ? 1 : 0,
    /[a-z][01345][a-z]/i.test(host.split('.')[0]) ? 1 : 0,
    facts.certAgeDays != null && facts.certAgeDays < NEW_CERT_DAYS ? 1 : 0,
    hasBrandMismatch(host, text) ? 1 : 0,
    facts.password ? 1 : 0,
    facts.card ? 1 : 0,
    (facts.forms || []).length > 0 ? 1 : 0,
    /(verify your account|account (has been )?(limited|suspended|locked)|unusual activity|confirm your (identity|account)|update (your )?payment)/i.test(text) ? 1 : 0,
    /(double your|send [\d.]+ ?(btc|eth|usdt|sol)|crypto giveaway|btc giveaway|airdrop claim)/i.test(text) ? 1 : 0,
    /(you have won|claim your (free )?prize|congratulations winner|gift card giveaway|free iphone)/i.test(text) ? 1 : 0,
    /(virus detected|windows defender alert|call (microsoft |apple )?support|toll[- ]?free|your pc is infected)/i.test(text) ? 1 : 0,
    /(free crack|cracked|keygen|serial key|license key|activated|full version free|repack|pre-activated|activator|kms ?pico|patcher|warez|nulled|mod apk)/i.test(text + ' ' + host + ' ' + url) ? 1 : 0,
    /(disable (your )?(antivirus|windows defender|firewall)|turn off (antivirus|defender|smartscreen)|false positive|run as administrator)/i.test(text) ? 1 : 0,
    /(browser (is )?out of date|update (your )?(browser|chrome|flash|player|driver)s? (now|required)|critical security update|driver updater|pc cleaner|speed up your pc)/i.test(text) ? 1 : 0,
    /(robux generator|free robux|v-bucks generator|aimbot|wallhack|esp hack|roblox executor|synapse|krnl|mod menu|unlimited coins|hack tool)/i.test(text + ' ' + host) ? 1 : 0,
    (facts.execLinks || 0) > 0 || /\.(exe|msi|bat|cmd|ps1|vbs|scr|hta|apk)(\?|$)/i.test(url) ? 1 : 0,
    /(zip password|password[: ]*(1234|infected|crack|setup)|extract with password)/i.test(text) ? 1 : 0,
    /(documentation|open source|tutorial|article|programming|news|community|forum|wikipedia|recipes|api reference|release notes)/i.test(text) ? 1 : 0,
  ]
}

function classify(facts = {}) {
  const safeFacts = facts && typeof facts === 'object' ? facts : {}
  const features = extractFeatures(safeFacts)
  const urlScore = urlProb(safeFacts.url)
  const logit = features.reduce((sum, val, i) => sum + val * W[i], BIAS)
  const featureScore = sigmoid(logit)
  const score = Math.max(featureScore, urlScore * URL_MODEL_WEIGHT)

  const hits = features
    .map((val, i) => (val && REASONS[i] && W[i] > MIN_REASON_WEIGHT ? { reason: REASONS[i], weight: W[i] } : null))
    .filter(Boolean)
    .sort((a, b) => b.weight - a.weight)

  if (urlScore >= URL_HIT_THRESHOLD && !hits.length) {
    hits.push({ reason: 'matches URLhaus/OpenPhish malware URL patterns', weight: URL_HIT_WEIGHT })
  }
  if (score >= DANGEROUS_THRESHOLD) {
    const details = hits.slice(0, MAX_REPORTED_REASONS).map(h => h.reason).join(' and ') || 'matches known malware URL patterns'
    return { level: 'dangerous', reason: 'Likely scam/malware: ' + details + '.' }
  }
  if (score >= SUSPICIOUS_THRESHOLD) {
    return { level: 'suspicious', reason: 'Caution: ' + (hits[0]?.reason || 'URL resembles phishing/malware patterns') + '.' }
  }
  return { level: 'safe', reason: 'No scam or malware signs detected.' }
}

module.exports = { classify }
