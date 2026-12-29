import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseSDF} from './ligand.js'
import {toPDB} from './model.js'
import {receptorPDB,flexReceptor} from './dock-model.js'
import {syntheticDoc} from './portable-verify.mjs'
import {buildPackage,verifyPackage} from './portable-model.js'
import {hashText,inspectionPDB,revisionLineage} from './observation-link.js'
import {measuredPose,openPoseCopy,previewPoseDistance} from './portable-pose.js'

const raw=readFileSync(new URL('./compute-engine/ethanol-test.sdf',import.meta.url),'utf8')
const record=parseSDF(raw)[0]
const mol='PRIVATE molecule\nPRIVATE creator 3D\nPRIVATE name\n'+record.mol.split('\n').slice(3).join('\n')
async function setup(movable=false){
  const doc=await syntheticDoc(),id='8'.repeat(32),flex=movable?['A:3']:[]
  doc.name='PRIVATE project'
  doc.docking.library=[{mol,fields:'PRIVATE fields'}]
  const settings={name:'PRIVATE ligand',ligand:mol,scoring:'vinardo',chains:['A'],flex,center:[0,0,0],size:[30,30,30],
    modes:3,seeds:[77,59],exhaustiveness:2,energy_range:5,reference:true,geometry:'keep'}
  const engine={score_method:'vinardo',meeko:'0.7.1',rdkit:'2025.03.4',vina_sha256:'2'.repeat(64),flex,geometry:'keep',
    clash_cutoff_A:2,conformer_seed:null,scoring:'PRIVATE path'}
  const pose={seed:59,rank:2,score:-1.23,mol,rmsd:1.2,symmetryRmsd:1.1,notes:'PRIVATE annotation'}
  if(movable)pose.flex=doc.model.residues[2].atoms.map(i=>doc.model.atoms[i])
    .filter(a=>['CB','CG','OD1','OD2'].includes(a.name)).map(({name,x,y,z})=>({
      chain:'A',number:3,name,x:x+(name==='OD1'?0.005:0),y,z,notes:'PRIVATE comment'}))
  pose.clashPairs=measuredPose(receptorPDB(flexReceptor(doc.model,settings,pose),['A']),record,[]).clashPairs
  const job={state:'Complete',kind:'docking',id,settings,revision:doc.cursor,engine,
    lineage:await revisionLineage(doc),digest:await hashText(inspectionPDB(doc.model)),
    poses:[{seed:77,rank:1,score:-12.34567,mol:'PRIVATE unrelated'}, {...pose,rank:1},pose],
    selection:{id,seed:59,rank:2}}
  return {doc,job}
}

