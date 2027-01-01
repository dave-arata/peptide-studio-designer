import test from 'node:test'
import assert from 'node:assert/strict'
import {readState} from './state-api.js'
import {rankingLimits,queuePilot} from './cofold-pilot.js'

test('separate missing poses from ranking losses across alignment choices',async()=>{
  const report=await readState()
  for(const fit of ['symmetry','local']){
    for(const pool of ['baseline','diverse','prepared']){
      const {rows,n,counts}=rankingLimits(report,pool,fit)
      assert.equal(n,12)
      assert.deepEqual(counts,{first:pool==='baseline'?2:1,later:pool==='baseline'?2:3,absent:8,failed:0})
      assert.equal(rows[3].trials[2].rank,pool==='baseline'?12:11)
      assert.equal(rows[0].trials[0].rank,0)
      assert.ok(rows[0].trials[0].error>2)
    }
  }
  assert.throws(()=>rankingLimits(report,'confidence'))
  assert.throws(()=>rankingLimits(report,'baseline','best-fit'))
})
test('cofold pilot submits only the public, local export task',async()=>{
  const calls=[]
  await queuePilot({compute:(...args)=>calls.push(args)})
  assert.deepEqual(calls,[['request',{action:'submit',kind:'analysis_cofold_pilot',params:{protocol:'Public cofold smoke test'},target:'local',receipt:true}]])
})
