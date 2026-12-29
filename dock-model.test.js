import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject,restore,serialize} from './project.js'
import {buildPeptide,parsePDB} from './model.js'
import {applyLigand,parseSDF} from './ligand.js'
import {readDocking,importRecords,placed,recordBox,checkGrid,recipe,poseDistance,
  receptorReport,receptorPDB,scoreCSV} from './dock-model.js'

const sdf=readFileSync(new URL('./examples/ethanol-test.sdf',import.meta.url),'utf8')
const record=parseSDF(sdf)[0],grid=recordBox(record)
const settings={record,chains:['A'],grid,seeds:'7, 33 49',modes:5,exhaustiveness:8,
  energy_range:3,geometry:'keep',reference:true}

test('named sites and deduplicated SDF libraries survive a project round trip',()=>{
  const doc=makeProject({kind:'sequence',sequence:'AAA'})
  const legacy=serialize(doc)
  delete legacy.docking
  assert.deepEqual(restore(legacy).docking,readDocking())
  const first=importRecords(doc.docking,sdf.trimEnd()+'\n'+sdf)
  assert.equal(first.added,1)
  assert.equal(importRecords(first.data,sdf).added,0)
  first.data.boxes.push({name:'Test',chains:['A'],...grid})
  doc.docking=first.data
  const copy=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.deepEqual(copy.docking,doc.docking)
  copy.docking.boxes[0].center[0]+=2
  assert.notDeepEqual(copy.docking.boxes,doc.docking.boxes)
  assert.throws(()=>readDocking({...first.data,boxes:Array(65).fill(first.data.boxes[0])}))
  assert.throws(()=>readDocking({...first.data,library:[{mol:record.mol,fields:'$$$$'}]}))
})

test('search volume has finite, bounded lengths and a separate total limit',()=>{
  assert.equal(checkGrid({...grid,size:[40,40,40]}),64000)
  for(const size of [[4,4,61],[3,4,4],[41,40,40],[5,6],[NaN,9,5]])
    assert.throws(()=>checkGrid({...grid,size}))
  assert.throws(()=>checkGrid({...grid,center:[1,2,Infinity]}))
})

test('reference searches require reviewed chemistry and all heavy atoms inside the box',()=>{
  assert.deepEqual(recipe(settings).seeds,[7,33,49])
  for(const update of [{geometry:'generate'},{chains:[]},{record:{...record,approximate:true}},
      {record:{...record,is3D:false}},{grid:{...grid,center:[90,0,0]}},{modes:0},
      {seeds:'2,2'},{seeds:'1e3'},{seeds:'1,,2'},{seeds:'0'},{seeds:'2147483648'}])
    assert.throws(()=>recipe({...settings,...update}))
  assert.equal(recipe({...settings,geometry:'generate',reference:false,
    record:{...record,is3D:false}}).geometry,'generate')
})

test('comparison preserves translation and rejects changed heavy atom order',()=>{
  const a=placed(record,[0,0,0]),b=placed(record,[3,0,0])
  assert.ok(Math.abs(poseDistance(a,b)-3)<1e-10)
  assert.equal(poseDistance(a,a),0)
  assert.throws(()=>poseDistance(a,{atoms:b.atoms.slice().reverse()}))
  assert.deepEqual(record,parseSDF(sdf)[0])
})

test('receptor export excludes ligand atoms, detects missing sites and prevents cut links',()=>{
  const m=buildPeptide('AAA')
  const {model}=applyLigand(m,{mol:record.mol,center:[10,10,10]})
  const report=receptorReport(model,['A'])
  assert.deepEqual(report.issues,[])
  assert.equal(report.count,m.atoms.length)
  const clean=parsePDB(receptorPDB(model,['A']))
  assert.equal(clean.atoms.length,m.atoms.length)
  assert.equal(clean.residues.some(r=>r.hetero),false)
  assert.throws(()=>receptorPDB(model,['B']))
  assert.ok(receptorReport(model,['A'],{...grid,center:[100,100,100]}).issues.length)
  model.bonds.push([0,model.atoms.length-1])
  assert.throws(()=>receptorPDB(model,['A']),/link/)
  m.residues[0].atoms.shift()
  assert.throws(()=>receptorPDB(m,['A']),/missing/)
})

test('Vinardo is opt-in, uses a separate score column and rejects other names',()=>{
  assert.equal(recipe(settings).scoring,undefined)
  assert.deepEqual(recipe(settings),recipe({...settings,scoring:'vina'}))
  const p=recipe({...settings,scoring:'vinardo'})
  assert.equal(p.scoring,'vinardo')
  const csv=scoreCSV({id:'trial',settings:p,poses:[{rank:1,seed:7,score:-1.1}]})
  assert.match(csv,/vinardo_score_kcal_mol/)
  assert.doesNotMatch(csv,/vina_score_kcal_mol/)
  assert.throws(()=>recipe({...settings,scoring:'arbitrary'}),/scoring/)
})
test('Secondary Vinardo scores must use the same fixed rigid Vina search',()=>{
  const rescore='vinardo-fixed-v1'
  assert.equal(recipe({...settings,rescore}).rescore,rescore)
  assert.equal(recipe(settings).rescore,undefined)
  for(const bad of [{scoring:'vinardo'},{flex:['A:3']},{rescore:'vinardo'}])
    assert.throws(()=>recipe({...settings,rescore,...bad}),/rigid/)
})

test('score export contains search parameters without MOL text and escapes spreadsheet formulas',()=>{
  const csv=scoreCSV({id:'trial',settings:{...recipe(settings),name:'=trial'},
    poses:[{rank:1,score:-1.4,seed:7,rmsd:0}]})
  assert.match(csv,/reference_rmsd_A/)
  assert.match(csv,/"'=trial"/)
  assert.match(csv,/"-1.4","0"/)
  assert.doesNotMatch(csv,/V2000/)
})
