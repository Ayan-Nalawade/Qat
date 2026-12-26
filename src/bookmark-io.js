const escape = value => String(value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const decode = value => String(value || '').replace(/&(?:#(\d+)|#x([\da-f]+)|(quot|amp|lt|gt|nbsp|apos));/gi, (m, dec, hex, entity) => {
  if (dec) { const n = Number(dec); return n <= 0x10ffff ? String.fromCodePoint(n) : m }
  if (hex) { const n = parseInt(hex, 16); return n <= 0x10ffff ? String.fromCodePoint(n) : m }
  return ({ quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'" })[entity.toLowerCase()]
})
const text = value => decode(String(value || '').replace(/<[^>]*>/g, '').trim())

function toNetscape(items) {
  const out = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<!-- This is an automatically generated file. -->', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">', '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>', '<DL><p>']
  let folder = null
  for (const b of items) {
    if (b.url === '__FOLDER__' || !/^https?:\/\//i.test(b.url || '')) continue
    const f = b.folder || ''
    if (f !== folder) {
      if (folder) out.push('</DL><p>')
      if (f) out.push(`<DT><H3>${escape(f)}</H3>`, '<DL><p>')
      folder = f
    }
    out.push(`<DT><A HREF="${escape(b.url)}"${b.icon ? ` ICON="${escape(b.icon)}"` : ''}>${escape(b.title || b.url)}</A>`)
  }
  if (folder) out.push('</DL><p>')
  out.push('</DL><p>', '')
  return out.join('\n')
}

function attributes(source) {
  const out = {}
  for (const m of source.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '')
  return out
}

function fromNetscape(html) {
  const folders = [], bookmarks = []
  const tags = String(html || '').match(/<(?:\/?dl|dt|h3|a)\b[^>]*>(?:[^<]*)/gi) || []
  for (const tag of tags) {
    if (/^<dt/i.test(tag)) continue
    if (/^<\/dl/i.test(tag)) { if (folders.length) folders.pop(); continue }
    const h = tag.match(/^<h3\b[^>]*>(.*)$/i)
    if (h) { folders.push(text(h[1])); continue }
    const a = tag.match(/^<a\b([^>]*)>(.*)$/i)
    if (!a) continue
    const attrs = attributes(a[1]), url = attrs.href || ''
    if (/^https?:\/\//i.test(url)) bookmarks.push({ url, title: text(a[2]) || url, folder: folders.join('/'), icon: attrs.icon || '' })
  }
  return bookmarks
}

module.exports = { toNetscape, fromNetscape }
