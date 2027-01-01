import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {offlineCatalog,previewOffline} from './campaign-offline.js'
import {cpuValidation} from './campaign-plan.js'
import {recoverDraft} from './campaign-drafts.js'
import {routes,valuesFor} from './task-fields.js'

test('Planning uses the same public task ids and a fresh, local-only catalog',()=>{
  const data=offlineCatalog()
  const {tasks}=JSON.parse(readFileSync(new URL('./rdkit-inventory.json',import.meta.url)))
  assert.deepEqual(data.types.map(t=>t.id),tasks)
  assert.equal(data.canColab,false)
  assert.deepEqual(data.recent,[])
  assert.deepEqual(data.outputs,[])
  assert.equal(data.devices.length,1)
  assert.doesNotMatch(JSON.stringify(data),/192\.168\.|Users\\\\|\/home\/|access_token|PRIVATE KEY/)
  for(const task of data.types){
    assert.deepEqual(routes(data,task,valuesFor(task)).choices.map(d=>d.id),['local'])
  }
  data.types.shift()
  assert.equal(offlineCatalog().types.length,44)
})
test('Offline plans survive local recovery and lack submission or reusable-job authority',()=>{
  const value=cpuValidation()
  const {plan}=recoverDraft({plan:value,dirty:true},offlineCatalog().types,[])
  const result=previewOffline(plan)
  assert.equal(result.planOnly,true)
  assert.equal(result.computeHours,.4)
  assert.equal(result.storageMB,20)
  assert.deepEqual(result.stages[1].depends,['timeMatched'])
  assert.ok(!Object.hasOwn(result,'token'))
  assert.throws(()=>previewOffline({...plan,storageMB:1}),/budget/)
  assert.throws(()=>previewOffline({...plan,targets:[]}),/destination/)
  assert.throws(()=>previewOffline({...plan,stages:[]}),/stage/)
  assert.throws(()=>previewOffline({...plan,reuseRun:'p1'}),/original Scheduler/)
  assert.throws(()=>previewOffline({...plan,patient:'x'}),/Unsupported/)
  const remote=structuredClone(plan)
  remote.targets.push('ssh')
  remote.stages[0].target='ssh'
  assert.throws(()=>previewOffline(remote),/Connect Scheduler/)
  assert.deepEqual(value,plan)
  plan.stages[0].depends=['routeCheck']
  assert.throws(()=>previewOffline(plan),/circular/)
})
test('References cannot run ahead of the producing stage in a disconnected draft',()=>{
  const value=cpuValidation()
  Object.assign(value.stages[1],{kind:'inspect',depends:[],params:{peptide:'@timeMatched/a.pdb'}})
  assert.throws(()=>previewOffline(value),/Wait for/)
  value.stages[1].depends=['timeMatched']
  assert.equal(previewOffline(value).stages.length,2)
})
