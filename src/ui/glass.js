;(() => {
  const MAX_SLABS = 48
  const GLASS_MIN = 0.01
  const TONE_LIGHT = 0.58
  const TONE_DARK = 0.42
  const TONE_LERP = 0.25
  const TONE_EPSILON = 0.01
  const RING_TIME_SCALE = 2400
  const UNCLIPPED_Y = 1e4

  const cv = document.createElement('canvas')
  const veil = document.body.dataset.veil // set when page shows through around slabs (quick ask)
  cv.id = 'gl'
  document.body.prepend(cv)

  const solid = matchMedia('(prefers-reduced-transparency: reduce)').matches
  const gl = solid ? null : cv.getContext('webgl2', { alpha: veil != null, premultipliedAlpha: true, antialias: false })
  document.body.classList.toggle('solid', !gl)
  cv.addEventListener('webglcontextlost', () => document.body.classList.add('solid'))

  const U = {}
  let items = []
  let raf = 0
  let tone = 0
  let goal = 0
  let glass = 1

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
uniform vec2 u_res; uniform float u_dpr, u_tone, u_a, u_t, u_glass; uniform int u_n; uniform vec4 u_rect[${MAX_SLABS}], u_meta[${MAX_SLABS}]; uniform sampler2D u_tex;
out vec4 o;
float sdf(vec2 p, vec4 r, float rad) { vec2 b = r.zw * .5; rad = min(rad, min(b.x, b.y)); vec2 q = abs(p - r.xy - b) - (b - rad); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - rad; }
// negative radius = a glass ring around the whole view, rounded on the inside like a screen bezel
float shape(vec2 p, vec4 r, float rad) { if (rad >= 0.) return sdf(p, r, rad); float t = -rad; return max(sdf(p, r, 0.), -sdf(p, vec4(r.xy + t, r.zw - 2. * t), 22.)); }
vec3 bg(vec2 p, float lod) { return textureLod(u_tex, clamp(p / u_res, 0., 1.), lod).bgr; }
float lum(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
vec3 tint(vec2 p) { vec3 c = bg(p, 6.); float ch = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); vec3 s = clamp(mix(vec3(lum(c)), c, 2.4) * 1.5 + .12, 0., 1.); return mix(vec3(.42, .66, 1.), s, smoothstep(.05, .18, ch)); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, u_res.y * u_dpr - gl_FragCoord.y) / u_dpr;
  vec3 base = bg(p, 3.);
  base = mix(vec3(lum(base)), base, .5);
  base = mix(base, mix(vec3(.07, .075, .085), vec3(.945, .95, .955), u_tone), mix(.94, .64, u_glass));
  float best = 1e5, rs = -1.; int k = -1, ri = -1;
  for (int i = 0; i < ${MAX_SLABS}; i++) { if (i >= u_n) break; vec4 m = u_meta[i]; if (p.y < m.z || p.y > m.w) continue; float s = shape(p, u_rect[i], m.x); if (m.x < 0.) { rs = s; ri = i; } if (s < best) { best = s; k = i; } }
  vec4 G = vec4(0);
  if (ri >= 0 && rs > 0.) {
    vec3 hue = tint(p);
    float g = u_meta[ri].y * (exp(-rs / 34.) * .7 + exp(-rs / 140.) * .35) * (.86 + .14 * sin(u_t * 2.2));
    G = vec4(hue * g, g);
  }
  if (k < 0) { o = vec4(base * u_a, u_a) + G * (1. - u_a); return; }
  vec4 r = u_rect[k], m = u_meta[k];
  bool ring = m.x < 0.;
  float di = ring ? sdf(p, vec4(r.xy - m.x, r.zw + 2. * m.x), 22.) : 0.;
  float e = m.y, d = max(-best, 0.), cov = clamp(.5 - best, 0., 1.);
  float shd = pow(1. - clamp(best / 12., 0., 1.), 2.) * (ring ? .07 : .26 - .12 * u_tone) * step(0., best);
  base *= 1. - shd;
  if (best > .5) { vec4 res = vec4(base * u_a, u_a + (1. - u_a) * shd); o = res + G * (1. - res.a); return; }
  vec2 h = vec2(.5, 0.);
  vec2 n = normalize(vec2(shape(p + h.xy, r, m.x) - shape(p - h.xy, r, m.x), shape(p + h.yx, r, m.x) - shape(p - h.yx, r, m.x)) + 1e-5);
  vec2 off = n * (ring ? 22. : 12.) * pow(1. - clamp((ring ? di : d) / (ring ? 26. : 18.), 0., 1.), 2.) * u_glass;
  vec3 c = ring ? vec3(bg(p - off, .3).r, bg(p - off * 1.08, .3).g, bg(p - off * 1.16, .3).b) : bg(p - off, 1.5);
  c = mix(vec3(lum(c)), c, ring ? 1.3 : .85);
  if (ring) c = mix(c + (1. - c) * .1, tint(p), .3 * e);
  else c = mix(c, mix(vec3(.15, .16, .18), vec3(1.), u_tone), mix(.92, .52 + .06 * e, u_glass));
  c += (1. - u_tone) * .045 * e;
  float L = max(dot(n, ring ? vec2(cos(u_t), sin(u_t)) : normalize(vec2(-1., -1.))), 0.);
  if (ring) c += (pow(1. - clamp(di / 9., 0., 1.), 3.) * .35 * L + .16 * (1. - smoothstep(0., 1.4, di)) * (.4 + .6 * L) + .08 * pow(1. - clamp(d / 5., 0., 1.), 2.)) * u_glass;
  else c += (pow(1. - clamp(d / 7., 0., 1.), 3.) * (.06 + .05 * e) * L + .025 * (1. - (p.y - r.y) / r.w)) * u_glass;
  c = clamp(c, 0., 1.);
  if (!ring) c = mix(c, c * .93, (1. - smoothstep(0., 1.2, d)) * u_tone);
  vec4 res = vec4(mix(base * u_a, c, cov), mix(u_a, 1., cov));
  o = res + G * (1. - res.a);
}`))
    gl.linkProgram(program)
    gl.useProgram(program)

    const uniforms = ['u_res', 'u_dpr', 'u_tone', 'u_a', 'u_t', 'u_glass', 'u_n', 'u_rect', 'u_meta', 'u_tex']
    for (const name of uniforms) U[name] = gl.getUniformLocation(program, name)

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    const texParams = [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]
    for (const [k, v] of texParams) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([30, 28, 26, 255]))
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  const want = () => {
    if (gl && glass > GLASS_MIN && !raf) raf = requestAnimationFrame(draw)
  }

  qat.on('glass:intensity', value => {
    glass = Math.max(0, Math.min(1, Number(value)))
    if (Number.isNaN(glass)) glass = 1
    const useSolid = solid || !gl || glass <= GLASS_MIN
    document.body.classList.toggle('solid', useSolid)
    if (!useSolid) want()
  })

  function collect() {
    const clip = document.querySelector('[data-clip]')
    const clipBox = clip ? clip.getBoundingClientRect() : {}
    items = []
    for (const el of document.querySelectorAll('.lg')) {
      const rect = el.getBoundingClientRect()
      const inClip = !!clip?.contains(el) && el !== clip
      const yMin = inClip ? clipBox.top : -UNCLIPPED_Y
      const yMax = inClip ? clipBox.bottom : UNCLIPPED_Y
      if (!rect.width || rect.bottom < yMin || rect.top > yMax) continue

      const emph = el.matches(':focus-within') ? 0.8
        : el.matches(':hover') ? 0.6
        : el.classList.contains('on') ? 0.5
        : 0
      const style = getComputedStyle(el)
      const ringWidth = el.classList.contains('ring') && parseFloat(style.getPropertyValue('--t'))
      if (ringWidth === 0) continue

      // a ring encodes glow strength instead of interaction emphasis
      items.push([
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        ringWidth ? -ringWidth : parseFloat(style.borderTopLeftRadius) || 12,
        ringWidth ? parseFloat(style.getPropertyValue('--g')) || 0 : emph,
        yMin,
        yMax,
      ])
      if (items.length === MAX_SLABS) break
    }
    want()
  }

  function draw() {
    raf = 0
    if (glass <= GLASS_MIN) return
    const dpr = devicePixelRatio
    const width = Math.round(innerWidth * dpr)
    const height = Math.round(innerHeight * dpr)
    if (cv.width !== width || cv.height !== height) {
      cv.width = width
      cv.height = height
      gl.viewport(0, 0, width, height)
    }

    tone += (goal - tone) * TONE_LERP
    if (Math.abs(goal - tone) > TONE_EPSILON) want()
    else tone = goal

    const rects = new Float32Array(MAX_SLABS * 4)
    const meta = new Float32Array(MAX_SLABS * 4)
    items.forEach((slab, i) => {
      rects.set(slab.slice(0, 4), i * 4)
      meta.set(slab.slice(4), i * 4)
    })

    gl.uniform2f(U.u_res, innerWidth, innerHeight)
    gl.uniform1f(U.u_dpr, dpr)
    gl.uniform1f(U.u_tone, tone)
    gl.uniform1f(U.u_a, veil == null ? 1 : +veil)
    gl.uniform1f(U.u_t, performance.now() / RING_TIME_SCALE)
    gl.uniform1f(U.u_glass, glass)
    if (items.some(slab => slab[4] < 0) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      want()
    }
    gl.uniform1i(U.u_n, items.length)
    gl.uniform4fv(U.u_rect, rects)
    gl.uniform4fv(U.u_meta, meta)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  qat.on('glass:frame', frame => {
    let sum = 0
    for (let i = 0; i < frame.data.length; i += 4) {
      sum += 0.2126 * frame.data[i + 2] + 0.7152 * frame.data[i + 1] + 0.0722 * frame.data[i]
    }
    const luma = sum / (frame.data.length / 4) / 255
    const currentTone = document.body.dataset.tone
    goal = luma > TONE_LIGHT ? 1 : luma < TONE_DARK ? 0 : +(currentTone === 'light')
    // quick ask's bar stays locked dark like the takeover surface
    if (document.body.dataset.lock) goal = +(document.body.dataset.lock === 'light')
    if (!gl) {
      document.body.dataset.tone = 'dark'
      return
    }
    document.body.dataset.tone = goal ? 'light' : 'dark'
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, frame.width, frame.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame.data)
    gl.generateMipmap(gl.TEXTURE_2D)
    want()
  })

  new ResizeObserver(collect).observe(document.body)
  new MutationObserver(collect).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'open', 'hidden'],
  })
  document.querySelector('[data-clip]')?.addEventListener('scroll', collect, { passive: true })
  for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout', 'resize']) addEventListener(ev, collect)
})()
