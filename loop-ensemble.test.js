import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {buildPeptide,toPDB} from './model.js'
import {makeProject,change,goTo,serialize,restore} from './project.js'
import {loopRegions,rangeName,loopSettings,checkedLoops,checkedRuns,seedSpread,enhanced,classic,longLoop,
  predictionEdit,applyLoop,loopCSV,consensus,rankedRows} from './loop-ensemble.js'

const sequence='GASLGTFG',ids=[1,2,3,4]
const xyz=a=>[a.x,a.y,a.z]
const fixture=file=>readFileSync(new URL('./examples/'+file,import.meta.url),'utf8')
const atoms=(m,i)=>m.residues[i].atoms.map(a=>m.atoms[a])

// Two synthetic geometries for testing result readback, independent of the
// prediction worker. Rotate the internal sites about the line between the
// first N and last C, keeping both terminal peptide bond lengths unchanged.
function jobFor(m,angles=[.15,-.6]){
  const settings=loopSettings(m,ids)
  const digest=createHash('sha256').update(toPDB(m)).digest('hex')
  const first=xyz(atoms(m,ids[0]).find(a=>a.name==='N'))
  const last=xyz(atoms(m,ids.at(-1)).find(a=>a.name==='C'))
  const axis=last.map((x,i)=>x-first[i])
  const u=axis.map(x=>x/Math.hypot(...axis))
  function position(a,angle){
    const v=xyz(a).map((x,i)=>x-first[i])
    const dot=u.reduce((s,x,i)=>s+x*v[i],0)
    return v.map((x,i)=>{
      const j=(i+1)%3,k=(i+2)%3
      return first[i]+Math.cos(angle)*x+Math.sin(angle)*(u[j]*v[k]-u[k]*v[j])+(1-Math.cos(angle))*dot*u[i]
    })
  }
  const models=angles.map((angle,i)=>({closure:.002,clashes:i,score:i+1,
    sites:ids.map(ri=>({ri,positions:Object.fromEntries(atoms(m,ri).map(a=>[a.name,position(a,angle)]))}))}))
  return {id:'test-queue-job',kind:'loops',revision:0,state:'Complete',digest,settings,
    payload:{method:'anchored-loop-v1',units:'angstrom',digest,settings:structuredClone(settings),models}}
}

// Three successful runs with rank-1 geometries A, B, A and two failed
// searches. Starting at the largest seed also exercises a run with seed zero.
function multiJobFor(m,angles){
  const job=jobFor(m,angles),p=job.payload
  job.settings=loopSettings(m,ids,128,5,2147483647,{method:enhanced,repeats:5})
  p.settings=structuredClone(job.settings)
  p.method=enhanced
  p.runs=structuredClone([
    {seed:2147483647,models:[],error:'No closure.'},
    {seed:0,models:p.models,error:''},
    {seed:1,models:[p.models[1]],error:''},
    {seed:2,models:[],error:'No closure.'},
    {seed:3,models:[p.models[0]],error:''}
  ])
  return job
}

// Seed 0 contains A and B, seed 1 has B, seed 3 has A. Each model thus has
// one exact match and one distant match in the other successful runs.
function rankedJobFor(m){
  const job=multiJobFor(m,[.15,-2.4])
  job.settings.ranking=job.payload.settings.ranking=consensus
  const [a,b]=job.payload.models
  const delta=a.sites.flatMap((s,i)=>s.positions.CA.map((x,k)=>x-b.sites[i].positions.CA[k]))
  const between=Math.hypot(...delta)/Math.sqrt(ids.length)
  assert.ok(between>2)
  const distance=between/Math.SQRT2
  // Deliberately choose a second-ranked model and tie the two trailing scores.
  job.payload.ranking=[[0,2,1],[3,1,2],[0,1,3],[1,1,3]].map(([seed,rank,score])=>
    ({seed,rank,score,support:1,distance}))
  return job
}

