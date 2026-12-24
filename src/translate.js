const LANG_CODES = {
  english: 'en', spanish: 'es', french: 'fr', german: 'de', italian: 'it',
  portuguese: 'pt', russian: 'ru', japanese: 'ja', korean: 'ko', chinese: 'zh-CN',
  arabic: 'ar', hindi: 'hi', turkish: 'tr', dutch: 'nl', polish: 'pl',
};

function langCode(lang) {
  const k = (lang || 'English').trim().toLowerCase();
  return LANG_CODES[k] || (k.length <= 5 ? k : k.slice(0, 2));
}

async function googleTranslateChunk(texts, code) {
  const sep = '\n§§§\n';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(code)}&dt=t&q=${encodeURIComponent(texts.join(sep))}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const joined = Array.isArray(data?.[0]) ? data[0].map(s => s?.[0] || '').join('') : '';
  return joined.split(/\s*§§§\s*/);
}

async function translateTexts(texts, targetLang, askFn, readyFn) {
  if (readyFn && readyFn() && askFn) {
    try {
      const prompt = `Translate each string in this JSON array to ${targetLang}. Return ONLY a JSON array of translated strings in the exact same order.\n${JSON.stringify(texts)}`;
      const raw = await askFn(prompt);
      const match = raw.match(/\[[\s\S]*\]/);
      const parsed = JSON.parse(match ? match[0] : raw);
      if (Array.isArray(parsed) && parsed.length === texts.length) return parsed;
    } catch {}
  }
  const code = langCode(targetLang);
  const out = [];
  for (let i = 0; i < texts.length; i += 12) {
    const chunk = texts.slice(i, i + 12);
    const tr = await googleTranslateChunk(chunk, code);
    for (let j = 0; j < chunk.length; j++) out.push(tr[j] ?? chunk[j]);
  }
  return out;
}

async function translatePage(wc, targetLang = 'English', askFn, readyFn) {
  const texts = await wc.executeJavaScript(`(() => {
    if (!document.body) return [];
    if (window.__qatOrig?.length) return window.__qatOrig.map(x => x.text.trim());
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const list = [], out = [];
    let n;
    while ((n = w.nextNode()) && list.length < 150) {
      const p = n.parentElement;
      if (!p || p.closest('script,style,noscript,code,pre,textarea,input,svg')) continue;
      const t = n.nodeValue;
      if (!t || !t.trim()) continue;
      const r = p.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      list.push({ node: n, text: t });
      out.push(t.trim());
    }
    window.__qatOrig = list;
    return out;
  })()`);
  if (!texts || !texts.length) return 0;

  const translated = await translateTexts(texts, targetLang, askFn, readyFn);
  await wc.executeJavaScript(`((tr) => {
    const list = window.__qatOrig || [];
    const c = document.createElement('canvas');
    c.width = innerWidth; c.height = innerHeight;
    c.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    const ctx = c.getContext('2d');
    if (!ctx) return;
    document.body.appendChild(c);
    const sand = ['#e6c999','#d4b483','#c29b61','#a88454'];
    const particles = [];

    list.forEach(({ node, text }, idx) => {
      const p = node.parentElement;
      if (!p || tr[idx] == null) return;
      const r = p.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) { node.nodeValue = text.replace(text.trim(), () => tr[idx]); return; }
      const col = getComputedStyle(p).color;
      const count = Math.min(18, Math.max(5, Math.floor((r.width * r.height) / 350)));
      for (let i = 0; i < count; i++) {
        particles.push({
          x: r.left + Math.random() * r.width,
          y: r.top + Math.random() * r.height,
          vx: 1.5 + Math.random() * 3.5,
          vy: -(0.4 + Math.random() * 1.8),
          sz: 1.5 + Math.random() * 2.5,
          ph: Math.random() * 6.28,
          col: Math.random() < 0.55 ? sand[i % sand.length] : col,
        });
      }
      p.style.transition = 'opacity 280ms ease, transform 280ms ease';
      p.style.opacity = '0.25';
      p.style.transform = 'translateX(6px)';
      node.nodeValue = text.replace(text.trim(), () => tr[idx]);
      requestAnimationFrame(() => {
        p.style.opacity = '1';
        p.style.transform = 'translateX(0)';
      });
    });

    const start = performance.now();
    function tick(now) {
      const t = (now - start) / 900;
      if (t >= 1) { c.remove(); return; }
      ctx.clearRect(0, 0, c.width, c.height);
      const alpha = 1 - t;
      for (const pt of particles) {
        pt.x += pt.vx;
        pt.y += pt.vy + Math.sin(t * 10 + pt.ph) * 0.8;
        pt.vx *= 1.02;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.col;
        ctx.fillRect(pt.x, pt.y, pt.sz, pt.sz);
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })(${JSON.stringify(translated)})`);
  return translated.length;
}

async function restorePage(wc) {
  return wc.executeJavaScript(`(() => {
    const list = window.__qatOrig || [];
    list.forEach(({ node, text }) => { node.nodeValue = text; });
    delete window.__qatOrig;
    return list.length;
  })()`);
}

module.exports = { translatePage, restorePage };
