import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readRecovery,queueRecovery,verifyRecovery,recoveryCSV,listRecovery} from './recovery-api.js'
import reference from './recovery-reference.json' with {type:'json'}

test('all blinded cases, seeds, transfer controls and trial memberships survive full export',async()=>{
  const r=await readRecovery()
  assert.equal(r.rows.filter(c=>c.split==='test').length,4)
  assert.equal(r.rows.reduce((n,c)=>n+c.summary.planned,0),21)
  const lines=recoveryCSV(r).trim().split('\r\n')
  assert.equal(lines.length,106)
  assert.ok(lines.every(line=>line.split('","').length===24))
  assert.ok(lines.some(l=>l.includes('2DRI')))
  assert.equal(r.rows.find(c=>c.code==='3HS4').split,'development')
})

test('reject modified labels, dropped seeds, swapped split, repeated members and optimistic summaries',()=>{
  for(const corrupt of [
    r=>r.rows.pop(),r=>r.panelHash='0'.repeat(64),r=>r.rows[2].group='5G9',r=>r.rows[1].split='development',
    r=>r.rows[0].attempts[1].seed=127,r=>r.rows[1].attempts[0].unassigned.push(2),
    r=>r.rows[0].attempts[0].poses[0].population++,
    r=>r.rows[2].summary.interval[1]=1,r=>r.rows[0].summary.hits=1
  ]){
    const r=structuredClone(reference)
    corrupt(r)
    assert.throws(()=>verifyRecovery(r))
  }
})

test('Scheduler accepts the pinned protocol only and never receives the current chart or coordinates',async()=>{
  const requests=[]
  const io={compute:async(op,args)=>{
    assert.equal(op,'request')
    requests.push(args)
    return {id:'example',jobs:[{id:'example'}],report:reference}
  }}
  assert.equal((await queueRecovery(io)).id,'example')
  assert.deepEqual(requests[0],{action:'submit',kind:'analysis_blind_recovery',params:{protocol:'Frozen unbound panel'},target:'local',receipt:true})
  assert.equal((await listRecovery(io))[0].id,'example')
  assert.equal((await readRecovery(io,'example')).panelHash,reference.panelHash)
  assert.equal(requests[2].id,'example')
})
