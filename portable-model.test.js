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
import {parseSDF} from './ligand.js'
import {defineRegions} from './antibody-regions.js'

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

const ligand='PRIVATE molecule\nPRIVATE program 3D\nPRIVATE notes\n'+
  '  3  2  0  0  0  0  0  0  0  0999 V2000\n'+
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '    1.5000    0.0000    0.1000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '    2.5000    0.5000    0.2000 O   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '  1  2  1  6\n  2  3  1  0\nM  CHG  1   3  -1\nM  ISO  1   1  13\nM  END\n'

test('Ligand history keeps atoms, charges, stereo, isotopes, replacements and removals without annotations',async()=>{
  const doc=await syntheticDoc(),n=doc.model.residues.length
  const edit={action:'ligand',mol:ligand,fields:'> <PRIVATE>\nPRIVATE\n\n',name:'PRIVATE',center:[4,5,6],pose:'PRIVATE',search:{id:'PRIVATE'}}
  change(doc,edit)
  change(doc,{...edit,replace:n,center:[20,0,4]})
  const original=toPDB(doc.model)
  change(doc,{action:'ligand',remove:n})
  const pkg=await buildPackage(doc,{source:true})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE/)
  const result=(await verifyPackage(copied(pkg))).doc
  assert.equal(result.model.residues.length,n)
  goTo(result,3)
  assert.equal(toPDB(result.model),original)
  const rec=parseSDF(result.model.residues[n].ligand.mol)[0]
  assert.equal(rec.charge,-1)
  assert.equal(rec.atoms[0].isotope,13)
  assert.equal(rec.is3D,true)
  assert.match(rec.mol,/1  2  1  6/)
  goTo(result,2)
  assert.notEqual(toPDB(result.model),original)
  pkg.project.history[1].mol=pkg.project.history[1].mol.replace('Ligand','PRIVATE')
  await assert.rejects(verifyPackage(await reseal(pkg)))
})

test('Preparation scope, ligand bond order and site proposals replay without private labels',async()=>{
  const doc=await syntheticDoc()
  change(doc,{action:'ligand',mol:ligand})
  const [a,b]=doc.model.residues.at(-1).atoms.map(i=>doc.model.atoms[i].serial)
  change(doc,{action:'preparation',choices:[{ri:1,state:'Neutral',note:'PRIVATE'}],scope:[doc.model.residues.length-1],
    bond:{from:a,to:b,order:2,label:'PRIVATE'},stripH:false,removeWaters:false,refinement:'Keep coordinates',summary:'PRIVATE'})
  const input=await buildPackage(doc,{source:true})
  assert.doesNotMatch(JSON.stringify(input),/PRIVATE/)
  const result=(await verifyPackage(copied(input))).doc
  assert.deepEqual(result.history.at(-1).choices,[{ri:1,state:'Neutral'}])
  assert.deepEqual(result.model.conect,doc.model.conect)
  const changed=copied(input)
  changed.project.history.at(-1).choices[0].state='PRIVATE'
  await assert.rejects(verifyPackage(await reseal(changed)))
})

async function record(doc,kind,settings,payload){
  return {kind,id:'4'.repeat(32),state:'Complete',digest:await hashText(toPDB(doc.model)),
    revision:doc.cursor,settings,payload,message:'PRIVATE',report:'PRIVATE'}
}
test('Side-chain archive verifies atom mapping, movement and energies, leaving coordinates untouched',async()=>{
  const doc=await syntheticDoc(),ri=0
  const {x,y,z}=doc.model.atoms.find(a=>a.ri===ri&&a.name==='CB')
  const job=await record(doc,'relax',{ri},{engine:'OpenMM',version:'8.6.1',before:9,after:3,positions:{CB:[x,y,z+.01]},notes:'PRIVATE'})
  const pkg=await buildPackage(doc,{job,source:true})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE/)
  assert.equal(pkg.archive.result.shifts[0].distance,.01)
  assert.equal(toPDB((await verifyPackage(copied(pkg))).doc.model),toPDB(doc.model))
  for(const edit of [p=>p.archive.result.before=-5,p=>p.archive.result.shifts[0].distance++,
    p=>p.archive.settings.ri++,p=>p.archive.result.positions.CB[0]+=10,p=>p.archive.result.positions.N=[0,0,0]]){
    const changed=copied(pkg)
    edit(changed)
    await assert.rejects(verifyPackage(await reseal(changed)))
  }
})

test('Numbering history and archive reproduce antibody boundaries, reject label and sequence mismatches',async()=>{
  const doc=makeProject({kind:'sequence',sequence:'A'.repeat(128),shape:'helix'})
  const positions=doc.model.residues.map((r,index)=>{
    const n=String(index+1)
    return {index,letter:r.letter,author:n,imgt:n,kabat:n,chothia:n,private:'PRIVATE'}
  })
  const row=defineRegions({positions,id:'A',ok:true,role:'Heavy',version:'2.0.6',warnings:['PRIVATE']})
  const job=await record(doc,'numbering',{},[row])
  const archive=await buildPackage(doc,{source:true,job})
  assert.doesNotMatch(JSON.stringify(archive),/PRIVATE/)
  await verifyPackage(copied(archive))
  for(const edit of [r=>r.positions[2].letter='G',r=>r.positions[1].author='5',r=>r.positions[5].imgt='3',r=>r.cdrs[0].end='44']){
    const changed=copied(archive)
    edit(changed.archive.result[0])
    await assert.rejects(verifyPackage(await reseal(changed)))
  }
  change(doc,{action:'number',rows:[defineRegions(row,'chothia','kabat')]})
  const check=await buildPackage(doc,{source:true})
  assert.doesNotMatch(JSON.stringify(check),/PRIVATE/)
  const restored=(await verifyPackage(copied(check))).doc
  assert.deepEqual(restored.roles.A.cdrs,doc.roles.A.cdrs)
  assert.equal(restored.roles.A.display,'kabat')
})
