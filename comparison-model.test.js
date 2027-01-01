import {test} from 'node:test'
import assert from 'node:assert/strict'
import {freezeComparison,joinComparison,compare,comparisonCSV,templates} from './comparison-model.js'
import {split} from './assays.js'

const plan=templates.predictions.split('\n')[0]
const measurements=templates.observations.split('\n')[0]
const inputs=[plan,
 'Jane Doe,Ward 2,Site 6,stability,kcal/mol,test,-3|-1,0,1,.7,pass,pass,ok',
 'id2,Ward 2,Site 6,stability,kcal/mol,test,1,0,1,.9,unknown,fail,ok',
 'id3,Ward 3,Site 6,stability,kcal/mol,test,,0,1,,pass,pass,failed'].join('\n')
const observed=[measurements,
 'Jane Doe,Site 6,kcal/mol,T1,-2,ok',
 'Jane Doe,Site 6,kcal/mol,T2,-4,ok',
 'id2,Site 6,kJ/mol,T1,1,ok',
 'id3,Site 6,kcal/mol,T1,2,ok',
 'Unmatched record,Site 6,kcal/mol,T1,3,ok'].join('\n')

test('scaffold false matches, failures and unplanned outcomes stay separate',async()=>{
  const frozen=await freezeComparison(templates.predictions.replaceAll('pocket','scaffold'))
  const report=compare(await joinComparison(frozen,templates.observations))
  assert.equal(report.planned,3)
  assert.equal(report.usable,2)
  assert.equal(report.hits,1)
  assert.equal(report.falseMatches,1)
  assert.equal(report.missed,0)
  assert.equal(report.failures,1)
  assert.equal(report.eligible,false)
  assert.ok(Math.abs(report.brier-(.15**2+.7**2)/2)<1e-9)
  assert.deepEqual(report.bins.map(g=>g.n),[0,0,1,1])
  assert.equal(report.rows[2].code,'prediction failed')
})

test('negative energies, incompatible units and a missing baseline cannot silently change the denominator',async()=>{
  const p=await joinComparison(await freezeComparison(inputs),observed)
  const r=compare(p)
  assert.equal(r.rows[0].pred.mean,-2)
  assert.equal(r.rows[0].observed.mean,-3)
  assert.equal(r.rows[0].error,1)
  assert.equal(r.rows[0].observed.ci[0],-15.706)
  assert.equal(r.rows[1].code,'unit mismatch')
  assert.equal(r.rows[1].error,null)
  assert.equal(r.rows[2].observed.mean,2)
  assert.equal(r.rows[3].code,'unplanned case')
  assert.equal(r.usable,1)
  assert.equal(r.gain.ci,null)
  assert.equal(r.eligible,false)
  p.cases[0].baseline=null
  assert.equal(compare(p).rows[0].code,'baseline absent')
})

test('aliased CSV excludes raw case, endpoint, family, note, file path, reference and hash',async()=>{
  const p=await joinComparison(await freezeComparison(inputs),observed)
  p.cases[2].reason='Personal note'
  p.source='C:/Users/Private/record.csv'
  p.reference='patient reference'
  const bytes=comparisonCSV(compare(p))
  for(const id of ['Jane Doe','Ward','Site 6','Unmatched record','Personal note',p.reference,p.source,p.digest])
    assert.ok(!bytes.includes(id))
  assert.ok(bytes.includes('kcal/mol')&&bytes.includes('unit mismatch')&&bytes.includes('unplanned case'))
  const rows=bytes.trim().split('\r\n').map(line=>split(line,','))
  assert.equal(rows.length,5)
  assert.ok(rows.every(row=>row.length===rows[0].length))
  assert.equal(rows[1][1],rows[2][1])
  assert.notEqual(rows[1][1],rows[3][1])
})

test('mixed assay rules, duplicate repeats and changed files fail closed',async()=>{
  const p=await freezeComparison(inputs)
  await assert.rejects(joinComparison({...p,raw:p.raw+' '},observed),/changed/)
  await assert.rejects(joinComparison(p,observed.replace('T2','T1')),/repeated/)
  await assert.rejects(freezeComparison(inputs.replace('Site 6','x')),/one endpoint/)
  await assert.rejects(freezeComparison(inputs.replace(',-3|-1,',',NaN,')),/finite/)
  await assert.rejects(freezeComparison(templates.predictions.replace(',1,0,',',3,0,')),/match/)
  await assert.rejects(freezeComparison(inputs.replace(',.7,',',2,')),/probability/)
})

