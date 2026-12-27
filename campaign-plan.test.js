import test from 'node:test'
import assert from 'node:assert/strict'
import {addTask,blank,ordered,readPlan,references,totals} from './campaign-plan.js'
const md={id:'md_dynamics',fields:[{key:'chain',kind:'text'},{key:'replicas',kind:'int'},{key:'production_ns',kind:'float'}]}
const analyze={id:'analysis_contacts',fields:[{key:'folder',kind:'folder'}]}
const first={kind:md.id,name:'Observation',params:{chain:'@ATP',replicas:2,production_ns:1},target:'local'}
function example(){
  const draft=blank()
  draft.stages.push(addTask(draft,first,md))
  draft.stages.push(addTask(draft,{kind:analyze.id,name:'Results',params:{folder:'@s1'},target:'local'},analyze))
  return draft
}
test('Only file-like references create dependencies and plans reopen in prerequisite order',()=>{
  const plan=example()
  assert.deepEqual(plan.stages.map(s=>s.depends),[[],['s1']])
  assert.deepEqual(references({params:{folder:'@prep/output/data'}},analyze),['prep'])
  const reopened=readPlan({...plan,stages:plan.stages.slice().reverse()},[md,analyze])
  assert.deepEqual(plan,reopened)
  reopened.stages[0].params.replicas=9
  assert.equal(plan.stages[0].params.replicas,2)
  assert.deepEqual(totals(plan),[49,812])
})
test('Changing a task retains approval settings, budget and prerequisites',()=>{
  const draft=example(),stage=draft.stages[1]
  stage.gate='review'
  const result=addTask(draft,{...first,name:'Changed'},md,stage)
  assert.equal(result.id,'s2')
  assert.equal(result.gate,'review')
  assert.deepEqual(result.depends,['s1'])
  assert.equal(result.computeHours,1)
})
test('Reject duplicate IDs, invalid plans and circular or missing prerequisites',()=>{
  const plan=example()
  for(const change of [{version:2},{targets:['!']},{storageMB:0},{computeHours:-5},{name:' '}]){
    assert.throws(()=>readPlan({...plan,...change},[md,analyze]))
  }
  assert.throws(()=>readPlan(plan,[md]))
  assert.throws(()=>ordered([plan.stages[1]]))
  assert.throws(()=>ordered([plan.stages[0],plan.stages[0]]))
  plan.stages[0].depends=['s2']
  assert.throws(()=>readPlan(plan,[md,analyze]))
})
