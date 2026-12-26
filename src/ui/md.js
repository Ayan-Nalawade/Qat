const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// bold and italic, one level deep; module scope so link text uses the same rules
const em = t => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*([^*\s][^*]*?)\*/g, '<i>$1</i>')

// [text](url) where the url may hold balanced parens (e.g. Wikipedia links); regex cannot count nesting
function links(s, stashInline) {
  let out = ''
  let i = 0
  while (i < s.length) {
    const a = s.indexOf('[', i)
    if (a < 0) {
      out += s.slice(i)
      break
    }
    const b = s.indexOf(']', a + 1)
    if (b < 0 || s[b + 1] !== '(' || s.slice(a + 1, b).includes('\n')) {
      out += s.slice(i, a + 1)
      i = a + 1
      continue
    }
    let depth = 0
    let j = b + 2
    let hasSpace = false
    for (; j < s.length; j++) {
      const ch = s[j]
      if (ch === ' ') {
        hasSpace = true
        break
      }
      if (ch === '(') depth++
      else if (ch === ')' && !depth--) break
    }
    const url = hasSpace || j >= s.length ? '' : s.slice(b + 2, j)
    if (!/^https?:\/\/[^\s]+$/.test(url)) {
      out += s.slice(i, a + 1)
      i = a + 1
      continue
    }
    // apply em() inside link text so [**bold**](url) does not render literal asterisks
    out += s.slice(i, a) + stashInline('<a href="#" data-u="' + url + '">' + em(s.slice(a + 1, b)) + '</a>')
    i = j + 1
  }
  return out
}

function md(src) {
  const stash = []
  const keepBlock = html => '\0' + (stash.push(html) - 1) + '\0'
  const stashInline = html => '\x01' + (stash.push(html) - 1) + '\x01'

  let text = esc(src).replace(
    /```[^\n`]*\n?([\s\S]*?)(```|$)/g,
    (_, code) => keepBlock('<div class="code"><button class="copy">Copy</button><pre><code>' + code.replace(/\n$/, '') + '</code></pre></div>')
  )
  // stash links before bold/italic so asterisks inside URLs stay untouched
  text = links(text.replace(/`([^`\n]+)`/g, (_, code) => stashInline('<code>' + code + '</code>')), stashInline)

  let out = ''
  let listTag = ''
  let para = []

  const flushPara = () => {
    if (para.length) out += '<p>' + em(para.join('<br>')) + '</p>'
    para = []
  }
  const closeList = () => {
    if (listTag) out += '</' + listTag + '>'
    listTag = ''
  }

  for (const line of text.split('\n')) {
    let match
    if (!line.trim()) {
      flushPara()
      closeList()
    } else if (/^\0\d+\0$/.test(line.trim())) {
      flushPara()
      closeList()
      out += line.trim()
    } else if ((match = line.match(/^#{1,3}\s+(.*)/))) {
      flushPara()
      closeList()
      out += '<p class="h">' + em(match[1]) + '</p>'
    } else if ((match = line.match(/^\s*([-*]|\d+\.)\s+(.*)/))) {
      flushPara()
      const nextTag = /\d/.test(match[1]) ? 'ol' : 'ul'
      if (listTag !== nextTag) {
        closeList()
        out += '<' + nextTag + '>'
        listTag = nextTag
      }
      out += '<li>' + em(match[2]) + '</li>'
    } else {
      closeList()
      para.push(line)
    }
  }
  flushPara()
  closeList()

  const restore = html => html.replace(/[\0\x01](\d+)[\0\x01]/g, (_, idx) => stash[idx])
  return restore(restore(out))
}
