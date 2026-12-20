import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject,serialize,restore,change,goTo} from './project.js'
import {mapNumbering,numberingCSV,sequences,applyRelaxation} from './engineering.js'
import {qualityCSV,changesCSV,siteMap} from './reports.js'
import {toolAPI} from './tool-api.js'
import {chi1Angle} from './packing.js'
const sample=(id,example)=>makeProject({kind:'pdb',text:readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8')},{example})
const builder=()=>makeProject({kind:'sequence',sequence:'AKLYAE',shape:'helix'})

test('backward-compatible history replays χ1 and packing, exports provenance and site IDs',()=>{
  const doc=sample('1UBQ','protein')
  const original=siteMap(doc.model)
  change(doc,{action:'chi1',ri:47,degrees:52})
  assert.ok(Math.abs(chi1Angle(doc.model,47)-52)<.001)
  change(doc,{action:'pack',ri:47,minimize:true})
  const restored=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.deepEqual(restored.model.atoms,doc.model.atoms)
  assert.deepEqual(siteMap(restored.model).map(a=>a.key),original.map(a=>a.key))
  assert.match(changesCSV(restored),/LYS 48/)
  assert.match(qualityCSV(restored.model),/severity/)
  goTo(restored,0)
  assert.deepEqual(siteMap(restored.model),original)
})

test('numbering maps a chain by observed residue index and survives undo, reload and reapply',async()=>{
  const doc=sample('1FDL','antibody')
  assert.deepEqual(sequences(doc.model).map(c=>c.sequence.length),[214,218,129])
  const row={id:'H',ok:true,role:'Heavy',cdrs:[{name:'CDR3',start:95,end:104}],
    positions:Array.from({length:10},(_,k)=>({index:k+95,imgt:String(105+k),region:'CDR3'}))}
  const reply={chains:[row],version:'test'}
  const api=toolAPI(doc,{number:async()=>reply},()=>doc,()=>{})
  const results=await api.number()
  assert.equal(results[0].cdrs[0].start,'96')
  assert.match(numberingCSV(results),/"105"/)
  await api.applyNumbering(results)
  assert.equal(restore(serialize(doc)).roles.H.positions[0].author,'96')
  const broken=structuredClone(serialize(doc))
  broken.history[0].rows[0].positions[0].author='9'
  assert.throws(()=>restore(broken),/numbering table/)
  change(doc,{action:'mutate',ri:doc.options.selected,letter:'A',rotamer:0})
  assert.equal(doc.roles.H.numberingStale,true)
  assert.equal(doc.roles.H.positions,undefined)
  goTo(doc,1)
  assert.equal(doc.roles.H.positions.length,10)
  goTo(doc,0)
  assert.equal(doc.roles.H.positions,undefined)
  assert.throws(()=>mapNumbering(doc.model,{chains:[{...row,positions:[{index:-1,imgt:'1'}]}]}))
})

test('chemistry replay retains prior identities and reverses D stereochemistry and both caps',()=>{
  const doc=builder()
  assert.throws(()=>change(doc,{action:'chemistry',ri:2,kind:'invert'}),/severe close contact/)
  assert.equal(doc.cursor,0)
  for(const kind of ['invert','acetyl','amide']) change(doc,{action:'chemistry',ri:kind==='invert'?1:0,kind})
  const reopened=restore(serialize(doc))
  assert.equal(reopened.model.residues[1].stereo,'D')
  assert.deepEqual(reopened.model.bonds,doc.model.bonds)
  assert.equal(reopened.model.residues.length,8)
  goTo(reopened,0)
  assert.equal(reopened.model.residues.length,6)
})

test('replay only accepts complete validated relaxation results, rejects stale operations',async()=>{
  const doc=builder(),model=doc.model
  const ri=1, positions={}
  for(const i of model.residues[ri].atoms){
    const a=model.atoms[i]
    if(!['CA','C','N','O'].includes(a.name))positions[a.name]=[a.x,a.y,a.z]
  }
  const edit={ri,action:'relax',positions,before:20,after:12}
  assert.throws(()=>applyRelaxation(model,{...edit,positions:{}}))
  assert.throws(()=>applyRelaxation(model,{...edit,after:31}))
  assert.throws(()=>applyRelaxation(model,{...edit,positions:{...positions,CB:[100,0,0]}}))
  const api=toolAPI(doc,{},()=>doc,()=>{})
  change(doc,edit)
  assert.deepEqual(restore(serialize(doc)).model.atoms,doc.model.atoms)
  await assert.rejects(()=>api.applyRelax(edit),/changed/)
})

test('scheduler preview freezes the selected revision and uses a separate site map',async()=>{
  const doc=builder()
  const api=toolAPI(doc,{scheduler:async(action,p)=>p},()=>doc,()=>{})
  const result=await api.ticket('submit','1, 4',4)
  assert.equal(result.positions,'1,4')
  assert.equal(result.atoms.length,doc.model.atoms.length)
  assert.equal(result.revision,0)
  await assert.rejects(()=>api.ticket('submit','bad',4))
})
