import test from 'node:test'
import assert from 'node:assert/strict'
import {entry,checkedCase,checkCases,freezePlan,restorePlan,keyFor,taskFor,interval,audit,auditCSV,paired,preparePanel} from './evaluation-plan.js'

const hash=n=>Number(n).toString(16).padStart(64,'0')
function source(n){
  return {sequence:'A'.repeat(4+n),smiles:'C'.repeat(2+n),heavyAtoms:n+2,sequenceSha256:hash(n*10+1),smilesSha256:hash(n*10+2),
    rdkit:'1.2.3',scaffoldSha256:hash(n*10+3),referenceInputs:{proteinSha256:hash(n*10+4),ligandSha256:hash(n*10+5)},
    evaluation:{inputSha256:hash(n*10+6),release:'1.0',runner:hash(77),weights:hash(78)}}
}
const pick=(n,options={})=>entry({code:'case'+n,family:'fam'+n,series:'set'+n,training:'Unknown',reason:'',role:n?'Held out':'Development',...options},checkedCase(source(n)))
const draft=()=>({rows:[pick(0),pick(1),pick(2),entry({code:'bad',role:'Excluded',reason:'Invalid ligand'})],platform:'CPU',seed:149,scope:'Independent targets · offline fixtures'})
test('a reviewed plan reopens with identifiers and no model inputs',async()=>{
  const frozen=await freezePlan(draft()),raw=JSON.stringify(frozen)
  assert.deepEqual(await restorePlan(raw),frozen)
  assert.ok(!raw.includes('AAAA')&&!raw.includes('referenceProtein'))
  for(const changed of [raw.replace('149,','150,'),raw.replace('case2','other'),raw.replace('cutoff":2','cutoff":3')])
    await assert.rejects(restorePlan(changed))
  await assert.rejects(freezePlan({...draft(),rows:[pick(1)]}))
  await assert.rejects(freezePlan({...draft(),platform:'unknown'}))
})
test('guard against development overlap, shared held-out families and reused targets',()=>{
  for(const field of ['sequence','ligand','scaffold','proteinRef','ligandRef']){
    const [a,b]=draft().rows;b.key[field]=a.key[field]
    assert.throws(()=>checkCases([a,b]),/overlaps/)
  }
  assert.throws(()=>checkCases([pick(1),pick(2,{family:'FAM1'})]),/overlaps/)
  assert.throws(()=>checkCases([pick(0),pick(2,{series:'SET0'})]),/overlaps/)
  assert.throws(()=>pick(1,{training:'Known overlap'}))
  assert.throws(()=>pick(1,{training:'Possible'}))
  assert.throws(()=>entry({role:'Excluded',code:'test',reason:''}))
  const [a,b]=draft().rows
  a.key.scaffold=b.key.scaffold='acyclic'
  assert.equal(checkCases([a,b],true).length,2)
})
test('tagged tasks require matching reviewed inputs and override single-arm settings',async()=>{
  const plan=await freezePlan(draft()),r=plan.protocol.rows[1],info=source(1)
  const checked={...info,physics:'With potentials',referenceProtein:'test.pdb',referenceLigand:'test.sdf'}
  const task=taskFor(plan,r,checked,info)
  assert.equal(task.physics,paired)
  assert.equal(task.samples,1)
  assert.equal(task.planKey,plan.sha256+'.02.'+info.evaluation.inputSha256)
  assert.throws(()=>taskFor(plan,plan.protocol.rows[0],checked,info))
  assert.throws(()=>taskFor(plan,r,checked,source(2)))
  assert.throws(()=>taskFor(plan,r,{...checked,smiles:'C'},info))
})
async function example(){
  const plan=await freezePlan(draft()),p=plan.protocol,info=source(1)
  const jobs=p.rows.slice(1,3).map((r,i)=>({id:(i+1).toString().repeat(32),state:'Complete',key:keyFor(plan,r),created:p.created/1000+1}))
  const model=(tag,error)=>({tag:'complex_'+tag,sha256:hash(90),units:'angstrom',clashes:0,
    reference:{alignment:'All receptor Cα',cutoff:2,rmsd:error,recovered:error<=2,fit:.2,contacts:4,retained:3,transferClashes:0}})
  const report={study:'Predict complex',engine:'Boltz-2',platform:'CPU',seed:149,samples:1,arms:['plain','potentials'],
    alignment:'Single sequence, no MSA or templates',release:'1.0',expectedWeightsSha256:hash(78),runnerSha256:hash(77),
    planKey:jobs[0].key,physics:paired,elapsedSeconds:123,referenceInputs:info.referenceInputs,
    records:{complex_plain:hash(90),complex_potentials:hash(90)},
    direct:{...info,models:{plain:model('plain',2.18),potentials:model('potentials',2)}}}
  const read=async({id})=>id?{id,report,sha256:hash(88)}:{jobs}
  return {plan,jobs,report,read}
}
test('panel review checks active rows, keeps exclusions, and reconnects only the exact frozen register',async()=>{
  const original=draft(),plan=await freezePlan(original),calls=[]
  const panel={name:'sample.pspanel',scope:original.scope,sha256:hash(120),rows:original.rows.map(({key,...r},n)=>{
    if(!key)return r
    return {...r,checked:{sequence:source(n).sequence,smiles:source(n).smiles,chain:'A',referenceProtein:'a.pdb',referenceLigand:'a.sdf'}}
  })}
  const preview=async c=>source(c.sequence.length-4)
  const ready=await preparePanel(panel,preview,plan,(code,i,n)=>calls.push([code,i,n]))
  assert.equal(ready.inputs.size,2)
  assert.deepEqual(ready.rows,original.rows)
  assert.deepEqual(calls.at(-1),['case2',3,3])
  const swapped=structuredClone(panel)
  swapped.rows[1].training='Possible'
  swapped.rows[1].reason='Review'
  await assert.rejects(preparePanel(swapped,preview,plan),/register/)
  await assert.rejects(preparePanel(panel,async c=>({...await preview(c),warnings:['stereo']})),/case0/)
  await assert.rejects(preparePanel(panel,async c=>({...await preview(c),sequence:'BAD'})),/sequence/)
  const duplicate=structuredClone(panel)
  duplicate.rows[1].checked=duplicate.rows[2].checked
  await assert.rejects(preparePanel(duplicate,preview),/overlaps/)
})
test('interrupted nonresumable pairs remain final misses and never get replaced',async()=>{
  const {plan,jobs,read}=await example()
  jobs[0].state='Interrupted'
  jobs.push({...jobs[0],state:'Complete',id:'e'.repeat(32),created:jobs[0].created+5})
  const r=await audit(plan,read)
  assert.equal(r.pending,0)
  assert.equal(r.rows[0].attempts.length,2)
  assert.equal(r.rows[0].plain.status,'Interrupted')
  assert.equal(r.rows[0].potentials.hit,false)
})
test('whole-receptor cutoff uses unrounded values and retains missing targets',async()=>{
  const {plan,jobs,read}=await example()
  jobs.pop()
  const results=await audit(plan,read)
  assert.equal(results.rows[0].plain.hit,false)
  assert.equal(results.rows[0].potentials.hit,true)
  assert.equal(results.gained,1)
  assert.equal(results.pending,1)
  assert.equal(results.stats.potentials.n,2)
  const csv=auditCSV(plan,results)
  assert.match(csv,/Not submitted/)
  assert.match(csv,/Invalid ligand/)
  assert.equal(csv.trim().split('\n').length,7)
  assert.ok(Math.abs(interval(1,2)[0]-.094531)<1e-5)
})
test('reject duplicate task IDs and unknown plan keys instead of hiding history',async()=>{
  const {plan,jobs,read}=await example()
  const second=jobs[1]
  jobs[1]={...second,id:jobs[0].id}
  await assert.rejects(audit(plan,read),/duplicate/)
  jobs[1]={...second,key:plan.sha256+'.99.'+'b'.repeat(64)}
  await assert.rejects(audit(plan,read),/register/)
})
test('never promote a retry or remove a failed target',async()=>{
  const {plan,jobs,read}=await example()
  jobs.push({...jobs[0],id:'f'.repeat(32),created:jobs[0].created-0.5,state:'Failed'})
  jobs[1].state='Cancelled'
  const results=await audit(plan,read)
  assert.equal(results.pending,0)
  assert.equal(results.rows[0].state,'Failed')
  assert.equal(results.rows[0].attempts.length,2)
  assert.equal(results.stats.potentials.hits,0)
  assert.match(auditCSV(plan,results),/11111111111111111111111111111111 Complete/)
})
test('changed outputs or protocol and missing arms remain in the audit',async()=>{
  const {plan,jobs,report,read}=await example()
  delete report.direct.models.plain
  assert.equal((await audit(plan,read)).rows[0].plain.status,'Missing prediction')
  report.direct.models.potentials.reference.rmsd=2.001
  assert.equal((await audit(plan,read)).rows[0].potentials.hit,false)
  report.seed=888
  assert.equal((await audit(plan,read)).rows[0].state,'Unverified')
  report.seed=149
  jobs[0].created=123
  assert.match((await audit(plan,read)).rows[0].plain.status,/predates/)
  const altered=async req=>{if(req.id)throw Error('Changed SHA');return read(req)}
  assert.equal((await audit(plan,altered)).rows[1].plain.status,'Changed SHA')
})