test('family balancing and held-out isolation prevent technical replicates counting as families',()=>{
  const p={kind:'aggregation',unit:'%',endpoint:'Heat test',tolerance:1,cases:[
    {id:'1',family:'A',baseline:0,predicted:10,observed:[10,10]},
    {id:'2',family:'A',baseline:0,predicted:10,observed:10},
    {id:'3',family:'B',baseline:0,predicted:20,observed:10},
    {id:'4',family:'C',split:'development',predicted:10,observed:10},
    {id:'5',family:'C',baseline:0,predicted:10,observed:10}
  ]}
  const r=compare(p)
  assert.equal(r.gain.n,2)
  assert.equal(r.model.mean,5)
  assert.equal(r.gain.mean,5)
  assert.equal(r.rows[4].code,'family overlap')
  assert.ok(r.holds.some(x=>x.includes('repeats')))
})

test('review control requires complete quality checks and a positive paired improvement',()=>{
  const p={kind:'binding',endpoint:'Affinity',unit:'nM',tolerance:1,local:true,cases:Array.from({length:8},(_,i)=>({
    id:String(i),family:'F'+i,baseline:20,parameters:'pass',convergence:'pass',predicted:[1,1],confidence:i===0?.1:.9,observed:i===0?[3,3]:[1,1]}))}
  assert.equal(compare(p).eligible,true)
  p.cases[0].parameters='fail'
  assert.equal(compare(p).eligible,false)
  p.cases[0].parameters='pass'
  p.cases[0].convergence='unknown'
  assert.equal(compare(p).eligible,false)
  p.cases[0].convergence='pass'
  for(const c of p.cases)c.baseline=c.observed[0]
  assert.equal(compare(p).eligible,false)
})

test('Investigator assays retain source, detection limits and original units',async()=>{
  const frozen=await freezeComparison([plan,
    'Alpha,F1,Kd,binding,nM,test,8,10,1,,pass,pass,ok',
    'Beta,F2,Kd,binding,nM,test,8,10,1,,pass,pass,ok'].join('\n'))
  const assay=['series,condition,endpoint,replicate,value,unit,qualifier,limit,source',
    'Alpha,Buffer A,Kd,1,9,nM,,1,synthetic',
    'Alpha,Buffer A,Kd,2,3,nM,<,1,synthetic',
    'Beta,Buffer A,Kd,1,2,uM,,,synthetic'].join('\n')
  const p=await joinComparison(frozen,assay),r=compare(p)
  assert.equal(p.synthetic,true)
  assert.equal(r.rows[0].observed.mean,9)
  assert.equal(r.rows[0].code,'measurement censored')
  assert.deepEqual(r.rows[1].mismatches,[{unit:'uM',value:2}])
  assert.equal(r.usable,0)
  assert.ok(!comparisonCSV(r).includes('Buffer A'))
  await assert.rejects(joinComparison(frozen,assay.replace('Buffer A','Buffer B')),/one assay condition/)
})

test('binary family intervals and paired gains remain in parameter space',()=>{
  const r=compare({kind:'aggregation',unit:'0/1',endpoint:'Class',cases:[
    {id:'a',family:'a',predicted:1,observed:0,baseline:0},
    {id:'b',family:'b',predicted:1,observed:1,baseline:0}
  ]})
  assert.ok(r.bin)
  assert.deepEqual(r.model.ci,[0,1])
  assert.deepEqual(r.baseline.ci,[0,1])
  assert.deepEqual(r.gain.ci,[-1,1])
  assert.equal(r.rows[0].result,'False positive')
})

test('published comparisons retain all outcomes and never authorize recommendations',async()=>{
  const {default:d}=await import('./comparison-study.json',{with:{type:'json'}})
  assert.deepEqual(d.panels.map(p=>p.kind).sort(),['aggregation','binding','energy','pocket','recovery','scaffold','stability'])
  for(const panel of d.panels){
    const r=compare(panel)
    assert.equal(r.eligible,false)
    assert.equal(r.rows.length,panel.cases.length)
    assert.equal(comparisonCSV(r).trim().split('\r\n').length,1+r.rows.length)
  }
})

test('a correct forecast of no recovery is a true negative, never a positive pose',()=>{
  const p={kind:'recovery',endpoint:'RMSD',unit:'binary',cases:[
    {id:'seed1',family:'development',split:'development',predicted:0,baseline:0,observed:0,confidence:.8},
    {id:'seed2',family:'A',split:'test',predicted:0,baseline:0,observed:0,confidence:.8},
    {id:'seed3',family:'A',split:'test',predicted:0,baseline:0,observed:1,confidence:.8}
  ]}
  const r=compare(p)
  assert.equal(r.usable,2)
  assert.equal(r.calibrated,2)
  assert.equal(r.grouped.length,1)
  assert.equal(r.rows[1].result,'True negative')
  assert.equal(r.rows[2].result,'False negative')
  assert.equal(r.missed,1)
  assert.equal(r.hits,1)
  assert.ok(Math.abs(r.brier-.34)<1e-10)
  assert.equal(r.bins[3].actual,.5)
  assert.ok(!r.eligible&&r.holds.some(x=>x.includes('Previously examined')))
  assert.match(comparisonCSV(r,true),/"blocked"/)
})
