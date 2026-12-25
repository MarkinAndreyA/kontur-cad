// Public entry for 0.4.0. No automatic COM/session acquisition.
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {filtered,guard} from './kompas/client03.mjs'
export {guard}
export {leanResize,summary} from './kompas/session.mjs'

export const version='0.4.0'
const tools=fileURLToPath(new URL('.',import.meta.url))
const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe')
const python=process.env.KONTUR_PYTHON || (existsSync(bundled)?bundled:'python')
function run(exe,args){
  return execFileSync(exe,['-I','-X','utf8','-B',...args],{encoding:'utf8',windowsHide:true,timeout:120000}).trim()
}

export function searchSDK(term){
  if(typeof term!=='string'||!term.trim())throw Error('Нужен запрос')
  return run(python,[join(tools,'kompas_help.py'),'--source','sdk','--',term])
}

export function checkPlate(folder){
  const env=join(tools,'env04.py')
  const exe=run(python,[env,'python','--check'])
  return JSON.parse(run(exe,[join(tools,'kompas/check_plate02.py'),resolve(folder)]))
}

export async function client(invoke,applicationId){
  if(typeof invoke!=='function'||!applicationId)throw Error('Нужны адаптер MCP и application_id своего сеанса')
  const r=guard(await invoke('kompas_capabilities',{}))
  if(r.contract_version!=='1.0'||r.result?.server_version!=='0.21.1')
    throw Error('Для «Контура» 0.4.0 проверены MCP 0.21.1 и контракт 1.0')
  return filtered(invoke,applicationId)
}
