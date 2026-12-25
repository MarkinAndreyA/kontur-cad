import {session} from './session.mjs'

// Scope: single-step calls used by the plate experiment, no scenario retries.
export function guard(raw) {
  const r=raw.structuredContent??JSON.parse(raw.content[0].text)
  const bad=r.verification?.checks?.filter(c=>c.passed===false)??[]
  if(raw.isError||r.status!=='succeeded'||bad.length||r.error){
    const e=r.error??{}
    throw Object.assign(new Error([r.status,e.code,e.message,bad[0]?.name].filter(Boolean).join(' ')),
      {status:r.status,operation_id:r.operation_id,partial_effects:e.partial_effects??null,
       retry_policy:e.retry_policy??null,code:e.code})
  }
  return r
}

export function filtered(invoke,app) {
  const c=session(async(name,args)=>{
    try {
      const raw=await invoke(name,args)
      guard(raw)
      return raw
    } catch(e) { c.state.rev=null; throw e }
  },app)
  return c
}
