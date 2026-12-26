const LOOK = `(() => {
  const MAX_ELEMENTS = 250
  const MAX_NAME_CHARS = 80
  const MAX_VALUE_CHARS = 50
  const MAX_TEXT_PREVIEW = 2500

  document.querySelectorAll('[data-qat]').forEach(el => el.removeAttribute('data-qat'))
  const width = innerWidth
  const height = innerHeight
  const out = []
  const selector = 'a[href],button,input:not([type=hidden]),textarea,select,summary,label[for],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[role=slider],[contenteditable=""],[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])'

  for (const el of document.querySelectorAll(selector)) {
    const rect = el.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2 || rect.bottom < 0 || rect.top > height || rect.right < 0 || rect.left > width) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || +cs.opacity === 0) continue

    const cx = Math.min(width - 1, Math.max(0, rect.x + rect.width / 2))
    const cy = Math.min(height - 1, Math.max(0, rect.y + rect.height / 2))
    const top = document.elementFromPoint(cx, cy)
    const labeled = el.labels && [...el.labels].some(lbl => lbl.contains(top))
    if (top && top.id !== '__qat' && top !== el && !el.contains(top) && !top.contains(el) && !labeled) continue

    const tag = el.tagName.toLowerCase()
    const isField = tag === 'input' || tag === 'textarea' || tag === 'select'
    const rawName = el.getAttribute('aria-label')
      || el.labels?.[0]?.innerText
      || el.placeholder
      || (isField ? '' : el.innerText)
      || el.title
      || el.alt
      || el.querySelector?.('img')?.alt
      || el.name
      || ''
    const name = rawName.replace(/\\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS)
    const val = isField && el.value
      ? ' value="' + String(tag === 'select' ? el.selectedOptions[0]?.text : el.value).slice(0, MAX_VALUE_CHARS) + '"'
      : ''

    el.setAttribute('data-qat', out.length + 1)
    out.push(
      '[' + (out.length + 1) + '] '
      + (el.getAttribute('role') || tag)
      + (tag === 'input' ? ':' + el.type : '')
      + ' "' + name + '"'
      + val
      + (el.checked ? ' checked' : '')
      + (el.disabled ? ' disabled' : '')
      + (document.activeElement === el ? ' focused' : '')
      + ' @' + Math.round(cx) + ',' + Math.round(cy)
    )
    if (out.length >= MAX_ELEMENTS) break
  }

  const text = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n')
  const maxScroll = Math.max(0, Math.round(document.documentElement.scrollHeight - height))
  return 'url: ' + location.href
    + '\\ntitle: ' + document.title
    + '\\nviewport: ' + width + 'x' + height + ', scrolled ' + Math.round(scrollY) + ' of ' + maxScroll + 'px'
    + '\\n\\nelements:\\n' + (out.join('\\n') || '(none visible)')
    + '\\n\\ntext (' + text.length + ' chars, use read for all of it):\\n' + text.slice(0, MAX_TEXT_PREVIEW)
})()`

