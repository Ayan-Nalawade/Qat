const fs = require('fs')
const put = require('./put')
const { parseSession } = require('./tab-state')

class SessionStore {
  constructor(file) {
    this.file = file
  }

  load() {
    try {
      return parseSession(fs.readFileSync(this.file, 'utf8'))
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('[session] failed to read session: ' + err.message)
      return parseSession(null)
    }
  }

  save(session) {
    put(this.file, JSON.stringify(parseSession(session), null, 2))
  }
}

module.exports = SessionStore
