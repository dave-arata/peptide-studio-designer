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
