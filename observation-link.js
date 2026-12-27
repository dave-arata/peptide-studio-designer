import {toPDB} from './model.js'
import {validateReference,verifyMapping,sequenceHash} from './reference-map.js'

export const format='peptide-studio-observation/1'
const sha=/^[0-9a-f]{64}$/
export async function hashText(text){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
// Coordinates, atom identity and chain breaks are sufficient for inspection.
// Leave source headers, titles, remarks and experimental annotations behind.
export function inspectionPDB(model){
  const records=toPDB(model).split('\n').filter(s=>/^(ATOM  |HETATM|TER$)/.test(s))
  return records.join('\n')+'\nEND\n'
}
export function revisionLineage({input,history,cursor,roles}){
  return hashText(JSON.stringify([input,history.slice(0,cursor),roles]))
}
function canonical(raw){
  const {reference,sequenceHash,structureHash,lineage,revision,site,radius,taskId}=raw??{}
  const fail=()=>{throw Error('Invalid observation link. Export a new copy from the source project.')}
  if(raw?.format!==format||![sequenceHash,structureHash,lineage].every(x=>typeof x==='string'&&sha.test(x))||
     !Number.isInteger(revision)||revision<0||revision>5000||typeof taskId!=='string'||!/^(?:[a-f0-9]{32})?$/.test(taskId)||
     !Number.isFinite(radius)||radius<1||radius>10||!site)fail()
  const {ri,chain,number,icode,segment,offset}=site
  if(![ri,number,segment,offset].every(Number.isSafeInteger)||ri<0||number< -999||number>9999||segment<0||
    ![chain,icode].every(x=>typeof x==='string'&&/^[A-Za-z0-9]?$/.test(x)))fail()
  return {format,reference:validateReference(reference),sequenceHash,structureHash,lineage,revision,
    site:{ri,chain,number,icode,segment,offset},radius,taskId}
}
async function seal(raw){
  const body=canonical(raw)
  return {...body,checksum:await hashText(JSON.stringify(body))}
}
export async function checkedLink(raw){
  const value=await seal(raw)
  if(value.sequenceHash!==await sequenceHash(value.reference))throw Error('The reference sequence changed. Reopen the original reference.')
  if(raw.checksum!==value.checksum)throw Error('The saved link changed. Check the isoform, site and revision against the original link.')
  return value
}
export async function createLink(doc,reference,chosen,radius=4){
  const site=verifyMapping(doc.model,reference,chosen)
  const cursor=doc.cursor,model=doc.model
  const lineage=await revisionLineage(doc)
  const structureHash=await hashText(inspectionPDB(model))
  if(model!==doc.model||cursor!==doc.cursor||doc.preview)throw Error('Reopen the mapping after editing.')
  return seal({format,reference,sequenceHash:await sequenceHash(reference),structureHash,lineage,
    revision:cursor,site,radius,taskId:''})
}
export async function verifyLink(doc,raw){
  const value=await checkedLink(raw)
  const current=await createLink(doc,value.reference,value.site,value.radius)
  if(value.revision!==current.revision||value.lineage!==current.lineage||value.structureHash!==current.structureHash)
    throw Error('This is a different structure revision. Reconnect the matching Designer project or return to r'+value.revision+'.')
  return value
}
export async function attachInspection(doc,raw,job,radius){
  const value=await verifyLink(doc,raw)
  const {chain,number,icode}=value.site
  if(job.kind!=='inspect'||job.revision!==value.revision||job.digest!==value.structureHash||
     !job.id||value.taskId&&job.id!==value.taskId||job.settings?.site!==[chain,number,icode].join(':')||
     job.settings.radius!==radius||value.taskId&&value.radius!==radius)
    throw Error('Inspection does not belong to this link.')
  return seal({...value,radius,taskId:job.id})
}
export function receiptOf(value){
  const {reference:{projectId,observationId,referenceId},sequenceHash,structureHash,revision,site:{chain,number,icode},taskId}=value
  return {version:1,projectId,observationId,referenceId,sequenceHash,structureHash,revision,chain,number,icode,taskId}
}
