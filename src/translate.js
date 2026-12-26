const LANG_CODES = {
  english: 'en',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  italian: 'it',
  portuguese: 'pt',
  russian: 'ru',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh-CN',
  zh: 'zh-CN',
  arabic: 'ar',
  hindi: 'hi',
  turkish: 'tr',
  dutch: 'nl',
  polish: 'pl',
}

const MAX_TEXT_NODES = 3500
const MAX_CHUNK_ITEMS = 12
const MAX_CHUNK_ENCODED_LEN = 1600
const MAX_SINGLE_ENCODED_LEN = 1100
const BATCH_CONCURRENCY = 2

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function langCode(lang) {
  const normalized = (lang || 'en').trim().toLowerCase()
  return LANG_CODES[normalized] || (normalized.length <= 5 ? normalized : normalized.slice(0, 2))
}

function splitLongText(text) {
  if (encodeURIComponent(text).length <= MAX_SINGLE_ENCODED_LEN) {
    return [text]
  }

  const pieces = []
  const sentences = text.split(/(?<=[.!?。\n])\s+/)
  let current = ''

  for (const part of sentences) {
    const candidate = current ? current + ' ' + part : part
    if (current && encodeURIComponent(candidate).length > MAX_SINGLE_ENCODED_LEN) {
      pieces.push(current)
      current = part
    } else {
      current = candidate
    }
  }
  if (current) pieces.push(current)

  // Fall back to word boundaries if a single sentence has no punctuation breaks
  const bounded = []
  for (const piece of pieces) {
    if (encodeURIComponent(piece).length <= MAX_SINGLE_ENCODED_LEN) {
      bounded.push(piece)
      continue
    }
    let line = ''
    for (const word of piece.split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word
      if (line && encodeURIComponent(candidate).length > MAX_SINGLE_ENCODED_LEN) {
        bounded.push(line)
        line = word
      } else {
        line = candidate
      }
    }
    if (line) bounded.push(line)
  }

  return bounded
}

