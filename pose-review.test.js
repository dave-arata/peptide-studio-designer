import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {toolAPI} from './tool-api.js'
import {makeProject} from './project.js'
import {buildPeptide} from './model.js'
import {parseSDF} from './ligand.js'
import {scoreCSV} from './dock-model.js'
import {sameSearch,seedReviews,comparisonRows,comparisonCSV} from './pose-review.js'

const ligand=parseSDF(readFileSync(new URL('./examples/ethanol-test.sdf',import.meta.url),'utf8'))[0].mol
const settings={ligand,name:'Alcohol',chains:['A'],center:[0,0,0],size:[24,24,24],
  geometry:'keep',reference:true,seeds:[4,8],modes:3,exhaustiveness:1,energy_range:4}
const engine={vina_sha256:'a'.repeat(64),meeko:'0.7',rdkit:'2025.1',geometry:'keep',conformer_seed:null}
const pose=(seed,rank,symmetryRmsd,clashPairs)=>({seed,rank,mol:ligand,score:-5+rank/5,rmsd:3.8,symmetryRmsd,clashPairs})
const poses=[pose(4,1,4,0),pose(4,2,2,1),pose(4,3,1.7,0),pose(8,1,1,0),pose(8,2,4,0)]
const job={settings,id:'first',state:'Complete',engine,poses}
const model=buildPeptide('AAAAA')
const primary={job,model,label:'Control'}
function target(row,alternative=model) {
  return {model:alternative,label:'Tab · '+row.id,list:async()=>({jobs:[row]}),
    result:async id=>{assert.equal(row.id,id);return row}}
}

test('same name cannot substitute for the exact submitted ligand and all protocol fields',()=>{
  const reversed=Object.fromEntries(Object.entries(settings).reverse())
  assert.ok(sameSearch(settings,{...reversed,flex:[]}))
  assert.ok(sameSearch(settings,{...settings,scoring:'vina'}))
  for(const changed of [{ligand:ligand.replace('1.3853','1.3854')},{flex:['A:3']},
      {scoring:'vinardo'},{seeds:[4,1]},{reference:false},{geometry:'generate'},{chains:['B']},{energy_range:5},
      {center:[0,0,.1]},{exhaustiveness:8},{size:[20,24,24]},{modes:4},{other:'new method'}]){
    assert.equal(sameSearch(settings,{...settings,...changed}),false)
  }
})

test('Vinardo results stay separate across receptors and CSV exports',()=>{
  const alt={...job,settings:{...settings,scoring:'vinardo'}}
  const row=job=>({job,runs:seedReviews(job),label:'Control'})
  assert.match(comparisonCSV({rows:[row(alt)],excluded:[]}),/vinardo_score_kcal_mol/)
  assert.throws(()=>comparisonCSV({rows:[row(job),row(alt)],excluded:[]}),/one scoring function/)
})
test('Fixed Vinardo reorders within each seed while keeping original Vina pose numbers and separate CSV columns',()=>{
  const rescore='vinardo-fixed-v1'
  const fixed={...job,settings:{...settings,rescore},engine:{...engine,rescore,score_method:'vina'},
    poses:job.poses.map((p,i)=>({...p,pdbqtSha256:'5'.repeat(64),vinardoScore:[-2,-3,-3,-4,-3][i],vinardoRank:[3,1,2,1,2][i]}))}
  const runs=seedReviews(fixed)
  assert.deepEqual(runs[0].list.map(p=>p.rank),[1,2,3])
  assert.deepEqual(runs[0].list.map(p=>p.vinardoRank),[3,1,2])
  assert.equal(sameSearch(settings,fixed.settings),false)
  const rows=[{job:fixed,runs,label:'Control'}]
  for(const csv of [scoreCSV(fixed),comparisonCSV({rows,excluded:[]})]){
    assert.match(csv,/fixed_vinardo_kcal_mol/)
    assert.match(csv,/vina_score_kcal_mol/)
    assert.match(csv,/"vinardo-fixed-v1","-2","3","-2"/)
  }
  assert.throws(()=>comparisonCSV({rows:[...rows,{job}],excluded:[]}),/rescoring/)
  for(const alter of [f=>f.poses[1].vinardoRank=2,f=>delete f.poses[0].vinardoScore,f=>delete f.engine.rescore,
    f=>f.settings.flex=['A:3'],f=>f.poses[1].pdbqtSha256='X']){
    const changed=structuredClone(fixed)
    alter(changed)
    assert.throws(()=>seedReviews(changed))
  }
})

