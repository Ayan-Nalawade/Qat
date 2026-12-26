window.QatGlass = function initBarGlass({ cv, tabsEl, getBH }) {
  const MAX_SLABS = 32
  const GLASS_MIN = 0.01
  const TONE_LIGHT = 0.6
  const TONE_DARK = 0.45
  const GLOBAL_LUMA_STRIDE = 64
  const LOCAL_PIXEL_STEP = 4
  const LOCAL_LUMA_WEIGHT = 0.35
  const GLOBAL_LUMA_WEIGHT = 0.65

  const solid = matchMedia('(prefers-reduced-transparency: reduce)').matches
  document.body.classList.toggle('solid', solid)
  const gl = solid ? null : cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
  document.body.classList.toggle('solid', !gl)
  cv.addEventListener('webglcontextlost', () => document.body.classList.add('solid'))

  let items = []
  let frame = null
  let bits = null
  let tw = 0
  let th = 0
  let raf = 0
  let dpr = 1
  let glass = 1
  const U = {}

  if (gl) {
    const compileShader = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s))
      return s
    }

    const program = gl.createProgram()
    gl.attachShader(program, compileShader(gl.VERTEX_SHADER, `#version 300 es
void main() { vec2 v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2. - 1., 0, 1); }`))
    gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;
uniform vec2 u_res; uniform float u_dpr; uniform float u_glass; uniform int u_n; uniform vec4 u_rect[${MAX_SLABS}]; uniform float u_emph[${MAX_SLABS}]; uniform float u_rad[${MAX_SLABS}]; uniform float u_tone[${MAX_SLABS}]; uniform float u_lum[${MAX_SLABS}]; uniform sampler2D u_tex;
out vec4 o;
float sdf(vec2 p, vec4 r, float rad) { vec2 b = r.zw * .5; rad = min(rad, min(b.x, b.y)); vec2 q = abs(p - r.xy - b) - (b - rad); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - rad; }
vec3 tx(vec2 p) { return texture(u_tex, clamp(vec2(p.x, u_res.y - p.y) / u_res, 0., 1.)).bgr; }
vec3 blur(vec2 p, float r) { return textureLod(u_tex, clamp(vec2(p.x, u_res.y - p.y) / u_res, 0., 1.), log2(r) - 1.).bgr; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, u_res.y * u_dpr - gl_FragCoord.y) / u_dpr;
  float best = 1e5; int k = -1;
  for (int i = 0; i < ${MAX_SLABS}; i++) { if (i >= u_n) break; float s = sdf(p, u_rect[i], u_rad[i]); if (s < best) { best = s; k = i; } }
  vec3 bg = blur(p, 11.);
  bg = mix(bg, blur(p, 24.), .6);
  bg = mix(bg, blur(p, 48.), .5);
  bg = mix(vec3(dot(bg, vec3(.299, .587, .114))), bg, .35 * u_glass);
  bg = mix(vec3(.11, .12, .14), bg, mix(.25, 1., u_glass));
  if (k < 0) { o = vec4(bg, 1); return; }
  vec4 r = u_rect[k]; float R = u_rad[k], e = u_emph[k], tn = u_tone[k], f = smoothstep(.45, .9, u_lum[k]);
  bg *= 1. - pow(1. - clamp(best / 9., 0., 1.), 2.) * (.14 + .16 * tn) * step(0., best);
  if (best > .5) { o = vec4(bg, 1); return; }
  float cov = clamp(.5 - best, 0., 1.), d = max(-best, 0.);
  vec2 h = vec2(.5, 0.);
  vec2 n = normalize(vec2(sdf(p + h.xy, r, R) - sdf(p - h.xy, r, R), sdf(p + h.yx, r, R) - sdf(p - h.yx, r, R)) + 1e-5);
  vec2 off = n * (6. + 2. * e) * (1. - .6 * f) * pow(1. - clamp(d / 18., 0., 1.), 2.) * u_glass;
  vec3 c = vec3(0);
  for (int j = 0; j < 9; j++) { vec2 q = vec2(float(j % 3) - 1., float(j / 3) - 1.) * 2.4; c += vec3(tx(p - off + q).r, tx(p - off * 1.05 + q).g, tx(p - off * 1.1 + q).b); }
  c /= 9.;
  c = mix(c, blur(p, 14.), .6 + .3 * f);
  c = mix(vec3(dot(c, vec3(.299, .587, .114))), c, .7 + .06 * e - .2 * f);
  float tintMix = mix(.92, .55 + .05 * e + .2 * f, u_glass);
  c = mix(c, mix(vec3(.08, .09, .12), vec3(1.), tn), tintMix);
  float L = max(dot(n, normalize(vec2(-1., -1.))), 0.);
  c += (pow(1. - clamp(d / 8., 0., 1.), 3.) * .08 * L + .03 * (1. - (p.y - r.y) / r.w)) * (1. - f) * u_glass;
  c = clamp(c, 0., 1.);
  c = mix(c, c * .9, (1. - smoothstep(0., 1.4, d)) * tn);
  o = vec4(mix(bg, c, cov), 1);
}`))
    gl.linkProgram(program)
    gl.useProgram(program)

    const uniforms = ['u_res', 'u_dpr', 'u_glass', 'u_n', 'u_rect', 'u_emph', 'u_rad', 'u_tone', 'u_lum', 'u_tex']
    for (const name of uniforms) U[name] = gl.getUniformLocation(program, name)

    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    const texParams = [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]
    for (const [k, v] of texParams) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([46, 38, 38, 255]))
    gl.generateMipmap(gl.TEXTURE_2D)
    tw = 1
    th = 1
    gl.uniform1i(U.u_tex, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  function collect() {
    items = [...document.querySelectorAll('.lg')]
      .filter(el => el.offsetWidth)
      .slice(0, MAX_SLABS)
      .map(el => {
        const rect = el.getBoundingClientRect()
        const emph = el.classList.contains('active') ? 1
          : el.matches(':focus-within') ? 0.8
          : el.matches(':hover') ? 0.6
          : 0
        return {
          el,
          x: rect.x,
          y: rect.y,
          w: rect.width,
          h: rect.height,
          rad: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 10,
          e: emph,
        }
      })
    want()
  }

  const ro = new ResizeObserver(collect)
  function watchRects() {
    ro.disconnect()
    ro.observe(document.body)
    ro.observe(tabsEl)
    document.querySelectorAll('.lg').forEach(el => ro.observe(el))
    collect()
  }

  function tones() {
    if (document.body.classList.contains('incog')) {
      document.body.dataset.tone = 'dark'
      for (const slab of items) slab.el.dataset.tone = 'dark'
      return
    }
    if (!bits) return

    const barHeight = getBH()
    const sx = bits.w / innerWidth
    const sy = bits.h / barHeight
    let globalSum = 0
    let globalCount = 0
    for (let i = 0; i < bits.d.length; i += GLOBAL_LUMA_STRIDE) {
      globalSum += 0.2126 * bits.d[i + 2] + 0.7152 * bits.d[i + 1] + 0.0722 * bits.d[i]
      globalCount++
    }
    const globalLuma = globalSum / globalCount / 255
    document.body.dataset.tone = globalLuma > TONE_LIGHT
      ? 'light'
      : globalLuma < TONE_DARK
        ? 'dark'
        : document.body.dataset.tone || 'dark'

    for (const slab of items) {
      let sum = 0
      let count = 0
      const yEnd = Math.min(bits.h, (slab.y + slab.h) * sy)
      const xEnd = Math.min(bits.w, (slab.x + slab.w) * sx)
      for (let y = Math.max(0, Math.floor(slab.y * sy)); y < yEnd; y += LOCAL_PIXEL_STEP) {
        for (let x = Math.max(0, Math.floor(slab.x * sx)); x < xEnd; x += LOCAL_PIXEL_STEP) {
          const i = (y * bits.w + x) * 4
          sum += 0.2126 * bits.d[i + 2] + 0.7152 * bits.d[i + 1] + 0.0722 * bits.d[i]
          count++
        }
      }
      const localLuma = count ? sum / count / 255 : globalLuma
      const blended = LOCAL_LUMA_WEIGHT * localLuma + GLOBAL_LUMA_WEIGHT * globalLuma
      slab.l = blended
      const currentTone = slab.el.dataset.tone
      if (blended > TONE_LIGHT && currentTone !== 'light') slab.el.dataset.tone = 'light'
      else if (blended < TONE_DARK && currentTone !== 'dark') slab.el.dataset.tone = 'dark'
    }
  }

  function draw() {
    raf = 0
    if (glass <= GLASS_MIN) return
    const barHeight = getBH()
    dpr = devicePixelRatio
    const width = Math.round(innerWidth * dpr)
    const height = Math.round(barHeight * dpr)
    if (cv.width !== width || cv.height !== height) {
      cv.width = width
      cv.height = height
      gl.viewport(0, 0, width, height)
    }
    if (frame) {
      bits = { w: frame.width, h: frame.height, d: frame.data }
      frame = null
      if (tw === bits.w && th === bits.h) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, bits.d)
      } else {
        tw = bits.w
        th = bits.h
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, bits.d)
      }
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    tones()

    const rects = new Float32Array(MAX_SLABS * 4)
    const emph = new Float32Array(MAX_SLABS)
    const rad = new Float32Array(MAX_SLABS)
    const tone = new Float32Array(MAX_SLABS)
    const lum = new Float32Array(MAX_SLABS)
    items.forEach((slab, i) => {
      rects.set([slab.x, slab.y, slab.w, slab.h], i * 4)
      emph[i] = slab.e
      rad[i] = slab.rad
      tone[i] = slab.el.dataset.tone === 'light' ? 1 : 0
      lum[i] = slab.l || 0
    })

    gl.uniform2f(U.u_res, innerWidth, barHeight)
    gl.uniform1f(U.u_dpr, dpr)
    gl.uniform1f(U.u_glass, glass)
    gl.uniform1i(U.u_n, items.length)
    gl.uniform4fv(U.u_rect, rects)
    gl.uniform1fv(U.u_emph, emph)
    gl.uniform1fv(U.u_rad, rad)
    gl.uniform1fv(U.u_tone, tone)
    gl.uniform1fv(U.u_lum, lum)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function applyGlass(value) {
    glass = Math.max(0, Math.min(1, Number(value)))
    if (Number.isNaN(glass)) glass = 1
    const useSolid = solid || !gl || glass <= GLASS_MIN
    document.body.classList.toggle('solid', useSolid)
    if (!useSolid) want()
  }

  function want() {
    if (gl && glass > GLASS_MIN && !raf) raf = requestAnimationFrame(draw)
  }

  qat.on('glass:frame', f => {
    frame = f
    want()
  })
  qat.on('glass:intensity', applyGlass)
  for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout']) addEventListener(ev, collect)
  addEventListener('resize', collect)
  return { collect, watchRects, want }
}
