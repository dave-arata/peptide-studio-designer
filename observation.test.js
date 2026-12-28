import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import {mkdtemp,rmdir,readdir} from 'node:fs/promises'
import transfer from './observation.cjs'
import {validateReference,candidates} from './reference-map.js'
import {makeProject,serialize,restore} from './project.js'
import {buildPeptide,toPDB} from './model.js'
import {verifyLink,checkedLink,receiptOf,attachInspection,inspectionPDB,createLink} from './observation-link.js'

const ref=validateReference({version:1,projectId:crypto.randomUUID(),observationId:crypto.randomUUID(),referenceId:crypto.randomUUID(),
  accession:'SYN-1',isoform:'canonical',sequence:'ACDE',position:2,residue:'C'})
function fixture(){
  return makeProject({kind:'pdb',text:'REMARK   1 TEST LOCAL HEADER\n'+toPDB(buildPeptide('ACDE'))},{name:'Local tab'})
}
test('link survives project recovery, verifies revision, and exports no source metadata',async()=>{
  const doc=fixture()
  const link=await createLink(doc,ref,candidates(doc.model,ref)[0])
  doc.observation=link
  const restored=restore(JSON.parse(JSON.stringify(serialize(doc,true))),true)
  assert.deepEqual(await verifyLink(restored,restored.observation),link)
  assert.doesNotMatch(JSON.stringify(link),/Local tab|TEST LOCAL HEADER|ATOM /)
  assert.doesNotMatch(inspectionPDB(doc.model),/Local tab|REMARK|HEADER|TITLE/)
  await assert.rejects(checkedLink({...link,reference:{...ref,sequence:'FCDE'}}),/sequence changed/i)
  await assert.rejects(checkedLink({...link,reference:{...ref,isoform:'other'}}),/link changed/)
  restored.model.atoms[0].x+=0.2
  await assert.rejects(verifyLink(restored,link),/revision/)
  doc.cursor=1
  await assert.rejects(verifyLink(doc,link),/revision/)
})
test('inspection results require the mapped site, task ID, radius, digest and revision',async()=>{
  const doc=fixture()
  const link=await createLink(doc,ref,candidates(doc.model,ref)[0])
  const job={kind:'inspect',digest:link.structureHash,revision:0,settings:{site:'A:2:',radius:6},id:'d'.repeat(32)}
  const saved=await attachInspection(doc,link,job,6)
  assert.deepEqual(saved,await verifyLink(doc,saved))
  assert.equal(transfer.validate('receipt',receiptOf(saved)).taskId,job.id)
  for(const changed of [{id:'e'.repeat(32)},{revision:1},{digest:'0'.repeat(64)},{settings:{site:'B:2:',radius:6}},{settings:{site:'A:2:',radius:5}}])
    await assert.rejects(attachInspection(doc,saved,{...job,...changed},6),/does not belong/)
})
test('portable receipt saves only verified fields and respects cancellation and extension',async()=>{
  const doc=fixture()
  const receipt=receiptOf(await createLink(doc,ref,candidates(doc.model,ref)[0]))
  const writes=[]
  const write=(file,text)=>writes.push({file,text})
  const file=path.join(os.tmpdir(),'observation.json')
  const result=await transfer.saveReceipt(receipt,opts=>{
    assert.deepEqual(opts.filters[0].extensions,['json'])
    return {filePath:file}
  },write)
  assert.deepEqual(result,{name:'observation.json'})
  assert.deepEqual(JSON.parse(writes[0].text),receipt)
  assert.equal(writes[0].file,file)
  assert.equal(receipt.sequence,undefined)
  assert.equal(await transfer.saveReceipt(receipt,()=>({canceled:true,filePath:file}),write),null)
  await assert.rejects(transfer.saveReceipt(receipt,()=>({filePath:'mapping.pslink'}),write),/\.json/)
  for(const extra of [{sequence:'ACDE'},{taskId:'bad'},{revision:-1},{number:99999}]){
    await assert.rejects(transfer.saveReceipt({...receipt,...extra},()=>assert.fail('Unexpected save prompt'),write),/Invalid receipt/)
  }
  assert.equal(writes.length,1)
})
test('one-use handoff omits sequence from command line and rejects unknown fields and expired tickets',async()=>{
  const base=await mkdtemp(path.join(os.tmpdir(),'designer-ref-'))
  const dir=path.join(base,'Peptide Studio Investigator','links')
  let arg
  const launch=async value=>{arg=value}
  await transfer.send(base,'reference',ref,launch,100)
  assert.match(arg,/^--studio-reference=[0-9a-f]{32}$/)
  assert.deepEqual(await transfer.receive(base,'reference',[arg],200),ref)
  await assert.rejects(transfer.receive(base,'reference',[arg],200))
  await assert.rejects(transfer.send(base,'reference',{...ref,notes:'private'},launch))
  await transfer.send(base,'reference',ref,launch,100)
  await assert.rejects(transfer.receive(base,'reference',[arg],310000),/Expired/)
  await assert.rejects(transfer.send(base,'reference',ref,async()=>{throw Error('not installed')}))
  assert.deepEqual(await readdir(dir),[])
  await rmdir(dir)
  await rmdir(path.dirname(dir))
  await rmdir(base)
})
