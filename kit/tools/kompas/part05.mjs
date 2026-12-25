// 0.5.0 | API for an owned, new single-body part. Millimetres, XY, material along +Z.
import {randomUUID} from 'node:crypto'
import {guard} from './client03.mjs'

function requireThat(condition,message){
  if(!condition)throw Error(message)
}
const near=(x,y)=>Number.isFinite(x) && Math.abs(x-y)<1e-6
function only(list,predicate,label){
  const found=list.filter(predicate)
  requireThat(found.length===1,label+' — совпадений '+found.length)
  return found[0]
}
const uuid=()=>({operation_id:randomUUID()})
const positive=x=>Number.isFinite(x) && x>0
const point=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite)
const identifier=s=>typeof s==='string' && /^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(s)

function checkCenters(centers,diameter){
  requireThat(positive(diameter) && Array.isArray(centers) && centers.length>0,'Нужны центры и диаметр')
  centers.forEach((p,i)=>{
    requireThat(point(p),'Неверный центр')
    for(let j=0;j<i;j++)
      requireThat(Math.hypot(p[0]-centers[j][0],p[1]-centers[j][1])>diameter,'Отверстия пересекаются или касаются')
  })
}

// All positions are in the part's XY frame. Centres are fixed, not scaled.
export function checkLayout(origin,length,width,centers,diameter){
  requireThat(point(origin) && [length,width,diameter].every(positive),'Неверные размеры')
  checkCenters(centers,diameter)
  centers.forEach(p=>{
    const x=p[0]-origin[0], y=p[1]-origin[1]
    requireThat(Math.min(x,y,length-x,width-y)>diameter/2,'Касание или выход за край')
  })
}
async function checkSession(invoke){
  const direct=async(op,args)=>guard(await invoke('kompas_'+op,args))
  const caps=await direct('capabilities',{})
  requireThat(caps.contract_version==='1.0' && caps.result.server_version==='0.21.1','Нужен MCP 0.21.1')
  const s=(await direct('session_status',{})).result
  requireThat(s.this_host.owns_session && !s.operations_needing_reconciliation && !s.this_host.document_state_unknown,'Требуется собственный сеанс')
}

export async function newPart(invoke,applicationId){
  requireThat(applicationId,'Требуется application_id')
  await checkSession(invoke)
  const made=guard(await invoke('kompas_create_document',{application_id:applicationId,kind:'part',...uuid()}))
  return bind(invoke,made.document_id)
}

export async function ownedPart(invoke,documentId){
  await checkSession(invoke)
  return bind(invoke,documentId)
}

