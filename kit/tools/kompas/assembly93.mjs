// Flat assemblies, millimetres. Each document gets a separate fail-stop transport.
import fs from 'node:fs'
import {join,basename} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {checkedTransport} from './operations92.mjs'
import {allowedRoot} from './control06.mjs'

const uid=()=>({operation_id:randomUUID()})
const same=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-6
const fits=(m,n)=>Array.isArray(m)&&m.length===16&&n.every((x,i)=>same(x,m[i]))
function check(ok,message,code='CHECK_FAILED'){
  if(!ok)throw Object.assign(Error(message),{code})
}
function only(list,what){
  check(list.length===1,what+' — совпадений '+list.length,list.length?'AMBIGUOUS':'NOT_FOUND')
  return list[0]
}

export function placementMatrix({origin_mm:o,x_axis:a,y_axis:b}){
  for(const v of [o,a,b])check(Array.isArray(v)&&v.length===3&&[...v].every(Number.isFinite),'Координаты XYZ')
  check(same(Math.hypot(...a),1)&&same(Math.hypot(...b),1)&&same(a.reduce((s,x,i)=>s+x*b[i],0),0),'Оси размещения')
  const z=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
  return [...a,0,...b,0,...z,0,...o,1]
}

export function selectInstance(items,{source_path,fixed,transform}){
  check(typeof source_path==='string'&&source_path.length&&(fixed===undefined||typeof fixed==='boolean'),'Селектор экземпляра')
  const matrix=transform&&placementMatrix(transform)
  const item=only(items.filter(c=>c.source_path===source_path&&(fixed===undefined||fixed===c.fixed)&&
    (transform===undefined||fits(c.matrix,matrix))),'Экземпляр '+basename(source_path))
  check(item.component_ref&&item.depth===0&&item.is_detail&&item.load_state==='ksLCompletely','Верхний уровень сборки')
  return item
}

export function selectMate(items,type){
  const m=only(items.filter(m=>m.constraint_type===type),'Сопряжение '+type)
  check(m.valid===true&&m.mate_ref,'Нарушенное сопряжение')
  return m
}

