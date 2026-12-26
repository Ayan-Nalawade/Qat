const { dialog } = require('electron')
const { extractArticle, readerHtml } = require('./reader')
const prefs = require('./browser-settings')

function createPageActions({ active, getWin, sendTabs, sources, nextSourceId, newTab }) {
  async function toggleReader() {
    const tab = active()
    const webContents = tab?.view?.webContents
    if (!webContents || webContents.isDestroyed() || !/^https?:/.test(tab.url)) {
      return { reader: false }
    }

    try {
      if (tab.reader) {
        tab.reader = false
        await webContents.reload()
      } else {
        const source = await webContents.executeJavaScript('document.documentElement.outerHTML')
        const article = extractArticle(source)
        await webContents.executeJavaScript(
          `document.open(); document.write(${JSON.stringify(readerHtml(article))}); document.close()`
        )
        tab.reader = true
      }
      sendTabs()
    } catch {}

    return { reader: !!tab.reader }
  }

  async function printPage() {
    const webContents = active()?.view?.webContents
    if (!webContents || webContents.isDestroyed()) return
    try {
      await webContents.print({})
    } catch (error) {
      dialog.showErrorBox('Print failed', error.message)
    }
  }

  async function savePage() {
    const tab = active()
    const webContents = tab?.view?.webContents
    const mainWindow = getWin()
    if (!webContents || webContents.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) return

    const baseName = (tab.title || prefs.hostOf(tab.url) || 'page')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, 100)

    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Save page as',
      defaultPath: `${baseName}.html`,
      filters: [{ name: 'Web page, complete', extensions: ['html'] }],
    })
    if (picked.canceled || !picked.filePath) return

    try {
      await webContents.savePage(picked.filePath, 'HTMLComplete')
    } catch (error) {
      dialog.showErrorBox('Save failed', error.message)
    }
  }

  async function viewSource() {
    const tab = active()
    const webContents = tab?.view?.webContents
    if (!webContents || webContents.isDestroyed()) return

    try {
      const html = await webContents.executeJavaScript('document.documentElement.outerHTML')
      const sourceId = String(nextSourceId())
      sources.set(sourceId, { title: tab.title, url: tab.url, html })
      setTimeout(() => sources.delete(sourceId), 5 * 60 * 1000).unref?.()
      newTab('qat://source#' + sourceId, false, tab.incog)
    } catch {}
  }

  return { toggleReader, printPage, savePage, viewSource }
}

module.exports = { createPageActions }
