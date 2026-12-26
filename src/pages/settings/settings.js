const $ = s => document.querySelector(s)
const msgOf = e => (e && e.message ? e.message : String(e || 'Error')).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

const SAVE_NOTE_MS = 2000
const MIN_SLEEP_MIN = 1
const MAX_SLEEP_MIN = 1440
const DEFAULT_SLEEP_MIN = 3
const MIN_GLASS = 0
const MAX_GLASS = 100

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

  const q = s => el.querySelector(s)
  const note = q('.note')
  let noteTimer = null

  const say = (t, bad) => {
    clearTimeout(noteTimer)
    note.textContent = t
    note.className = 'note' + (bad ? ' bad' : '')
  }

  const fill = () => {
    const provider = cfg.providers[id]
    const st = q('.st')
    q('.base').value = provider.base
    q('.model').value = provider.model
    q('.key').value = ''
    q('.key').placeholder = provider.hasKey ? 'Saved' : 'Paste API key'
    if (id === 'local') {
      const ready = !!(provider.hasKey || provider.ready)
      st.textContent = ready ? 'Ready' : 'Not downloaded'
      st.className = 'st' + (ready ? ' ok' : '')
    } else {
      st.textContent = provider.hasKey ? 'Key saved' : id === 'custom' ? 'No key needed for local' : 'No key'
      st.className = 'st' + (provider.hasKey ? ' ok' : '')
    }
  }

  const save = async key => {
    cfg = await qat.ai.save({
      provider: cfg.provider,
      id,
      base: q('.base').value,
      model: q('.model').value,
      key,
    })
    fill()
  }

  const run = fn => async () => {
    try {
      await fn()
    } catch (err) {
      say(msgOf(err), true)
    }
  }

  q('summary b').textContent = cfg.providers[id].name
  fill()

  q('.reset').onclick = () => {
    q('.base').value = cfg.providers[id].defBase
  }

  q('.clear').onclick = run(async () => {
    await save(null)
    say('Key cleared')
  })

  q('.save').onclick = run(async () => {
    await save(q('.key').value)
    say('Saved')
    noteTimer = setTimeout(() => say(''), SAVE_NOTE_MS)
  })

  q('.test').onclick = run(async () => {
    say('Testing...')
    await save(q('.key').value)
    const models = await qat.ai.models(id)
    say('Connected, ' + models.length + ' models')
  })

  q('.browse').onclick = () => {
    const box = q('.pick')
    if (!box.hidden) {
      box.hidden = true
      return
    }
    box.hidden = false
    qatPicker(box, {
      current: q('.model').value,
      load: async () => {
        await save(q('.key').value)
        return qat.ai.models(id)
      },
      onPick: async model => {
        q('.model').value = model
        box.hidden = true
        try {
          await save(q('.key').value)
          say('Saved')
          noteTimer = setTimeout(() => say(''), SAVE_NOTE_MS)
        } catch (err) {
          say(msgOf(err), true)
        }
      },
      onClose: () => {
        box.hidden = true
      },
    })
  }

  return el
}

function itemSearchText(item) {
  const parts = []
  item.querySelectorAll('.txt b, .txt small, label').forEach(node => {
    if (node.textContent) parts.push(node.textContent)
  })
  if (parts.length === 0) parts.push(item.textContent || '')
  return parts.join(' ').toLowerCase()
}

function provSearchText(prov) {
  const parts = []
  const title = prov.querySelector('summary b')?.textContent
  if (title) parts.push(title)
  prov.querySelectorAll('.fields label').forEach(label => {
    const labelText = label.firstChild?.textContent
    if (labelText) parts.push(labelText)
  })
  return parts.join(' ').toLowerCase()
}

function applySettingsFilter() {
  const searchEl = $('#settings-search')
  const query = searchEl ? searchEl.value.trim().toLowerCase() : ''
  const ntpVal = $('#ntp')?.value
  const boxes = Array.from(document.querySelectorAll('.settings-grid > .box'))
  let anyBoxVisible = false

  for (const box of boxes) {
    if (box.id === 'ai-section') {
      const headerMatch = query !== '' && 'ai assistant active provider'.includes(query)
      const provs = Array.from(box.querySelectorAll('#cards .prov'))
      let anyProvVisible = false

      for (const prov of provs) {
        const show = query === '' || headerMatch || provSearchText(prov).includes(query)
        prov.hidden = !show
        if (show) anyProvVisible = true
      }

      const showBox = query === '' || headerMatch || anyProvVisible
      box.hidden = !showBox
      if (showBox) anyBoxVisible = true
      continue
    }

    const hdText = (box.querySelector('.hd')?.textContent || '').toLowerCase()
    const headerMatch = query !== '' && hdText.includes(query)
    const items = Array.from(box.querySelectorAll('.item'))
    let anyItemVisible = false

    for (const item of items) {
      if (item.id === 'ntp-custom-row' && ntpVal !== 'custom') {
        item.hidden = true
        continue
      }
      const show = query === '' || headerMatch || itemSearchText(item).includes(query)
      item.hidden = !show
      if (show) anyItemVisible = true
    }

    const showBox = query === '' || anyItemVisible
    box.hidden = !showBox
    if (showBox) anyBoxVisible = true
  }

  const emptyEl = $('#settings-empty')
  if (emptyEl) emptyEl.hidden = query === '' || anyBoxVisible
}

const searchInput = $('#settings-search')
if (searchInput) {
  searchInput.oninput = applySettingsFilter
  searchInput.onkeydown = e => {
    if (e.key === 'Escape' && searchInput.value) {
      searchInput.value = ''
      applySettingsFilter()
    }
  }
}