test('long-loop plans preserve seed provenance, original ordinals and distinct method on replay',()=>{
  const doc=makeProject({kind:'sequence',sequence,shape:'helix'}),m=doc.model
  const job=multiJobFor(m)
  job.settings=loopSettings(m,ids,128,5,2147483647,{method:longLoop,repeats:5})
  assert.throws(()=>checkedRuns(job,m))
  job.payload.settings=structuredClone(job.settings)
  job.payload.method=longLoop
  const row=checkedRuns(job,m)[1].rows[1]
  change(doc,predictionEdit(job,row))
  const restored=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.match(toPDB(restored.model),/ANCHORED-LOOP-V3 STARTS 128 BASE SEED 2147483647 RUNS 5/)
  assert.match(toPDB(restored.model),/MODEL 2 SEED 0/)
  assert.equal(loopSettings(m,ids,128,5,13,{method:longLoop,repeats:3,ranking:consensus}).ranking,consensus)
})

test('region picker prioritizes the workbench, deduplicates selections and labels all six Fab loops',()=>{
  const doc=makeProject({kind:'pdb',text:fixture('1FDL.pdb')},{example:'antibody'})
  const cache=JSON.parse(fixture('fab-domains.json'))
  const regions=loopRegions(doc,cache)
  assert.deepEqual(regions.map(r=>r.ids.length),[8,7,10,6,3,9])
  assert.equal(regions[0].label,'Heavy CDR1 · H 26–33')
  assert.equal(regions[5].label,'Light CDR3 · L 89–97')
  doc.options.marked=regions[5].ids.slice().reverse()
  const preset=loopRegions(doc,cache,{name:'Current loop',ids:regions[5].ids})
  assert.equal(preset[0].label,'Current loop · L 89–97')
  assert.equal(preset.length,6)
  doc.options.marked=[3,2,1]
  doc.roles.H.numberingStale=true
  const manual=loopRegions(doc)
  assert.ok(manual.every(r=>!r.label.startsWith('Heavy')))
  assert.deepEqual(manual.at(-1).ids,[1,2,3])
  doc.model.residues[1].icode='A'
  assert.equal(rangeName(doc.model,[1,2,3]),'L 2A–4')
})

test('defaults, bounds, fresh ideal templates and indexing do not depend on the observed conformation',()=>{
  const m=buildPeptide(sequence)
  const options=loopSettings(m,ids)
  const {sites,...controls}=options
  assert.deepEqual(controls,{attempts:128,keep:5,seed:13})
  assert.deepEqual(sites.map(s=>s.ri),ids)
  assert.deepEqual(sites[0].atoms.map(a=>a.name),['N','CA','C','O','CB'])
  const ideal=buildPeptide('GAG')
  assert.deepEqual(sites[0].atoms.map(xyz),atoms(ideal,1).map(a=>xyz(a).map(n=>+n.toFixed(3))))
  assert.deepEqual(loopSettings(buildPeptide(sequence,'strand'),ids),options)
  sites[0].atoms[0].x=999
  assert.notEqual(loopSettings(m,ids).sites[0].atoms[0].x,999)
  assert.equal(loopSettings(m,ids,4096,20,2147483647).seed,2147483647)
  assert.equal(loopSettings(m,[1,2],16,1,0).seed,0)
  for(const args of [[15,1,0],[4097,2,1],[16,17,1],[20,0,1],[32,21,2],[32,1,-1],[32,1,2**31],[32,1,1.1]])
    assert.throws(()=>loopSettings(m,ids,...args))
})

