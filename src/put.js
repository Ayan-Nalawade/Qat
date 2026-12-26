const fs = require('fs')

// Atomic write via PID-scoped temp file avoids half-written JSON on crash.
module.exports = (filePath, content) => {
  const tmpPath = `${filePath}.${process.pid}.tmp`
  fs.writeFileSync(tmpPath, content)
  fs.renameSync(tmpPath, filePath)
}
