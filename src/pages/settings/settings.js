const $ = s => document.querySelector(s)
const msgOf = e => e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
let cfg

function card(id) {
  const el = document.createElement('details')
  el.className = 'prov'
  el.innerHTML = '<summary><b></b><span class="st"></span><svg class="chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></summary><div class="fields">' +
    '<label>Base URL<span class="row"><input class="ctl base" spellcheck="false" autocomplete="off"><button type="button" class="link reset">Reset to default</button></span></label>' +
    '<label>API key<span class="row"><input class="ctl key" type="password" autocomplete="off"><button type="button" class="pill clear">Clear key</button></span></label>' +
    '<label>Default model<span class="row"><input class="ctl model" spellcheck="false" autocomplete="off"><button type="button" class="pill browse">Browse</button></span></label>' +
    '<div class="pick" hidden></div>' +
    '<div class="actions"><button type="button" class="pill test">Test connection</button><button type="button" class="pill primary save">Save</button><span class="note"></span></div></div>'
  const q = s => el.querySelector(s), note = q('.note')
  const say = (t, bad) => { note.textContent = t; note.className = 'note' + (bad ? ' bad' : '') }
  const fill = () => {
    const c = cfg.providers[id], st = q('.st')
    q('.base').value = c.base; q('.model').value = c.model; q('.key').value = ''; q('.key').placeholder = c.hasKey ? 'Saved' : 'Paste API key'
    if (id === 'local') {
      const ready = !!(c.hasKey || c.ready)
      st.textContent = ready ? 'Ready' : 'Not downloaded'
      st.className = 'st' + (ready ? ' ok' : '')
    } else {
      st.textContent = c.hasKey ? 'Key saved' : id === 'custom' ? 'No key needed for local' : 'No key'
      st.className = 'st' + (c.hasKey ? ' ok' : '')
    }
  }
  const save = async key => { cfg = await qat.ai.save({ provider: cfg.provider, id, base: q('.base').value, model: q('.model').value, key }); fill() }
  const run = f => async () => { try { await f() } catch (e) { say(msgOf(e), true) } }
  q('summary b').textContent = cfg.providers[id].name
  fill()
  q('.reset').onclick = () => { q('.base').value = cfg.providers[id].defBase }
  q('.clear').onclick = run(async () => { await save(null); say('Key cleared') })
  q('.save').onclick = run(async () => { await save(q('.key').value); say('Saved'); setTimeout(() => say(''), 2000) })
  q('.test').onclick = run(async () => { say('Testing...'); await save(q('.key').value); say('Connected, ' + (await qat.ai.models(id)).length + ' models') })
  q('.browse').onclick = () => {
    const box = q('.pick')
    if (!box.hidden) return void (box.hidden = true)
    box.hidden = false
    qatPicker(box, {
      current: q('.model').value,
      load: async () => { await save(q('.key').value); return qat.ai.models(id) },
      onPick: m => { q('.model').value = m; box.hidden = true },
      onClose: () => { box.hidden = true },
    })
  }
  return el
}

qat.ai.settings().then(s => {
  cfg = s
  $('#ver').textContent = 'Qat ' + s.version + ' · Chromium ' + (navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] || '')
  const sel = $('#active')
  sel.innerHTML = Object.entries(cfg.providers).map(([id, p]) => '<option value="' + id + '">' + p.name + '</option>').join('')
  sel.value = cfg.provider
  sel.onchange = async () => { cfg = await qat.ai.pick({ provider: sel.value, model: cfg.providers[sel.value].model || '' }) }
  $('#cards').append(...Object.keys(cfg.providers).map(card))
  if (location.hash === '#ai') $('#active').closest('.box').scrollIntoView({ block: 'start' }) // the assistant's gear links here as qat://settings#ai
})

const deep = $('#deep'), dn = $('#deep-note')
qat.block.get().then(v => deep.checked = v)
deep.onchange = async () => {
  deep.disabled = true
  dn.textContent = deep.checked ? 'Downloading filter lists...' : ''
  try { await qat.block.set(deep.checked); dn.textContent = deep.checked ? 'Deep scan is on.' : 'Deep scan is off.' } catch (e) { dn.textContent = msgOf(e); deep.checked = !deep.checked }
  deep.disabled = false
}
const scam = $('#scam')
qat.scam.get().then(v => scam.checked = v)
scam.onchange = async () => { scam.checked = await qat.scam.set(scam.checked) }

const cfgToggles = [['#offline-scam', 'offlineScamCheck', true], ['#force-https', 'httpsOnly', true], ['#force-dark', 'forceDarkMode'], ['#bm-bar', 'bookmarksBar', true], ['#anti-fp', 'antiFingerprint', true], ['#cookie-banners', 'blockCookieBanners', true], ['#vtabs', 'verticalTabs']]
qat.settings.get().then(s => {
  for (const [sel, key, def] of cfgToggles) {
    const el = $(sel)
    el.checked = def ? s[key] !== false : !!s[key]
    el.onchange = () => qat.settings.set({ [key]: el.checked })
  }
  const home = $('#home-url'), ntp = $('#ntp'), customRow = $('#ntp-custom-row'), custom = $('#ntp-custom'), sleep = $('#sleep-min')
  home.value = s.homePage || ''
  home.onchange = () => qat.settings.set({ homePage: home.value.trim() })
  ntp.value = s.newTabPage || 'home'
  custom.value = s.newTabCustom || ''
  customRow.hidden = ntp.value !== 'custom'
  ntp.onchange = () => { customRow.hidden = ntp.value !== 'custom'; qat.settings.set({ newTabPage: ntp.value }) }
  custom.onchange = () => qat.settings.set({ newTabCustom: custom.value.trim() })
  sleep.value = s.hibernationMinutes ?? 3
  sleep.onchange = () => qat.settings.set({ hibernationMinutes: Math.max(1, Math.min(1440, +sleep.value || 3)) })

  const glassSlider = $('#glass-level')
  const glassLabel = $('#glass-val')
  const formatGlass = val => (val <= 0 ? 'Off' : val + '%')
  const initialGlass = Number.isFinite(Number(s.glassIntensity)) ? Number(s.glassIntensity) : 100
  glassSlider.value = initialGlass
  glassLabel.textContent = formatGlass(initialGlass)
  glassSlider.oninput = () => {
    const level = Math.max(0, Math.min(100, Number(glassSlider.value) || 0))
    glassLabel.textContent = formatGlass(level)
    qat.settings.set({ glassIntensity: level })
  }
})
document.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => qat.newTab(b.dataset.open) })

$('#reset-btn').onclick = () => confirm('Reset Qat? Everything you saved in Qat gets deleted and it restarts.') && qat.reset()

const upd = $('#updater'), updNote = $('#updater-note')
upd.onclick = async () => {
  upd.disabled = true
  updNote.textContent = 'Checking...'
  const r = await qat.updater.check()
  if (r.error) { updNote.textContent = r.error; upd.disabled = false; return }
  if (!r.available) { updNote.textContent = 'You are on the latest version.'; upd.disabled = false; return }
  if (!r.downloaded) {
    updNote.textContent = 'Update available. Downloading...'
    const d = await qat.updater.download()
    if (d.error) { updNote.textContent = d.error; upd.disabled = false; return }
  }
  updNote.textContent = 'Downloaded. Installing...'
  qat.updater.install()
}