test('reject gaps, noninternal sites, alternate atoms, missing side chains and broken anchors',()=>{
  for(const range of [[1],[0,1],[2,1],[1,3],[6,7],[1,1],[1,1.5],Array.from({length:19},(_,i)=>i+1)])
    assert.throws(()=>loopSettings(buildPeptide(sequence),range))
  for(const damage of [
    m=>{m.residues[2].chain='B'},
    m=>{m.residues[5].segment++},
    m=>{atoms(m,0)[0].altloc='A'},
    m=>{atoms(m,5)[0].occupancy=0},
    m=>{atoms(m,1)[0].x+=10},
    m=>m.residues[2].atoms.pop()
  ]){
    const m=buildPeptide(sequence)
    damage(m)
    assert.throws(()=>loopSettings(m,ids))
  }
})

test('completed ensemble readback computes displacements, pair separation and per-site CSV provenance',()=>{
  const m=buildPeptide(sequence),job=jobFor(m),rows=checkedLoops(job,m)
  assert.deepEqual(rows.map(r=>r.rank),[1,2])
  assert.equal(rows[0].fromFirst,0)
  assert.ok(rows[1].fromFirst>.5)
  assert.ok(rows[0].ca>0&&rows[1].ca>rows[0].ca)
  const d=ids.map((ri,i)=>{
    const parent=xyz(atoms(m,ri).find(a=>a.name==='CA'))
    const point=job.payload.models[1].sites[i].positions.CA
    return Math.hypot(...point.map((x,k)=>x-parent[k]))
  })
  assert.deepEqual(rows[1].perSite.map(s=>s.ca),d)
  assert.ok(Math.abs(rows[1].ca-Math.hypot(...d)/d.length**.5)<1e-10)
  const report=loopCSV(job,m,rows).trim().split(/\r?\n/)
  assert.match(report[0],/CA_RMSD_to_first_A/)
  assert.equal(report.length,1+ids.length*2)
  assert.ok(report.slice(1).every(line=>line.includes(job.digest)&&line.includes(job.id)))
})

test('mismatched job identity, settings, parent sequence or damaged model cannot be reviewed',()=>{
  const m=buildPeptide(sequence),original=jobFor(m)
  for(const tamper of [
    j=>{j.kind='variants'},j=>{j.state='Running'},j=>{j.digest='a'.repeat(64)},
    j=>{j.payload.units='nm'},j=>{j.payload.method='unknown'},j=>{j.payload.settings.seed++},
    j=>{j.settings.sites[0].atoms[0].x=j.payload.settings.sites[0].atoms[0].x=82},
    j=>{j.payload.models[0].closure=.06},j=>{j.payload.models[0].clashes=-1},
    j=>{j.payload.models[0].sites[0].ri=0},j=>{j.payload.models[0].sites.pop()},
    j=>{j.payload.models[1].sites[0].positions.N[0]+=10},
    j=>{j.payload.models[0].sites[1].positions.CA[1]=NaN},
    j=>{delete j.payload.models[1].sites[0].positions.CB},
    j=>j.payload.models.reverse()
  ]){
    const job=structuredClone(original)
    tamper(job)
    assert.throws(()=>checkedLoops(job,m))
  }
  assert.throws(()=>checkedLoops(original,buildPeptide('GGSLGTFG')),/sequence|template/)
})

test('prediction is an independent reversible project edit with fixed neighbors and checked replay',()=>{
  const doc=makeProject({kind:'sequence',sequence,shape:'helix'})
  const parent=doc.model,before=toPDB(parent),job=jobFor(parent)
  const edit=predictionEdit(job,checkedLoops(job,parent)[1])
  job.payload.models[1].sites[0].positions.CA[0]+=50
  const preview=applyLoop(parent,edit)
  assert.equal(toPDB(parent),before)
  change(doc,edit)
  assert.equal(doc.reference,parent)
  assert.deepEqual(doc.model.atoms,preview.atoms)
  assert.match(doc.history[0].summary,/Predicted loop.*model 2.*seed 13/)
  assert.match(toPDB(doc.model),/REMARK 999 PREDICTED LOOP A 2-5 MODEL 2 SEED 13/)
  for(const [i,a] of doc.model.atoms.entries()){
    if(!ids.includes(a.ri))assert.deepEqual(a,parent.atoms[i])
    else assert.deepEqual(xyz(a),edit.candidate.sites[ids.indexOf(a.ri)].positions[a.name])
  }
  const saved=JSON.parse(JSON.stringify(serialize(doc)))
  const restored=restore(saved)
  assert.equal(toPDB(restored.model),toPDB(preview))
  goTo(restored,0)
  assert.equal(toPDB(restored.model),before)
  goTo(restored,1)
  assert.equal(toPDB(restored.model),toPDB(preview))
  for(const damage of [e=>{e.rank=0},e=>{e.digest=''},e=>{e.candidate.sites[1].positions.O[1]+=20}]){
    const bad=structuredClone(saved)
    damage(bad.history[0])
    assert.throws(()=>restore(bad))
  }
})

