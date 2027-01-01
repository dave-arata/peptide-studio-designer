import {makeProject,restore,change} from './project.js'
import {fabDomains} from './fab.js'
import {availableDefinitions,availableLabels,defineRegions} from './antibody-regions.js'
import {compareAntibodies,clusterLoops,comparisonCSV} from './antibody-comparison.js'

const releases=['imgt','kabat','chothia']
const bundled=[
  ['1FDL','D1.3 Fab','Lysozyme · observed Fab complex'],
  ['3HFM','HyHEL-10 Fab','Lysozyme · observed Fab complex'],
  ['1N8Z','Trastuzumab Fab','HER2 · humanized antibody'],
  ['1BVK','HuLys11','Lysozyme · humanized antibody'],
  ['1JHL','D11.15','Lysozyme · observed Fab complex']
]
const initial={id:'v1',date:'2026-12-28',count:bundled.length,label:'Bundled Fab references'}
const sources=new WeakMap(),sessions=new WeakMap()
const clean=x=>JSON.parse(JSON.stringify(x))
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x)))),b=>b.toString(16).padStart(2,'0')).join('')
const title=(s,optional=false)=>{
  if(optional&&s==null)return ''
  if(typeof s!=='string'||(!s.trim()&&!optional)||s.length>(optional?500:80)||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))
    throw Error('Use a name of 1–80 characters and an annotation up to 500 characters.')
  return s.trim()
}
function selectDomains(domains,h,l){
  const chosen=[['Heavy',h],['Light',l]].map(([role,id])=>domains.find(d=>d.role===role&&d.id===id))
  if(chosen.some(d=>!d)||h===l)throw Error('Choose a numbered heavy and light chain from the same model.')
  const schemes=releases.filter(k=>chosen.every(d=>availableDefinitions(d).includes(k)&&availableLabels(d).includes(k)))
  if(!schemes.length)throw Error('These two domains share no complete numbering scheme.')
  const withoutModel=({model,...row})=>clean(row)
  return {schemes,heavy:withoutModel(chosen[0]),light:withoutModel(chosen[1])}
}
function makeRecord(meta,snapshot,version){
  const result=clean({...meta,version,heavy:snapshot.heavy,light:snapshot.light,schemes:snapshot.schemes})
  sources.set(result,snapshot)
  return result
}
function restoreModel(record){
  const snapshot=sources.get(record)
  if(!snapshot)throw Error('Reopen this reference from its original library.')
  return restore({...snapshot.project,name:record.name,source:'Antibody library · '+record.origin})
}
export function referenceProject(record,scheme=record.schemes[0]){
  if(!record.schemes.includes(scheme))throw Error('This reference lacks the selected scheme.')
  const doc=restoreModel(record)
  const rows=[record.heavy,record.light].map(row=>defineRegions(row,scheme,scheme))
  change(doc,{action:'number',rows})
  doc.properties={library_version:record.version,template_id:record.id,numbering_scheme:scheme,
    reference_digest:record.hash,heavy_chain:record.heavy.id,light_chain:record.light.id}
  return doc
}
function domainsFor(record){
  const {model}=restoreModel(record)
  return {heavy:{...record.heavy,model},light:{...record.light,model}}
}
function capture(doc){
  // Exclude the chart link, custom properties, camera, selections and redo history.
  return clean({format:'peptide-studio-designer',version:1,example:doc.example,input:doc.input,
    cursor:doc.cursor,history:doc.history.slice(0,doc.cursor)})
}
async function calculate(input,parent,donor,panel){
  const args=[input,domainsFor(parent),domainsFor(donor),panel]
  if(typeof Worker==='undefined')return compareAntibodies(...args)
  const worker=new Worker(new URL('./antibody-compare-worker.js',import.meta.url),{type:'module'})
  try{
    return await new Promise((resolve,reject)=>{
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.report)
      worker.onerror=e=>reject(Error(e.message||'The antibody comparison could not start.'))
      worker.postMessage(args)
    })
  }finally{worker.terminate()}
}

