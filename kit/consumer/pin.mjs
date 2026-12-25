export async function build(parts,app,e){
  const p=await parts.newPart(app)
  await p.define(e.parameters)
  await p.formula('HeadD',e.expressions.HeadD,e.parameters.HeadD)
  await p.extrudeBase('Stem','StemZ',await p.circles('Stem',[[0,0]],'StemD'))
  const area=await p.circles('Head',[[0,0]],'HeadD')
  await p.extrude('Head',{operation:'boss',toward:'-z',depth:'HeadZ',area,volume:e.volume})
  return p.documentId
}
export async function resize(parts,id,StemD){
  const p=await parts.ownedPart(id)
  await p.resize({StemD})
}
export async function inspect(parts,id,e){
  return (await parts.inspectOnce(id,e)).model
}
