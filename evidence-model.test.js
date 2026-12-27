import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {evaluate,freeze,restoreReview,saveReview,checkReport,resultCSV,panelCSV,tutorial,predictions} from './evidence-model.js'
import {parseAssays,assayCSV} from './assays.js'
const file=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8')
const data=file('examples/assay-example.csv')
const timed=JSON.parse(file('cpu-study/report.json'))
const independent=JSON.parse(file('independent-study/results.json'))

test('Frozen panel joins by exact case identity, normalizes molarity and retains all failures',async()=>{
  const panel=await freeze(tutorial)
  const rows=parseAssays(data)
  const report=await evaluate(panel,assayCSV(rows.reverse()))
  assert.deepEqual(report.cases.map(r=>r.error),[-1,3,null,null,null,null])
  assert.equal(report.summary[0].mae,2)
  assert.equal(report.summary[0].groups,1)
  assert.equal(report.summary[1].mae,null)
  assert.equal(report.cases[5].reason,'No fit')
  assert.match(report.cases[2].reason,/Censored/)
  assert.match(report.cases[3].reason,/Incompatible/)
  assert.match(report.cases[4].reason,/Below detection/)
  const csv=resultCSV(panel,report)
  assert.match(csv,/failed/)
  assert.equal(csv.trim().split('\n').length,7)
  assert.equal(new Set(csv.trim().split('\n').map(r=>r.split(',').length)).size,1)
})
test('No implicit joins across sources, endpoints, conditions or units',async()=>{
  const panel=await freeze(tutorial)
  await assert.rejects(evaluate(panel,data.replaceAll('synthetic','measured')),/Source mismatch/)
  await assert.rejects(evaluate(panel,data.replace(',source','').replaceAll(',synthetic','')),/Source/)
  const held=await evaluate(panel,data.replaceAll('Assay A,Buffer 1','Assay A,Buffer 2').replaceAll('Assay B,Buffer 1,IC50','Assay B,Buffer 1,Kd'))
  assert.equal(held.unmatched.length,2)
  assert.ok(held.cases.every(r=>r.error===null))
  const different=await evaluate(await freeze(tutorial.replace('0.012,uM','4,%')),data)
  assert.equal(different.cases[0].error,null)
  assert.equal(different.cases[0].reason,'Incompatible units')
})
test('Review checksums reject edited inputs and restore always recomputes results',async()=>{
  const panel=await freeze(tutorial),report=await evaluate(panel,data)
  const raw=saveReview(panel,report)
  assert.deepEqual(await restoreReview(raw),{panel,report})
  await assert.rejects(restoreReview(raw.replace('Family 1','Family 3')),/changed/)
  await assert.rejects(restoreReview(raw.replace('0.014','0.099')),/changed/)
  assert.deepEqual(await restoreReview(saveReview(panel)),{panel,report:null})
  assert.throws(()=>predictions(tutorial+'\n'+tutorial.split('\n')[1]),/One prediction/)
  assert.throws(()=>predictions(tutorial.replace('0.012,uM','<2,uM')),/exact/)
  assert.throws(()=>predictions(tutorial.replace('failed,No fit','failed,')),/reason/)
})
test('Failures and grouped identities are preserved in frozen structural reports',()=>{
  for(const [type,report] of [['timed',timed],['independent',independent]]){
    checkReport(type,report,report)
    const cases=structuredClone(report)
    ;(cases.results||cases.rows)[0].group='moved'
    assert.throws(()=>checkReport(type,cases,report))
    ;(cases.results||cases.rows).pop()
    assert.throws(()=>checkReport(type,cases,report))
    assert.equal(panelCSV(type,report).trim().split('\n').length,type==='timed'?19:31)
  }
  const bad=structuredClone(timed)
  bad.results[0].long.confidenceGroups=[bad.results[0].group]
  assert.throws(()=>checkReport('timed',bad,timed))
  const failed=structuredClone(independent)
  Object.assign(failed.rows[0],{status:'failed',reason:'unavailable',observed:null,passed:false})
  checkReport('independent',failed,independent)
  assert.match(panelCSV('independent',failed),/unavailable/)
})
