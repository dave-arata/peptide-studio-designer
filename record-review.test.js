import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeProject,change} from './project.js'
import {demo,parseRows,matchingSites} from './patient-model.js'
import {comparisonExample} from './campaign-drafts.js'
import {inspectTemplate,bindTemplate} from './campaign-portable.js'
import {composeRecord,readRecord,comparison,methods,reusableTemplate,observationSummary} from './record-review-model.js'
import {spatialSummary} from './record-review.js'
import {hashText} from './observation-link.js'
const types=[{id:'inspect',title:'Inspect structure',fields:[
  {key:'peptide',kind:'peptide',label:'Structure'},
  {key:'positions',kind:'text',label:'Positions'},
  {key:'radius',kind:'float',label:'Radius'}
]}]
function fixture(){
  const chart=demo(),row=chart.sites[0],plan=comparisonExample('PRIVATE')
  chart.code=chart.id=chart.notes=row.specimen=row.label=row.date='PRIVATE'
  plan.name='PRIVATE'
  const run={id:'PRIVATE',plan,state:'Complete',stages:plan.stages.map(s=>({id:s.id,kind:s.kind,manifest:'PRIVATE',taskId:'PRIVATE',state:'Complete'}))}
  const models=['helix','extended'].map(shape=>{
    const doc=makeProject({kind:'sequence',sequence:'ACDEKLIMN',shape},{name:'PRIVATE'})
    doc.options.selected=2
    doc.source='PRIVATE'
    return doc
  })
  change(models[0],{action:'mutate',ri:5,letter:'A',rotamer:0})
  return {chart,row,models,run,types}
}
const copied=data=>JSON.parse(JSON.stringify(data))
test('Reopen isolated records and compare two exact revisions, without local files or chart references',async()=>{
  const args=fixture(),pkg=await composeRecord({...args,coordinates:true,details:true})
  assert.doesNotMatch(JSON.stringify(pkg),/PRIVATE|Core A|SIM-01|training phantom|1UBQ/)
  const {report,models}=await readRecord(copied(pkg))
  assert.equal(report.finding.value,2.8)
  assert.equal(report.finding.change,'G696A')
  assert.deepEqual(report.models[0].actions,['mutate'])
  assert.notEqual(models[0].doc.entryId,args.models[0].entryId)
  assert.ok(models.every(m=>m.state==='Geometry reproduced'&&m.doc.options.selected===2))
  assert.ok(comparison(report).length)
  assert.ok(methods(report).join(' ').includes('radius')||methods(report).join(' ').includes('cutoff'))
  const template=reusableTemplate(report,types)
  const model=inspectTemplate(template,types)
  const values=new Map(model.fields.map(f=>[f.id,f.field.kind==='peptide'?'new.pdb':'2']))
  const plan=bindTemplate(model,types,values,new Map([['local','local']]))
  assert.equal(plan.stages[0].params.peptide,'new.pdb')
  assert.equal(plan.stages[0].params.radius,4)
  assert.throws(()=>reusableTemplate(report,[]),/unavailable|missing/)
})
test('An omitted source leaves recorded numbers and disables replay only for that entry',async()=>{
  const pkg=await composeRecord({...fixture(),coordinates:true})
  pkg.sources[0]=null
  const {models}=await readRecord(copied(pkg))
  assert.equal(models[0].state,'Missing source')
  assert.equal(models[0].doc,null)
  assert.equal(models[1].state,'Geometry reproduced')
})
test('Tampering with a report, a source or contact numbers after recomputing checksums is visible',async()=>{
  const original=await composeRecord({...fixture(),coordinates:true})
  const pkg=copied(original)
  pkg.report.models[0].contacts[0].distance=0
  await assert.rejects(readRecord(pkg),/checksum changed/)
  const {format,report}=pkg
  pkg.sha256=await hashText(JSON.stringify({format,report}))
  await assert.rejects(readRecord(pkg),/did not reproduce/)
  original.sources[0].project.input.sequence='G'
  await assert.rejects(readRecord(original),/checksum changed/)
})
test('By default only the observation type and origin leave the chart, never a missing or qualitative number',async()=>{
  const {chart,row}=fixture()
  const receipt=await composeRecord({chart,row})
  assert.doesNotMatch(JSON.stringify(receipt),/PRIVATE|G696A|NTRK3|log2FC/)
  await readRecord(copied(receipt))
  row.depth=0
  assert.equal(observationSummary(chart,row,true).value,null)
  const lab=chart.labs[0];lab.test=lab.unit='PRIVATE'
  const output=observationSummary(chart,lab,true)
  assert.equal(output.value,null)
  assert.doesNotMatch(JSON.stringify(output),/PRIVATE/)
  assert.throws(()=>observationSummary(chart,{...lab},true),/this chart/)
})
test('Specimen uncertainty needs a location and disallowed overlays never reveal a marker',()=>{
  const hdr='gene,x,y,z,uncertainty_mm\n'
  assert.throws(()=>parseRows(hdr+'BRAF,,,,1',true),/uncertainty/)
  assert.throws(()=>parseRows(hdr+'BRAF,0,1,0,-2',true),/uncertainty/)
  const row=parseRows(hdr+'BRAF,0,1,0,2.3',true).sites[0]
  const p={sites:[row],scan:{dims:[8,8,8],spacing:[1,1,1]},review:{ok:false}}
  assert.match(spatialSummary(p,row).join(' '),/No marker.*2.3 mm/)
  p.review={ok:true};p.approved=true
  assert.match(spatialSummary(p,row).join(' '),/voxel 1, 8, 1/)
})
test('DBREF matching rejects accession conflicts, wrong isoform and mixed provenance',()=>{
  const ref='DBREF  6KZD A  528   839  UNP    Q16288   NTRK3_HUMAN    528    839'
  const doc={model:{residues:[{chain:'A',letter:'G',number:696}]}}
  const check=(text,id)=>matchingSites(text,doc,{target:[{chains:'A'}]},'G696A',id)
  assert.equal(check(ref,'Q16288').length,1)
  assert.equal(check(ref,'Q16288-2').length,0)
  assert.equal(check(ref+'\n'+ref.replace('Q16288','A12345'),'Q16288').length,0)
})