async function fetchTranslate(text, code) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(code)}&dt=t&q=${encodeURIComponent(text)}`
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (response.status === 429 && attempt === 0) {
      await sleep(450)
      continue
    }
    if (!response.ok) throw new Error(`Translate HTTP ${response.status}`)
    const data = await response.json()
    return Array.isArray(data?.[0]) ? data[0].map(segment => segment?.[0] || '').join('') : ''
  }
  return text
}

async function googleTranslateChunk(texts, code) {
  if (!texts.length) return []
  const separator = '\n§§§\n'
  try {
    const joined = await fetchTranslate(texts.join(separator), code)
    const parts = joined.split(/\s*§§§\s*/)
    if (parts.length === texts.length) return parts
  } catch {}

  const fallback = []
  for (let i = 0; i < texts.length; i += BATCH_CONCURRENCY) {
    const slice = texts.slice(i, i + BATCH_CONCURRENCY)
    const translatedSlice = await Promise.all(slice.map(async text => {
      try {
        const out = await fetchTranslate(text, code)
        return out || text
      } catch {
        return text
      }
    }))
    fallback.push(...translatedSlice)
  }
  return fallback
}

async function translateTexts(texts, targetLang) {
  const code = langCode(targetLang)

  // Deduplicate identical strings and split oversized blocks before batching
  const uniqueMap = new Map()
  const uniqueTexts = []
  for (const raw of texts) {
    if (!uniqueMap.has(raw)) {
      uniqueMap.set(raw, uniqueTexts.length)
      uniqueTexts.push(raw)
    }
  }

  const flatPieces = []
  const pieceRanges = []
  for (const text of uniqueTexts) {
    const parts = splitLongText(text)
    const start = flatPieces.length
    flatPieces.push(...parts)
    pieceRanges.push({ start, count: parts.length })
  }

  const chunks = []
  let currentItems = []
  let currentEncodedLength = 0
  let currentStartIndex = 0

  for (let i = 0; i < flatPieces.length; i++) {
    const encodedLength = encodeURIComponent(flatPieces[i]).length + 18
    if (currentItems.length && (currentItems.length >= MAX_CHUNK_ITEMS || currentEncodedLength + encodedLength > MAX_CHUNK_ENCODED_LEN)) {
      chunks.push({ base: currentStartIndex, items: currentItems })
      currentItems = []
      currentEncodedLength = 0
      currentStartIndex = i
    }
    currentItems.push(flatPieces[i])
    currentEncodedLength += encodedLength
  }
  if (currentItems.length) {
    chunks.push({ base: currentStartIndex, items: currentItems })
  }

  const translatedPieces = new Array(flatPieces.length)
  for (let i = 0; i < chunks.length; i += BATCH_CONCURRENCY) {
    const batch = chunks.slice(i, i + BATCH_CONCURRENCY)
    const results = await Promise.all(batch.map(chunk => googleTranslateChunk(chunk.items, code)))
    results.forEach((translatedBatch, batchIndex) => {
      const { base, items } = batch[batchIndex]
      for (let j = 0; j < items.length; j++) {
        translatedPieces[base + j] = translatedBatch[j] ?? items[j]
      }
    })
    if (i + BATCH_CONCURRENCY < chunks.length) {
      await sleep(90)
    }
  }

  const translatedUnique = pieceRanges.map(({ start, count }) => {
    return translatedPieces.slice(start, start + count).join(' ')
  })

  return texts.map(raw => translatedUnique[uniqueMap.get(raw)])
}

async function translatePage(webContents, targetLang = 'es') {
  const texts = await webContents.executeJavaScript(`(() => {
    if (!document.body) return []
    if (window.__qatOrig?.length) return window.__qatOrig.map(entry => entry.text.trim())

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const visible = []
    const rest = []
    let node

    while ((node = walker.nextNode()) && visible.length + rest.length < ${MAX_TEXT_NODES}) {
      const parent = node.parentElement
      if (!parent || parent.closest('script,style,noscript,code,pre,textarea,input,svg')) continue

      const value = node.nodeValue
      if (!value || !/[A-Za-zÀ-ÿ\\u0080-\\uFFFF]{2,}/.test(value.trim())) continue

      const style = getComputedStyle(parent)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue

      const range = document.createRange()
      range.selectNodeContents(node)
      const bounds = range.getBoundingClientRect()
      if (bounds.width === 0 || bounds.height === 0) continue

      const item = { node, text: value }
      if (bounds.bottom > 0 && bounds.top < innerHeight) {
        visible.push(item)
      } else {
        rest.push(item)
      }
    }

    window.__qatOrig = [...visible, ...rest]
    return window.__qatOrig.map(entry => entry.text.trim())
  })()`)

  if (!texts?.length) return 0

  const translated = await translateTexts(texts, targetLang)
  await webContents.executeJavaScript(`((translatedList) => {
    const cancelAnim = () => {
      const animState = window.__qatAnim
      if (!animState) return
      animState.timers.forEach(clearTimeout)
      animState.styles.forEach((saved, element) => {
        element.style.transition = saved.transition
        element.style.opacity = saved.opacity
        element.style.transform = saved.transform
      })
      delete window.__qatAnim
    }

    cancelAnim()
    const list = window.__qatOrig || []
    document.getElementById('__qat-sand')?.remove()

    const swapText = (item, replacement) => {
      item.node.nodeValue = item.text.replace(item.text.trim(), () => replacement)
    }

    const canvas = document.createElement('canvas')
    canvas.id = '__qat-sand'
    const dpr = Math.min(2, devicePixelRatio || 1)
    canvas.width = innerWidth * dpr
    canvas.height = innerHeight * dpr
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647'

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      list.forEach((item, index) => {
        if (translatedList[index] != null) swapText(item, translatedList[index])
      })
      return
    }

    ctx.scale(dpr, dpr)
    document.body.appendChild(canvas)

    const particles = []
    const anim = window.__qatAnim = { timers: [], styles: new Map(), counts: new Map() }
    const schedule = (fn, delayMs) => {
      const timerId = setTimeout(fn, delayMs)
      anim.timers.push(timerId)
      return timerId
    }
    const durationMs = 2500

    list.forEach((item, index) => {
      const { node } = item
      const nextText = translatedList[index]
      const parent = node.parentElement
      if (!parent || nextText == null) return

      const range = document.createRange()
      range.selectNodeContents(node)
      const rects = [...range.getClientRects()].filter(
        rect => rect.width > 1 && rect.height > 1 && rect.bottom > 0 && rect.top < innerHeight
      )
      if (!rects.length) {
        swapText(item, nextText)
        return
      }

      const textColor = getComputedStyle(parent).color || '#d8c39a'
      const delay = Math.max(0, Math.min(700, (rects[0].left / Math.max(1, innerWidth)) * 520))
      const spawnAt = delay / durationMs

      for (const rect of rects) {
        const count = Math.min(80, Math.max(12, Math.floor((rect.width * rect.height) / 42)))
        for (let i = 0; i < count; i++) {
          const px = rect.left + Math.random() * rect.width
          const py = rect.top + Math.random() * rect.height
          particles.push({
            x: px,
            y: py,
            vx: 42 + Math.random() * 115,
            vy: -(8 + Math.random() * 32),
            size: 1.1 + Math.random() * 2.2,
            phase: Math.random() * 6.28,
            born: spawnAt + ((px - rect.left) / Math.max(1, innerWidth)) * 0.14,
            life: 0.65 + Math.random() * 0.4,
            color: Math.random() < 0.72 ? textColor : '#d8c296',
          })
        }
      }

      if (!anim.styles.has(parent)) {
        anim.styles.set(parent, {
          transition: parent.style.transition,
          opacity: parent.style.opacity,
          transform: parent.style.transform,
        })
      }
      anim.counts.set(parent, (anim.counts.get(parent) || 0) + 1)

      schedule(() => {
        parent.style.transition = 'opacity 300ms ease, transform 300ms ease'
        parent.style.opacity = '0.08'
        parent.style.transform = 'translateX(10px)'

        schedule(() => {
          swapText(item, nextText)
          parent.style.transition = 'opacity 420ms ease, transform 420ms ease'
          parent.style.opacity = '1'
          parent.style.transform = 'translateX(0)'

          schedule(() => {
            const remaining = (anim.counts.get(parent) || 1) - 1
            if (remaining <= 0) {
              const saved = anim.styles.get(parent)
              if (saved) {
                parent.style.transition = saved.transition
                parent.style.opacity = saved.opacity
                parent.style.transform = saved.transform
              }
              anim.styles.delete(parent)
              anim.counts.delete(parent)
            } else {
              anim.counts.set(parent, remaining)
            }
          }, 460)
        }, 240)
      }, delay)
    })

    const startTime = performance.now()
    let prevTime = startTime

    function tick(now) {
      if (!canvas.isConnected) return
      const progress = (now - startTime) / durationMs
      const dt = Math.min(0.05, (now - prevTime) / 1000)
      prevTime = now

      ctx.clearRect(0, 0, innerWidth, innerHeight)
      if (progress >= 1) {
        canvas.remove()
        return
      }

      for (const particle of particles) {
        const age = (progress - particle.born) / particle.life
        if (age < 0 || age >= 1) continue
        particle.x += particle.vx * dt
        particle.y += (particle.vy + Math.sin(age * 8 + particle.phase) * 28) * dt
        particle.vx *= 1 + 0.45 * dt
        ctx.globalAlpha = (1 - age) * (1 - age)
        ctx.fillStyle = particle.color
        ctx.fillRect(particle.x, particle.y, particle.size, particle.size)
      }
      requestAnimationFrame(tick)
    }

    requestAnimationFrame(tick)
  })(${JSON.stringify(translated)})`)

  return translated.length
}

async function restorePage(webContents) {
  return webContents.executeJavaScript(`(() => {
    const animState = window.__qatAnim
    if (animState) {
      animState.timers.forEach(clearTimeout)
      animState.styles.forEach((saved, element) => {
        element.style.transition = saved.transition
        element.style.opacity = saved.opacity
        element.style.transform = saved.transform
      })
      delete window.__qatAnim
    }
    document.getElementById('__qat-sand')?.remove()
    const list = window.__qatOrig || []
    list.forEach(({ node, text }) => { node.nodeValue = text })
    delete window.__qatOrig
    return list.length
  })()`)
}

module.exports = { translatePage, restorePage }