test('One reviewed pose carries its site, scoring protocol and engine without queue history or chart fields',async()=>{
  const {doc,job}=await setup()
  const pkg=await buildPackage(doc,{job,site:true,observation:true,source:true})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE|12\.34567|unrelated/)
  const {result,settings}=pkg.archive
  assert.deepEqual([result.seed,result.rank,result.score,settings.scoring],[59,2,-1.23,'vinardo'])
  assert.equal(result.engine.vina_sha256,job.engine.vina_sha256)
  assert.equal(result.distances.length,1)
  assert.equal(result.distances[0].site,'A:2:')
  assert.ok(result.distances[0].minimum_A>0)
  assert.deepEqual(previewPoseDistance(doc.model,job,job.selection,doc.model.residues[1]),result.distances[0])
  const offline=await verifyPackage(JSON.parse(JSON.stringify(pkg)))
  assert.equal(offline.doc.observation.reference.accession,'SYN-1')
  const before=toPDB(doc.model)
  const copy=openPoseCopy(offline.doc,pkg.archive)
  assert.equal(copy.model.residues.at(-1).hetero,true)
  assert.equal(copy.model.residues.length,doc.model.residues.length+1)
  assert.equal(copy.history.at(-1).search.scoring,'vinardo')
  assert.equal(toPDB(doc.model),before)
  const reduced=await buildPackage(doc,{job})
  assert.doesNotMatch(JSON.stringify(reduced),/PRIVATE|SYN-1|ACDKFGH/)
  assert.deepEqual(reduced.archive.result.distances,[])
  assert.equal((await verifyPackage(reduced,doc)).doc,doc)
})
test('Archive refuses mismatched selections, scoring functions, inputs and ligand maps',async()=>{
  const {doc,job}=await setup()
  for(const mutate of [
    j=>j.selection.rank=3,j=>j.selection.id='7'.repeat(32),j=>j.revision=0,j=>j.state='Paused',
    j=>j.digest='7'.repeat(64),j=>j.lineage='7'.repeat(64),j=>j.engine.score_method='vina',
    j=>j.engine.clash_cutoff_A=2.2,j=>j.engine.meeko='PRIVATE',j=>j.settings.scoring='unverified',
    j=>j.poses[2].mol=mol.replace(' O  ',' C  '),j=>j.poses[2].clashPairs++
  ]){
    const changed=structuredClone(job)
    mutate(changed)
    await assert.rejects(buildPackage(doc,{job:changed}))
  }
})
test('A fixed secondary score travels only with the selected pose and its original Vina ID',async()=>{
  const {doc,job}=await setup(),rescore='vinardo-fixed-v1'
  Object.assign(job.settings,{rescore,scoring:'vina'})
  Object.assign(job.engine,{rescore,score_method:'vina'})
  job.poses.forEach((p,i)=>Object.assign(p,{pdbqtSha256:'3'.repeat(64),vinardoScore:[-2.3456,-1.1,-1.9][i],vinardoRank:[1,2,1][i]}))
  const pkg=await buildPackage(doc,{job,site:true,source:true})
  assert.equal(pkg.archive.result.vinardoRank,1)
  assert.equal(pkg.archive.result.rank,2)
  assert.doesNotMatch(JSON.stringify(pkg),/2\.3456/)
  const {doc:offline}=await verifyPackage(pkg)
  assert.equal(openPoseCopy(offline,pkg.archive).history.at(-1).search.vinardoScore,-1.9)
})
test('Flexible side-chain identities and archived measurements must survive an independent replay',async()=>{
  const {doc,job}=await setup(true)
  const pkg=await buildPackage(doc,{job,site:true,source:true})
  assert.equal(pkg.archive.result.flex.length,4)
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE/)
  await verifyPackage(pkg)
  for(const mutate of [
    a=>a.result.flex.pop(),a=>a.result.flex[0].chain='B',a=>a.result.distances[0].minimum_A+=1,
    a=>a.result.score+=1,a=>a.result.engine.score_method='vina',a=>a.settings.exhaustiveness++,
    a=>a.result.clashPairs++,a=>a.result.mol='PRIVATE'+a.result.mol,a=>a.result.notes='PRIVATE'
  ]){
    const {sha256,...body}=structuredClone(pkg)
    mutate(body.archive)
    await assert.rejects(verifyPackage({...body,sha256:await hashText(JSON.stringify(body))}))
  }
})
test('Clashes use strict quantized 2 Å threshold and exclude absent Investigator sites',()=>{
  const pdb='ATOM      1  N   ALA A   1       0.000   0.000   0.000  1.00  0.00           N'
  const point=x=>({x,y:0,z:0,element:'C'})
  const ligand={atoms:[point(2),point(-2),point(1.9999)]}
  assert.equal(measuredPose(pdb,ligand,[]).clashPairs,1)
  assert.throws(()=>measuredPose(pdb,ligand,[{chain:'B',number:1,icode:''}]),/outside/)
})

import {combinePoseChecks} from './portable-model.js'
import {checkedPoses,comparePoses,comparisonCSV,poseId} from './portable-comparison.js'

