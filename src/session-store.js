const fs = require('fs')
const put = require('./put')
const { parseSession } = require('./tab-state')

class SessionStore {
  constructor(file) { this.file = file }
  load() { try { return parseSession(fs.readFileSync(this.file, 'utf8')) } catch { return parseSession(null) } }
  save(data) { put(this.file, JSON.stringify(parseSession(data), null, 2)) }
}

module.exports = SessionStore
