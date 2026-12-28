import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {buildPackage,verifyPackage,verifiedInspection,inspectGeometry} from './portable-model.js'
import {syntheticDoc,syntheticCheck} from './portable-verify.mjs'
import {identity} from './scaffold-model.js'
import {layouts} from './layout-core.js'
import {change,goTo,makeProject,restore,serialize} from './project.js'
import {hashText,inspectionPDB,verifyLink} from './observation-link.js'
import {buildPeptide,toPDB} from './model.js'

async function reseal(pkg){
  const {sha256,...body}=pkg
  return {...body,sha256:await hashText(JSON.stringify(body))}
}
const copied=data=>JSON.parse(JSON.stringify(data))
test('Portable checks default to fingerprints alone and ignore other tabs, redo branches, chart fields and queue paths',async()=>{
  const doc=await syntheticDoc()
  doc.name=doc.source=doc.description='PRIVATE'
  doc.properties={private:'PRIVATE'}
  doc.layers=[{owner:'PRIVATE'}]
  doc.camera={owner:'PRIVATE'}
  doc.token='PRIVATE'
  doc.docking={path:'PRIVATE'}
  doc.history.push({action:'mutate',summary:'PRIVATE'})
  doc.sketch.fake={notes:'PRIVATE'}
  const check=await buildPackage(doc)
  assert.deepEqual([check.project,check.archive,check.report,check.sketch,check.observation,check.witness.site],Array(6).fill(null))
  assert.doesNotMatch(JSON.stringify(check),/PRIVATE|ACDEFGH|SYN-1/)
  await assert.rejects(verifyPackage(check),/no source/)
  const original=await verifyPackage(check,doc)
  assert.equal(original.doc,doc)
  assert.equal(original.canRestore,false)
  const full=await buildPackage(doc,{source:true,site:true,observation:true,sketch:true})
  assert.doesNotMatch(JSON.stringify(full),/PRIVATE|fake/)
  assert.equal(full.project.history.length,1)
  assert.equal(full.observation.reference.accession,'SYN-1')
  assert.equal(doc.history.length,2)
})
test('Portable project restores a new tab with a replayed revision, Investigator observation, site and identical sketch',async()=>{
  const a=await syntheticDoc()
  const pkg=await syntheticCheck()
  const {doc,canRestore}=await verifyPackage(copied(pkg))
  assert.equal(canRestore,true)
  assert.equal(doc.cursor,1)
  assert.equal(doc.options.selected,1)
  assert.equal(doc.dirty,true)
  assert.equal(doc.token,null)
  assert.notEqual(a.entryId,doc.entryId)
  assert.equal(await identity(a.model),await identity(doc.model))
  assert.equal(pkg.report.results.length,12)
  assert.deepEqual(doc.sketch,a.sketch)
  assert.ok(await verifyLink(doc,doc.observation))
  goTo(doc,0)
  assert.equal(doc.model.residues[3].name,'GLU')
  goTo(doc,1)
  assert.equal(doc.model.residues[3].name,'LYS')
  assert.ok(await verifyLink(doc,doc.observation))
})
test('Changed report, settings, history, site, reference or source rejected even when the outer checksum is refreshed',async()=>{
  const pkg=await syntheticCheck()
  for(const edit of [p=>p.report.results[2].blocks++,p=>p.sketch.seed++,p=>p.witness.revision++,
    p=>p.witness.site.name='GLY',p=>p.observation.reference.isoform='other',p=>p.project.history[0].letter='Y',
    p=>p.project.token='unexpected',p=>p.sketch.notes='unexpected',p=>p.report=null]){
    const changed=copied(pkg)
    edit(changed)
    await assert.rejects(verifyPackage(changed),/checksum/)
    await assert.rejects(verifyPackage(await reseal(changed)))
  }
})
test('A check without a source requires the matching branch even for identical coordinates',async()=>{
  const doc=await syntheticDoc()
  const pkg=await buildPackage(doc,{sketch:true,site:true})
  assert.equal((await verifyPackage(pkg,doc)).canRestore,false)
  const sibling=restore(copied(serialize(doc)))
  sibling.history[0].summary='different edit'
  await assert.rejects(verifyPackage(pkg,sibling),/revision/)
  assert.equal(doc.cursor,1)
  await assert.rejects(buildPackage(doc,{sketch:true},async input=>{
    const rows=layouts(input)
    goTo(doc,0)
    return rows
  }),/changed/)
})
test('PDB projection drops source annotations and unknown fields before reconstructing edits',async()=>{
  const text='HEADER    PRIVATE\nREMARK   1 PRIVATE\n'+toPDB(buildPeptide('ACDE'))
  const doc=makeProject({kind:'pdb',text,id:'PRIVATE'})
  change(doc,{action:'mutate',ri:1,letter:'F',rotamer:0,priv:'PRIVATE'})
  const pkg=await buildPackage(doc,{source:true})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE|HEADER|REMARK/)
  assert.equal((await verifyPackage(pkg)).doc.cursor,1)
})
test('Installed PDB examples round-trip without carrying unrelated records',async()=>{
  for(const [example,code] of [['protein','1UBQ'],['peptide','1L2Y'],['antibody','1FDL']]){
    const text=await readFile(new URL('./examples/'+code+'.pdb',import.meta.url),'utf8')
    const doc=makeProject({kind:'pdb',text},{example})
    const pkg=await buildPackage(doc,{source:true,site:true})
    assert.equal((await verifyPackage(pkg)).doc.cursor,0)
    assert.doesNotMatch(JSON.stringify(pkg.project.input),/REMARK|TITLE|COMPND|HEADER/)
  }
})
test('An archived Scheduler inspection is bound to this exact structure and replayed, with no machine-specific paths',async()=>{
  const doc=await syntheticDoc()
  const digest=await hashText(inspectionPDB(doc.model)),settings={positions:'',site:'A:2:',radius:4}
  const {contacts}=inspectGeometry(doc.model,settings)
  assert.ok(contacts.length>0)
  const job={id:'a'.repeat(32),kind:'inspect',state:'Complete',revision:1,settings,digest,
    report:['PRIVATE','SHA256 '+digest,'First model','Exact site A:2:','Radius 4.0 Å','Residue CYS',
      contacts.length+' contacting residues. Full table in contacts.csv.','Chain A   7 positions   1–7'].join('\r\n')}
  const pkg=await buildPackage(doc,{job,source:true})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE|contacts.csv/)
  assert.equal((await verifyPackage(pkg)).doc.cursor,1)
  const changed=copied(pkg)
  changed.archive.result.contacts[0].distance++
  await assert.rejects(verifyPackage(await reseal(changed)),/contact archive/)
  for(const edit of [{state:'Failed'},{kind:'surface'},{revision:2},{digest:'f'.repeat(64)},{report:'bad record'},
    {settings:{...settings,radius:5}}])await assert.rejects(verifiedInspection(doc,{...job,...edit}))
})

