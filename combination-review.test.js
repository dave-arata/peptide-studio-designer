import test from 'node:test'
import assert from 'node:assert/strict'
import {exampleCore,exampleCSV,combinationParams,checkSample,reviewedPlan,selectedSmiles} from './combination-review-model.js'

const input={file:'C:/Local/choices.csv',core:exampleCore,limit:3}
const parts=[{site:1,id:'Me1',row:2},{site:2,id:'Me2',row:4}]
const sample={
  total:4,count:3,sites:[1,2],sha256:'a'.repeat(64),rdkit:'test',
  rows:[
    {status:'accepted',parts,id:'C00001',smiles:'Cc1ccc(C)cc1'},
    {status:'duplicate',parts,id:'C00002',smiles:'Cc1ccc(C)cc1',duplicate_of:1},
    {status:'invalid',parts,id:'C00003',smiles:'',error:'Invalid site'}
  ]
}

test('Multi-site controls validate attachment labels, local CSV and attempt limits',()=>{
  assert.match(exampleCSV,/^site,id,smiles\r\n/)
  assert.equal(exampleCSV.trim().split('\r\n').length,5)
  assert.deepEqual(combinationParams({...input,file:' '+input.file+' '}),input)
  for(const limit of [-1,0,1.5,10001,'2',NaN])assert.throws(()=>combinationParams({...input,limit}))
  for(const file of ['','@linked.csv','//host/choices.csv','local.sdf'])assert.throws(()=>combinationParams({...input,file}))
  for(const core of ['C','C[*:1]','[*:2]CC[*:2]','[*:0]C[*:2]','[*:1]CC[*:2] label'])
    assert.throws(()=>combinationParams({...input,core}))
  const core='[*:3]C([*:4])C([*:6])[*:9]'
  assert.equal(combinationParams({...input,core,limit:10000}).core,core)
})
test('Cap precedes duplicate and invalid accounting and only accepted graphs open',()=>{
  const review=checkSample(input,sample)
  assert.deepEqual(review.totals,{accepted:1,duplicate:1,invalid:1})
  assert.equal(selectedSmiles(review,input,0),sample.rows[0].smiles)
  for(const i of [-1,1,2,3])assert.throws(()=>selectedSmiles(review,input,i))
  assert.deepEqual(reviewedPlan(review,input),{...input,sha256:sample.sha256})
})
test('Changed settings invalidate both edit and Scheduler handoffs',()=>{
  const review=checkSample(input,sample)
  for(const change of [{limit:4},{file:'C:/new.csv'},{core:'[*:1]CC[*:2]'}]){
    const changed={...input,...change}
    assert.throws(()=>reviewedPlan(review,changed))
    assert.throws(()=>selectedSmiles(review,changed,0))
  }
  assert.throws(()=>reviewedPlan(null,input))
})
test('Unverifiable, mismatched or incomplete previews cannot open a task',()=>{
  for(const patch of [{count:2},{total:1},{sites:[1,3]},{rows:[]},{rows:sample.rows.slice(0,2)},{sha256:'x'.repeat(64)}])
    assert.throws(()=>checkSample(input,{...sample,...patch}))
  for(const patch of [{status:'unverified'},{status:'duplicate',duplicate_of:2},{smiles:''},{parts:[parts[0]]},{error:'Invalid'}])
    assert.throws(()=>checkSample(input,{...sample,rows:[{...sample.rows[0],...patch},...sample.rows.slice(1)]}))
})
