import {test} from 'node:test'
import assert from 'node:assert/strict'
import {canUndo,collectJobs,submitted,startJobs} from './agent-effects.js'

test('only new confirmed desktop jobs can be started by a full-access step',async()=>{
  const jobs=[],calls=[]
  const finish=collectJobs(jobs)
  try{
    for(const [i,created] of [true,false,undefined,true].entries())
      await submitted({id:String(i).repeat(32),state:'Held',created},i===3?'colab':'local')
  }finally{finish()}
  const io={compute:(op,data)=>calls.push([op,data]),pane:()=>{}}
  await startJobs(io,jobs,()=>false)
  assert.equal(calls.length,0)
  await startJobs(io,jobs,()=>true)
  assert.deepEqual(calls,[['change',{id:'0'.repeat(32),action:'release'}]])
  assert.deepEqual(jobs.map(j=>j.created),[true,false,false,true])
})
test('undo cannot discard newer edits or a different branch at the same revision',()=>{
  const edit={to:1,last:{}},doc={cursor:1,history:[edit.last]}
  assert.ok(canUndo(doc,edit))
  assert.ok(!canUndo({...doc,cursor:2},edit))
  assert.ok(!canUndo({...doc,history:[{}]},edit))
})