qat.ai.settings().then(aiCfg => {
  cfg = aiCfg
  const chromeVer = navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1]
  $('#ver').textContent = chromeVer ? 'Qat ' + aiCfg.version + ' · Chromium ' + chromeVer : 'Qat ' + aiCfg.version
  const sel = $('#active')
  sel.innerHTML = Object.entries(cfg.providers).map(([id, p]) => '<option value="' + id + '">' + p.name + '</option>').join('')
  sel.value = cfg.provider
  sel.onchange = async () => {
    const model = cfg.providers[sel.value]?.model || ''
    cfg = await qat.ai.pick({ provider: sel.value, model })
  }
  $('#cards').append(...Object.keys(cfg.providers).map(card))
  applySettingsFilter()
  if (location.hash === '#ai') {
    $('#ai-section')?.scrollIntoView({ block: 'start' })
  }
})

const deep = $('#deep')
const dn = $('#deep-note')
qat.block.get().then(v => { deep.checked = v })
deep.onchange = async () => {
  deep.disabled = true
  dn.textContent = deep.checked ? 'Downloading filter lists...' : ''
  try {
    await qat.block.set(deep.checked)
    dn.textContent = deep.checked ? 'Deep scan is on.' : 'Deep scan is off.'
  } catch (err) {
    dn.textContent = msgOf(err)
    deep.checked = !deep.checked
  }
  deep.disabled = false
}

const scam = $('#scam')
qat.scam.get().then(v => { scam.checked = v })
scam.onchange = async () => {
  scam.checked = await qat.scam.set(scam.checked)
}

const cfgToggles = [
  ['#offline-scam', 'offlineScamCheck', true],
  ['#force-https', 'httpsOnly', true],
  ['#force-dark', 'forceDarkMode', false],
  ['#bm-bar', 'bookmarksBar', true],
  ['#anti-fp', 'antiFingerprint', true],
  ['#cookie-banners', 'blockCookieBanners', true],
  ['#vtabs', 'verticalTabs', false],
]

qat.settings.get().then(settings => {
  for (const [sel, key, def] of cfgToggles) {
    const el = $(sel)
    el.checked = def ? settings[key] !== false : !!settings[key]
    el.onchange = () => qat.settings.set({ [key]: el.checked })
  }

  const home = $('#home-url')
  const ntp = $('#ntp')
  const customRow = $('#ntp-custom-row')
  const custom = $('#ntp-custom')
  const sleep = $('#sleep-min')

  home.value = settings.homePage || ''
  home.onchange = () => qat.settings.set({ homePage: home.value.trim() })

  ntp.value = settings.newTabPage || 'home'
  custom.value = settings.newTabCustom || ''
  customRow.hidden = ntp.value !== 'custom'
  ntp.onchange = () => {
    customRow.hidden = ntp.value !== 'custom'
    qat.settings.set({ newTabPage: ntp.value })
    applySettingsFilter()
  }
  custom.onchange = () => qat.settings.set({ newTabCustom: custom.value.trim() })

  sleep.value = settings.hibernationMinutes ?? DEFAULT_SLEEP_MIN
  sleep.onchange = () => {
    const minutes = Math.max(MIN_SLEEP_MIN, Math.min(MAX_SLEEP_MIN, +sleep.value || DEFAULT_SLEEP_MIN))
    sleep.value = minutes
    qat.settings.set({ hibernationMinutes: minutes })
  }

  const glassSlider = $('#glass-level')
  const glassLabel = $('#glass-val')
  const formatGlass = val => (val <= 0 ? 'Off' : val + '%')
  const rawGlass = settings.glassIntensity
  const hasGlass = rawGlass !== undefined && rawGlass !== null && rawGlass !== '' && Number.isFinite(Number(rawGlass))
  const initialGlass = hasGlass ? Math.max(MIN_GLASS, Math.min(MAX_GLASS, Number(rawGlass))) : MAX_GLASS
  glassSlider.value = initialGlass
  glassLabel.textContent = formatGlass(initialGlass)
  glassSlider.oninput = () => {
    const level = Math.max(MIN_GLASS, Math.min(MAX_GLASS, Number(glassSlider.value) || 0))
    glassLabel.textContent = formatGlass(level)
    qat.settings.set({ glassIntensity: level })
  }

  applySettingsFilter()
})

document.querySelectorAll('[data-open]').forEach(btn => {
  btn.onclick = () => qat.newTab(btn.dataset.open)
})

$('#reset-btn').onclick = () => {
  if (confirm('Reset Qat? Everything you saved in Qat gets deleted and it restarts.')) {
    qat.reset()
  }
}

const upd = $('#updater')
const updNote = $('#updater-note')
upd.onclick = async () => {
  upd.disabled = true
  updNote.textContent = 'Checking...'
  try {
    const status = await qat.updater.check()
    if (status.error) {
      updNote.textContent = status.error
      upd.disabled = false
      return
    }
    if (!status.available) {
      updNote.textContent = 'You are on the latest version.'
      upd.disabled = false
      return
    }
    if (!status.downloaded) {
      updNote.textContent = 'Update available. Downloading...'
      const dl = await qat.updater.download()
      if (dl.error) {
        updNote.textContent = dl.error
        upd.disabled = false
        return
      }
    }
    updNote.textContent = 'Downloaded. Installing...'
    qat.updater.install()
  } catch (err) {
    updNote.textContent = msgOf(err)
    upd.disabled = false
  }
}