// #i is the current top-level ordinal, never a persistent component identifier.
export function pairReport(test,count){
  check(Number.isSafeInteger(count)&&count>=2&&Array.isArray(test.pairs)&&
    test.pairs_checked===test.pairs.length&&test.pairs.length===count*(count-1)/2,'Неполная проверка пар')
  const seen=new Set(),hits=[],contacts=[]
  for(const p of test.pairs){
    const ij=[p.component_a,p.component_b].map(s=>{
      check(typeof s==='string'&&/^#(0|[1-9]\d*)$/.test(s)&&Number(s.slice(1))<count,'Индекс компонента')
      return Number(s.slice(1))
    }).sort((a,b)=>a-b)
    const key=ij.join(',')
    check(ij[0]!==ij[1]&&!seen.has(key),'Повторная пара или самопересечение')
    seen.add(key)
    check(typeof p.volumetric==='boolean'&&typeof p.intersecting==='boolean'&&
      (!p.volumetric||p.intersecting),'Неизвестный результат проверки пары')
    if(p.intersecting)(p.volumetric?hits:contacts).push(ij.map(i=>'#'+i))
  }
  return {pairs:seen.size,hits,contacts}
}

// Specify either a fresh document or an isolated local copy with its expected layout.
export async function assembly(invoke,{app,folder,file,layout}){
  const send=checkedTransport(invoke)
  const direct=async(name,args={})=>(await send('kompas_'+name,args)).result
  const session=await direct('session_status')
  check(app&&session.this_host.owns_session&&!session.operations_needing_reconciliation&&
    !session.this_host.document_state_unknown,'Нужен собственный сеанс')
  const root=allowedRoot(folder,(await direct('capabilities')).writable_roots)
  function path(name,ext,exists){
    check(typeof name==='string'&&name===basename(name)&&!/[<>:"|?*\\/]/.test(name)&&
      name.toLowerCase().endsWith('.'+ext),'Имя файла в рабочем каталоге')
    const p=join(root,name)
    check(exists?fs.realpathSync(p)===p&&fs.statSync(p).isFile():!fs.existsSync(p),'Путь занят или указывает вне каталога')
    return p
  }
  const spec=r=>({source_path:path(r.file,'m3d',true),fixed:r.fixed,transform:r.transform})
  function plan(rows){
    check(Array.isArray(rows)&&rows.length>0,'Пустой состав')
    for(const row of rows){
      spec(row)
      check(typeof row.fixed==='boolean','Фиксация')
      placementMatrix(row.transform)
    }
  }
  if(file!==undefined)plan(layout)
  let current=file===undefined?null:path(file,'a3d',true)
  const opened=current?await direct('open_document',{application_id:app,path:current,access:'edit',...uid()}):
    await direct('create_document',{application_id:app,name:'Kontur93',kind:'assembly',...uid()})
  const document_id=opened.id
  let revision=opened.revision,count=opened.component_count,closed=false,stopped=false,busy=false
  function verify(ctx){
    check(document_id&&ctx.id===document_id&&ctx.application_id===app&&ctx.kind==='assembly'&&ctx.unit_system==='mm'&&
      ctx.path===current&&ctx.component_count===count&&Number.isInteger(revision)&&ctx.revision===revision,'Контекст или ревизия сборки')
  }
  verify(opened)
  const context=async()=>verify(await direct('get_context',{document_id,detail:'minimal'}))
  const run=(name,args={})=>send('kompas_run',{id:'kompas_'+name,args:{...args,document_id}})
  const read=async(name,args)=>(await run(name,args)).result
  async function change(name,args={}){
    await context()
    const rebuild=name==='rebuild',exp=name==='export_step'
    const answer=await run(name,{...args,...(rebuild?{}:{expected_revision:revision}),...uid()})
    check((rebuild||answer.revision_before===revision)&&answer.revision_after===revision+(exp?0:1),'Ревизия '+name)
    revision=answer.revision_after
    return answer.result
  }
  // Serialize whole compound operations. A partial batch must never be replayed automatically.
  function method(fn,write=true){
    return async(...args)=>{
      check(!closed&&!busy&&!(write&&stopped),'Операция недоступна')
      busy=true
      try{return await fn(...args)}
      catch(e){
        stopped=true
        e.document_id=document_id
        throw e
      }finally{busy=false}
    }
  }
  async function list(){
    const {components}=await read('list_components')
    check(components.length===count&&new Set(components.map(c=>c.component_ref)).size===count,'Состав сборки')
    return components
  }
  async function inspect(rows){
    plan(rows)
    const items=await list()
    const matched=rows.map(r=>selectInstance(items,spec(r)))
    check(rows.length===count&&new Set(matched).size===count,'Неполный или повторный выбор')
    return matched
  }
  async function links(rows){
    const result=await read('check_component_links')
    const paths=rows.map(r=>spec(r).source_path).sort()
    check(result.broken_count===0&&result.links.length===count&&paths.length===count&&
      result.links.every(l=>l.source_exists&&l.load_state==='ksLCompletely')&&
      result.links.map(l=>l.source_path).sort().every((p,i)=>p===paths[i]),'Ссылки на детали')
    return result
  }
  async function insert(rows){
    plan(rows)
    check(count===0,'Вставка в непустую сборку')
    for(const row of rows){
      const r=await change('insert_component',spec(row))
      check(r.component_count===++count,'Вставка компонента')
    }
    return inspect(rows)
  }
  async function mates(){
    const r=await read('list_mates')
    check(r.mate_count===r.mates.length&&r.mates.every(m=>m.valid===true),'Нарушенные сопряжения')
    return r.mates
  }
  async function mate(type,first,second,value){
    check(type==='concentric'||(type==='distance'&&Number.isFinite(value)),'Тип или параметр сопряжения')
    const items=await list()
    const pick=async({row,face})=>{
      const {component_ref}=selectInstance(items,spec(row))
      const topo=await read('read_topology',{component_ref,include:'faces'})
      check(!topo.truncated&&topo.faces.length===topo.face_count,'Неполная топология')
      const f=only(topo.faces.filter(face),'Грань')
      return {ref:component_ref,index:topo.faces.indexOf(f)}
    }
    const a=await pick(first),b=await pick(second)
    check(a.ref!==b.ref,'Сопряжение с собой')
    const r=await change('create_mate',{constraint_type:type,first_component_ref:a.ref,first_face_index:a.index,
      second_component_ref:b.ref,second_face_index:b.index,alignment:'closest',...(type==='distance'?{param_value:value}:{})})
    check(r.valid&&r.mate.constraint_type===type&&(type!=='distance'||same(r.mate.param_value,value)),'Создание сопряжения')
    return r.mate_count
  }
  async function rebuild(){
    const r=await change('rebuild')
    verify(r.context)
  }
  async function distance(value){
    check(Number.isFinite(value),'Расстояние')
    const m=selectMate(await mates(),'distance')
    const r=await change('set_mate_parameter',{mate_ref:m.mate_ref,param_value:value})
    check(same(r.param_value_after,value),'Запись расстояния')
    await rebuild()
    check(same(selectMate(await mates(),'distance').param_value,value),'Возврат расстояния')
  }
  async function move(changes){
    check(Array.isArray(changes)&&changes.length,'Нужны перемещения')
    const items=await list(),chosen=new Set()
    for(const {row,to} of changes){
      const item=selectInstance(items,spec(row))
      check(!item.fixed&&!chosen.has(item),'Повтор или фиксированный экземпляр')
      chosen.add(item)
      placementMatrix(to)
    }
    for(const {row,to} of changes){
      const {component_ref}=selectInstance(await list(),spec(row))
      const r=await change('set_component_placement',{component_ref,transform:to})
      check(fits(r.placement_after_matrix,placementMatrix(to)),'Размещение после записи')
    }
    await rebuild()
    const after=await list()
    const moved=changes.map(({row,to})=>selectInstance(after,spec({...row,transform:to})))
    check(new Set(moved).size===changes.length,'Повторный выбор после движения')
    return moved
  }
  async function pairs(tangent=false){
    await context()
    const test=await read('check_interference',{check_tangent:tangent,timeout_ms:90000})
    check(test.revision===revision&&test.check_tangent===tangent,'Режим проверки пересечений')
    return {...pairReport(test,count),raw:test.pairs}
  }
  async function output(name,step){
    const p=path(name,step?'step':'a3d',false)
    const r=step?await change('export_step',{output_path:p}):await change('save_document',{target_path:p})
    check(step?r.output_path===p&&r.units==='mm'&&r.instance_count===count:r.path===p&&r.file_kind==='Assembly','Файл сборки')
    if(!step)current=p
    check(r.byte_length===fs.statSync(p).size&&r.sha256.toLowerCase()===createHash('sha256').update(fs.readFileSync(p)).digest('hex'),'Файл изменился')
    return r
  }
  async function close(){
    await context()
    check((await direct('close_document',{document_id,dirty_policy:'refuse',...uid()})).closed,'Закрытие')
    closed=true
  }
  if(current){
    await links(layout)
    await inspect(layout)
  }
  return {document_id,calls:send.calls,insert:method(insert),list:method(list,false),inspect:method(inspect,false),
    links:method(links,false),mates:method(mates,false),mate:method(mate),distance:method(distance),
    rebuild:method(rebuild),move:method(move),pairs:method(pairs,false),
    save:method(name=>output(name,false)),step:method(name=>output(name,true)),close:method(close)}
}
