import assert from 'node:assert/strict'
import test from 'node:test'
import {parseSDF,toSDF} from './ligand.js'
import {examples} from './pose-examples.js'
import {poseChoices,conformerState} from './conformer-view.js'
import {readRecords,heavyCopy,manualPairs,comparisonRequest,fitCopy,featureRows,poseCSV,reviewJSON,fittedSDF} from './pose-compare-model.js'

const {records:[reference,probe]}=readRecords(examples)
const pairs=probe.atoms.map((p,i)=>({probe:i+1,reference:i+1,before:4,after:0}))
const data={sha256:{reference:'a'.repeat(64),probe:'b'.repeat(64)},rdkit:'config',version:'ps-pose-review/1',method:'fit',
  alignedMol:reference.mol,warnings:[],pairs,originalRmsd:5.297624,alignedRmsd:0}
test('3D file import retains separate records, excludes drawings, inferred graphs and explicit hydrogens',()=>{
  const text=toSDF([reference,probe])
  const rows=readRecords([{text,name:'File.sdf'},{text:probe.mol.replace('3D','2D')},
    {text:probe.mol.replace(' C ',' H ')},{text:probe.mol.replace('3D\n\n','3D\nPeptide Studio (approximate PDB graph)\n')}])
  assert.equal(rows.records.length,2)
  assert.equal(rows.errors.length,3)
  assert.equal(rows.records[0].name,reference.name)
  assert.equal(rows.records[1].mol,probe.mol)
})
test('heavy copies retain the source map and reject moved or reordered atoms',()=>{
  const original={...probe,atoms:[probe.atoms[0],{element:'H'},...probe.atoms.slice(1)]}
  const ids=probe.atoms.map((_,i)=>i===0?1:i+2)
  const clean={mol:probe.mol,sourceAtoms:ids,sourceSha256:'b'.repeat(64)}
  const model=heavyCopy(original,clean)
  assert.deepEqual(model.sourceAtoms,ids)
  assert.equal(model.mol,probe.mol)
  assert.throws(()=>heavyCopy(original,{...clean,mol:reference.mol}))
  assert.throws(()=>heavyCopy(original,{...clean,sourceAtoms:ids.slice().reverse()}))
  assert.throws(()=>comparisonRequest({probe:original,reference,method:'fit'}))
  const json=JSON.parse(reviewJSON({reference,probe:model,data}))
  assert.equal(json.metadata.probe_original_atoms,ids.join(' '))
})
test('pose requests use file order and require a distinct pair, bounded feature tolerance and unique atom pairs',()=>{
  const inputs={probe,reference,method:'map',map:'1:1 2:2,3:3'}
  assert.deepEqual(comparisonRequest(inputs).params.atomMap,[[1,1],[2,2],[3,3]])
  for(const map of ['2:2 1:2 3:3','1:1 2:2','1:1 2:2 4:3','3:3 1:1 999:999','a b c'])
    assert.throws(()=>manualPairs(map,probe,reference))
  assert.throws(()=>comparisonRequest({...inputs,reference:probe}))
  assert.throws(()=>comparisonRequest({...inputs,shape:true,tolerance:NaN}))
  assert.equal(comparisonRequest({...inputs,shape:true,tolerance:1}).op,'shapeCompare')
})
test('save fitted coordinates separately, never carry input docking scores into a new fitted pose',()=>{
  const src={...probe,fields:'>  <SCORE>\n42\n\n'}
  const original=JSON.stringify(src),review={reference,probe:src,data}
  const file=parseSDF(fittedSDF(review,data))[0]
  assert.deepEqual(file.atoms,reference.atoms)
  assert.equal(JSON.stringify(src),original)
  assert.match(file.fields,/PS_FRAME/)
  assert.doesNotMatch(file.fields,/SCORE/)
  assert.equal(JSON.parse(reviewJSON(review)).probe,probe.mol)
  assert.equal(JSON.parse(reviewJSON(review)).result.alignedMol,reference.mol)
  const many={...data,pairs:Array.from({length:96},(_,i)=>({probe:i+1,reference:i+1}))}
  assert.match(fittedSDF(review,many),/96:96/)
  assert.throws(()=>fitCopy(probe,{alignedMol:examples[3].text}))
  assert.throws(()=>fittedSDF(review,{alignedMol:''}))
})
test('per-atom CSV preserves the two RMSDs and escapes executable names',()=>{
  const text=poseCSV({reference:{...reference,name:'=formula'},probe,data})
  assert.match(text,/'=formula/)
  assert.match(text,/"5.297624","0"/)
  assert.equal(text.trim().split('\n').length,probe.atoms.length+1)
})
test('feature comparison accounts for missing sites in both directions and failed fits',()=>{
  const a={id:1,type:'Donor',atoms:[1]},b={id:2,type:'Acceptor',atoms:[3]},c={id:3,type:'Positive',atoms:[4]}
  const matches=[{probe:1,reference:1,distance:.2,angle:0}]
  const rows=featureRows([a,b],[a,c],matches)
  assert.deepEqual(rows.map(x=>[x.reference?.id,x.probe?.id]),[[1,1],[2,undefined],[undefined,3]])
  const current={referenceFeatures:[a,b],probeFeatures:[a,c],matches,warnings:[],after:{matched:1}}
  const text=poseCSV({reference,probe,data:{...data,method:'shapes',variants:{current},unavailable:{feature:'Unsupported',shape:'No fit'}}})
  assert.match(text,/Unsupported/);assert.match(text,/No fit/);assert.match(text,/Acceptor/)
  assert.equal(new Set(text.trim().split('\n').map(s=>s.split('","').length)).size,1)
})
test('Conformer lab uses the viewed copy as reference, then checked shapes, and skips malformed rows',()=>{
  const state={id:'1.1',atomMap:reference.atoms.map((_,i)=>i+1),charge:0,
    rows:[{index:1,mol:reference.mol},{index:2,mol:probe.mol,beforeMol:reference.mol},{index:3,mol:examples[2].text},{index:4,error:'No geometry'}]}
  const report={plan:'test',settings:{mode:'Generate'},records:[{name:'ethyl',states:[state]}]}
  const view=conformerState(report,0,0)
  const rows=poseChoices(report,view,1,new Set([2,1]))
  assert.equal(rows.length,4)
  assert.equal(rows[0].text,probe.mol)
  assert.equal(rows[1].text,examples[2].text)
  assert.equal(rows[2].text,reference.mol)
  assert.match(rows[3].name,/start/)
  assert.match(poseChoices(report,view,1,new Set(),true)[0].name,/start/)
})
