import {serialize,restore} from './project.js'
import {normalizeEntryId} from './entry-properties.js'
import {checkedLink,verifyLink} from './observation-link.js'

const format='peptide-studio-workspace'
function checkEntries(docs){
  if(!Array.isArray(docs)||!docs.length)throw Error('A workspace needs at least one entry.')
  const ids=new Set()
  for(const item of docs){
    if(!item?.entryId||ids.has(normalizeEntryId(item.entryId)))throw Error('Missing or duplicate workspace entry ID.')
    ids.add(item.entryId)
  }
  return ids
}

export function packWorkspace(docs,activeIndex){
  checkEntries(docs)
  if(!Number.isInteger(activeIndex)||!docs[activeIndex])throw Error('Choose an active workspace entry.')
  if(docs.some(d=>d.preview))throw Error('Apply or cancel pending previews before saving the workspace.')
  return {format,version:1,activeId:docs[activeIndex].entryId,entries:docs.map(d=>serialize(d))}
}

export function unpackWorkspace(data,existingDocs=[]){
  if(data?.format!==format||data.version!==1)throw Error('Expected a version 1 Designer workspace.')
  const ids=checkEntries(data.entries)
  if(!ids.has(data.activeId))throw Error('Workspace has no matching active entry.')
  const active=data.entries.findIndex(entry=>entry.entryId===data.activeId)
  // Restore into detached documents. A failed entry cannot partially merge a workspace.
  const docs=data.entries.map(entry=>restore(entry))
  const occupied=new Set(existingDocs.flatMap(d=>[d.entryId,...(d.layers?.entries||[]).map(x=>x.entryId)]))
  const replacements=new Map()
  const resolve=id=>{
    if(!occupied.has(id))return id
    if(!replacements.has(id))replacements.set(id,normalizeEntryId())
    return replacements.get(id)
  }
  for(const doc of docs){
    doc.entryId=resolve(doc.entryId)
    // An unloaded source must stay unresolved, even if the receiving workspace
    // already contains another copy of that structure.
    for(const layer of doc.layers?.entries||[])layer.entryId=resolve(layer.entryId)
  }
  return {docs,active}
}

// Validate the exact, historical revision on a detached copy before navigating.
// Revision number alone is insufficient when edits have replaced a redo branch.
export async function observationTarget(doc,raw=doc.observation){
  const link=await checkedLink(raw)
  if(doc.preview||link.revision>doc.history.length)throw Error('The linked revision is unavailable in this entry.')
  const {cursor,model}=doc
  const candidate=cursor===link.revision?doc:restore({...serialize(doc),cursor:link.revision})
  await verifyLink(candidate,link)
  if(doc.cursor!==cursor||doc.model!==model||doc.preview)throw Error('The entry changed. Reopen the link.')
  return {doc,link,cursor,model}
}

export async function openObservation(target,docs,current,act){
  const {doc,link,model,cursor}=target
  const index=docs.indexOf(doc)
  if(index<0||model!==doc.model||cursor!==doc.cursor||doc.preview||current()?.preview||
     link.checksum!==doc.observation?.checksum)throw Error('The entry changed. Open its Investigator link again.')
  if(doc!==current())await act('tab',index)
  if(doc!==current())throw Error('Could not switch to the linked entry.')
  if(doc.cursor!==link.revision)await act('revision',link.revision)
  await verifyLink(doc,link)
  if(doc!==current())throw Error('The active entry changed. Open its Investigator link again.')
  await act('select',link.site.ri)
  await act('focus')
}
