const fs = require('fs')
module.exports = (f, data) => { const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, data); fs.renameSync(t, f) } // atomic write avoids half-written json on crash
