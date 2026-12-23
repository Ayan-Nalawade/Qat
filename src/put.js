const fs = require('fs')
module.exports = (f, data) => { fs.writeFileSync(f + '.tmp', data); fs.renameSync(f + '.tmp', f) } // atomic write avoids half-written json on crash
