const API = 'https://api.github.com/gists'
const FILES = { bookmarks: 'qat-bookmarks.json', settings: 'qat-settings.json' }

function publicSettings(settings) {
  return Object.fromEntries(Object.entries(settings || {}).filter(([key]) => !/(?:token|secret|password|api.?key)/i.test(key) && key !== '__proto__').map(([key, val]) => {
    if (key === 'providers' && val && typeof val === 'object') return [key, Object.fromEntries(Object.entries(val).map(([id, c]) => [id, c && typeof c === 'object' ? Object.fromEntries(Object.entries(c).filter(([k]) => !/(?:key|token|secret|enc)/i.test(k))) : c]))]
    return [key, val]
  }))
}

class GistSync {
  constructor({ token, gistId, saveGistId, fetch = globalThis.fetch }) {
    this.token = token
    this.gistId = gistId
    this.saveGistId = saveGistId
    this.fetch = fetch
  }

  async request(url, options = {}) {
    const token = await this.token()
    if (!token) throw new Error('Add a GitHub token with gist scope first')
    const response = await this.fetch(url, {
      ...options,
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Qat-Browser', ...(options.headers || {}) },
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.message || `GitHub sync failed (${response.status})`)
    return data
  }

  async upload({ bookmarks, settings }) {
    const files = {
      [FILES.bookmarks]: { content: JSON.stringify(bookmarks || [], null, 2) },
      [FILES.settings]: { content: JSON.stringify(publicSettings(settings), null, 2) },
    }
    const id = await this.gistId()
    const gist = await this.request(id ? `${API}/${id}` : API, { method: id ? 'PATCH' : 'POST', body: JSON.stringify({ description: 'Qat browser bookmarks and settings', public: false, files }) })
    if (!id && gist.id) await this.saveGistId(gist.id)
    return { id: gist.id || id, uploadedAt: Date.now() }
  }

  async content(file) {
    if (file.truncated && file.raw_url) {
      const response = await this.fetch(file.raw_url, { headers: { 'User-Agent': 'Qat-Browser' } })
      if (!response.ok) throw new Error(`GitHub file download failed (${response.status})`)
      return response.text()
    }
    return file.content || ''
  }

  async download() {
    const id = await this.gistId()
    if (!id) throw new Error('No gist is configured yet')
    const gist = await this.request(`${API}/${id}`)
    const bookmarksFile = gist.files?.[FILES.bookmarks], settingsFile = gist.files?.[FILES.settings]
    if (!bookmarksFile || !settingsFile) throw new Error('This gist does not contain Qat sync files')
    const bookmarks = JSON.parse(await this.content(bookmarksFile))
    const settings = JSON.parse(await this.content(settingsFile))
    if (!Array.isArray(bookmarks) || bookmarks.some(b => !b || (b.url !== '__FOLDER__' && !/^https?:\/\//i.test(b.url || '')))) throw new Error('The gist contains invalid bookmarks')
    if (!settings || Array.isArray(settings) || typeof settings !== 'object') throw new Error('The gist contains invalid settings')
    return { bookmarks, settings: publicSettings(settings), downloadedAt: Date.now() }
  }
}

module.exports = { GistSync, publicSettings, FILES }