async function secondPose(doc,job){
  const revised=structuredClone(job)
  const pose=revised.poses.at(-1)
  revised.selection.id=revised.id='9'.repeat(32)
  revised.settings.scoring=revised.engine.score_method='vina'
  revised.settings.size=[24,24,24]
  pose.score=-4.004
  pose.mol=mol.replace(/^(.{10})(.{20} [CO] )/gm,(_,x,rest)=>String((+x+8).toFixed(4)).padStart(10)+rest)
  pose.clashPairs=measuredPose(receptorPDB(doc.model,['A']),parseSDF(pose.mol)[0],[]).clashPairs
  return revised
}
test('Verified comparison recomputes residue contacts, preparation differences and selective export offline',async()=>{
  const {doc,job}=await setup()
  const opts={site:true,observation:true,source:true}
  const first=await buildPackage(doc,{...opts,job})
  const second=await buildPackage(doc,{...opts,job:await secondPose(doc,job)})
  const pair=await combinePoseChecks([first,second])
  const checked=await verifyPackage(pair)
  const review=comparePoses(checked.doc,pair)
  assert.equal(review.columns.length,2)
  assert.equal(review.rows[0].focus,true)
  assert.ok(review.columns[1].lost>0)
  assert.equal(review.fields.find(x=>x.name==='Scoring').different,true)
  assert.equal(review.fields.find(x=>x.name==='Box sides (Å)').different,true)
  assert.match(comparisonCSV(review),/Lost/)
  assert.doesNotMatch(comparisonCSV(review),/PRIVATE|ACDKFGH|SYN-1|12\.34567/)
  assert.doesNotMatch(JSON.stringify(pair),/PRIVATE|12\.34567/)
  const reduced=await combinePoseChecks([pair],null,[poseId(second.archive)],false)
  assert.equal(reduced.project,null)
  assert.equal(reduced.archive.id,second.archive.id)
  assert.equal(reduced.comparison,undefined)
  assert.ok(!JSON.stringify(reduced).includes(first.archive.reportSha256))
  assert.equal((await verifyPackage(reduced,doc)).doc,doc)
})
test('No mixed observations, missing links, duplicate pose keys or mismatched source revisions',async()=>{
  const {doc,job}=await setup()
  const second=await secondPose(doc,job)
  const first=await buildPackage(doc,{source:true,job,observation:true})
  await assert.rejects(combinePoseChecks([first,first]),/already/)
  const noLink=await buildPackage(doc,{source:true,job:second})
  await assert.rejects(combinePoseChecks([first,noLink]),/same Investigator/)
  const {createLink}=await import('./observation-link.js')
  doc.observation=await createLink(doc,{...doc.observation.reference,observationId:crypto.randomUUID()},doc.observation.site)
  const other=await buildPackage(doc,{source:true,job:second,observation:true})
  await assert.rejects(combinePoseChecks([first,other]),/same Investigator/)
  const missing=await buildPackage(doc,{source:true,job})
  await assert.rejects(combinePoseChecks([missing,noLink]),/Select an Investigator/)
  const otherSite=await buildPackage(doc,{source:true,job,site:true})
  doc.options.selected=2
  const unrelated=await buildPackage(doc,{source:true,job:second,site:true})
  await assert.rejects(combinePoseChecks([otherSite,unrelated]),/same Investigator/)
})
test('All pose records are checked even if a second record is removed before export',async()=>{
  const {doc,job}=await setup()
  const a=await buildPackage(doc,{source:true,site:true,job})
  const second=await secondPose(doc,job)
  const b=await buildPackage(doc,{source:true,site:true,job:second})
  const pair=await combinePoseChecks([a,b])
  assert.equal(checkedPoses(pair).length,2)
  for(const mutate of [v=>v.result.clashPairs++,v=>v.settings.size[0]++,v=>v.revision++,
    v=>v.result.flex=[{}],v=>v.result.distances=[],v=>v.result.score++,v=>v.privateNotes='x']){
    const {sha256,...body}=structuredClone(pair)
    mutate(body.comparison[0])
    const changed={...body,sha256:await hashText(JSON.stringify(body))}
    await assert.rejects(verifyPackage(changed))
    await assert.rejects(combinePoseChecks([changed],null,[poseId(a.archive)]))
  }
})
test('State preparation is matched to the incoming molecule, charge, atom map and version',async()=>{
  const {doc,job}=await setup()
  const meta={version:'rdkit-state-1',kind:'tautomer',state:2,conformer:2,seed:79,charge:0,delta:1,ringRms:.15,
    sourceSha256:'e'.repeat(64),atomMap:[1,2,3],rdkit:'2026.09.3'}
  job.settings.preparation=meta
  job.settings.reference=false
  for(const p of job.poses){delete p.rmsd;delete p.symmetryRmsd}
  await assert.rejects(buildPackage(doc,{job}),/preparation/)
  const lines=job.settings.ligand.split('\n')
  lines[2]='Peptide Studio state '+JSON.stringify(meta)
  job.settings.ligand=lines.join('\n')
  const first=await buildPackage(doc,{job,source:true,site:true})
  const {settings}=first.archive
  assert.deepEqual(settings.preparation,meta)
  await verifyPackage(first)
  assert.doesNotMatch(JSON.stringify(first),/PRIVATE/)
  for(const mutate of [p=>p.privateNotes='x',p=>p.charge=2,p=>p.atomMap.pop(),p=>p.atomMap.reverse()]){
    const changed=structuredClone(job)
    mutate(changed.settings.preparation)
    await assert.rejects(buildPackage(doc,{job:changed}))
  }
})

