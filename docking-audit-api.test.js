import test from 'node:test'
import assert from 'node:assert/strict'
import {readAudit,verifyAudit,queueAudit,auditCSV} from './docking-audit-api.js'

test('Each seed in the comparison has an original and revised result, including failed recovery',async()=>{
  const r=await readAudit()
  const cases=r.rows.filter(c=>c.split==='test').flatMap(c=>c.attempts)
  assert.equal(cases.length,12)
  assert.equal(cases.filter(a=>!a.original.near).length,11)
  assert.equal(cases.filter(a=>a.original.first<=2).length,0)
  assert.equal(cases.filter(a=>a.revised.first<=2).length,2)
  const ribose=r.rows.find(c=>c.code==='2DRI')
  assert.equal(ribose.pocket.control.clashes,8)
  assert.equal(ribose.attempts.find(a=>a.original.near).original.bestRank,203)
  assert.ok(ribose.attempts.every(a=>a.revised.near&&a.revised.bestRank>5))
  const lines=auditCSV(r).trim().split(/\r?\n/)
  assert.equal(lines.length,43)
  assert.match(lines[0],/probe_min_A/)
})
test('A missing control or edited original pose cannot be displayed or exported',async()=>{
  const report=await readAudit()
  for(const update of [r=>r.rows.pop(),r=>r.rows[0].attempts[0].original.picks[0].rmsd++,r=>delete r.rows.find(c=>c.pocket).pocket.control]){
    const r=structuredClone(report)
    update(r)
    assert.throws(()=>verifyAudit(r))
    assert.throws(()=>auditCSV(r))
  }
})
test('Submitting an audit only requests the frozen panel on the local CPU',async()=>{
  const calls=[]
  await queueAudit({compute:(...a)=>calls.push(a),patient:'private'})
  assert.deepEqual(calls,[['request',{action:'submit',kind:'analysis_docking_audit',params:{protocol:'Replay all seven complexes'},target:'local',receipt:true}]])
})
