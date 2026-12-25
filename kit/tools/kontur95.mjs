export * from './kontur94.mjs'
export {measureInvoke,totals,brief,codeInventory,replayMetrics,meterVersion} from './kompas/metrics95.mjs'
export const version='0.95.0'

import {inspectPart as inspectBase} from './kontur06.mjs'
import {checkedTransport,selectDepth,compareModel} from './kontur94.mjs'

// Single read of the feature tree and variables per inspection. No cross-call cache.
export async function inspectOnce(invoke,document_id,expected){
  const warnings=[],send=checkedTransport(invoke,warnings)
  const check=(ok,message)=>{if(!ok)throw Object.assign(Error(message),{code:'CHECK_FAILED'})}
  let features,variables
  const capture=async(name,args)=>{
    const r=await send(name,args)
    if(name==='kompas_run'&&args.args.document_id===document_id){
      if(args.id==='kompas_list_features')features=r.result
      if(args.id==='kompas_list_variables')variables=r.result.variables
    }
    return {structuredContent:r}
  }
  try{
    const {model}=await inspectBase(capture,document_id,{...expected,depth:undefined})
    const depths={...expected.depths}
    if(expected.depth){
      check(!depths[expected.depth]||depths[expected.depth]==='25','Тип основания')
      depths[expected.depth]='25'
      model.depth=expected.depth
    }
    if(Object.keys(depths).length){
      const rows=[]
      for(const {type,feature_ref} of features.filter(f=>['25','26'].includes(f.type))){
        const r=await send('kompas_run',{id:'kompas_list_feature_parameters',args:{document_id,feature_ref}})
        for(const p of r.result.parameters){
          if(/^Расстояние [12]$/.test(p.parameter_note)&&Number.isFinite(p.value)&&p.value>0)
            rows.push({type,name:p.name,expression:p.expression,value:p.value})
        }
      }
      model.depths={}
      for(const [key,type] of Object.entries(depths)){
        const p=selectDepth(rows,type,key,model.parameters[key])
        model.depths[key]={type,variable:p.name,value:p.value,expression:p.expression}
      }
    }
    if(expected.expressions){
      model.expressions={}
      for(const name of Object.keys(expected.expressions)){
        const matches=variables.filter(v=>v.name===name)
        check(matches.length===1&&Number.isFinite(matches[0].value)&&
          Math.abs(matches[0].value-expected.parameters[name])<=1e-6,'Переменная '+name)
        model.expressions[name]=matches[0].expression
      }
    }
    const {result:ctx}=await send('kompas_get_context',{document_id,detail:'minimal'})
    check(ctx.id===document_id&&ctx.kind==='part'&&ctx.unit_system==='mm'&&ctx.revision===model.revision,
      'Контекст или ревизия изменились во время проверки')
    return {model:compareModel(model,expected),warnings,calls:send.calls}
  }catch(error){
    error.calls=send.calls.slice()
    throw error
  }
}
