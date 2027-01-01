// Isolated finding receipts. Do not serialize chart objects, task parameters,
// local titles, specimen labels, paths, job IDs or free text into this file.
import {hashText} from './observation-link.js'
import {buildPackage,verifyPackage,inspectGeometry} from './portable-model.js'
import {prepareTemplate,exportTemplate,inspectTemplate} from './campaign-portable.js'
import {geneOK} from './patient-model.js'
import {ordered} from './campaign-plan.js'

export const recordFormat='peptide-studio/finding/1'
export const recordLimit=32*1024*1024
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const hash=x=>hashText(JSON.stringify(x))
const valid=(flag,message='Invalid research record. Choose the original file.')=>{if(!flag)throw Error(message)}
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const code=x=>typeof x==='string'&&/^[A-Z0-9]{6}(?:[A-Z0-9]{4})?(?:-\d{1,3})?$/.test(x)
const variant=x=>typeof x==='string'&&/^[ACDEFGHIKLMNPQRSTVWY][1-9]\d{0,6}[ACDEFGHIKLMNPQRSTVWY*]$/.test(x)
const units=['log2FC','TPM','FPKM','CPM','counts','reads','%','mg/dL','g/dL','mg/L','g/L','µg/L','ng/mL','mmol/L','μmol/L','µmol/L','U/L','10⁹/L','10¹²/L','K/µL']
const labs=['Hemoglobin','Platelets','Hematocrit','Glucose','ALT','AST','Creatinine','Albumin','LDH','WBC','RBC','Sodium','Potassium']
const origins=['Synthetic','Public example','Local record']
const rowTypes=['Lab','Variant','Expression','Variant + expression','Finding']
const modelKinds=['Predicted','User-built','Imported','Edited']
const operations=['preparation','mutate','workbench','pack','chemistry','ligand','relax','torsion','chi1','number','annotate','Other']
const states=['Queued','Running','Paused','Review','Blocked','Complete','Failed','Cancelled','Skipped','Waiting','Awaiting checks','Other']
const safeState=x=>states.includes(x)?x:'Other'
const isValue=x=>x!==''&&x!=null&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(String(x))&&Number.isFinite(+x)
export const origin=p=>p.demo?'Synthetic':p.id?.startsWith('public-')?'Public example':'Local record'
export function rowType(r){
  if(r.test)return 'Lab'
  const numeric=r.value!=null||r.expression!=null
  return r.mutation&&r.mutation!=='—'?numeric?'Variant + expression':'Variant':numeric?'Expression':'Finding'
}
export function modelKind(d){
  if(d.cursor)return 'Edited'
  if(d.input?.kind==='sequence')return 'User-built'
  return /\b(predicted|prediction|alphafold|boltz|esmfold)\b/i.test(d.source||'')?'Predicted':'Imported'
}
export function observationSummary(chart,row,details=false){
  valid(row&&(chart.sites?.includes(row)||chart.labs?.includes(row)),'Choose one observation from this chart.')
  const x=row.expression??row.value,unit=details&&units.includes(row.unit)?row.unit:null
  return {origin:origin(chart),type:rowType(row),details:!!details,
    gene:details&&typeof row.gene==='string'&&geneOK(row.gene)?row.gene:null,
    change:details&&variant(row.mutation)?row.mutation:null,
    accession:details&&code(row.accession)?row.accession:null,
    test:details&&labs.includes(row.test)?row.test:null,
    value:unit&&row.depth!==0&&isValue(x)?Number(x):null,unit}
}
// Convert all literal input files AND prerequisite file names to blank slots.
// Dependencies remain explicit. Asking again is safer than exposing a path.
export async function campaignReceipt(run,types){
  valid(run?.id&&run.plan?.stages?.length&&Array.isArray(run.stages),'Choose a saved campaign run.')
  const plan=structuredClone(run.plan)
  for(const stage of plan.stages){
    const fields=types.find(t=>t.id===stage.kind)?.fields||[]
    for(const f of fields)if(['file','peptide','folder'].includes(f.kind)&&String(stage.params[f.key]||'').startsWith('@'))
      stage.params[f.key]='input-'+stage.id+'-'+f.key
  }
  const model=prepareTemplate(plan,types),template=exportTemplate(model)
  inspectTemplate(template,types)
  const stages=[],ids=ordered(plan.stages).map(s=>s.id)
  valid(template.slots.length<=500,'This campaign has more than 500 named inputs.')
  for(const [i,s] of model.plan.stages.entries()){
    // prepareTemplate orders prerequisites before dependents.
    const source=run.stages.find(r=>r.id===ids[i])
    valid(source&&source.kind===s.kind,'Campaign stage history is incomplete.')
    stages.push({id:s.id,state:safeState(source.state),task:source.taskId?await hash(source.taskId):null,
      manifest:source.manifest?await hash(source.manifest):null})
  }
  return {run:await hash(run.id),plan:await hash(run.plan),state:safeState(run.state),stages,template}
}
const key=s=>[s.chain||'',s.number,s.icode||''].join(':')
function geometry(doc,address,radius){
  const result=inspectGeometry(doc.model,{site:address,radius,positions:''})
  return {residues:result.coverage.reduce((sum,x)=>sum+x.count,0),chains:result.coverage.length,
    contacts:result.contacts.sort((a,b)=>a.distance-b.distance||a.key.localeCompare(b.key))}
}
function history(d){
  return d.history.slice(0,d.cursor).map(r=>operations.includes(r.action)?r.action:'Other')
}
async function modelReceipt(doc,address,radius,include){
  const site=doc.model.residues.find(s=>!s.hetero&&key(s)===address)
  valid(site,'The comparison entry has no protein residue at the same chain, number and insertion code.')
  const revision=doc.cursor,model=doc.model
  const pkg=await buildPackage(doc,{source:include})
  valid(revision===doc.cursor&&doc.model===model&&!doc.preview,'The structure changed during review.')
  const details={kind:modelKind(doc),residue:site.name,actions:history(doc),...geometry(doc,address,radius)}
  const summary={...details,witness:pkg.witness,source:include?pkg.sha256:null}
  return {summary,source:include?pkg:null}
}
export function comparison(report){
  const [a,b]=report.models
  if(!b)return []
  const left=new Map(a.contacts.map(c=>[c.key,c])),right=new Map(b.contacts.map(c=>[c.key,c]))
  return [...new Set([...left.keys(),...right.keys()])].map(site=>{
    const x=left.get(site),y=right.get(site)
    return {site,first:x?.distance??null,second:y?.distance??null,
      status:x&&y?(x.name===y.name?'Both':'Residue differs'):x?'First only':'Second only'}
  })
}
export async function composeRecord({chart,row,details=false,models=[],radius=4,coordinates=false,run,types}){
  valid(models.length<=2&&new Set(models).size===models.length,'Choose two different entries.')
  const finding=observationSummary(chart,row,details)
  const site=models[0]?.model.residues[models[0]?.options.selected]
  valid(!models.length||site&&!site.hetero,'Select a protein residue in Designer, then reopen this review.')
  const address=site?key(site):null
  const items=await Promise.all(models.map(d=>modelReceipt(d,address,radius,coordinates)))
  const campaign=run?await campaignReceipt(run,types):null
  const report={finding,address,radius:address?radius:null,models:items.map(x=>x.summary),campaign}
  const data={format:recordFormat,report,sha256:await hash({format:recordFormat,report}),sources:items.map(x=>x.source)}
  valid(new TextEncoder().encode(JSON.stringify(data)).length<=recordLimit,'Package exceeds 32 MiB. Remove coordinates or compare fewer models.')
  return data
}
function reviewSummary(r){
  const f=r?.finding
  valid(f&&origins.includes(f.origin)&&rowTypes.includes(f.type)&&typeof f.details==='boolean'&&
    (f.gene===null||typeof f.gene==='string'&&geneOK(f.gene))&&(f.change===null||variant(f.change))&&
    (f.accession===null||code(f.accession))&&(f.test===null||labs.includes(f.test))&&
    (f.value===null||Number.isFinite(f.value)&&f.unit)&&(f.unit===null||units.includes(f.unit))&&
    (f.details||[f.gene,f.change,f.accession,f.test,f.value,f.unit].every(x=>x===null)))
  const isSite=x=>typeof x==='string'&&/^[A-Za-z0-9]?:-?\d{1,4}:[A-Za-z0-9]?$/.test(x)
  valid(Array.isArray(r.models)&&r.models.length<=2&&(r.models.length?
    isSite(r.address)&&Number.isFinite(r.radius)&&r.radius>=1&&r.radius<=10:r.address===null&&r.radius===null))
  for(const m of r.models){
    const w=m.witness
    valid(w&&digest(w.lineage)&&digest(w.coordinates)&&digest(w.structureHash)&&w.site===null&&
      Number.isSafeInteger(w.revision)&&w.revision>=0&&w.revision<=5000&&
      modelKinds.includes(m.kind)&&/^[A-Za-z0-9]{1,3}$/.test(m.residue)&&Array.isArray(m.actions)&&
      m.actions.length===w.revision&&m.actions.every(a=>operations.includes(a))&&
      (m.source===null||digest(m.source))&&[m.residues,m.chains].every(n=>Number.isSafeInteger(n)&&n>0)&&
      Array.isArray(m.contacts)&&m.contacts.length<=100000&&m.contacts.every(c=>isSite(c.key)&&/^[A-Za-z0-9]{1,3}$/.test(c.name)&&
        Number.isFinite(c.distance)&&c.distance>=0&&c.distance<=r.radius+.00005))
  }
  if(r.campaign){
    const {run,plan,state,stages,template}=r.campaign
    valid(digest(run)&&digest(plan)&&states.includes(state)&&Array.isArray(stages)&&stages.length<=100&&stages.length>0&&
      template?.plan?.stages?.length===stages.length&&template?.files?.length===0&&Array.isArray(template?.slots)&&template.slots.length<=5000)
    valid(stages.every((s,i)=>s.id==='s'+(i+1)&&s.id===template.plan.stages[i]?.id&&
      /^[\w-]{1,64}$/.test(template.plan.stages[i]?.kind)&&states.includes(s.state)&&
      (s.task===null||digest(s.task))&&(s.manifest===null||digest(s.manifest))))
  }else valid(r.campaign===null)
}
// Checksums protect the recorded report. A copied file may omit source slots.
// Never restore a model until the original portable reader and a fresh
// coordinate measurement have both agreed with this exact manifest entry.
export async function readRecord(data){
  valid(data?.format===recordFormat&&Array.isArray(data.sources)&&data.sources.length<=2)
  const {format,report,sha256,sources}=data
  valid(sha256===await hash({format,report}),'Report checksum changed. Do not rely on this copy.')
  reviewSummary(report)
  valid(sources.length<=report.models.length)
  const models=[]
  for(const [i,m] of report.models.entries()){
    const source=sources[i]
    if(source==null){
      models.push({state:m.source?'Missing source':'Summary only',doc:null})
      continue
    }
    valid(source.sha256===m.source&&source.project&&!source.archive&&!source.sketch&&!source.observation&&same(source.witness,m.witness),
      'Coordinate attachment does not match the report.')
    const {doc}=await verifyPackage(source)
    const ri=doc.model.residues.findIndex(s=>!s.hetero&&key(s)===report.address)
    const check=geometry(doc,report.address,report.radius)
    valid(ri!==-1&&m.residue===doc.model.residues[ri].name&&same(history(doc),m.actions)&&
      same(check,{residues:m.residues,chains:m.chains,contacts:m.contacts}),'The contact report did not reproduce.')
    doc.options.selected=ri
    models.push({state:'Geometry reproduced',doc})
  }
  return {report,sha256,models}
}
export function reusableTemplate(report,types){
  const template=structuredClone(report.campaign.template)
  valid(!template.legacy&&Array.isArray(template.files)&&template.files.length===0)
  inspectTemplate(template,types)
  return template
}
export function methods(report){
  const {finding:f,models,campaign}=report
  const lines=[f.origin+' · '+f.type, f.details?
    [f.gene,f.accession,f.change,f.test,f.value===null?'Value not included':f.value+' '+f.unit].filter(Boolean).join(' · '):
    'Observation type only. No analyte or result was shared.']
  if(models.length){
    lines.push('Researcher-selected link at '+report.address+' with a '+report.radius+' Å cutoff. Distances use the shortest pair of non-hydrogen protein ATOM coordinates, blank or A alternate position, rounded to PDB precision. Ligands and waters are excluded.')
    for(const [i,m] of models.entries())lines.push('Model '+(i+1)+' · '+m.kind+' · revision '+m.witness.revision+' · '+m.residue+' · '+m.contacts.length+' contacts. Edits in order — '+(m.actions.join(', ')||'none')+'.')
    if(models.length===2)lines.push('Addresses match by chain, number and insertion code only. An absent contact can also mean a missing residue. Check sequence correspondence independently.')
    lines.push('A spatial contact cannot establish binding, causation or clinical benefit. Imported coordinates may themselves be predictions.')
  }
  if(campaign)lines.push('Researcher-selected run · '+campaign.state+' · '+campaign.stages.length+' stages. The template preserves dependencies and fixed settings. Rebind all named inputs, including file references. Stage status is recorded, outputs were not re-run.')
  lines.push('Chart identifiers, specimen names, dates, scans, notes, paths and device names are omitted. A sequence, variant or uncommon measurement may still identify a source.')
  return lines
}
