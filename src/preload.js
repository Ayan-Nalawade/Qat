const { contextBridge, ipcRenderer } = require('electron')
const send = ch => (...a) => ipcRenderer.send(ch, ...a)
contextBridge.exposeInMainWorld('qat', {
  newTab: send('tab:new'), newIncognito: send('tab:incog'), closeTab: send('tab:close'), activateTab: send('tab:activate'),
  go: send('nav:go'), back: send('nav:back'), forward: send('nav:forward'), reload: send('nav:reload'),
  toggleSide: send('side:toggle'), shield: send('shield:toggle'), star: send('star:toggle'), strip: send('bar:strip'), extOpen: send('ext:popup'), extPin: send('ext:pin'), menu: send('menu'), barHeight: send('bar:height'),
  match: q => ipcRenderer.invoke('omni:match', q), search: q => ipcRenderer.invoke('omni:search', q), sleepAll: send('mem:sleep-all'), ready: send('ui:ready'),
  minimize: send('win:min'), maximize: send('win:max'), close: send('win:close'),
  ai: { settings: () => ipcRenderer.invoke('ai:settings'), save: o => ipcRenderer.invoke('ai:save', o), models: id => ipcRenderer.invoke('ai:models', id), pick: o => ipcRenderer.invoke('ai:pick', o), chat: (rid, messages, agent, quick) => ipcRenderer.send('ai:chat', { rid, messages, agent, quick }), stop: rid => ipcRenderer.send('ai:stop', rid), pdf: b => ipcRenderer.invoke('ai:pdf', b) },
  site: { info: () => ipcRenderer.invoke('site:info'), view: send('site:view'), delCookies: h => ipcRenderer.invoke('site:del-cookies', h), rescan: send('site:rescan'), settings: send('menu') },
  quick: { close: send('quick:close'), move: send('quick:move'), run: send('quick:run'), focus: send('quick:focus') },
  updater: { check: () => ipcRenderer.invoke('updater:check'), download: () => ipcRenderer.invoke('updater:download'), install: () => ipcRenderer.invoke('updater:install') },
  bm: { state: () => ipcRenderer.invoke('bm:state'), save: o => ipcRenderer.invoke('bm:save', o), remove: (u, f) => ipcRenderer.invoke('bm:remove', u, f), move: (u, f) => ipcRenderer.invoke('bm:move', u, f), reorder: (u, b, f) => ipcRenderer.invoke('bm:reorder', u, b, f), reorderFolder: (n, bu, bf) => ipcRenderer.invoke('bm:reorder-folder', n, bu, bf), createFolder: n => ipcRenderer.invoke('bm:create-folder', n), ctx: o => ipcRenderer.send('bm:ctx', o) },
  dl: { list: () => ipcRenderer.invoke('dl:list'), pause: id => ipcRenderer.invoke('dl:pause', id), resume: id => ipcRenderer.invoke('dl:resume', id), cancel: id => ipcRenderer.invoke('dl:cancel', id), open: id => ipcRenderer.invoke('dl:open', id), show: id => ipcRenderer.invoke('dl:show', id), clear: () => ipcRenderer.invoke('dl:clear') },
  pw: { list: () => ipcRenderer.invoke('pw:list'), save: o => ipcRenderer.invoke('pw:save', o), remove: id => ipcRenderer.invoke('pw:remove', id), generate: len => ipcRenderer.invoke('pw:generate', len), export: () => ipcRenderer.invoke('pw:export'), clear: () => ipcRenderer.invoke('pw:clear') },
  perm: { forHost: u => ipcRenderer.invoke('perm:for-host', u), set: (h, p, s) => ipcRenderer.invoke('perm:set', h, p, s), reply: (id, allow, remember) => ipcRenderer.send('perm:reply', id, allow, remember) },
  data: { clear: o => ipcRenderer.invoke('data:clear', o) },
  split: { toggle: send('split:toggle'), set: send('split:set'), ratio: send('split:ratio') },
  vtabs: { toggle: send('vtabs:toggle') },
  ws: { switch: send('ws:switch'), create: n => ipcRenderer.invoke('ws:create', n), delete: id => ipcRenderer.invoke('ws:delete', id), moveTab: send('tab:workspace') },
  translate: { page: l => ipcRenderer.invoke('page:translate', l), restore: () => ipcRenderer.invoke('page:translate-restore') },
  on: (ch, cb) => ipcRenderer.on(ch, (e, ...a) => cb(...a)),
})
