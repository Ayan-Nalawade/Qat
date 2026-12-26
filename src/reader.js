const DEFAULT_TITLE = 'Reader'
const TITLE_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  nbsp: ' ',
  '#39': "'",
}

const escapeHtml = value => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const decodeTitle = value => String(value || '').replace(
  /&(amp|lt|gt|quot|nbsp|#39);/gi,
  (match, entity) => TITLE_ENTITIES[entity.toLowerCase()] || match
)

const stripUnsafeHtml = value => String(value || '')
  .replace(/<!--[^]*?-->/g, '')
  .replace(/<(script|style|noscript|iframe|object|embed|svg|form|button|input|textarea|select)\b[^]*?<\/\1\s*>/gi, '')
  .replace(/<(script|style|noscript|iframe|object|embed|svg|form|button|input|textarea|select|meta|base)\b[^>]*\/?\s*>/gi, '')
  .replace(/[\s/]on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/[\s/](?:href|src)\s*=\s*(?:(["'])\s*(?:javascript|data|vbscript):[^]*?\1|(?:javascript|data|vbscript):[^\s>]*)/gi, '')

const textLength = html => html.replace(/<[^>]+>/g, '').length

function extractArticle(source) {
  const raw = String(source || '')
  const rawTitle = raw.match(/<title\b[^>]*>([^]*?)<\/title>/i)?.[1]
  const title = decodeTitle(rawTitle ? rawTitle.replace(/<[^>]+>/g, '').trim() : DEFAULT_TITLE) || DEFAULT_TITLE

  const sanitized = stripUnsafeHtml(raw)
  const candidates = [...sanitized.matchAll(/<(article|main)\b[^>]*>([^]*?)<\/\1\s*>/gi)]
  candidates.sort((a, b) => textLength(b[2]) - textLength(a[2]))

  const body = candidates[0]?.[0]
    || sanitized.match(/<body\b[^>]*>([^]*?)<\/body\s*>/i)?.[1]
    || sanitized

  return { title, html: body }
}

function readerHtml(article) {
  const title = escapeHtml(article?.title || DEFAULT_TITLE)
  const body = String(article?.html || '')
  const styles = [
    'body{max-width:760px;margin:48px auto;padding:0 24px;background:#f7f5f0;color:#252525;font:19px/1.7 Georgia,serif}',
    'img,video{max-width:100%;height:auto}',
    'a{color:#315f8c}',
    'h1,h2,h3{line-height:1.25}',
    'pre{white-space:pre-wrap}',
    '@media(prefers-color-scheme:dark){body{background:#18191b;color:#ddd}a{color:#8ab4f8}}',
  ].join('')

  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: http: data:; style-src \'unsafe-inline\'">',
    `<title>${title}</title><style>${styles}</style></head>`,
    `<body>${body}</body></html>`,
  ].join('')
}

module.exports = { extractArticle, readerHtml }
