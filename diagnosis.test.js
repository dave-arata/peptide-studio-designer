import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkDiagnostics,diagnosticCSV,diagnosticCounts,verifyPoseSizes} from './diagnosis.js'
const example=name=>JSON.parse(readFileSync(new URL('./examples/'+name,import.meta.url),'utf8'))
const panel=example('pose-recovery-2.json')
const rows=example('cdk2-controls.json')
test('CDK2 diagnostics keep protein-frame recovery distinct from ligand-only shape',()=>{
  checkDiagnostics(panel,rows)
  verifyPoseSizes(panel,rows)
  assert.deepEqual(diagnosticCounts(rows).map(r=>[r.n,r.hits,r.first]),[[8,0,0],[8,7,0],[8,2,0]])
  assert.equal(rows.reduce((n,r)=>n+r.poses,0),205)
  assert.ok(rows.filter(r=>r.arm==='baseline').every(r=>r.rank1Angle>150 && r.hinge===0 && r.rank1Shape<1.2 && r.rank1LocalScore<r.referenceLocalScore))
  assert.ok(rows.filter(r=>r.arm==='effort'&&r.firstHit!==null).every(r=>r.bestHinge===2&&r.bestAngle<14))
  assert.equal(diagnosticCSV(rows).trim().split('\n').length,25)
  assert.doesNotMatch(diagnosticCSV(rows),/V2000/)
})
test('refuse incomplete, mismatched or repeated paired controls',()=>{
  for(const edit of [x=>x.pop(),x=>x[1]=x[0],x=>x[0].rank1_A=0,x=>x[1].hinge=3,x=>x[2].bestRank=0,x=>x[1].best_A=1]){
    const copy=structuredClone(rows)
    edit(copy)
    assert.throws(()=>checkDiagnostics(panel,copy))
  }
})
