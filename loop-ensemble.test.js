import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {buildPeptide,toPDB} from './model.js'
import {makeProject,change,goTo,serialize,restore} from './project.js'
import {loopRegions,rangeName,loopSettings,checkedLoops,predictionEdit,applyLoop,loopCSV} from './loop-ensemble.js'

const sequence='GASLGTFG',ids=[1,2,3,4]
const xyz=a=>[a.x,a.y,a.z]
const fixture=file=>readFileSync(new URL('./examples/'+file,import.meta.url),'utf8')
const atoms=(m,i)=>m.residues[i].atoms.map(a=>m.atoms[a])

// Two synthetic geometries for testing result readback, independent of the
// prediction worker. Rotate the internal sites about the line between the
// first N and last C, keeping both terminal peptide bond lengths unchanged.
function jobFor(m){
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
  const models=[.15,-.6].map((angle,i)=>({closure:.002,clashes:i,score:i+1,
    sites:ids.map(ri=>({ri,positions:Object.fromEntries(atoms(m,ri).map(a=>[a.name,position(a,angle)]))}))}))
  return {id:'test-queue-job',kind:'loops',revision:0,state:'Complete',digest,settings,
    payload:{method:'anchored-loop-v1',units:'angstrom',digest,settings:structuredClone(settings),models}}
}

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
