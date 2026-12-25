import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {hostPaths} from './tools/kompas/host96.mjs'

if(process.argv[2]==='host'){
  const paths=hostPaths(),root=dirname(paths.host)
  const data=JSON.parse(fs.readFileSync(join(root,'release-manifest.json'),'utf8').replace(/^\uFEFF/,''))
  assert.equal(data.version,'0.21.1','Unsupported KompasMCP')
  assert.equal(Object.keys(data.own_assemblies).length,7)
  for(const [name,sha] of Object.entries(data.own_assemblies)){
    assert.equal(createHash('sha256').update(fs.readFileSync(join(root,name))).digest('hex'),sha.toLowerCase(),name)
  }
  const schemas=fs.readdirSync(join(root,'schemas')).filter(f=>/^kompas_.*\.json$/.test(f))
  assert.equal(schemas.length,144)
  assert.equal(schemas.length,data.operations_count)
  // hostPaths verifies both root lists and the writable sandbox independently.
  console.log(JSON.stringify({mcp:data.version,schemas:schemas.length,assemblies:7,
    writable:paths.roots.length,exports:paths.exports.length}))
}else{
  assert.equal(process.argv[2],'sdk')
  const {searchSDK}=await import('./consumer/kontur.mjs')
  assert(/\[sdk\]/.test(searchSDK('ILineDimension')))
  console.log(JSON.stringify({sdk:'query OK'}))
}