test('Only verified, internally consistent surface rows cross with a project',async()=>{
  const doc=await syntheticDoc()
  const settings={probe:1.4,points:960},digest=await hashText(toPDB(doc.model))
  const {chain,name,number,icode,hetero}=doc.model.residues[0]
  const row={ri:0,chain,name,number,icode,hetero,altloc:'',atoms:3,area_A2:50,isolated_A2:60,buried_A2:10}
  const payload={method:'heavy-atom-sr-v1',digest,settings,units:'angstrom^2',rows:[{...row,remarks:'PRIVATE'}],
    atoms:3,area_A2:50,isolated_A2:60,buried_A2:10}
  const job={id:'b'.repeat(32),kind:'surface',state:'Complete',revision:1,digest,settings,payload,report:'PRIVATE'}
  const pkg=await buildPackage(doc,{source:true,job})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE/)
  assert.equal((await verifyPackage(pkg)).doc.cursor,1)
  for(const edit of [a=>a.result.area_A2++,a=>a.result.rows[0].ri=4,a=>a.settings.probe=1.9]){
    const changed=copied(pkg)
    edit(changed.archive)
    await assert.rejects(verifyPackage(await reseal(changed)),/surface/i)
  }
  await assert.rejects(buildPackage(doc,{job:{...job,payload:{...payload,settings:{...settings,probe:2}}}}),/settings/)
})
test('Original observation task identity survives an exact branch but is never assigned to a changed branch',async()=>{
  const {attachInspection}=await import('./observation-link.js')
  const doc=await syntheticDoc()
  const id='d'.repeat(32)
  doc.observation=await attachInspection(doc,doc.observation,{kind:'inspect',revision:1,id,
    digest:doc.observation.structureHash,settings:{site:'A:2:',radius:4}},4)
  const pkg=await buildPackage(doc,{source:true,observation:true,site:true})
  const replay=await verifyPackage(pkg)
  assert.equal(replay.remapped,false)
  assert.equal(replay.doc.observation.taskId,id)
  const sibling=await syntheticDoc()
  sibling.history[0].summary='Private metadata'
  const {createLink}=await import('./observation-link.js')
  sibling.observation=await createLink(sibling,doc.observation.reference,doc.observation.site,4)
  sibling.observation=await attachInspection(sibling,sibling.observation,{kind:'inspect',revision:1,id,
    digest:sibling.observation.structureHash,settings:{site:'A:2:',radius:4}},4)
  const remapped=await verifyPackage(await buildPackage(sibling,{source:true,observation:true,site:true}))
  assert.equal(remapped.remapped,true)
  assert.equal(remapped.doc.observation.taskId,'')
})
