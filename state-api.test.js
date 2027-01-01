import test from 'node:test'
import assert from 'node:assert/strict'
import {readState, summarize, verifyState, stateCSV, canOverlay, queueState} from './state-api.js'
import {overlayProjects} from './state-overlay.js'

test('paired ligand runs keep a common denominator under both alignment choices',async()=>{
  const r=await readState()
  for(const metric of ['symmetry','local']){
    const summary=summarize(r,metric)
    assert.deepEqual(summary.map(s=>[s.n,s.missing,s.hits,s.top5,s.available,s.pass]),[
      [12,0,2,3,4,2],[12,0,1,3,4,2],[12,0,1,3,4,5]
    ])
  }
  assert.equal(stateCSV(r).trim().split('\n').length,265)
  assert.throws(()=>summarize(r,'unknown'))
})
test('reject inconsistent order, site, mapping, ranking inputs and pass flags',async()=>{
  const r=await readState()
  for(const mutate of [
    c=>c.waters.push({}),
    (c,t)=>t.orders.prepared.reverse(),
    (c,t)=>t.searches.variant.state.atomMap.reverse(),
    (c,t,p)=>p.vina=NaN,
    (c,t,p)=>p.pass=!p.pass,
    (c,t,p)=>p.valid=!p.valid,
    (c,t)=>t.searches.repeat.seed++
  ]){
    const copy=structuredClone(r),c=copy.rows[0],t=c.attempts[0]
    mutate(c,t,t.searches.primary.poses[0])
    assert.throws(()=>verifyState(copy),/inconsistent/)
  }
})
test('coordinate layers remain separate and require the matching archive',async()=>{
  const r=await readState(),{project,reference}=overlayProjects(r,'1NDW',149,'primary-1')
  assert.equal(reference.model.atoms.length,19)
  assert.equal(project.model.residues.at(-1).atoms.length,19)
  assert.notEqual(project.entryId,reference.entryId)
  const replay={...r,trialHash:'0'.repeat(64)}
  assert.equal(canOverlay(replay),false)
  assert.throws(()=>overlayProjects(replay,'1NDW',149,'primary-1'),/archive/)
})
test('replay submits only the frozen protocol to the local CPU queue',async()=>{
  const calls=[]
  await queueState({compute:(...args)=>calls.push(args)})
  assert.deepEqual(calls,[['request',{kind:'analysis_state_study',action:'submit',params:{protocol:'Frozen ligand states'},target:'local',receipt:true}]])
})
