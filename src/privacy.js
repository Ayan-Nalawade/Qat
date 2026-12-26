const stealthScript = ({ antiFingerprint = false, blockCookieBanners = false } = {}) => {
  if (!antiFingerprint && !blockCookieBanners) return ''
  return `(() => {
    if (window.__qatStealth) return
    window.__qatStealth = true

    if (${Boolean(antiFingerprint)}) {
      const FNV_OFFSET = 2166136261
      const FNV_PRIME = 16777619
      const NOISE_MIX = 2654435761
      const RGBA_STRIDE = 4
      const AUDIO_SAMPLE_STEP = 100
      const AUDIO_NOISE_SCALE = 1e-7
      const WEBGL_UNMASKED_VENDOR = 37445
      const WEBGL_UNMASKED_RENDERER = 37446
      const DEFAULT_HW_CONCURRENCY = 4
      const DEFAULT_DEVICE_MEMORY = 8

      const origin = location.origin || ''
      let seed = FNV_OFFSET
      for (let i = 0; i < origin.length; i++) {
        seed = Math.imul(seed ^ origin.charCodeAt(i), FNV_PRIME)
      }
      const noise = n => ((seed ^ (n * NOISE_MIX)) >>> 0) % 3 - 1
      const clampByte = v => Math.max(0, Math.min(255, v))

      const origGetImageData = CanvasRenderingContext2D.prototype.getImageData
      CanvasRenderingContext2D.prototype.getImageData = function (...args) {
        const img = origGetImageData.apply(this, args)
        for (let i = 0; i < img.data.length; i += RGBA_STRIDE) {
          img.data[i] = clampByte(img.data[i] + noise(i))
        }
        return img
      }

      const origToDataURL = HTMLCanvasElement.prototype.toDataURL
      HTMLCanvasElement.prototype.toDataURL = function (...args) {
        const ctx = this.getContext('2d')
        let orig = null
        if (ctx && this.width && this.height) {
          orig = origGetImageData.call(ctx, 0, 0, 1, 1)
          const pixel = new ImageData(new Uint8ClampedArray(orig.data), 1, 1)
          pixel.data[0] = clampByte(pixel.data[0] + noise(1))
          ctx.putImageData(pixel, 0, 0)
        }
        try {
          return origToDataURL.apply(this, args)
        } finally {
          if (orig) ctx.putImageData(orig, 0, 0)
        }
      }

      const origGetChannelData = AudioBuffer.prototype.getChannelData
      const seenBuffers = new WeakSet()
      AudioBuffer.prototype.getChannelData = function (...args) {
        const buffer = origGetChannelData.apply(this, args)
        if (!seenBuffers.has(buffer)) {
          seenBuffers.add(buffer)
          for (let i = 0; i < buffer.length; i += AUDIO_SAMPLE_STEP) {
            buffer[i] += noise(i) * AUDIO_NOISE_SCALE
          }
        }
        return buffer
      }

      for (const Ctx of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!Ctx) continue
        const origGetParam = Ctx.prototype.getParameter
        Ctx.prototype.getParameter = function (param) {
          if (param === WEBGL_UNMASKED_VENDOR) return 'Intel Inc.'
          if (param === WEBGL_UNMASKED_RENDERER) return 'Intel Iris OpenGL Engine'
          return origGetParam.apply(this, arguments)
        }
      }

      Object.defineProperty(navigator, 'hardwareConcurrency', {
        get: () => DEFAULT_HW_CONCURRENCY,
        configurable: true,
      })
      if ('deviceMemory' in navigator) {
        Object.defineProperty(navigator, 'deviceMemory', {
          get: () => DEFAULT_DEVICE_MEMORY,
          configurable: true,
        })
      }
    }

    if (${Boolean(blockCookieBanners)}) {
      const sel = '#onetrust-banner-sdk,#CybotCookiebotDialog,.qc-cmp2-container,.fc-consent-root,[id*="cookie-banner"],[class*="cookie-consent"],[aria-label*="cookie" i][role="dialog"]'
      const style = document.createElement('style')
      style.textContent = sel + '{display:none!important;visibility:hidden!important;pointer-events:none!important}'
      const mount = document.head || document.documentElement
      mount.appendChild(style)

      const sweep = () => {
        let hid = false
        document.querySelectorAll(sel).forEach(el => {
          if (el.dataset.qatCb) return
          el.dataset.qatCb = '1'
          hid = true
          const btn = el.querySelector('button[id*="reject" i],button[class*="reject" i],button[id*="decline" i],button[class*="decline" i]')
          if (btn) btn.click()
          el.style.setProperty('display', 'none', 'important')
        })
        if (!hid) return
        if (document.body?.style.overflow === 'hidden') document.body.style.overflow = ''
        if (document.documentElement?.style.overflow === 'hidden') document.documentElement.style.overflow = ''
      }

      sweep()
      new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true })
    }
  })()`
}

const FORCE_DARK_CSS = `
html { filter: invert(0.92) hue-rotate(180deg) !important; background: #111 !important; }
img, video, picture, canvas, iframe, svg image, [style*="background-image"] { filter: invert(1) hue-rotate(180deg) !important; }
picture img, [style*="background-image"] :is(img, video, picture, canvas, iframe) { filter: none !important; }
`

module.exports = { stealthScript, FORCE_DARK_CSS }
