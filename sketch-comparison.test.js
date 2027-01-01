import test from 'node:test'
import assert from 'node:assert/strict'
import {buildPeptide,toPDB,setTorsion} from './model.js'
import {makeProject,serialize,restore} from './project.js'
import {identity} from './scaffold-model.js'
import {compareSketch,angleChange} from './sketch-comparison.js'

async function fixture(){
  const parent={model:buildPeptide('YH')}
  const reference=await identity(parent.model)
  const doc=makeProject({kind:'pdb',text:toPDB(buildPeptide('ASGGYKA'))})
  doc.properties={'Draft sequence':'ASGGYKA','Scaffold reference SHA256':reference,'Scaffold peptide SHA256':await identity(doc.model)}
  doc.sketch={[reference]:{grid:.5,seed:123,regions:[
    {min:[0,0,0],size:[1,1,1],kind:'anchor'},
    {min:[-5,-5,-5],size:[10,10,10],kind:'avoid'}
  ]}}
  return {doc,parent}
}
test('Draft comparison remains in its starting frame across a portable save and rigid movement',async()=>{
  const {parent,doc}=await fixture()
  const saved=restore(JSON.parse(JSON.stringify(serialize(doc))))
  const r=await compareSketch(saved,parent)
  assert.ok(r.startVerified&&r.referenceMatched&&r.matched)
  assert.equal(r.rms,0)
  assert.ok(r.regions[0].current.count>0)
  assert.equal(r.regions[1].excluded,true)
  saved.model=structuredClone(saved.model)
  for(const a of saved.model.atoms)a.x+=40
  const moved=await compareSketch(saved,parent)
  assert.equal(moved.rms,40)
  assert.equal(moved.regions[0].current.count,0)
  assert.equal(moved.regions[1].current.count,0)
  assert.ok(moved.sites.every(s=>s.startContacts===s.currentContacts&&(s.phi??0)<1e-8))
})
test('Backbone changes follow the shortest circular angle and do not fill in missing termini',async()=>{
  const {doc}=await fixture()
  doc.model=setTorsion(doc.model,2,'phi',-90)
  const r=await compareSketch(doc)
  assert.equal(r.referenceMatched,false)
  assert.ok(r.rms>0)
  assert.equal(r.sites[0].phi,null)
  assert.equal(r.sites.at(-1).psi,null)
  assert.ok(Math.abs(r.sites[2].phi-33)<.15)
  assert.equal(angleChange(-179,179),2)
  assert.equal(angleChange(null,179),null)
})
test('Wrong parent and renumbered peptide suppress misleading alignment, mismatched draft blocks comparison',async()=>{
  const {doc}=await fixture()
  doc.model=structuredClone(doc.model)
  doc.model.residues[0].number=99
  const r=await compareSketch(doc,{model:buildPeptide('S')})
  assert.equal(r.referenceMatched,false)
  assert.equal(r.matched,false)
  assert.equal(r.rms,null)
  assert.deepEqual(r.sites,[])
  doc.properties['Scaffold peptide SHA256']='mismatch'
  await assert.rejects(compareSketch(doc),/no longer match/)
})
test('Unresolved coordinates block inspection, earlier drafts remain explicitly unverified',async()=>{
  const {doc}=await fixture()
  delete doc.properties['Scaffold peptide SHA256']
  assert.equal((await compareSketch(doc)).startVerified,false)
  doc.model=structuredClone(doc.model)
  doc.model.atoms[0].altloc='A'
  await assert.rejects(compareSketch(doc),/alternate/)
})
