import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

export function demo(args,runTool) {
  if (args.length!==1 || args[0].startsWith('-')) throw Error('demo <new-folder>')
  const cwd = resolve(args[0])
  mkdirSync(cwd)
  const file = s=>fileURLToPath(new URL(s,import.meta.url))
  execFileSync(file('../.venv/Scripts/python.exe'),['-I','-B','-X','utf8',file('plate.py')],{cwd})
  const a=runTool('inspector',['A.step','--spec','plate.json','--material','A.json','--out','correct'],{cwd})
  const b=runTool('inspector',['B.step','--spec','plate.json','--material','B.json','--out','shifted'],{cwd})
  const diff=runTool('stepdiff',['A.step','B.step','--section-z','5','--out','compare'],{cwd})
  const ok=a.code===0 && b.code===1 && diff.code===1 && diff.symmetric_mm3>0
  return {code:ok?0:3,decision:ok?'pass':'error',scope:'demo',expected:[0,1,1],
    observed:[a.code,b.code,diff.code],symmetric_mm3:diff.symmetric_mm3,
    folder:cwd,checks:[a,b,diff]}
}
