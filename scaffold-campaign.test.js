import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import {buildPeptide,toPDB} from './model.js'
import {makeProject,serialize,restore} from './project.js'
import {identity} from './scaffold-model.js'
import {inspectionInput,reopenInspection} from './scaffold-campaign.js'
import {prepareTemplate,exportTemplate} from './campaign-portable.js'
import shared from './campaign-portable.cjs'
import {blank} from './campaign-plan.js'

const reference='a'.repeat(64)
async function example(){
  const doc=makeProject({kind:'pdb',text:'REMARK 999 PRIVATE-HEADER\n'+toPDB(buildPeptide('ADSG'))})
  doc.properties={'Scaffold reference SHA256':reference,'Draft sequence':'ADSG','Scaffold seed':11,
    'Scaffold peptide SHA256':await identity(doc.model),Notes:'PRIVATE-NOTE'}
  doc.sketch={[reference]:{grid:.5,seed:11,regions:[{kind:'anchor',min:[0,0,0],size:[1,1,1]}]}}
  return doc
}
test('Portable campaign PDB retains graph, frame and original sketch without free-text attributes',async t=>{
  const doc=await example(),f=await inspectionInput(doc)
  assert.doesNotMatch(f.pdb,/PRIVATE-HEADER/)
  assert.equal(f.positions,'1,2,3,4')
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sketch-test-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const file=path.join(root,'sketch.pdb')
  await fs.writeFile(file,f.pdb)
  const types=[{id:'inspect',title:'Inspection',fields:[{key:'peptide',kind:'peptide',label:'Input',allowPdb:true}]}]
  const plan={...blank(),stages:[{id:'s1',name:'Test sketch',computeHours:1,storageMB:10,kind:'inspect',target:'local',params:{peptide:file},depends:[],gate:'review'}]}
  const template=prepareTemplate(plan,types)
  template.fields[0].attach=true
  const bundle=shared.decode(JSON.parse(await shared.encode(exportTemplate(template))))
  const paths=await shared.materialize(root,bundle,['i1'])
  const restored=await reopenInspection(await fs.readFile(paths.i1,'utf8'))
  assert.equal(restored.properties.Notes,undefined)
  assert.equal(await identity(restored.model),doc.properties['Scaffold peptide SHA256'])
  assert.deepEqual(restore(JSON.parse(JSON.stringify(serialize(restored)))).sketch,doc.sketch)
})
test('Checksum mismatch and changed draft prevent a silent handoff',async()=>{
  const doc=await example(),{pdb}=await inspectionInput(doc)
  await assert.rejects(reopenInspection(pdb.replace('ATOM  ','ATOM   ')),/checksum/)
  doc.model.atoms[0].x+=1
  await assert.rejects(inspectionInput(doc),/changed/)
})
