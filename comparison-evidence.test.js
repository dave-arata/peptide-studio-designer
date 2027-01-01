import {test} from 'node:test'
import assert from 'node:assert/strict'
import study from './comparison-study.json' with {type:'json'}
import {compare,comparisonCSV,evidenceInventory,inventoryCSV} from './comparison-model.js'
import {split} from './assays.js'

const records=raw=>{
  const [header,...rows]=raw.trim().split('\r\n').map(line=>split(line,','))
  return rows.map(row=>{
    assert.equal(row.length,header.length)
    return Object.fromEntries(header.map((name,i)=>[name,row[i]]))
  })
}
const panel=kind=>study.panels.find(p=>p.kind===kind)

test('the seven reference panels keep all planned and development cases distinct',()=>{
  const rows=evidenceInventory(study.panels)
  assert.deepEqual(rows.map(x=>[x.kind,x.usable,x.planned,x.development,x.families]),[
    ['stability',8,8,0,1],['energy',3,3,0,1],['aggregation',9,9,0,9],['binding',3,10,0,1],
    ['pocket',8,8,9,2],['scaffold',8,8,8,2],['recovery',12,12,9,4]
  ])
  for(const x of rows){
    assert.ok(x.context.method)
    assert.ok(x.holds.length)
    assert.equal(x.planned+x.development+x.unplanned,study.panels[x.index].cases.length)
    assert.equal(x.repeatedOutcomes,0)
    assert.equal(x.repeatedPredictions,0)
  }
  const [stability,coupling]=rows
  assert.deepEqual(stability.parameters,{pass:0,fail:0,unknown:8})
  assert.deepEqual(coupling.convergence,{pass:0,fail:0,unknown:3})
  assert.equal(coupling.hits,3)
  assert.ok(coupling.model>coupling.baseline)
  assert.match(coupling.context.endpoint,/278 K/)
  assert.match(coupling.context.method,/303 K/)
})

test('the reference cross-assay panel retains missing assays without fabricating failed predictions or values',()=>{
  const p=panel('binding'),r=compare(p)
  assert.ok(r.context.crossAssay)
  assert.equal(r.failures,0)
  assert.equal(r.usable,3)
  assert.equal(r.eligible,false)
  const excluded=r.rows.filter(x=>x.code)
  assert.equal(excluded.length,7)
  assert.ok(excluded.every(x=>x.error===null&&x.hit===null&&x.pred.mean===null))
  const rows=records(comparisonCSV(r))
  assert.equal(rows.filter(x=>x.outcome==='Non-binder'&&!x.observation_mean&&!x.prediction).length,6)
  assert.equal(rows.find(x=>x.outcome==='SPR unavailable').observation_mean,'53.4')
  assert.ok(rows.every(x=>x.split==='reference'&&x.review==='blocked'&&x.predictions_failed==='0'))
  assert.deepEqual(rows.map(x=>x.case_alias),Array.from({length:10},(_,i)=>'C'+(i+1)))
  const [summary]=evidenceInventory([p])
  assert.equal(summary.parameters,null)
  assert.equal(summary.convergence,null)
  assert.equal(summary.nonbinders,6)
  assert.equal(summary.missingSPR,1)
})

test('recovery class forecasts stay separate from observed pose recovery and chemical endpoints',()=>{
  const rows=records(inventoryCSV(study.panels))
  assert.equal(rows.length,7)
  assert.ok(rows.every(x=>x.review_gate==='blocked'&&x.holds))
  const r=rows.find(x=>x.comparison==='Pose recovery')
  assert.equal(r.compared,'12')
  assert.equal(r.poses_recovered,'2')
  assert.equal(r.within_tolerance_or_correct,'10')
  assert.equal(r.brier,'0.145')
  assert.ok(rows.every(x=>x===r||x.poses_recovered===''))
  assert.equal(rows.find(x=>x.comparison==='Binding change').parameter_flags_unknown,'')
  assert.equal(rows.find(x=>x.comparison==='Residue energy').parameter_flags_unknown,'3')
})

test('local user data and source labels never inherit the published assay interpretation or leak into the overview export',()=>{
  const reference=panel('binding')
  const p={...reference,local:true,cases:[
    {id:'PRIVATE case',family:'PRIVATE family',predicted:null,reason:'Non-binder by thermophoresis'},
    {id:'PRIVATE measured',family:'PRIVATE family',predicted:[2,3],observed:[4,5],parameters:'pass',convergence:'fail',baseline:0}
  ]}
  const [row]=evidenceInventory([p])
  assert.equal(row.context,undefined)
  assert.equal(row.failures,1)
  assert.equal(row.nonbinders,0)
  assert.equal(row.repeatedPredictions,1)
  assert.equal(row.repeatedOutcomes,1)
  assert.equal(row.parameters.pass,1)
  assert.equal(row.convergence.fail,1)
  const raw=inventoryCSV([{...p,endpoint:'PRIVATE endpoint',unit:'PRIVATE unit',source:'PRIVATE assay',synthetic:true}])
  assert.doesNotMatch(raw,/PRIVATE|Non-binder by thermophoresis|https:/)
  const [exported]=records(raw)
  assert.equal(exported.unit,'unit withheld')
  assert.equal(exported.source,'Synthetic')
  assert.equal(exported.review_gate,'blocked')
  assert.equal(exported.convergence_flags_fail,'1')
})