test('Four verified poses retain independent positions, identifiers and selection order',async()=>{
  const {doc,job}=await setup()
  const files=[]
  for(const id of ['7','8','9','a']){
    const next=structuredClone(job)
    next.id=next.selection.id=id.repeat(32)
    files.push(await buildPackage(doc,{job:next,source:true,observation:true}))
  }
  const full=await combinePoseChecks(files)
  const {doc:copy}=await verifyPackage(full)
  const review=comparePoses(copy,full)
  assert.deepEqual(review.columns.map(x=>x.letter),['A','B','C','D'])
  assert.ok(review.columns.every(x=>x.lost===0&&x.gained===0))
  const ids=[files[3],files[1]].map(x=>poseId(x.archive))
  const smaller=await combinePoseChecks([full],null,ids)
  assert.deepEqual(checkedPoses(smaller).map(poseId),ids)
  await assert.rejects(combinePoseChecks([full,files[1]]))
  await assert.rejects(combinePoseChecks([full],null,['fake']))
  await assert.rejects(combinePoseChecks([full],null,[ids[0],ids[0]]))
})
test('Changing the protocol within one task rejects comparison of otherwise verified ranks',async()=>{
  const {doc,job}=await setup()
  const first=await buildPackage(doc,{job,source:true,site:true})
  job.selection.rank=1
  job.settings.exhaustiveness+=2
  const second=await buildPackage(doc,{job,source:true,site:true})
  await assert.rejects(combinePoseChecks([first,second]),/Conflicting/)
})

