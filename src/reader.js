const escape = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const clean = value => String(value || '')
  .replace(/<!--[^]*?-->/g, '')
  .replace(/<(script|style|noscript|iframe|object|embed|svg|form|button|input|textarea|select)\b[^]*?<\/\1\s*>/gi, '')
  .replace(/<(script|style|noscript|iframe|object|embed|svg|form|button|input|textarea|select)\b[^>]*\/?\s*>/gi, '')
  .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/\s(?:href|src)\s*=\s*(["'])\s*javascript:[^]*?\1/gi, '')

function extractArticle(source) {
  const html = String(source || '')
  const title = html.match(/<title\b[^>]*>([^]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, '').trim() || 'Reader'
  const candidates = [...html.matchAll(/<(article|main)\b[^>]*>([^]*?)<\/\1\s*>/gi)]
  let body = candidates.sort((a, b) => b[2].replace(/<[^>]+>/g, '').length - a[2].replace(/<[^>]+>/g, '').length)[0]?.[0]
  if (!body) body = html.match(/<body\b[^>]*>([^]*?)<\/body\s*>/i)?.[0] || html
  return { title, html: clean(body) }
}

function readerHtml(article) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'"><title>${escape(article.title)}</title><style>body{max-width:760px;margin:48px auto;padding:0 24px;background:#f7f5f0;color:#252525;font:19px/1.7 Georgia,serif}img,video{max-width:100%;height:auto}a{color:#315f8c}h1,h2,h3{line-height:1.25}pre{white-space:pre-wrap}@media(prefers-color-scheme:dark){body{background:#18191b;color:#ddd}a{color:#8ab4f8}}</style></head><body>${article.html}</body></html>`
}

module.exports = { extractArticle, readerHtml }
