const LANG_CODES = {
  english: 'en', spanish: 'es', french: 'fr', german: 'de', italian: 'it',
  portuguese: 'pt', russian: 'ru', japanese: 'ja', korean: 'ko', chinese: 'zh-CN', zh: 'zh-CN',
  arabic: 'ar', hindi: 'hi', turkish: 'tr', dutch: 'nl', polish: 'pl',
}

function langCode(lang) {
  const normalized = (lang || 'en').trim().toLowerCase()
  return LANG_CODES[normalized] || (normalized.length <= 5 ? normalized : normalized.slice(0, 2))
}

async function googleTranslateChunk(texts, code) {
  if (!texts.length) return []
  const separator = '\n§§§\n'
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(code)}&dt=t&q=${encodeURIComponent(texts.join(separator))}`
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error(`Translate HTTP ${response.status}`)

  const data = await response.json()
  const joined = Array.isArray(data?.[0]) ? data[0].map(segment => segment?.[0] || '').join('') : ''
  const parts = joined.split(/\s*§§§\s*/)
  if (parts.length === texts.length) return parts

  return Promise.all(texts.map(async text => {
    try {
      const singleUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(code)}&dt=t&q=${encodeURIComponent(text)}`
      const singleRes = await fetch(singleUrl, { signal: AbortSignal.timeout(8000) })
      if (!singleRes.ok) return text
      const singleData = await singleRes.json()
      return Array.isArray(singleData?.[0]) ? singleData[0].map(segment => segment?.[0] || '').join('') : text
    } catch {
      return text
    }
  }))
}

async function translateTexts(texts, targetLang) {
  const code = langCode(targetLang)
  const chunks = []
  let currentItems = []
  let currentEncodedLength = 0
  let currentStartIndex = 0

  for (let index = 0; index < texts.length; index++) {
    const encodedLength = encodeURIComponent(texts[index]).length + 18
    if (currentItems.length && (currentItems.length >= 12 || currentEncodedLength + encodedLength > 1800)) {
      chunks.push({ base: currentStartIndex, items: currentItems })
      currentItems = []
      currentEncodedLength = 0
      currentStartIndex = index
    }
    currentItems.push(texts[index])
    currentEncodedLength += encodedLength
  }
  if (currentItems.length) {
    chunks.push({ base: currentStartIndex, items: currentItems })
  }

  const output = new Array(texts.length)
  for (let index = 0; index < chunks.length; index += 4) {
    const batch = chunks.slice(index, index + 4)
    const results = await Promise.all(batch.map(chunk => googleTranslateChunk(chunk.items, code)))
    results.forEach((translatedBatch, batchIndex) => {
      const { base, items } = batch[batchIndex]
      for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
        output[base + itemIndex] = translatedBatch[itemIndex] ?? items[itemIndex]
      }
    })
  }
  return output
}

async function translatePage(webContents, targetLang = 'es') {
  const texts = await webContents.executeJavaScript(`(() => {
    if (!document.body) return []
    if (window.__qatOrig?.length) return window.__qatOrig.map(entry => entry.text.trim())

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const visible = []
    const rest = []
    let node

    while ((node = walker.nextNode()) && visible.length + rest.length < 400) {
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
      const delay = Math.max(0, Math.min(420, (rects[0].left / Math.max(1, innerWidth)) * 340))
      const spawnAt = delay / 1500

      for (const rect of rects) {
        const count = Math.min(90, Math.max(14, Math.floor((rect.width * rect.height) / 38)))
        for (let particleIndex = 0; particleIndex < count; particleIndex++) {
          const px = rect.left + Math.random() * rect.width
          const py = rect.top + Math.random() * rect.height
          particles.push({
            x: px,
            y: py,
            vx: 90 + Math.random() * 260,
            vy: -(18 + Math.random() * 68),
            size: 1.1 + Math.random() * 2.2,
            phase: Math.random() * 6.28,
            born: spawnAt + ((px - rect.left) / Math.max(1, innerWidth)) * 0.14,
            life: 0.45 + Math.random() * 0.35,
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
        parent.style.transition = 'opacity 200ms ease, transform 200ms ease'
        parent.style.opacity = '0.08'
        parent.style.transform = 'translateX(10px)'

        schedule(() => {
          swapText(item, nextText)
          parent.style.transition = 'opacity 280ms ease, transform 280ms ease'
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
          }, 320)
        }, 160)
      }, delay)
    })

    const durationMs = 1550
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
        particle.y += (particle.vy + Math.sin(age * 9 + particle.phase) * 42) * dt
        particle.vx *= 1 + 0.9 * dt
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