async function bind(invoke,documentId){
  requireThat(documentId,'Требуется document_id')
  let revision,stopped=false
  const document={document_id:documentId}
  async function context(){
    const ctx=guard(await invoke('kompas_get_context',{...document,detail:'minimal'})).result
    requireThat(ctx.id===documentId && ctx.kind==='part' && ctx.unit_system==='mm' && Number.isInteger(ctx.revision),'Контекст детали')
    revision=ctx.revision
    return ctx
  }
  await context()
  async function run(op,args){
    requireThat(!stopped,'Работа остановлена. Сверьте состояние детали.')
    try{
      const answer=guard(await invoke('kompas_run',{id:'kompas_'+op,args}))
      requireThat(!answer.document_id || answer.document_id===documentId,'Сменился документ')
      if(args.operation_id){
        if(Number.isInteger(answer.revision_after))revision=answer.revision_after
        else await context()
      }
      return answer.result
    }catch(error){stopped=true;throw error}
  }
  const read=(op,args={})=>run(op,{...document,...args})
  const change=(op,args)=>run(op,{...args,expected_revision:revision,...uuid()})
  const write=(op,args)=>change(op,{...document,...args})
  async function sketchRef(name){
    return only((await read('list_sketches')).rows,row=>row.name===name,'Эскиз '+name).sketch_ref
  }
  async function sketch(name,entities){
    const sketches=(await read('list_sketches')).rows
    requireThat(!sketches.some(s=>s.name===name),'Повтор имени эскиза '+name)
    const made=await write('create_sketch',{plane:{base:'xy'},name})
    const ref=made.id
    const edit=await change('edit_sketch',{sketch_ref:ref,mode:'append',entities})
    const finish=await run('finish_sketch',{sketch_ref:edit.sketch_ref??ref,require_closed_profile:true,...uuid()})
    requireThat(finish.profile_input_check==='passed','Ошибка контура '+name)
    return run('list_sketch_entities',{sketch_ref:await sketchRef(name)})
  }
  async function parameters(values,create=false){
    const entries=Object.entries(values)
    requireThat(entries.length && entries.every(([k,v])=>identifier(k) && positive(v)),'Размеры должны быть положительными')
    const existing=await read('list_variables')
    requireThat(!existing.truncated,'Неполный список переменных')
    const names=existing.variables.map(v=>v.name)
    for(const [k] of entries)requireThat(names.includes(k)!==create,'Проверьте наличие параметра '+k)
    for(const [name,value] of entries){
      if(create){
        const r=await write('create_variable',{name,value,external:true})
        requireThat(r.read_back_verified && r.external && near(r.value,value),'Создание '+name)
      }
      else{
        const r=await write('set_variable',{name,value})
        requireThat(r.read_back_verified && r.rebuild_result && near(r.value_after,value),'Не подтверждено изменение '+name)
      }
    }
    const rows=(await read('list_variables')).variables
    for(const [k,v] of entries)requireThat(near(only(rows,row=>row.name===k,k).value,v),'Не подтверждён размер '+k)
  }
  async function variable(key){
    const v=only((await read('list_variables')).variables,x=>x.name===key,key)
    requireThat(positive(v.value),'Неверный размер '+key)
    return v.value
  }
  async function relation(name,object_ref,constraint_type,fields={}){
    const r=await change('create_sketch_constraint',{sketch_ref:await sketchRef(name),object_ref,constraint_type,...fields})
    requireThat(r.applied && r.constraint_type===constraint_type,'Связь '+constraint_type)
  }
  async function dimension(name,object_ref,kind,variable_name,expression){
    const r=await change('create_sketch_dimension',{sketch_ref:await sketchRef(name),object_ref,kind,variable_name,expression})
    requireThat(r.applied && r.dimension_variable===variable_name && r.expression===expression &&
      near(r.value_read,r.geometry_after),'Управляющий размер '+variable_name)
  }
  async function rectangle(name,origin,xSize,ySize){
    requireThat(point(origin) && identifier(name),'Имя и начальная точка прямоугольника')
    const [x,y]=origin, w=await variable(xSize), h=await variable(ySize)
    const pts=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
    const lines=pts.map((start_mm,i)=>({kind:'line',start_mm,end_mm:pts[(i+1)%4]}))
    const {rows}=await sketch(name,lines)
    const ids=lines.map(({start_mm:[ax,ay],end_mm:[bx,by]})=>only(rows,r=>
      r.kind==='ksDrLineSeg' && near(r.x1_mm,ax) && near(r.y1_mm,ay) &&
      near(r.x2_mm,bx) && near(r.y2_mm,by),'Сторона').address)
    for(let i=0;i<4;i++)await relation(name,ids[i],'ksCMergePoints',
      {point_index:1,partner_ref:ids[(i+1)%4],partner_point_index:0})
    for(let i=0;i<4;i++)await relation(name,ids[i],i%2?'ksCVertical':'ksCHorizontal')
    await relation(name,ids[0],'ksCFixedPoint',{point_index:0})
    await dimension(name,ids[0],'linear',name+'X',xSize)
    await dimension(name,ids[1],'linear',name+'Y',ySize)
    return w*h
  }
  async function circles(name,centers,diameter){
    requireThat(identifier(name) && Array.isArray(centers) && centers.length && centers.every(point),'Проверьте центры')
    const radius_mm=await variable(diameter)/2
    checkCenters(centers,2*radius_mm)
    const {rows}=await sketch(name,centers.map(center_mm=>({kind:'circle',center_mm,radius_mm})))
    for(const [i,[x,y]] of centers.entries()){
      const {address}=only(rows,r=>r.kind==='ksDrCircle' && near(x,r.center_x_mm) && near(y,r.center_y_mm),'Центр')
      await relation(name,address,'ksCFixedPoint',{point_index:0})
      await dimension(name,address,'diametral',name+'D'+(i+1),diameter)
    }
    return centers.length*Math.PI*radius_mm**2
  }
  async function extrudeBase(name,thickness,area){
    requireThat(positive(area) && (await read('list_bodies')).length===0,'Для основания нужна пустая деталь и площадь')
    const depth=await variable(thickness)
    const base=await change('extrude',{sketch_ref:await sketchRef(name),operation:'base',depth_mm:depth,
      material_toward:'+z',expected_volume_delta_mm3:area*depth})
    requireThat(base.body_count===1 && base.material_added_toward==='+z','Направление основания')
    const f=only(await read('list_features'),x=>x.type==='25','Выдавливание')
    const p=await read('list_feature_parameters',{feature_ref:f.feature_ref})
    const depthVar=only(p.parameters,x=>near(x.value,depth) && /^Расстояние [12]$/.test(x.parameter_note),'Глубина')
    const r=await write('bind_parameter',{feature_ref:f.feature_ref,parameter_name:depthVar.name,
      expression:thickness,expected_volume_mm3:area*depth})
    requireThat(r.rebuild_succeeded && r.expression_read_back===thickness && near(r.value_after,depth),'Привязка глубины')
  }
  async function cutThrough(name,removedVolume){
    requireThat(positive(removedVolume),'Ожидаемый объём выреза')
    const body=only(await read('list_bodies'),b=>b.kind==='solid','Целевое тело')
    const cut=await change('extrude',{sketch_ref:await sketchRef(name),operation:'cut',end_condition:'through',
      direction:'symmetric',target_body_ref:body.body_ref,expected_volume_delta_mm3:removedVolume})
    requireThat(cut.body_count===1 && Math.abs(cut.volume_delta_mm3-removedVolume)<=removedVolume*.0001,'Объём выреза')
  }
  async function status(name){
    return run('get_sketch_status',{sketch_ref:await sketchRef(name)})
  }
  // Never continue a chain after an unverified mutation or overlap two operations.
  let busy=false
  const serial=fn=>async(...args)=>{
    requireThat(!busy && !stopped,'Нужна сверка состояния или завершение предыдущего вызова')
    busy=true
    try{return await fn(...args)}
    catch(e){stopped=true;throw e}
    finally{busy=false}
  }
  return {documentId,context:serial(context),define:serial(values=>parameters(values,true)),
    resize:serial(values=>parameters(values)),rectangle:serial(rectangle),circles:serial(circles),
    extrudeBase:serial(extrudeBase),cutThrough:serial(cutThrough),status:serial(status)}
}

// Example composition of the independent profile and solid operations.
export async function drilledPlate(invoke,applicationId,{origin=[0,0],centers,LengthX,WidthY,HeightZ,BoreDia}){
  requireThat(positive(HeightZ),'Неверная толщина')
  checkLayout(origin,LengthX,WidthY,centers,BoreDia)
  const p=await newPart(invoke,applicationId)
  await p.define({LengthX,WidthY,HeightZ,BoreDia})
  const face=await p.rectangle('Outline',origin,'LengthX','WidthY')
  await p.extrudeBase('Outline','HeightZ',face)
  const removed=await p.circles('Bores',centers,'BoreDia')
  await p.cutThrough('Bores',removed*HeightZ)
  return p
}