const OVERLAY = `(() => {
  if (window.__qatO?.host.isConnected) return
  const POINTER_RESTORE_MS = 1400
  const TAP_RESET_MS = 600
  const MIN_MOVE_MS = 240
  const MAX_MOVE_MS = 720
  const MOVE_PX_FACTOR = 0.55
  const MAX_CURVE_BEND = 90
  const CURVE_BEND_FACTOR = 0.2

  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'closed' })
  host.id = '__qat'
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647'
  const css = document.createElement('style')
  css.textContent = \`
*{box-sizing:border-box}
.r{position:fixed;inset:0;padding:5px;overflow:hidden;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude;backdrop-filter:blur(8px) saturate(1.8) brightness(1.08);background:linear-gradient(160deg,rgba(255,255,255,.32),rgba(255,255,255,.06) 30%,rgba(255,255,255,.02) 62%,rgba(255,255,255,.2));box-shadow:inset 0 0 0 1px rgba(255,255,255,.65),inset 0 0 0 1.5px rgba(0,0,0,.12);animation:fade .6s ease-out}
.r i{position:absolute;left:50%;top:50%;width:300vmax;height:300vmax;margin:-150vmax 0 0 -150vmax;background:conic-gradient(transparent 0 38%,rgba(255,255,255,.95) 50%,transparent 62% 88%,rgba(255,255,255,.45) 94%,transparent);mix-blend-mode:plus-lighter;animation:spin 7s linear infinite}
.v{position:fixed;inset:0;box-shadow:inset 0 0 80px rgba(255,255,255,.16),inset 0 0 26px rgba(0,0,0,.14);animation:fade .6s ease-out,breathe 3.4s ease-in-out infinite}
.s{position:fixed;left:0;right:0;top:0;height:28vh;background:linear-gradient(transparent,rgba(255,255,255,.07) 70%,rgba(255,255,255,.28) 99%,rgba(255,255,255,.55));border-bottom:1px solid rgba(255,255,255,.45);mix-blend-mode:plus-lighter;opacity:0}
.s.go{animation:scan 1.1s cubic-bezier(.5,0,.3,1)}
.t{position:fixed;border-radius:10px;box-shadow:0 0 0 1px rgba(0,0,0,.3),0 0 0 3px rgba(255,255,255,.95),0 0 0 4px rgba(0,0,0,.14),0 8px 24px rgba(0,0,0,.2),0 0 32px rgba(255,255,255,.3);opacity:0;transition:all .38s cubic-bezier(.2,.8,.2,1)}
.t.on{opacity:1}
.c{position:fixed;left:0;top:0;offset-anchor:0 0;offset-rotate:0deg;opacity:0;transition:opacity .25s}
.c svg{display:block;width:22px;height:22px;margin:-2px 0 0 -3px;filter:drop-shadow(0 2px 5px rgba(0,0,0,.35)) drop-shadow(0 0 1px rgba(0,0,0,.55));transform-origin:3px 2px;transition:transform .12s}
.c.tap svg{transform:scale(.8)}
.c .w{position:absolute;left:-15px;top:-15px;width:30px;height:30px;border-radius:50%;box-shadow:0 0 0 2px rgba(255,255,255,.95),0 0 12px rgba(255,255,255,.6);opacity:0}
.c.tap .w{animation:ring .6s ease-out}
.c b{position:absolute;left:15px;top:20px;padding:4px 9px;border-radius:4px 10px 10px 10px;background:rgba(22,24,29,.78);backdrop-filter:blur(14px) saturate(1.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 0 0 .5px rgba(255,255,255,.2),0 4px 14px rgba(0,0,0,.28);color:#fff;font:600 11px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;white-space:nowrap}
.p{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;height:48px;padding:0 7px 0 9px;border-radius:24px;background:rgba(22,24,29,.76);backdrop-filter:blur(24px) saturate(1.9);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 0 0 .5px rgba(255,255,255,.18),0 12px 36px rgba(0,0,0,.32),0 2px 6px rgba(0,0,0,.2);color:#fff;font:500 13px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;pointer-events:auto;max-width:min(560px,82vw);animation:up .5s cubic-bezier(.2,.8,.2,1)}
.o{position:relative;width:30px;height:30px;flex:none;border-radius:50%;background:radial-gradient(circle at 36% 30%,#fff 0,rgba(255,255,255,.6) 18%,rgba(255,255,255,.1) 58%),rgba(255,255,255,.06);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.45),0 0 16px rgba(255,255,255,.22);animation:breathe 2.4s ease-in-out infinite}
.o::after{content:'';position:absolute;inset:-3px;border-radius:50%;background:conic-gradient(transparent 0 62%,rgba(255,255,255,.95) 92%,transparent);mask:radial-gradient(circle,transparent 15.5px,#000 16.5px);animation:spin 1.3s linear infinite}
.x{display:flex;flex-direction:column;gap:3px;min-width:0}
.x small{font-size:10px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:rgba(255,255,255,.55);font-variant-numeric:tabular-nums;white-space:nowrap}
.x span{display:block;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:0 1px 2px rgba(0,0,0,.4)}
.x span.in{animation:swap .4s cubic-bezier(.2,.8,.2,1)}
.sep{width:1px;height:24px;flex:none;background:rgba(255,255,255,.15)}
.p button{display:flex;align-items:center;gap:7px;height:34px;flex:none;padding:0 15px 0 13px;border:0;border-radius:17px;background:rgba(255,255,255,.14);color:#fff;font:600 12px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;box-shadow:inset 0 1px 0 rgba(255,255,255,.2);cursor:pointer;transition:background .15s}
.p button:hover{background:rgba(232,64,64,.9)}
.p button i{width:9px;height:9px;border-radius:2px;background:currentColor}
@keyframes spin{to{transform:rotate(1turn)}}
@keyframes fade{from{opacity:0}}
@keyframes breathe{50%{opacity:.6}}
@keyframes up{from{opacity:0;transform:translate(-50%,16px) scale(.96)}}
@keyframes swap{from{opacity:0;transform:translateY(7px)}}
@keyframes ring{from{opacity:1;transform:scale(.35)}to{opacity:0;transform:scale(1.5)}}
@keyframes scan{from{opacity:1;transform:translateY(-30vh)}85%{opacity:1}to{opacity:0;transform:translateY(100vh)}}
:host([data-q]) .r,:host([data-q]) .v,:host([data-q]) .p{display:none}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
\`
  // Avoid innerHTML because Trusted Types sites like YouTube reject it
  const el = (tag, cls, parent = root) => parent.appendChild(Object.assign(document.createElement(tag), { className: cls }))

  root.append(css)
  el('div', 'v')
  el('i', '', el('div', 'r'))
  const scan = el('div', 's')
  const box = el('div', 't')
  const c = el('div', 'c')
  const ns = 'http://www.w3.org/2000/svg'
  const svg = c.appendChild(document.createElementNS(ns, 'svg'))
  const arrow = svg.appendChild(document.createElementNS(ns, 'path'))
  svg.setAttribute('viewBox', '0 0 22 22')
  const pathAttrs = [
    ['d', 'M3 2v16.6l4.6-4.3 3 6.8 2.9-1.2-3-6.7h6.4z'],
    ['fill', '#fff'],
    ['stroke', '#15171c'],
    ['stroke-width', '1.3'],
    ['stroke-linejoin', 'round'],
  ]
  for (const [k, v] of pathAttrs) arrow.setAttribute(k, v)
  el('i', 'w', c)
  const tag = el('b', '', c)

  const p = el('div', 'p')
  el('div', 'o', p)
  const x = el('div', 'x', p)
  const meta = el('small', '', x)
  const label = el('span', '', x)
  el('i', 'sep', p)
  const stop = el('button', '', p)
  el('i', '', stop)
  stop.append('Stop')
  stop.onclick = () => console.log('__qat:stop')
  label.textContent = 'Getting started'
  document.documentElement.append(host)

  const t0 = Date.now()
  let n = 0
  let at = null
  let pt = null

  const tick = () => {
    if (!host.isConnected) return clearInterval(iv)
    const sec = Math.floor((Date.now() - t0) / 1000)
    const min = Math.floor(sec / 60)
    const rem = String(sec % 60).padStart(2, '0')
    meta.textContent = 'Qat is browsing · step ' + Math.max(1, n) + ' · ' + min + ':' + rem
  }
  const iv = setInterval(() => tick(), 1000)
  tick()

  window.__qatO = {
    host,
    say(t) {
      if (label.textContent === t) return
      label.textContent = t
      label.classList.remove('in')
      void label.offsetWidth
      label.classList.add('in')
    },
    step(t, look) {
      n++
      tick()
      this.say(t)
      box.classList.remove('on')
      if (look) {
        scan.classList.remove('go')
        void scan.offsetWidth
        scan.classList.add('go')
      }
    },
    // Curved glide returning duration so clicks land with the cursor
    move(tx, ty, r, verb, tap, say) {
      if (say) this.say(say)
      p.style.pointerEvents = 'none'
      clearTimeout(pt)
      pt = setTimeout(() => {
        p.style.pointerEvents = ''
      }, POINTER_RESTORE_MS)
      tag.textContent = verb || 'Qat'

      const [fx, fy] = at || [innerWidth / 2, innerHeight - 90]
      const dist = Math.hypot(tx - fx, ty - fy) || 1
      const ms = Math.round(Math.min(MAX_MOVE_MS, MIN_MOVE_MS + dist * MOVE_PX_FACTOR))
      const bend = Math.min(MAX_CURVE_BEND, dist * CURVE_BEND_FACTOR)
      const cx = (fx + tx) / 2 - ((ty - fy) / dist) * bend
      const cy = (fy + ty) / 2 + ((tx - fx) / dist) * bend
      at = [tx, ty]

      c.style.offsetPath = 'path("M' + fx + ' ' + fy + ' Q' + cx + ' ' + cy + ' ' + tx + ' ' + ty + '")'
      c.style.opacity = 1
      c.animate(
        [{ offsetDistance: '0%' }, { offsetDistance: '100%' }],
        { duration: ms, easing: 'cubic-bezier(.45,.05,.2,1)', fill: 'forwards' }
      )

      box.classList.remove('on')
      if (r) {
        setTimeout(() => {
          Object.assign(box.style, {
            left: r[0] - 5 + 'px',
            top: r[1] - 5 + 'px',
            width: r[2] + 10 + 'px',
            height: r[3] + 10 + 'px',
            borderRadius: Math.min(14, r[3] / 2 + 5) + 'px',
          })
          box.classList.add('on')
        }, ms * 0.55)
      }
      if (tap) {
        setTimeout(() => {
          c.classList.remove('tap')
          void c.offsetWidth
          c.classList.add('tap')
          setTimeout(() => c.classList.remove('tap'), TAP_RESET_MS)
        }, ms)
      }
      return ms
    },
  }
})()`

const KEY_ALIASES = {
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  esc: 'Escape',
  return: 'Enter',
  ' ': 'Space',
  space: 'Space',
  del: 'Delete',
  ctrl: 'Control',
  cmd: 'Meta',
}

function keyCode(key) {
  if (!key) return ''
  const mapped = KEY_ALIASES[key.toLowerCase()]
  if (mapped) return mapped
  return key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1)
}

const MODS = { control: 'control', ctrl: 'control', shift: 'shift', alt: 'alt', meta: 'meta', cmd: 'meta' }

module.exports = { LOOK, OVERLAY, keyCode, MODS }
