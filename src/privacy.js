const stealthScript = ({ antiFingerprint = false, blockCookieBanners = false } = {}) => {
  if (!antiFingerprint && !blockCookieBanners) return ''
  return `(() => {
    if (window.__qatStealth) return; window.__qatStealth = true;
    if (${Boolean(antiFingerprint)}) {
      const origin = location.origin || ''
      let seed = 2166136261
      for (let i = 0; i < origin.length; i++) seed = Math.imul(seed ^ origin.charCodeAt(i), 16777619)
      const noise = (n) => ((seed ^ (n * 2654435761)) >>> 0) % 3 - 1
      const origGetImageData = CanvasRenderingContext2D.prototype.getImageData
      CanvasRenderingContext2D.prototype.getImageData = function (...a) {
        const img = origGetImageData.apply(this, a)
        for (let i = 0; i < img.data.length; i += 4) img.data[i] = Math.max(0, Math.min(255, img.data[i] + noise(i)))
        return img
      }
      const origToDataURL = HTMLCanvasElement.prototype.toDataURL
      HTMLCanvasElement.prototype.toDataURL = function (...a) {
        const ctx = this.getContext('2d')
        let orig = null
        if (ctx && this.width && this.height) {
          orig = origGetImageData.call(ctx, 0, 0, 1, 1)
          const d = new ImageData(new Uint8ClampedArray(orig.data), 1, 1)
          d.data[0] = Math.max(0, Math.min(255, d.data[0] + noise(1)))
          ctx.putImageData(d, 0, 0)
        }
        try { return origToDataURL.apply(this, a) } finally { if (orig) ctx.putImageData(orig, 0, 0) }
      }
      const origGetChannelData = AudioBuffer.prototype.getChannelData
      AudioBuffer.prototype.getChannelData = function (...a) {
        const buf = origGetChannelData.apply(this, a)
        for (let i = 0; i < buf.length; i += 100) buf[i] += noise(i) * 1e-7
        return buf
      }
      for (const Ctx of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (Ctx) {
        const origGetParam = Ctx.prototype.getParameter
        Ctx.prototype.getParameter = function (p) {
          if (p === 37445) return 'Intel Inc.'
          if (p === 37446) return 'Intel Iris OpenGL Engine'
          return origGetParam.apply(this, arguments)
        }
      }
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4, configurable: true })
      if ('deviceMemory' in navigator) Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true })
    }
    if (${Boolean(blockCookieBanners)}) {
      const sel = '#onetrust-banner-sdk,#CybotCookiebotDialog,.qc-cmp2-container,.fc-consent-root,[id*="cookie-banner"],[class*="cookie-consent"],[aria-label*="cookie" i][role="dialog"]'
      const style = document.createElement('style')
      style.textContent = sel + '{display:none!important;visibility:hidden!important;pointer-events:none!important}'
      ;(document.head || document.documentElement).appendChild(style)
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
        if (hid && document.body && document.body.style.overflow === 'hidden') document.body.style.overflow = ''
      }
      sweep()
      new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true })
    }
  })()`
}

module.exports = { stealthScript }