test('enhanced plans share a start budget and preserve classic single-seed readback',()=>{
  const m=buildPeptide(sequence),classicJob=jobFor(m)
  assert.deepEqual(loopSettings(m,ids,128,5,13,{method:classic,repeats:1}),classicJob.settings)
  const legacy=checkedRuns(classicJob,m)
  assert.deepEqual(legacy,[{seed:13,error:'',rows:checkedLoops(classicJob,m)}])
  assert.equal(seedSpread(legacy),null)
  for(const [repeats,attempts] of [[1,4096],[3,1365],[5,819]]){
    const settings=loopSettings(m,ids,attempts,20,0,{method:enhanced,repeats})
    assert.equal(settings.repeats,repeats)
    assert.equal(settings.method,'anchored-loop-v2')
    assert.throws(()=>loopSettings(m,ids,attempts+1,20,0,{method:enhanced,repeats}))
  }
  for(const [method,repeats] of [[classic,3],[enhanced,0],[enhanced,2],[enhanced,'3'],['unknown',1]])
    assert.throws(()=>loopSettings(m,ids,128,5,13,{method,repeats}))
})

test('seed spread uses every pair of successful rank-1 models in the fixed parent frame',()=>{
  const m=buildPeptide(sequence),job=multiJobFor(m),runs=checkedRuns(job,m)
  assert.deepEqual(runs.map(r=>[r.seed,r.rows.length]),[[2147483647,0],[0,2],[1,1],[2,0],[3,1]])
  assert.deepEqual(checkedLoops(job,m),runs[1].rows)
  assert.equal(seedSpread(runs.slice(0,2)),null)
  const spread=seedSpread(runs)
  assert.deepEqual(spread.pairs.map(p=>[p.a,p.b]),[[0,1],[0,3],[1,3]])
  const [a,b]=job.payload.models
  const distances=ids.map((_,i)=>Math.hypot(...a.sites[i].positions.CA.map((x,k)=>x-b.sites[i].positions.CA[k])))
  const between=Math.hypot(...distances)/Math.sqrt(ids.length)
  const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10)
  spread.pairs.forEach(({ca},i)=>near(ca,[between,0,between][i]))
  near(spread.maximum,between)
  near(spread.rms,between*Math.sqrt(2/3))
  assert.deepEqual(spread.perSite.map(s=>s.ri),ids)
  spread.perSite.forEach(({ca},i)=>near(ca,distances[i]*Math.sqrt(2/3)))
  const bad=structuredClone(runs)
  bad.at(-1).rows[0].model.sites[0].ri++
  assert.throws(()=>seedSpread(bad),/indices/)
})

