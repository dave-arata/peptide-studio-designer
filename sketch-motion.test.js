import test from 'node:test'
import assert from 'node:assert/strict'
import {makeProject,change,restore,serialize} from './project.js'
import {identity} from './scaffold-model.js'
import {buildPeptide,toPDB} from './model.js'
import {sketchMotionFixture} from './sketch-motion-fixture.js'
import {listSketchMotion,readSketchMotion,queueSketchMotion,contrastSketchMotion} from './sketch-motion.js'

async function example(edited=true){
  const sequence='ASYGGYR',ref='e'.repeat(64)
  const draft=makeProject({kind:'pdb',text:toPDB(buildPeptide(sequence))})
  draft.sketch={[ref]:{grid:.5,seed:123,regions:[{kind:'flexible',min:[-1,-1,-1],size:[2,2,2]}]}}
  draft.properties={'Scaffold reference SHA256':ref,'Scaffold peptide SHA256':await identity(draft.model),'Draft sequence':sequence}
  if(edited)change(draft,{action:'torsion',ri:3,kind:'psi',degrees:-120})
  const doc=restore(JSON.parse(JSON.stringify(serialize(draft))))
  const io=await sketchMotionFixture(doc)
  const [start,current]=io.records.map(r=>({id:r.meta.id,job:r.job,token:r.meta.token}))
  return {io,doc,start,current}
}

test('History separates trajectory revisions and unfinished jobs without any submission',async()=>{
  const {io,doc}=await example()
  const history=await listSketchMotion(io,doc)
  assert.deepEqual(history.map(r=>[r.role,r.revision,r.state]),[
    ['start',0,'Complete'],['start',0,'Running'],['current',1,'Complete']])
  assert.equal(history[1].token,null)
  assert.deepEqual(history[0].jobs.map(j=>j.state),['Complete','Running'])
  assert.ok(io.calls.every(([name])=>name==='playback'))
  const init=await example(false)
  assert.equal((await listSketchMotion(init.io,init.doc))[0].role,'both')
})

test('Only the explicit queue action requests a held CPU analysis, preserving duplicate receipts',async()=>{
  const {io,doc,start}=await example()
  const job=await queueSketchMotion(io,doc,start)
  assert.equal(job.created,false)
  assert.deepEqual(io.calls.at(-1),['ensemble',{action:'submit',target:'local',id:start.id,token:start.token,
    settings:{runs:'all',region:'all',partner:'',fit:'all',cutoff:4,skip:0,end:0,every:1,blocks:2,clusters:0}}])
  await assert.rejects(queueSketchMotion(io,doc,{...start,token:'a'.repeat(64)}),/changed/)
  assert.equal(io.calls.filter(([,p])=>p.action==='submit').length,1)
})

test('Analytic sinusoidal displacement agrees with per-replica RMSF, mean and sample SD',async()=>{
  const {io,doc,start,current}=await example()
  const report=await readSketchMotion(io,doc,start)
  const atoms=doc.original.model.atoms.filter(a=>a.name==='CA')
  const centroid=['x','y','z'].map(k=>atoms.reduce((n,a)=>n+a[k],0)/atoms.length)
  assert.equal(report.sites.length,atoms.length)
  for(const [j,a] of atoms.entries()){
    const radius=Math.hypot(a.x-centroid[0],a.y-centroid[1],a.z-centroid[2])
    const {values,mean,sd,site,ri}=report.sites[j]
    assert.equal(site,'A:'+(j+1));assert.equal(ri,j)
    assert.ok(Math.abs(values[0]-radius*.02)<1e-10)
    assert.ok(Math.abs(mean-radius*.03)<1e-10)
    assert.ok(Math.abs(sd-radius*Math.sqrt(2)*.01)<1e-10)
  }
  assert.deepEqual([report.firstPs,report.lastPs,report.stepPs,report.framesPerRun],[2,16,2,8])
  report.sites[0].mean=999
  const contrast=await contrastSketchMotion(io,doc,report,current)
  assert.ok(contrast.sites[0].start<1)
  assert.equal(contrast.sites[0].delta,contrast.current.sites[0].mean-contrast.start.sites[0].mean)
  assert.ok(io.calls.every(([,p])=>!['pair','submit'].includes(p.action)))
})

test('A single replica keeps uncertainty absent and an incomplete analysis is rejected',async()=>{
  const {io,doc,start}=await example()
  const {result,history}=io.records[0]
  result.params.runs='2'
  result.replicas.shift()
  result.rmsf={mean:result.replicas[0].rmsf.slice(),sd:null}
  const r=await readSketchMotion(io,doc,start)
  assert.equal(r.sites[0].sd,null)
  assert.deepEqual(r.runs,[2])
  await assert.rejects(readSketchMotion(io,doc,{...start,job:history[2].id}),/completed/)
})

test('Stale coordinates, checksums, mapping and inconsistent replica statistics fail closed',async()=>{
  const {io,doc,start}=await example(),{result,meta}=io.records[0]
  async function rejectPatch(obj,k,value){
    const before=obj[k]
    obj[k]=value
    try{await assert.rejects(readSketchMotion(io,doc,start))}
    finally{obj[k]=before}
  }
  await rejectPatch(doc.properties,'Scaffold peptide SHA256','0'.repeat(64))
  await rejectPatch(meta,'source',Buffer.alloc(meta.sites*12).toString('base64'))
  await rejectPatch(meta,'fit','heavy atoms')
  await rejectPatch(result,'token','0'.repeat(64))
  await rejectPatch(result,'trajectory','bad')
  await rejectPatch(result,'revision',12)
  await rejectPatch(result,'fitSites',[...result.fitSites.slice(1),result.fitSites[1]])
  await rejectPatch(result.sites[0],'residue','MET')
  await rejectPatch(result.rmsf.mean,0,1000)
  await rejectPatch(result.rmsf.sd,0,-1)
  await rejectPatch(result.replicas[0].rmsf,0,NaN)
  await rejectPatch(result.replicas[0].blocks[0],'last',2)
  await rejectPatch(result,'stepPs',1)
  await rejectPatch(result.replicas[0],'replica',2)
})

test('Contrast rejects wrong reference, duplicate trajectory, a protocol error and missing match',async()=>{
  const {io,doc,start,current}=await example()
  await assert.rejects(contrastSketchMotion(io,doc,current,start),/distinct/)
  const run=io.records[1].result,old=run.trajectory
  run.trajectory=io.records[0].result.trajectory
  await assert.rejects(contrastSketchMotion(io,doc,start,current),/distinct/)
  run.trajectory=old
  const compute=io.compute.bind(io)
  io.compute=(op,p)=>{if(p.action==='match')throw Error('Simulation settings differ.');return compute(op,p)}
  await assert.rejects(contrastSketchMotion(io,doc,start,current),/settings differ/)
  io.compute=(op,p)=>p.action==='match'?{state:'New'}:compute(op,p)
  await assert.rejects(contrastSketchMotion(io,doc,start,current),/identical Scheduler/)
})

test('Changing the active revision during an IPC call invalidates the result',async()=>{
  const {io,doc,start}=await example()
  const compute=io.compute.bind(io)
  io.compute=async(op,p)=>{
    const result=await compute(op,p)
    if(p.action==='result')doc.cursor++
    return result
  }
  await assert.rejects(readSketchMotion(io,doc,start),/changed/)
})
