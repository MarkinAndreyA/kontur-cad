import assert from 'node:assert/strict'
import {spec,near} from './case97.mjs'

export const order=['ABC','ABC','BCA','CAB','CBA','ACB','BAC']
export const poses={home:1,stroke:3,front:5,fixFront:3.5,rear:-3,fixRear:-1.5,back:1}
export const kinds=['guide','stop','pin']
export const hits=name=>name==='front'?[['#0','#3']]:name==='rear'?[['#2','#3']]:[]
export function detail(kind,d=20){
  if(kind==='pin')return spec(d)
  const guide=kind==='guide',D=guide?32:40,H=guide?6:4
  assert(guide||kind==='stop')
  return {parameters:{OuterD:D,OuterZ:H,...(guide?{BoreD:20.4}:{})},expressions:{},
    types:guide?['25','26']:['25'],depths:{OuterZ:'25'},sketchCount:guide?2:1,
    defined:guide?['Outer','Bore']:['Outer'],dimensions:{OuterD1:'OuterD',...(guide?{BoreD1:'BoreD'}:{})},
    bounds:[-D/2,-D/2,0,D/2,D/2,H],volume:Math.PI/4*(D**2-(guide?20.4**2:0))*H}
}
export function validate(m,e){
  assert(m.bodies===1&&m.solid&&m.sketchCount===e.sketchCount&&Number.isInteger(m.revision))
  assert.deepEqual(m.types,e.types)
  for(const name of e.defined)assert.equal(m.defined[name],true)
  for(const [k,v] of Object.entries(e.parameters))assert(near(m.parameters[k],v),k)
  for(const [k,v] of Object.entries(e.dimensions))assert.equal(m.dimensions[k],v)
  for(const [k,v] of Object.entries(e.expressions))assert.equal(m.expressions[k].replaceAll(/\s/g,''),v)
  for(const [key,type] of Object.entries(e.depths)){
    const p=m.depths[key]
    assert(p.type===type&&p.expression===key&&near(p.value,e.parameters[key]))
  }
  assert(m.bounds.length===6&&e.bounds.every((v,i)=>near(m.bounds[i],v,.01)))
  assert(near(m.volume,e.volume,e.volume*.0001))
}
export function layout(z){
  return [4,22,-12,z].map((h,i)=>({file:['guide','guide','stop','pin'][i]+'.m3d',fixed:i!==3,
    transform:{origin_mm:[0,0,h],x_axis:[1,0,0],y_axis:[0,1,0]}}))
}
export const cylinder=(row,r)=>({row,face:f=>f.surface_type==='cylinder'&&near(f.radius_mm,r)})
export const bottom=row=>({row,face:f=>f.surface_type==='plane'&&near(f.normal_at_center?.[2],-1)})
export const matrix=row=>[1,0,0,0,0,1,0,0,0,0,1,0,...row.transform.origin_mm,1]
