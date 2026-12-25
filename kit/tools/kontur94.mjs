import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'

export * from './kontur93.mjs'
export const version='0.94.0'

// The recipe is JSON data. No CAD application or session is touched.
function geometry(request){
  const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe')
  const python=process.env.KONTUR_PYTHON||(existsSync(bundled)?bundled:'python')
  const env=fileURLToPath(new URL('./env04.py',import.meta.url))
  const script=fileURLToPath(new URL('./kompas/delivery94.py',import.meta.url))
  const args=['-I','-X','utf8','-B']
  const options={encoding:'utf8',windowsHide:true,stdio:'pipe',maxBuffer:16*1024*1024}
  const cq=execFileSync(python,[...args,env,'python','--check'],options).trim()
  return JSON.parse(execFileSync(cq,[...args,script],{...options,input:JSON.stringify(request)}))
}

export function measurePart(step,expected){
  return geometry({action:'measure',step:resolve(step),expected})
}
export function measureAssembly(step,parts,instances){
  return geometry({action:'assembly',step:resolve(step),parts,instances})
}
export function exportChecked(plan,output){
  return geometry({action:'export',plan,output:resolve(output)})
}
export function verifyDelivery(archive,hashes){
  return geometry({action:'verify',archive:resolve(archive),hashes})
}
