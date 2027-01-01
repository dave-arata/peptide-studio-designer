import test from 'node:test'
import assert from 'node:assert/strict'
import reference from './recovery-reference.json' with {type:'json'}
import {diagnostics,diagnosticsCSV} from './recovery-diagnostics.js'

function recompute(c){
  const planned=c.attempts.length
  const failed=c.attempts.filter(a=>!!a.reason).length
  const hits=c.attempts.filter(a=>a.poses[0]?.rmsd<=2).length
  const distances=c.attempts.flatMap(a=>a.poses.map(p=>p.rmsd))
  const z=1.959963984540054,p=hits/planned,d=1+z*z/planned
  const m=(p+z*z/(2*planned))/d,h=z*Math.sqrt(p*(1-p)/planned+z*z/(4*planned*planned))/d
  c.summary={planned,failed,hits,best:distances.length?Math.min(...distances):null,interval:[Math.max(0,m-h),Math.min(1,m+h)]}
}

test('Frozen panel keeps evaluation tracks and splits separate, counts retained poses only',()=>{
  const before=JSON.stringify(reference),summary=diagnostics(reference)
  assert.equal(summary.cases.length,7)
  assert.deepEqual(summary.groups.map(g=>[g.track,g.split,g.targets,g.planned,g.top1,g.top5,g.any,g.noPose,g.search,g.ranking]),[
    ['antibody','development',1,3,0,0,0,0,3,0],
    ['antibody','test',2,6,0,0,0,0,6,0],
    ['ligand','development',2,6,0,1,1,0,5,1],
    ['ligand','test',2,6,0,0,0,0,6,0]
  ])
  const x=summary.cases.find(c=>c.code==='3PTB')
  assert.equal(x.attempts[0].seed,127)
  assert.equal(x.attempts[0].status,'ranking')
  assert.equal(x.attempts[0].firstHit,5)
  assert.equal(x.attempts[0].best,1.84185)
  assert.ok(x.transfer<2&&x.top1===0)
  assert.ok(summary.groups.every(g=>g.top1+g.noPose+g.search+g.ranking===g.planned))
  assert.equal(JSON.stringify(reference),before)
})

test('Repeated first-ranked hits on one complex count as a single target and the cutoff is inclusive',()=>{
  const report=structuredClone(reference),c=report.rows[1]
  c.attempts.forEach(a=>{a.poses[0].rmsd=2;a.poses[1].rmsd=1})
  recompute(c)
  const {groups,cases}=diagnostics(report)
  const g=groups.find(g=>g.track===c.track&&g.split===c.split)
  assert.equal(g.targets,2)
  assert.equal(g.targetsTop1,1)
  assert.equal(g.targetsTop5,1)
  assert.equal(g.targetsAny,1)
  assert.equal(g.top1,3)
  assert.equal(g.ranking,0)
  assert.equal(cases[1].attempts[0].firstHit,1)
  assert.equal(cases[1].attempts[0].bestRank,2)
})

test('Missing predictions and reference alignment failures remain in the denominator',()=>{
  const r=structuredClone(reference),a=r.rows[1],b=r.rows[2]
  Object.assign(a.attempts[0],{poses:[],unassigned:[],reason:'=missing output'})
  b.reason='Reference alignment unavailable.'
  b.transfer=null
  b.attempts.forEach(x=>Object.assign(x,{poses:[],unassigned:[],reason:b.reason}))
  recompute(a);recompute(b)
  const {groups,cases}=diagnostics(r),g=groups.find(g=>g.track===a.track&&g.split===a.split)
  assert.deepEqual([g.planned,g.usable,g.noPose,g.missing,g.search,g.ranking],[6,2,4,1,2,0])
  assert.ok(cases[1].attempts[0].missing)
  assert.ok(cases[2].attempts.every(s=>s.status==='noPose'&&!s.missing&&s.best===null&&s.firstHit===null))
  assert.ok(diagnosticsCSV(r).includes("'=missing output"))
})

test('A dropped seed, duplicate trial or optimistic summary cannot produce an accepted diagnostic',()=>{
  for(const alter of [
    r=>r.rows[0].attempts.pop(),
    r=>r.rows[0].attempts[0].unassigned.push(1),
    r=>r.rows[0].summary.hits++
  ]){
    const r=structuredClone(reference)
    alter(r)
    assert.throws(()=>diagnostics(r))
    assert.throws(()=>diagnosticsCSV(r))
  }
})

test('CSV distinguishes scope, seed rank, control and source checksums',()=>{
  const [header,...rows]=diagnosticsCSV(reference).trim().split('\r\n').map(s=>s.slice(1,-1).split('","'))
  assert.ok(rows.every(r=>r.length===header.length))
  assert.deepEqual(['group','complex','seed'].map(k=>rows.filter(r=>r[0]===k).length),[4,7,21])
  const row=rows.find(r=>r[0]==='seed'&&r[4]==='3PTB'&&r[7]==='127')
  assert.equal(row[header.indexOf('first_hit_rank')],'5')
  assert.equal(row[header.indexOf('status')],'ranking')
  assert.equal(row[header.indexOf('transfer_control_A')],'0.07343')
  assert.deepEqual(row.slice(-2),[reference.panelHash,reference.predictionHash])
})
