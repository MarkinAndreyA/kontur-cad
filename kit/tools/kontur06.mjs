import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {existsSync} from 'node:fs'
import {join,resolve} from 'node:path'

export * from './kontur05.mjs'
export {inspectPart,prepareCopy,planPlate,reconcile,checkedTransport,compareModel} from './kompas/control06.mjs'
export const version='0.6.0'

// No CAD or MCP connection here. By default verify existing files without writing.
export function verifyPackage(folder,{plate,derive=false}={}){
  const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe')
  const python=process.env.KONTUR_PYTHON||(existsSync(bundled)?bundled:'python')
  const options={encoding:'utf8',windowsHide:true,timeout:120000}
  const args=['-I','-X','utf8','-B']
  const env=fileURLToPath(new URL('./env04.py',import.meta.url))
  const script=fileURLToPath(new URL('./kompas/verify06.py',import.meta.url))
  const cq=execFileSync(python,[...args,env,'python','--check'],options).trim()
  const check=[...args,script,resolve(folder)]
  if(plate)check.push('--plate',resolve(plate))
  if(derive)check.push('--derive')
  return JSON.parse(execFileSync(cq,check,options))
}