import {contactFrame,pairName} from './portable-overlay.js'
test('An offline reference change preserves source, observation, rank identities and available atom links',async()=>{
  const {doc,job}=await setup(true)
  const opts={source:true,site:true,observation:true}
  const first=await buildPackage(doc,{...opts,job})
  const second=await buildPackage(doc,{...opts,job:await secondPose(doc,job)})
  const pair=await combinePoseChecks([first,second])
  const old=JSON.stringify(pair),r0=comparePoses(doc,pair)
  const ref=second.archive.reportSha256
  const other=await combinePoseChecks([pair],null,null,true,undefined,ref)
  const reopened=await verifyPackage(JSON.parse(JSON.stringify(other)))
  const review=comparePoses(reopened.doc,other)
  assert.equal(review.ref,1)
  assert.equal(review.revision,doc.cursor)
  assert.equal(checkedPoses(other)[review.ref].reportSha256,ref)
  assert.deepEqual(other.witness,pair.witness)
  assert.deepEqual(other.observation,pair.observation)
  assert.deepEqual(other.project,pair.project)
  assert.equal(JSON.stringify(pair),old)
  assert.equal(r0.columns[1].lost,review.columns[0].gained)
  const csv=comparisonCSV(review)
  assert.match(csv,/"Reference","Comparison","Reference"/)
  assert.match(csv,/Receptor atom/)
  assert.match(csv,/Ligand atom \(heavy order\)/)
  assert.doesNotMatch(csv,/PRIVATE|SYN-1|ACDKFGH/)
  for(const r of review.rows){
    for(const [j,p] of r.pairs.entries()){
      const target=p.atoms.find(a=>a.name===p.protein)
      const {x,y,z,element}=review.columns[j].ligand.atoms[p.index]
      assert.ok(Math.abs(Math.hypot(...target.xyz.map((v,i)=>v-[x,y,z][i]))-r.distances[j])<1e-6)
      assert.ok(pairName(p).includes(element+' #'+(p.index+1)))
    }
  }
  const row=review.rows[0],camera={pitch:.5,yaw:-.4,zoom:1,anchor:null}
  const frame=contactFrame(review,row,camera)
  const before=contactFrame(r0,r0.rows[0],camera)
  assert.deepEqual(frame.origin,before.origin)
  const a=row.pairs[0].atoms[0].xyz,b=row.pairs[1].atoms[0].xyz
  assert.deepEqual(frame.project(a),frame.project(b))
  const focused=contactFrame(review,row,{...camera,zoom:2,anchor:a})
  assert.deepEqual(focused.project(a),[158,92,0])
  const restored=await combinePoseChecks([other],null,null,true,undefined,first.archive.reportSha256)
  assert.deepEqual(restored,pair)
  await assert.rejects(combinePoseChecks([other],null,[poseId(first.archive)],true,undefined,ref),/reference/)
  const {sha256,...tampered}=structuredClone(other)
  tampered.referencePose='9'.repeat(64)
  await assert.rejects(verifyPackage({...tampered,sha256:await hashText(JSON.stringify(tampered))}),/reference/)
  const reduced=await combinePoseChecks([other],null,[poseId(first.archive)])
  assert.ok(!Object.hasOwn(reduced,'referencePose'))
  assert.ok(!JSON.stringify(reduced).includes(ref))
})

test('Prepared states retain source atom numbers for the nearest pairs in every lane',async()=>{
  const {doc,job}=await setup()
  const first=await buildPackage(doc,{job,site:true,source:true})
  const next=await secondPose(doc,job)
  const p={version:'rdkit-state-1',kind:'protonation',state:2,conformer:3,seed:517,charge:0,delta:.17,ringRms:.041,
    sourceSha256:'b'.repeat(64),atomMap:[1,4,7],rdkit:'2026.09.3'}
  next.settings.preparation=p
  next.settings.reference=false
  for(const pose of next.poses){delete pose.rmsd;delete pose.symmetryRmsd}
  const lines=next.settings.ligand.split('\n')
  lines[2]='Peptide Studio state '+JSON.stringify(p)
  next.settings.ligand=lines.join('\n')
  const second=await buildPackage(doc,{job:next,site:true,source:true})
  const combined=await combinePoseChecks([first,second])
  const copy=await verifyPackage(combined)
  const review=comparePoses(copy.doc,combined)
  assert.equal(review.columns[0].fields['State protocol'],'Unspecified')
  assert.equal(review.columns[1].fields['State protocol'],p.version)
  for(const {pairs} of review.rows){
    assert.equal(pairs[0].sourceIndex,null)
    assert.equal(pairs[1].sourceIndex,p.atomMap[pairs[1].index])
    assert.match(pairName(pairs[1]),/source #/)
  }
  const csv=comparisonCSV(review)
  for(const label of ['Input state','State conformer','State source','Ring RMSD','Ligand source atom','Preparation RDKit','Receptor digest']){
    assert.ok(csv.includes(label))
  }
  assert.ok(csv.includes(p.sourceSha256))
})