export async function openVault(io){
  if(!sessions.has(io))sessions.set(io,createVault(io).catch(e=>{sessions.delete(io);throw e}))
  return sessions.get(io)
}
async function createVault(io){
  const store=io.antibodyVault
  const example=async key=>JSON.parse(await io.example(key))
  const [panel,...maps]=await Promise.all(['germline-panel','fab-domains','1JHL-domains','1BVK-domains'].map(example))
    .catch(()=>{throw Error('Reference panel or numbering cache unavailable. Repair this installation.')})
  const cache=Object.assign({},...maps)
  const panelHash=await digest(panel)
  const domains=doc=>doc.preview?[]:fabDomains(doc,cache)
  const builtins=new Map()
  for(const [id,name,annotation] of bundled){
    const entry=cache[id]
    const text=await io.example(id).catch(()=>null)
    if(!entry||!text||await digest(text)!==entry.digest)throw Error('Reference '+id+' is unavailable or changed. Restore the original PDB and numbering cache.')
    const doc=makeProject({kind:'pdb',text})
    const list=fabDomains(doc,{[id]:entry})
    const chain=role=>list.find(row=>row.role===role)?.id
    const snapshot={project:capture(doc),...selectDomains(list,chain('Heavy'),chain('Light'))}
    const meta={id,name,annotation,origin:'PDB '+id,hash:await digest(snapshot)}
    builtins.set(id,{meta,snapshot})
  }
  const versions=async()=>[...await store('list','version'),{...initial}]
  const manifest=async id=>{
    if(id==='v1')return {...initial,records:[...builtins.values()].map(e=>e.meta)}
    return store('read','version',id)
  }
  async function get(id){
    const data=await manifest(id)
    const records=[]
    for(const meta of data.records){
      const entry=builtins.get(meta.id)
      if(entry&&entry.meta.hash!==meta.hash)throw Error('Reference '+meta.id+' changed since this version was recorded.')
      const snapshot=entry?entry.snapshot:await store('read','source',meta.hash)
      records.push(makeRecord({...meta},snapshot,id))
    }
    return {...data,records}
  }
  async function revise(version,{label,add,remove,update}={}){
    label=title(label)
    const base=await manifest(version)
    if([add,remove,update].filter(Boolean).length!==1)throw Error('Choose one record to add, remove or annotate.')
    let records=base.records.map(m=>({...m}))
    if(add){
      const {doc,heavy,light}=add
      if(!doc||doc.preview)throw Error('Finish the selected model preview first.')
      if(records.length>=48)throw Error('Keep at most 48 paired models in one library.')
      const chosen=selectDomains(domains(doc),heavy,light)
      const name=title(add.name),annotation=title(add.annotation,true)
      const source={project:capture(doc),...chosen}
      const hash=await digest(source)
      await store('create','source',hash,source)
      records.push({id:crypto.randomUUID(),name,annotation,hash,origin:'Local model · revision '+source.project.cursor})
    }else{
      const i=records.findIndex(m=>m.id===(remove||update.id))
      if(i<0)throw Error('Record unavailable in this library version.')
      if(remove){
        if(records.length===1)throw Error('Keep at least one paired template.')
        records.splice(i,1)
      }else records[i]={...records[i],name:title(update.name),annotation:title(update.annotation,true)}
    }
    const id=crypto.randomUUID()
    await store('create','version',id,{id,label,base:version,date:new Date().toISOString(),records})
    return get(id)
  }
  async function compare(input,library){
    const {version,parent,donor,scheme}=input
    library??=await get(version)
    const refs=[parent,donor].map(id=>library.records.find(r=>r.id===id))
    if(!refs.every(Boolean))throw Error('The selected template is unavailable in this library version.')
    if(!refs.every(r=>r.schemes.includes(scheme)))throw Error('The selected scheme is unavailable for this pair.')
    const report=await calculate(input,...refs,panel)
    return clean({...report,provenance:{format:1,panelHash,models:refs.map(({id,hash,origin,heavy,light})=>({
      id,hash,origin,heavy:heavy.id,light:light.id,numbering:[heavy.version,light.version]}))}})
  }
  async function verify(report){
    const {version,parent,donor,scheme,pair,references}=report
    const library=await get(version)
    if(report.provenance?.panelHash!==panelHash)throw Error('The original human reference panel is unavailable or has changed.')
    const result=await compare({version,parent,donor,scheme,pair,references},library)
    if(await digest(result)!==await digest(report))throw Error('Recalculated results differ from the saved comparison. Check reference versions and numbering.')
    return {report:result,library}
  }
  async function save(name,report){
    name=title(name)
    const snapshot=clean(report)
    await verify(snapshot)
    const id=crypto.randomUUID()
    return store('create','review',id,{id,name,date:new Date().toISOString(),version:snapshot.version,report:snapshot})
  }
  const replay=async id=>{
    const row=await store('read','review',id)
    if(row.report?.version!==row.version)throw Error('The saved reference version does not match the comparison.')
    return verify(row.report)
  }
  return {versions,get,revise,domains,model:referenceProject,compare:input=>compare(input),save,restore:replay,
    clusters:(library,scheme)=>clusterLoops(library.records.filter(r=>r.schemes.includes(scheme)),scheme),
    exportCSV:comparisonCSV,saved:()=>store('list','review'),deleteSaved:id=>store('delete','review',id)}
}
