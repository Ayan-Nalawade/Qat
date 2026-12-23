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
        if (ctx && this.width && this.height) {
          const d = origGetImageData.call(ctx, 0, 0, 1, 1)
          d.data[0] = Math.max(0, Math.min(255, d.data[0] + noise(1)))
          ctx.putImageData(d, 0, 0)
        }
        return origToDataURL.apply(this, a)
      }
      const origGetChannelData = AudioBuffer.prototype.getChannelData
      AudioBuffer.prototype.getChannelData = function (...a) {
        const buf = origGetChannelData.apply(this, a)
        for (let i = 0; i < buf.length; i += 100) buf[i] += noise(i) * 1e-7
        return buf
      }
      if (window.WebGLRenderingContext) {
        const origGetParam = WebGLRenderingContext.prototype.getParameter
        WebGLRenderingContext.prototype.getParameter = function (p) {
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
        document.querySelectorAll(sel).forEach(el => {
          const btn = el.querySelector('button[id*="reject" i],button[class*="reject" i],button[id*="decline" i],button[class*="decline" i]')
          if (btn) btn.click()
          el.style.setProperty('display', 'none', 'important')
        })
        if (document.body && document.body.style.overflow === 'hidden') document.body.style.overflow = ''
      }
      sweep()
      new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true })
    }
  })()`
}

module.exports = { stealthScript }
