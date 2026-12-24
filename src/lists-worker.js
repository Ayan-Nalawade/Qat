const fs = require('fs')
const { FiltersEngine, fetchLists } = require('@ghostery/adblocker')
process.parentPort.once('message', async ({ data: { bin, lists } }) => {
  try {
    const e = FiltersEngine.parse((await fetchLists(fetch, lists)).join('\n'), { enableMutationObserver: true, loadExtendedSelectors: true }) // isolated process so ~240k rule parse memory dies on exit
    const tmp = bin + '.' + process.pid + '.tmp'
    fs.writeFileSync(tmp, e.serialize())
    fs.renameSync(tmp, bin)
    process.parentPort.postMessage('')
  } catch (err) { process.parentPort.postMessage(err?.message || 'Filter build failed') }
})
