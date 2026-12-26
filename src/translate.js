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
const MAX_SINGLE_ENCODED_LEN = 1100
const TRANSLATE_CONCURRENCY = 6
const REQUEST_TIMEOUT_MS = 10000
const RATE_LIMIT_RETRY_MS = 450
const MAX_TRANSLATE_ATTEMPTS = 2
const MAX_SHORT_LANG_CODE_LEN = 5

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function langCode(lang) {
  const normalized = String(lang || 'en').trim().toLowerCase()
  return LANG_CODES[normalized]
    || (normalized.length <= MAX_SHORT_LANG_CODE_LEN ? normalized : normalized.slice(0, 2))
}

function splitAtBoundary(segments, separator) {
  const out = []
  let current = ''

  for (const part of segments) {
    const candidate = current ? current + separator + part : part
    if (current && encodeURIComponent(candidate).length > MAX_SINGLE_ENCODED_LEN) {
      out.push(current)
      current = part
    } else {
      current = candidate
    }
  }
  if (current) out.push(current)
  return out
}

function splitLongText(text) {
  if (encodeURIComponent(text).length <= MAX_SINGLE_ENCODED_LEN) {
    return [text]
  }

  const sentences = splitAtBoundary(text.split(/(?<=[.!?。\n])\s+/), ' ')
  const bounded = []

  // Fall back to word boundaries when a sentence lacks punctuation breaks
  for (const piece of sentences) {
    if (encodeURIComponent(piece).length <= MAX_SINGLE_ENCODED_LEN) {
      bounded.push(piece)
    } else {
      bounded.push(...splitAtBoundary(piece.split(/\s+/), ' '))
    }
  }

  return bounded
}

async function fetchTranslate(text, code) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(code)}&dt=t&q=${encodeURIComponent(text)}`
  for (let attempt = 0; attempt < MAX_TRANSLATE_ATTEMPTS; attempt++) {
    const resp = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    if (resp.status === 429 && attempt === 0) {
      await sleep(RATE_LIMIT_RETRY_MS)
      continue
    }
    if (!resp.ok) throw new Error(`Translate HTTP ${resp.status}`)

    const payload = await resp.json()
    return Array.isArray(payload?.[0])
      ? payload[0].map(segment => segment?.[0] || '').join('')
      : ''
  }
  return text
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length)
  let nextIndex = 0

  async function runWorker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++
      results[idx] = await worker(items[idx], idx)
    }
  }

  const workerCount = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: workerCount }, runWorker))
  return results
}

async function translateTexts(texts, targetLang) {
  const code = langCode(targetLang)
  const rangesByText = new Map()
  const flatPieces = []

  for (const raw of texts) {
    if (rangesByText.has(raw)) continue
    const parts = splitLongText(raw)
    const start = flatPieces.length
    flatPieces.push(...parts)
    rangesByText.set(raw, { start, count: parts.length })
  }

  const translatedPieces = await mapWithConcurrency(
    flatPieces,
    TRANSLATE_CONCURRENCY,
    async (piece) => {
      try {
        return (await fetchTranslate(piece, code)) || piece
      } catch (err) {
        console.error('Translation request failed:', err.message)
        return piece
      }
    }
  )

  const translatedByText = new Map()
  for (const [raw, { start, count }] of rangesByText) {
    translatedByText.set(raw, translatedPieces.slice(start, start + count).join(' '))
  }

  return texts.map(raw => translatedByText.get(raw))
}

async function translatePage(webContents, targetLang = 'es') {
  if (!webContents) return 0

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
  if (!webContents) return 0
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
    list.forEach(({ node, text }) => {
      node.nodeValue = text
    })
    delete window.__qatOrig
    return list.length
  })()`)
}

module.exports = { translatePage, restorePage }
