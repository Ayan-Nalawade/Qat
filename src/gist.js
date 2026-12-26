const API = 'https://api.github.com/gists'
const GITHUB_API_VERSION = '2022-11-28'
const FILES = { bookmarks: 'qat-bookmarks.json', settings: 'qat-settings.json' }
const SECRET_SETTING_RE = /(?:token|secret|password|api.?key)/i
const SECRET_PROVIDER_RE = /(?:key|token|secret|enc)/i
const HTTP_URL_RE = /^https?:\/\//i

function isValidBookmark(entry) {
  if (!entry || typeof entry !== 'object') return false
  if (entry.kind === 'folder' || entry.url === '__FOLDER__') return true
  return HTTP_URL_RE.test(entry.url || '')
}

function stripProviderSecrets(provider) {
  if (!provider || typeof provider !== 'object') return provider
  return Object.fromEntries(
    Object.entries(provider).filter(([k]) => !SECRET_PROVIDER_RE.test(k))
  )
}

function publicSettings(settings) {
  const safeEntries = Object.entries(settings || {})
    .filter(([key]) => !SECRET_SETTING_RE.test(key) && key !== '__proto__')
    .map(([key, value]) => {
      if (key === 'providers' && value && typeof value === 'object') {
        const providers = Object.fromEntries(
          Object.entries(value).map(([id, cfg]) => [id, stripProviderSecrets(cfg)])
        )
        return [key, providers]
      }
      return [key, value]
    })
  return Object.fromEntries(safeEntries)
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
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        'User-Agent': 'Qat-Browser',
        ...(options.headers || {}),
      },
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(payload.message || `GitHub sync failed (${response.status})`)
    }
    return payload
  }

  async upload({ bookmarks, settings }) {
    const files = {
      [FILES.bookmarks]: { content: JSON.stringify(bookmarks || [], null, 2) },
      [FILES.settings]: { content: JSON.stringify(publicSettings(settings), null, 2) },
    }
    const id = await this.gistId()
    const gist = await this.request(id ? `${API}/${id}` : API, {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify({
        description: 'Qat browser bookmarks and settings',
        public: false,
        files,
      }),
    })
    if (!id && gist.id) await this.saveGistId(gist.id)
    return { id: gist.id || id, uploadedAt: Date.now() }
  }

  async content(file) {
    if (file.truncated && file.raw_url) {
      const response = await this.fetch(file.raw_url, {
        headers: { 'User-Agent': 'Qat-Browser' },
      })
      if (!response.ok) throw new Error(`GitHub file download failed (${response.status})`)
      return response.text()
    }
    return file.content || ''
  }

  async download() {
    const id = await this.gistId()
    if (!id) throw new Error('No gist is configured yet')

    const gist = await this.request(`${API}/${id}`)
    const bookmarksFile = gist.files?.[FILES.bookmarks]
    const settingsFile = gist.files?.[FILES.settings]
    if (!bookmarksFile || !settingsFile) {
      throw new Error('This gist does not contain Qat sync files')
    }

    const bookmarks = JSON.parse(await this.content(bookmarksFile))
    const settings = JSON.parse(await this.content(settingsFile))

    if (!Array.isArray(bookmarks) || !bookmarks.every(isValidBookmark)) {
      throw new Error('The gist contains invalid bookmarks')
    }
    if (!settings || Array.isArray(settings) || typeof settings !== 'object') {
      throw new Error('The gist contains invalid settings')
    }

    return {
      bookmarks,
      settings: publicSettings(settings),
      downloadedAt: Date.now(),
    }
  }
}

module.exports = { GistSync, publicSettings, FILES }
