const { FiltersEngine, fetchLists } = require('@ghostery/adblocker')
const put = require('./put')

process.parentPort.once('message', async ({ data: msg }) => {
  try {
    if (!msg?.bin || !Array.isArray(msg.lists)) {
      throw new Error('Invalid filter build request')
    }
    const rawLists = await fetchLists(fetch, msg.lists)
    // isolated process so ~240k rule parse memory dies on exit
    const engine = FiltersEngine.parse(rawLists.join('\n'), {
      enableMutationObserver: true,
      loadExtendedSelectors: true,
    })
    put(msg.bin, engine.serialize())
    process.parentPort.postMessage({ ok: true })
  } catch (err) {
    process.parentPort.postMessage({ error: err?.message || 'Filter build failed' })
  }
})
