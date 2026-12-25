import fs from 'node:fs'
import {resolve,relative,join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {version} from './consumer/kontur.mjs'

const kit=dirname(fileURLToPath(import.meta.url))
assert(process.argv.length===3,'node new-project.mjs <new-directory>')
const folder=resolve(process.argv[2])
const pin=JSON.parse(fs.readFileSync(join(kit,'consumer','kontur.lock.json')))
fs.mkdirSync(folder)
for(const name of ['kontur.mjs','check.mjs','live.mjs','case97.mjs','case99.mjs','pin.mjs','sample.py'])
  fs.copyFileSync(join(kit,'consumer',name),join(folder,name),fs.constants.COPYFILE_EXCL)
fs.copyFileSync(join(kit,'AGENTS.md'),join(folder,'AGENTS.md'),fs.constants.COPYFILE_EXCL)
pin.root=relative(folder,kit)
fs.writeFileSync(join(folder,'kontur.lock.json'),JSON.stringify(pin,null,2)+'\n',{flag:'wx'})
fs.writeFileSync(join(folder,'.gitignore'),'/result/\n',{flag:'wx'})
console.log(JSON.stringify({version,created:true}))