test('multi-seed readback rejects missing runs, corrupt later models and inconsistent failures',()=>{
  const m=buildPeptide(sequence),source=multiJobFor(m)
  for(const damage of [
    p=>{delete p.runs},p=>p.runs.pop(),p=>p.runs.reverse(),
    p=>{p.runs[2].seed=0},p=>{p.runs[4].error='Failed.'},
    p=>{p.runs[3].error=''},p=>{p.runs[0].error=1},
    p=>{p.runs[3].error=' Failed. '},p=>{p.runs[0].error='Failed.\nRetry.'},
    p=>{p.runs[3].error='x'.repeat(181)},p=>{p.runs[2].models[0].score=-1},
    p=>{p.runs[4].models[0].sites[1].positions.CA[0]=Infinity},
    p=>{p.runs[2].models[0].closure=1},
    p=>{p.runs[2].models=Array(6).fill(p.models[0])},
    p=>{p.models=p.runs[2].models},
    p=>{for(const run of p.runs){run.models=[];run.error='Failed.'}}
  ]){
    const job=structuredClone(source)
    damage(job.payload)
    assert.throws(()=>checkedRuns(job,m))
    assert.throws(()=>checkedLoops(job,m))
  }
})

test('a model from a wrapped seed keeps its actual seed and base plan through project replay',()=>{
  const doc=makeProject({kind:'sequence',sequence,shape:'helix'}),m=doc.model
  const job=multiJobFor(m),edit=predictionEdit(job,checkedRuns(job,m)[1].rows[1])
  assert.equal(edit.seed,0)
  assert.equal(edit.method,enhanced)
  assert.equal(edit.baseSeed,2147483647)
  assert.equal(edit.repeats,5)
  change(doc,edit)
  const pdb=toPDB(doc.model)
  assert.match(pdb,/PREDICTED LOOP A 2-5 MODEL 2 SEED 0/)
  assert.match(pdb,/ANCHORED-LOOP-V2 STARTS 128 BASE SEED 2147483647 RUNS 5/)
  const saved=JSON.parse(JSON.stringify(serialize(doc)))
  const reopened=restore(saved)
  assert.equal(toPDB(reopened.model),pdb)
  goTo(reopened,0)
  assert.equal(toPDB(reopened.model),toPDB(m))
  for(const change of [{seed:4},{baseSeed:-1},{repeats:1},{method:classic},{attempts:820}]){
    const bad=structuredClone(saved)
    Object.assign(bad.history[0],change)
    assert.throws(()=>restore(bad))
  }
})

test('multi-seed CSV records one row per failure and per-site values for each retained rank',()=>{
  const m=buildPeptide(sequence),job=multiJobFor(m),runs=checkedRuns(job,m),spread=seedSpread(runs)
  const [header,...rows]=loopCSV(job,m,runs[1].rows,runs).trim().split(/\r?\n/).map(s=>s.slice(1,-1).split('","'))
  assert.ok(rows.every(row=>row.length===header.length))
  const records=rows.map(row=>Object.fromEntries(header.map((key,i)=>[key,row[i]])))
  assert.ok(records.every(r=>r.method===enhanced&&r.parent_pdb_sha256===job.digest&&r.job===job.id))
  const failures=records.filter(r=>r.error),models=records.filter(r=>!r.error)
  assert.deepEqual(failures.map(r=>r.seed),['2147483647','2'])
  assert.ok(failures.every(r=>r.error==='No closure.'&&!r.rank&&!r.rank1_seed_spread_A&&!r.rank1_site_spread_A))
  assert.deepEqual([...new Set(models.map(r=>[r.seed,r.rank].join('/')))],['0/1','0/2','1/1','3/1'])
  assert.equal(models.length,ids.length*4)
  models.forEach((r,i)=>{
    assert.equal(+r.rank1_seed_spread_A,spread.rms)
    assert.equal(+r.rank1_site_spread_A,spread.perSite[i%ids.length].ca)
  })
})

