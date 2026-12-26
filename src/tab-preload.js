const { contextBridge, ipcRenderer } = require('electron')

const call = ch => (...a) => ipcRenderer.invoke(ch, ...a)
const send = ch => (...a) => ipcRenderer.send(ch, ...a)

if (location.protocol === 'qat:') {
  contextBridge.exposeInMainWorld('qat', {
    newTab: send('tab:new'), // bookmarks "open all" and any link in a qat: page needs this
    ai: {
      settings: call('ai:settings'),
      save: call('ai:save'),
      models: call('ai:models'),
      pick: call('ai:pick'),
    },
    block: {
      get: call('block:get'),
      set: call('block:set'),
    },
    scam: {
      get: call('scam:get'),
      set: call('scam:set'),
    },
    profiles: call('chrome:profiles'),
    reset: call('app:reset'),
    updater: {
      check: call('updater:check'),
      download: call('updater:download'),
      install: call('updater:install'),
    },
    hist: {
      list: call('hist:list'),
      remove: call('hist:remove'),
      clear: call('hist:clear'),
      prune: call('hist:prune'),
      export: call('hist:export'),
    },
    bm: {
      list: call('bm:list'),
      remove: call('bm:remove'),
      import: call('bm:import'),
      exportHtml: call('bm:export-html'),
      importHtml: call('bm:import-html'),
      createFolder: call('bm:create-folder'),
      move: call('bm:move'),
      reorder: call('bm:reorder'),
      reorderFolder: call('bm:reorder-folder'),
      removeFolder: call('bm:remove-folder'),
    },
    ext: {
      list: call('ext:list'),
      toggle: call('ext:toggle'),
      remove: call('ext:remove'),
      import: call('ext:import'),
      load: call('ext:load'),
      open: call('ext:open'),
    },
    dl: {
      list: call('dl:list'),
      pause: call('dl:pause'),
      resume: call('dl:resume'),
      cancel: call('dl:cancel'),
      open: call('dl:open'),
      show: call('dl:show'),
      clear: call('dl:clear'),
    },
    pw: {
      list: call('pw:list'),
      save: call('pw:save'),
      remove: call('pw:remove'),
      generate: call('pw:generate'),
      export: call('pw:export'),
      clear: call('pw:clear'),
    },
    data: {
      clear: call('data:clear'),
    },
    perm: {
      forHost: call('perm:for-host'),
      set: call('perm:set'),
    },
    sync: {
      status: call('sync:status'),
      token: call('sync:token'),
      upload: call('sync:upload'),
      download: call('sync:download'),
    },
    site: {
      history: call('site:history'),
    },
    source: {
      get: call('source:get'),
    },
    tasks: {
      list: call('tasks:list'),
    },
    https: {
      allow: send('https:allow'),
    },
    ws: {
      switch: send('ws:switch'),
      create: call('ws:create'),
      delete: call('ws:delete'),
      moveTab: send('tab:workspace'),
      addRule: call('ws:add-rule'),
      delRule: call('ws:del-rule'),
    },
    settings: {
      get: call('settings:get'),
      set: call('settings:set'),
    },
    on: (ch, cb) => ipcRenderer.on(ch, (e, ...a) => cb(...a)),
  })
}

if (/^https?:$/.test(location.protocol)) {
  const USER_FIELD_SELECTOR = 'input[type="email"],input[type="text"],input[name*="user" i],input[name*="email" i]'

  const fill = async form => {
    const pw = form.querySelector('input[type="password"]')
    if (!pw || pw.dataset.qatFilled) return
    const list = await ipcRenderer.invoke('pw:for-origin').catch(() => [])
    if (!list?.length) return
    const user = form.querySelector(USER_FIELD_SELECTOR)
    if (user && !user.value) user.value = list[0].username || ''
    if (!pw.value) pw.value = list[0].password || ''
    pw.dataset.qatFilled = '1'
  }

  window.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('focusin', e => {
      const form = e.target?.form
      if (form?.querySelector('input[type="password"]')) fill(form)
    }, true)

    document.addEventListener('submit', e => {
      const form = e.target
      const pw = form?.querySelector?.('input[type="password"]')
      if (!pw?.value) return
      const user = form.querySelector(USER_FIELD_SELECTOR)
      ipcRenderer.send('pw:submitted', {
        origin: location.origin,
        username: user?.value || '',
        password: pw.value,
      })
    }, true)
  })
}
