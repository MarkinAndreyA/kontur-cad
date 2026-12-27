import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const kit=fileURLToPath(new URL('../kit/',import.meta.url))
const ready=existsSync(join(kit,'.venv','Scripts','python.exe'))
test('synthetic geometry and the unified command contract',{skip: !ready}, t=>{
  const cwd=mkdtempSync(join(tmpdir(),'kontur-test-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const run=(expected,...args)=>{
    const p=spawnSync(process.execPath,[join(kit,'kontur.mjs'),...args],{cwd,encoding:'utf8',timeout:240000})
    assert.equal(p.status,expected,p.stderr+p.stdout)
    const result=JSON.parse(p.stdout)
    assert.equal(result.code,expected)
    return result
  }
  assert.deepEqual(run(0,'demo','sample').observed,[0,1,1])
  const read=f=>JSON.parse(readFileSync(join(cwd,f),'utf8'))
  assert.deepEqual(read('sample/compare/result.json').hole_shift_candidate.delta_xy_mm,[1,0])
  assert.ok(read('sample/shifted/report.json').checks.some(x=>x.status==='fail' && x.delta[0]===1))
  assert.equal(run(1,'motion','sample/travel.json','--out','motion').continuous_proof,false)
  assert.ok(read('motion/report.json').pairs[0].samples.some(x=>x.bad && x.q>0 && x.q<40))
  const card=name=>join(kit,'examples',name+'.json')
  run(0,'reverse','sample/A.step','sample/A.stl',card('registration'),'--samples','2500','--out','scan')
  run(0,'printcheck','sample/A.step','sample/A.stl','--profile',card('profile'),'--stl-unit','mm','--out','print')
  run(0,'insert_joint',card('joint'),'--out','joint')
  run(0,'insert_joint',card('joint'),'--verify','joint')
  run(3,'demo','sample')
})