test('consensus requires an explicit three- or five-seed guided plan and retains baseline settings',()=>{
  const m=buildPeptide(sequence,'helix')
  for(const repeats of [3,5]){
    const plan={method:enhanced,repeats}
    const old=loopSettings(m,ids,128,5,13,plan)
    assert.equal(Object.hasOwn(old,'ranking'),false)
    assert.deepEqual(loopSettings(m,ids,128,5,13,{...plan,ranking:consensus}),{...old,ranking:'consensus-v1'})
  }
  for(const [method,repeats,ranking] of [[classic,1,consensus],[classic,3,consensus],[enhanced,1,consensus],
    [enhanced,3,'unknown'],[enhanced,5,null],[enhanced,3,true]])
    assert.throws(()=>loopSettings(m,ids,128,5,13,{method,repeats,ranking}),/Consensus/)
  for(const job of [jobFor(m),multiJobFor(m)]){
    assert.deepEqual(rankedRows(checkedRuns(job,m)),[])
    job.payload.ranking=[]
    assert.throws(()=>checkedRuns(job,m),/Unexpected ranking/)
  }
})

test('consensus shows every retained model once while preserving the original geometry order and spread',()=>{
  const m=buildPeptide(sequence,'helix'),job=rankedJobFor(m)
  const before=structuredClone(job),runs=checkedRuns(job,m)
  const pooled=rankedRows(runs)
  assert.deepEqual(pooled.map(r=>[r.seed,r.rank,r.consensus.position]),[[0,2,1],[3,1,2],[0,1,3],[1,1,4]])
  assert.ok(pooled.every(r=>r.consensus.otherSeeds===2&&r.consensus.support===1))
  assert.equal(pooled[0],runs[1].rows[1])
  assert.deepEqual(checkedLoops(job,m).map(r=>r.rank),[1,2])
  const baseline=multiJobFor(m,[.15,-2.4])
  assert.deepEqual(seedSpread(runs),seedSpread(checkedRuns(baseline,m)))
  assert.deepEqual(job,before)
  // Total ties use ascending seed, then ascending original rank.
  job.payload.ranking.sort((a,b)=>a.seed-b.seed||a.rank-b.rank).forEach(e=>{e.score=2})
  assert.deepEqual(rankedRows(checkedRuns(job,m)).map(r=>[r.seed,r.rank]),[[0,1],[0,2],[1,1],[3,1]])
  const r=job.payload.ranking
  ;[r[0],r[1]]=[r[1],r[0]]
  assert.throws(()=>checkedRuns(job,m),/consensus/)
})

test('consensus rejects missing candidates, ties in the wrong order, invalid references and inconsistent metrics',()=>{
  const m=buildPeptide(sequence,'helix'),source=rankedJobFor(m)
  for(const tamper of [
    p=>{delete p.ranking},p=>p.ranking.pop(),p=>p.ranking.push(p.ranking[0]),
    p=>{p.ranking[1]=p.ranking[0]},p=>{p.ranking[0]=null},
    p=>{p.ranking[0].seed=2},p=>{p.ranking[0].seed='0'},p=>{p.ranking[0].rank='2'},
    p=>{p.ranking[0].rank=0},p=>{p.ranking[2].score=4},
    p=>{[p.ranking[2],p.ranking[3]]=[p.ranking[3],p.ranking[2]]},
    p=>{p.ranking[0].score=-1},p=>{p.ranking[0].score=NaN},
    p=>{p.ranking[0].support=0},p=>{p.ranking[1].support=1.5},p=>{p.ranking[0].support=2},
    p=>{p.ranking[0].distance+=.1},p=>{p.ranking[0].distance=Infinity},
    p=>{p.ranking[0].distance=-1},p=>{p.runs[4].models=[p.models[1]]}
  ]){
    const job=structuredClone(source)
    tamper(job.payload)
    assert.throws(()=>checkedRuns(job,m))
  }
})

