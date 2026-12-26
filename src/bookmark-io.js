const MAX_CODE_POINT = 0x10ffff
const HTTP_URL_RE = /^https?:\/\//i
const HTML_ENTITIES = {
  quot: '"',
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  apos: "'",
}

const isFolderEntry = entry => Boolean(entry && (entry.kind === 'folder' || entry.url === '__FOLDER__'))

const escapeHtml = value => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

function decodeHtml(value) {
  return String(value || '').replace(
    /&(?:#(\d+)|#x([\da-f]+)|(quot|amp|lt|gt|nbsp|apos));/gi,
    (match, dec, hex, entity) => {
      if (dec) {
        const code = Number(dec)
        return code <= MAX_CODE_POINT ? String.fromCodePoint(code) : match
      }
      if (hex) {
        const code = parseInt(hex, 16)
        return code <= MAX_CODE_POINT ? String.fromCodePoint(code) : match
      }
      return HTML_ENTITIES[entity.toLowerCase()]
    }
  )
}

const plainText = value => decodeHtml(String(value || '').replace(/<[^>]*>/g, '').trim())

function toNetscape(items) {
  const out = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ]
  let currentFolder = null

  for (const entry of items || []) {
    if (isFolderEntry(entry) || !HTTP_URL_RE.test(entry?.url || '')) continue
    const folder = entry.folder || ''
    if (folder !== currentFolder) {
      if (currentFolder) out.push('</DL><p>')
      if (folder) {
        out.push(`<DT><H3>${escapeHtml(folder)}</H3>`, '<DL><p>')
      }
      currentFolder = folder
    }
    const iconAttr = entry.icon ? ` ICON="${escapeHtml(entry.icon)}"` : ''
    out.push(`<DT><A HREF="${escapeHtml(entry.url)}"${iconAttr}>${escapeHtml(entry.title || entry.url)}</A>`)
  }

  if (currentFolder) out.push('</DL><p>')
  out.push('</DL><p>', '')
  return out.join('\n')
}

function parseAttributes(source) {
  const out = {}
  for (const match of source.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[match[1].toLowerCase()] = decodeHtml(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return out
}

function fromNetscape(html) {
  const folders = []
  const bookmarks = []
  const tags = String(html || '').match(/<(?:\/?dl|dt|h3|a)\b[^>]*>(?:[^<]*)/gi) || []

  for (const tag of tags) {
    if (/^<dt/i.test(tag)) continue
    if (/^<\/dl/i.test(tag)) {
      if (folders.length) folders.pop()
      continue
    }

    const heading = tag.match(/^<h3\b[^>]*>(.*)$/i)
    if (heading) {
      folders.push(plainText(heading[1]))
      continue
    }

    const anchor = tag.match(/^<a\b([^>]*)>(.*)$/i)
    if (!anchor) continue
    const attrs = parseAttributes(anchor[1])
    const url = attrs.href || ''
    if (!HTTP_URL_RE.test(url)) continue

    bookmarks.push({
      url,
      title: plainText(anchor[2]) || url,
      folder: folders.join('/'),
      icon: attrs.icon || '',
    })
  }

  return bookmarks
}

module.exports = { toNetscape, fromNetscape }
