const { dialog } = require('electron')
const { extractArticle, readerHtml } = require('./reader')
const prefs = require('./browser-settings')

const MAX_FILENAME_LEN = 100
const SOURCE_TTL_MS = 5 * 60 * 1000

function createPageActions({ active, getWin, sendTabs, sources, nextSourceId, newTab }) {
  function activeTab() {
    const tab = active()
    const wc = tab?.view?.webContents
    if (!wc || wc.isDestroyed()) return null
    return { tab, wc }
  }

  async function toggleReader() {
    const ctx = activeTab()
    if (!ctx || !/^https?:/.test(ctx.tab.url)) return { reader: false }
    const { tab, wc } = ctx

    try {
      if (tab.reader) {
        tab.reader = false
        await wc.reload()
      } else {
        const source = await wc.executeJavaScript('document.documentElement.outerHTML')
        const article = extractArticle(source)
        await wc.executeJavaScript(
          `document.open(); document.write(${JSON.stringify(readerHtml(article))}); document.close()`
        )
        tab.reader = true
      }
      sendTabs()
    } catch (err) {
      if (!wc.isDestroyed()) console.warn('reader toggle failed: ' + err.message)
    }

    return { reader: !!tab.reader }
  }

  async function printPage() {
    const ctx = activeTab()
    if (!ctx) return
    try {
      await ctx.wc.print({})
    } catch (err) {
      dialog.showErrorBox('Print failed', err.message)
    }
  }

  async function savePage() {
    const ctx = activeTab()
    const mainWindow = getWin()
    if (!ctx || !mainWindow || mainWindow.isDestroyed()) return
    const { tab, wc } = ctx

    const baseName = (tab.title || prefs.hostOf(tab.url) || 'page')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, MAX_FILENAME_LEN)

    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Save page as',
      defaultPath: `${baseName}.html`,
      filters: [{ name: 'Web page, complete', extensions: ['html'] }],
    })
    if (picked.canceled || !picked.filePath) return

    try {
      await wc.savePage(picked.filePath, 'HTMLComplete')
    } catch (err) {
      dialog.showErrorBox('Save failed', err.message)
    }
  }

  async function viewSource() {
    const ctx = activeTab()
    if (!ctx) return
    const { tab, wc } = ctx

    try {
      const html = await wc.executeJavaScript('document.documentElement.outerHTML')
      const sourceId = String(nextSourceId())
      sources.set(sourceId, { title: tab.title, url: tab.url, html })
      setTimeout(() => sources.delete(sourceId), SOURCE_TTL_MS).unref?.()
      newTab('qat://source#' + sourceId, false, tab.incog)
    } catch (err) {
      if (!wc.isDestroyed()) console.warn('view source failed: ' + err.message)
    }
  }

  return { toggleReader, printPage, savePage, viewSource }
}

module.exports = { createPageActions }