test('only one successful run allows ordinary model review, without a fabricated consensus',()=>{
  const m=buildPeptide(sequence,'helix'),job=rankedJobFor(m)
  for(const i of [2,4])Object.assign(job.payload.runs[i],{models:[],error:'No closure.'})
  assert.throws(()=>checkedRuns(job,m),/consensus/)
  job.payload.ranking=[]
  const runs=checkedRuns(job,m)
  assert.deepEqual(rankedRows(runs),[])
  assert.equal(seedSpread(runs),null)
  const row=runs[1].rows[1]
  assert.equal(row.consensus,undefined)
  const pdb=toPDB(applyLoop(m,predictionEdit(job,row)))
  assert.match(pdb,/MODEL 2 SEED 0/)
  assert.doesNotMatch(pdb,/CONSENSUS-V1/)
})

test('a consensus selection records the original seed and geometry rank separately through save, undo and replay',()=>{
  const doc=makeProject({kind:'sequence',sequence,shape:'helix'}),m=doc.model,job=rankedJobFor(m)
  const [pick]=rankedRows(checkedRuns(job,m)),edit=predictionEdit(job,pick)
  assert.equal(edit.rank,2)
  assert.equal(edit.seed,0)
  assert.equal(edit.ranking,consensus)
  assert.deepEqual(edit.selection,pick.consensus)
  pick.consensus.position=100
  assert.equal(edit.selection.position,1)
  change(doc,edit)
  const pdb=toPDB(doc.model)
  assert.match(pdb,/PREDICTED LOOP A 2-5 MODEL 2 SEED 0/)
  assert.match(pdb,/ANCHORED-LOOP-V2 STARTS 128 BASE SEED 2147483647 RUNS 5/)
  assert.ok(pdb.includes('REMARK 999 CONSENSUS-V1 RANK 1 SUPPORT 1/2 NEAREST RMS '+edit.selection.distance.toFixed(3)+' A'))
  const saved=JSON.parse(JSON.stringify(serialize(doc))),reopened=restore(saved)
  assert.deepEqual(reopened.history[0].selection,edit.selection)
  assert.equal(toPDB(reopened.model),pdb)
  goTo(reopened,0)
  assert.equal(toPDB(reopened.model),toPDB(m))
  goTo(reopened,1)
  assert.equal(toPDB(reopened.model),pdb)
  for(const damage of [
    e=>{delete e.selection},e=>{delete e.ranking},e=>{e.ranking='unknown'},
    e=>{e.selection.position=0},e=>{e.selection.position=16},e=>{e.selection.position=1.1},
    e=>{e.selection.score=-.01},e=>{e.selection.score=NaN},e=>{e.selection.distance=-.1},
    e=>{e.selection.otherSeeds=0},e=>{e.selection.otherSeeds=5},e=>{e.selection.support=3}
  ]){
    const bad=structuredClone(saved)
    damage(bad.history[0])
    assert.throws(()=>restore(bad))
  }
})

test('consensus CSV links per-residue rows to both ranks and leaves failed seeds unscored',()=>{
  const m=buildPeptide(sequence,'helix'),job=rankedJobFor(m),runs=checkedRuns(job,m)
  const [header,...rows]=loopCSV(job,m,rankedRows(runs),runs).trim().split(/\r?\n/).map(s=>s.slice(1,-1).split('","'))
  assert.ok(rows.every(row=>row.length===header.length))
  const records=rows.map(row=>Object.fromEntries(header.map((key,i)=>[key,row[i]])))
  assert.ok(records.every(r=>r.ranking===consensus))
  const failed=records.filter(r=>r.error)
  assert.equal(failed.length,2)
  assert.ok(failed.every(r=>!r.overall_rank&&!r.consensus_score&&!r.other_seeds_within_2A&&!r.other_seeds&&!r.nearest_seed_rms_A))
  for(const [i,item] of job.payload.ranking.entries()){
    const selected=records.filter(r=>+r.overall_rank===i+1)
    assert.equal(selected.length,ids.length)
    assert.ok(selected.every(r=>+r.seed===item.seed&&+r.rank===item.rank&&+r.consensus_score===item.score&&
      +r.other_seeds===2&&+r.other_seeds_within_2A===item.support&&+r.nearest_seed_rms_A===item.distance))
  }
})
