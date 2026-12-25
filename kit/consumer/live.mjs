// Explicit acceptance run. New files only. XY, millimetres, motion along Z.
import fs from 'node:fs'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {version,withOwnedSession,checkedTransport,measureInvoke,totals,partSession,assembly,
  selectMate,measureAssembly,exportChecked,verifyDelivery} from './kontur.mjs'
import {uid,near} from './case97.mjs'
import {layout,cylinder,bottom,kinds,detail,validate,hits,poses} from './case99.mjs'
import {build} from './pin.mjs'

assert.deepEqual(process.argv.slice(2),['--live'])
const out=join(dirname(fileURLToPath(import.meta.url)),'result')
fs.mkdirSync(out)
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const copy=(a,b)=>fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL)
const json=(p,data)=>fs.writeFileSync(p,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
const parts={},observed=[],diameters=[]
let meter
const {proof}=await withOwnedSession({timeoutMs:120000},async({app,dir,invoke})=>{
  meter=measureInvoke(invoke)
  const session=partSession(meter),call=checkedTransport(meter)
  try{
    for(const kind of kinds){
      const initial=detail(kind)
      let id
      if(kind==='pin'){
        id=await build(session,app,initial)
        const p=await session.ownedPart(id)
        for(const d of [20,24,20]){
          if(diameters.length)await p.resize({StemD:d})
          const e=detail(kind,d),m=(await session.inspectOnce(id,e)).model
          validate(m,e)
          diameters.push([m.parameters.StemD,m.parameters.HeadD])
        }
      }else{
        const p=await session.newPart(app)
        id=p.documentId
        await p.define(initial.parameters)
        await p.extrudeBase('Outer','OuterZ',await p.circles('Outer',[[0,0]],'OuterD'))
        if(kind==='guide')await p.cutThrough('Bore',(await p.circles('Bore',[[0,0]],'BoreD'))*6)
      }
      const inspect=async()=>{
        const m=(await session.inspectOnce(id,initial)).model
        validate(m,initial)
        return m
      }
      const run=async(op,m,args)=>(await call('kompas_run',{id:'kompas_'+op,args:{
        document_id:id,expected_revision:m.revision,...args,...uid()}})).result
      const close=async()=>assert((await call('kompas_close_document',{document_id:id,dirty_policy:'refuse',...uid()})).result.closed)
      const before=await inspect(),path=join(dir,kind+'.m3d'),dest=join(dir,kind+'.step')
      const saved=await run('save_document',before,{target_path:path})
      assert(saved.path===path&&saved.file_kind==='Part')
      await close()
      const opened=(await call('kompas_open_document',{application_id:app,path,access:'edit',...uid()})).result
      assert(opened.id&&opened.path===path&&opened.application_id===app)
      id=opened.id
      const reopened=await inspect()
      const step=await run('export_step',reopened,{output_path:dest})
      assert(step.output_path===dest&&step.units==='mm'&&step.instance_count===1)
      await close()
      const folder=join(out,kind),files={}
      fs.mkdirSync(folder)
      for(const [ext,source,info] of [['m3d',path,saved],['step',dest,step]]){
        const target=join(folder,'part.'+ext)
        copy(source,target)
        const size=fs.statSync(target).size,sha256=sha(target)
        assert(size===info.byte_length&&sha256===info.sha256.toLowerCase())
        files[ext]={size,sha256}
      }
      json(join(folder,'native.json'),{stage:'awaiting_independent_check',before,reopened,files})
      parts[kind]={folder,expected:initial}
    }
  }finally{session.close()}
  const rows=layout(1)
  let a=await assembly(meter,{app,folder:dir})
  await a.insert(rows)
  await a.links(rows)
  assert.equal(await a.mate('concentric',cylinder(rows[0],10.2),cylinder(rows[3],10)),1)
  assert.equal(await a.mate('distance',bottom(rows[3]),bottom(rows[2]),7),2)
  const check=async(label,z)=>{
    await a.inspect(layout(z))
    const mates=await a.mates()
    assert.equal(mates.length,2)
    selectMate(mates,'concentric')
    assert(near(selectMate(mates,'distance').param_value,6+z))
    const report=await a.pairs()
    assert.equal(report.pairs,6)
    assert.deepEqual(report.hits,hits(label))
    return report.hits
  }
  await check('before',1)
  await a.save('start.a3d')
  await a.close()
  a=await assembly(meter,{app,folder:dir,file:'start.a3d',layout:rows})
  for(const [label,z] of Object.entries(poses)){
    if(label!=='home')await a.distance(6+z)
    const collisions=await check(label,z)
    const f=await a.step(label+'.step')
    copy(f.output_path,join(out,label+'.step'))
    assert.equal(sha(join(out,label+'.step')),f.sha256.toLowerCase())
    observed.push({label,z,collisions})
  }
  const end=await a.save('end.a3d')
  await a.close()
  a=await assembly(meter,{app,folder:dir,file:'end.a3d',layout:rows})
  await check('end',1)
  await a.close()
  copy(end.path,join(out,'end.a3d'))
  assert.equal(sha(join(out,'end.a3d')),end.sha256.toLowerCase())
})
const instances=z=>layout(z).map(r=>({part:r.file.slice(0,-4),origin:r.transform.origin_mm}))
const source=name=>({file:join(out,name),sha256:sha(join(out,name))})
const inputs=Object.fromEntries(kinds.map(k=>[k,{step:join(parts[k].folder,'part.step'),expected:parts[k].expected}]))
const assemblies={}
for(const row of observed){
  const name=row.label+'.step'
  if(row.collisions.length){
    const checked=measureAssembly(join(out,name),inputs,instances(row.z))
    assert.deepEqual(checked.hits.map(([i,j])=>['#'+i,'#'+j]),row.collisions)
    row.overlap=checked.hits[0][2]
    assert(near(row.overlap,Math.PI*(row.label==='front'?16**2-10.2**2:18**2),.01))
  }else assemblies[name]={...source(name),instances:instances(row.z)}
}
const plan={parts,assemblies,native:{'end.a3d':{...source('end.a3d'),parts:kinds}},
  required:['end.a3d',...kinds.flatMap(k=>[k+'.m3d',k+'.step']),...Object.keys(assemblies)]}
const archive=join(out,'accepted.zip')
const delivery=exportChecked(plan,archive)
assert(delivery.accepted)
const checked=verifyDelivery(archive,delivery.files)
assert.equal(checked.files,12)
const report={version,proof,metrics:totals(meter.rows),diameters,observed,checked,files:delivery.files}
json(join(out,'acceptance.json'),report)
console.log(JSON.stringify({version,proof,calls:meter.rows.length,diameters:diameters,poses:observed.length,checked}))