test('first recovery and first clash-free recovery are independent within each seed',()=>{
  const rows=seedReviews({...job,poses:poses.toReversed()})
  assert.deepEqual(rows.map(r=>[r.seed,r.first,r.clear]),[[4,2,3],[8,1,1]])
  const clashed=seedReviews({...job,poses:poses.map(p=>({...p,clashPairs:1}))})
  assert.equal(clashed[1].first,1)
  assert.equal(clashed[1].clear,'none')
  const legacy=poses.map(({clashPairs,...p})=>p)
  assert.equal(seedReviews({...job,poses:legacy})[0].clear,'unknown')
  const warning={...poses[0],rmsd:1,symmetryRmsd:undefined,symmetryWarning:'ambiguous'}
  assert.equal(seedReviews({...job,poses:[warning,...poses.slice(1)]})[0].first,'unknown')
  assert.equal(seedReviews({...job,settings:{...settings,reference:false}})[0].first,'off')
})

test('reject gaps, duplicates, wrong seeds, missing groups and malformed counts',()=>{
  for(const data of [poses.slice(1),poses.slice(0,3),[...poses,poses[3]],[...poses,pose(12,1,1,0)],
      [pose(4,1,NaN,0),...poses.slice(1)],[pose(4,1,1,-2),...poses.slice(1)]])
    assert.throws(()=>seedReviews({...job,poses:data}))
})

test('only compare distinct completed jobs in-frame with matching engines and snapshots',async()=>{
  const second={...job,id:'second'}
  const shifted=dx=>({...model,atoms:model.atoms.map(a=>({...a,x:a.x+dx}))})
  const changed=target({...job,id:'changed'})
  changed.result=async()=>({...job,id:'changed',settings:{...settings,chains:['B']}})
  const review=await comparisonRows(primary,[target(second,shifted(.4)),target(second),
    target({...job,id:'misaligned'},shifted(4)),target({...job,id:'held',state:'Held'}),
    target({...job,id:'other',engine:{...engine,meeko:'0.8'}}),
    target({...job,id:'different',settings:{...settings,seeds:[8]}}),changed])
  assert.deepEqual(review.rows.map(x=>x.job.id),['first','second'])
  assert.ok(Math.abs(review.rows[1].fit.rmsd-.4)<1e-10)
  assert.equal(review.excluded.length,6)
  const report=comparisonCSV(review).trim().split('\r\n')
  assert.equal(report.length,1+2*poses.length+6)
  assert.ok(report.every(line=>line.split('","').length===report[0].split('","').length))
  assert.match(report[2],/"1","2","3"/)
  assert.ok(report[2].endsWith('"held"'))
  assert.match(scoreCSV(job),/clash_pairs_lt_2_A/)
  assert.doesNotMatch(report.join(''),/V2000/)
})

test('stop a stale comparison before requesting more jobs',async()=>{
  const source=target(job)
  let open=true
  source.list=async()=>{open=false;return {jobs:[]}}
  assert.equal(await comparisonRows(primary,[source,target(job)],{current:()=>open}),null)
})

test('secondary result uses its own frozen PDB and rejects a revision change during readback',async()=>{
  const doc=makeProject({kind:'sequence',sequence:'AAAA'})
  const alt=makeProject({kind:'sequence',sequence:'AAAV'})
  const calls=[]
  const io={async compute(kind,data){
    assert.equal(kind,'docking')
    calls.push(data)
    if(data.action==='result')alt.cursor++
    return {jobs:[]}
  }}
  const api=toolAPI(doc,io,()=>doc,()=>{},[doc,alt])
  const [other]=api.receptors()
  await api.dock('list')
  await other.list()
  await assert.rejects(other.result('second'),/receptor changed/)
  assert.notEqual(calls[0].lineage,calls[1].lineage)
  assert.notEqual(calls[0].pdb,calls[1].pdb)
  assert.equal(calls[1].pdb,calls[2].pdb)
  assert.equal(calls[2].job,'second')
})
