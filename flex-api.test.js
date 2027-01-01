import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFlex,verifyFlex,queueFlex,flexCSV,methods} from './flex-api.js'

test('Held-out receptors and known controls have separate denominators',async()=>{
  const r=await readFlex()
  const by=s=>r.rows.filter(c=>c.split===s).flatMap(c=>c.attempts)
  assert.equal(by('test').length,12)
  assert.equal(by('control').length,6)
  for(const m of methods){
    assert.equal(by('test').filter(t=>t[m].first<=2).length,0)
    assert.equal(by('test').filter(t=>t[m].bestReturned<=2).length,3)
    assert.equal(by('test').filter(t=>t[m].bestSampled<=2).length,6)
    assert.equal(by('control').filter(t=>t[m].first<=2).length,2)
  }
  assert.equal(flexCSV(r).trim().split(/\r?\n/).length,55)
})
test('Missing seeds, impossible moves and mismatched arm samples are rejected',async()=>{
  for(const edit of [r=>r.rows.pop(),r=>r.rows[0].attempts.pop(),r=>r.rows[0].split='control',
    r=>r.rows[0].attempts[0].rigid.moved++,r=>r.rows[1].attempts[0].flexible.bestSampled=0,
    r=>r.rows[0].attempts[0].reranked.details.moves.push({degrees:999})]){
    const r=structuredClone(await readFlex())
    edit(r)
    assert.throws(()=>verifyFlex(r))
    assert.throws(()=>flexCSV(r))
  }
})
test('Local benchmarking does not transmit a current project',async()=>{
  const calls=[]
  await queueFlex({compute:(...args)=>calls.push(args),patient:'unused'})
  assert.deepEqual(calls,[['request',{kind:'analysis_flex_validation',action:'submit',params:{protocol:'Four new receptors and two prior controls'},target:'local',receipt:true}]])
})
