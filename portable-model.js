// Portable checks are a selected revision, never a workspace or a queue backup.
// Reproduce local geometry from coordinates before allowing a document to open.
import {makeProject,change} from './project.js'
import {toPDB} from './model.js'
import {hashText,inspectionPDB,revisionLineage,createLink,verifyLink,checkedLink} from './observation-link.js'
import {verifyPoint} from './patient-model.js'
import {identity,serializeScaffold,parseScaffold,voxels} from './scaffold-model.js'
import {layouts} from './layout-core.js'
import {exportCheck} from './layout-engine.js'

const format='peptide-studio/portable-check/1'
const valid=(ok,message='The check package has unexpected or incomplete data.')=>{if(!ok)throw Error(message)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const hash=x=>hashText(JSON.stringify(x))
const pick=(x,fields)=>Object.fromEntries(fields.split(' ').filter(k=>Object.hasOwn(x,k)&&x[k]!==undefined).map(k=>[k,x[k]]))
const atomFields='ri chain number icode name'
const mismatch='The project, selected site or revision does not match the original check.'
const unsupported='This edit cannot be replayed privately. Save the check without the source or use an earlier revision.'
function editRow(row){
  const fields={torsion:'ri kind degrees',mutate:'ri letter rotamer',pack:'ri minimize',chi1:'ri degrees',chemistry:'ri kind rj',
    annotate:'chain role',workbench:'mode ri chain other start count letters keepEnds shape direction renumber',relax:'ri before after'}
  valid(row&&Object.hasOwn(fields,row.action),unsupported)
  const edit=pick(row,'action '+fields[row.action])
  for(const [key,v] of Object.entries(edit)){
    valid(typeof v==='boolean'||Number.isFinite(v)||typeof v==='string'&&
      (key==='letters'?/^[ACDEFGHIKLMNPQRSTVWY]{0,9999}$/.test(v):/^[A-Za-z0-9_-]{0,30}$/.test(v)),unsupported)
  }
  if(edit.action==='annotate')edit.cdrs=(row.cdrs||[]).map(c=>pick(c,'name start end'))
  if(edit.action==='relax'){
    valid(row.positions&&typeof row.positions==='object'&&!Array.isArray(row.positions)&&
      Object.entries(row.positions).every(([k,p])=>/^[A-Za-z0-9]{1,4}$/.test(k)&&Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)),unsupported)
    edit.positions=row.positions
  }
  edit.summary='Portable revision · '+edit.action
  return edit
}
function source(doc){
  const original=doc.input
  const input=original.kind==='sequence'?{kind:'sequence',sequence:original.sequence.toUpperCase().replace(/\s/g,''),shape:original.shape||'helix'}:
    {kind:'pdb',text:toPDB(doc.original.model).split('\n').filter(s=>/^(ATOM  |HETATM|TER$|CONECT)/.test(s)).join('\n')+'\nEND\n'}
  valid(input.kind!=='sequence'||/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(input.sequence))
  return {format:'peptide-studio-designer',version:1,name:'Portable structure',source:'Offline check',input,
    example:['protein','peptide','antibody'].includes(doc.example)?doc.example:null,
    history:doc.history.slice(0,doc.cursor).map(editRow),cursor:doc.cursor}
}
function restoreSource(value){
  valid(value?.format==='peptide-studio-designer'&&value.version===1&&['pdb','sequence'].includes(value.input?.kind)&&
    Array.isArray(value.history)&&value.history.length<=5000&&value.history.length===value.cursor)
  const doc=makeProject(value.input,{example:value.example,name:'Portable structure',source:'Offline check'})
  for(const row of value.history){
    const edit=editRow(row)
    valid(same(edit,row),unsupported)
    // Recreate the ordinary Designer edit summaries locally. Where the source
    // was already anonymous this restores the exact task lineage as well.
    delete edit.summary
    change(doc,edit)
  }
  valid(same(source(doc),value),'Only an isolated, reproducible source project can be restored.')
  return doc
}
function site(doc,index){
  const r=doc.model.residues[index]
  valid(r&&!r.hetero,'Select a protein residue for the Investigator link.')
  return pick({ri:index,...r},atomFields)
}
async function verifySite(doc,witness){
  const point={entryId:doc.entryId,site:witness.site,revision:witness.revision,
    structureHash:witness.structureHash,lineage:await revisionLineage(doc)}
  valid(same(site(doc,witness.site.ri),point.site)&&await verifyPoint(doc,point),mismatch)
  return point
}
// Independently reconstruct the Scheduler inspection from its rounded ATOM
// records. Only the numeric chain coverage and site contacts cross machines.
export function inspectGeometry(model,settings){
  const exact=settings.site||'',radius=settings.radius
  valid(typeof exact==='string'&&Number.isFinite(radius)&&radius>=1&&radius<=10&&typeof settings.positions==='string'&&
    (!settings.positions||!exact&&/^-?\d{1,4}(,-?\d{1,4}){0,31}$/.test(settings.positions)),'Unsupported inspection settings.')
  const chains=new Map(),residues=new Map()
  for(const line of inspectionPDB(model).split('\n')){
    if(!line.startsWith('ATOM  ')||!' A'.includes(line[16])||['H','D'].includes(line.slice(76,78).trim()))continue
    const ch=line[21].trim(),n=Number(line.slice(22,26)),ic=line[26].trim(),name=line.slice(17,20).trim()
    valid(Number.isInteger(n)&&/^[A-Za-z0-9]?$/.test(ch)&&/^[A-Za-z0-9]?$/.test(ic)&&/^[A-Za-z0-9]{1,3}$/.test(name))
    if(!chains.has(ch))chains.set(ch,new Set())
    chains.get(ch).add(n)
    const key=[ch,n,ic].join(':')
    if(!residues.has(key))residues.set(key,{key,name,points:[]})
    const row=residues.get(key)
    valid(row.name===name&&row.points.length<512,'Ambiguous residue in inspection.')
    row.points.push([30,38,46].map(i=>Number(line.slice(i,i+8))))
  }
  const coverage=[...chains].map(([chain,set])=>({chain,count:set.size,first:Math.min(...set),last:Math.max(...set)}))
  const selected=residues.get(exact),contacts=[]
  valid(coverage.length&&(!exact||selected),'The inspection site is missing.')
  if(selected)for(const row of residues.values()){
    if(row===selected)continue
    let distance=Infinity
    for(const [x,y,z] of selected.points)for(const [i,j,k] of row.points)distance=Math.min(distance,Math.hypot(x-i,y-j,z-k))
    if(distance<=radius)contacts.push({key:row.key,name:row.name,distance:+distance.toFixed(4)})
  }
  const positions=settings.positions?settings.positions.split(',').map(Number).map(n=>({n,
    matches:[...residues.values()].filter(r=>+r.key.split(':')[1]===n).map(r=>[r.key,r.name])})):[]
  return {coverage,positions,contacts}
}
export async function verifiedInspection(doc,job){
  valid(job?.kind==='inspect'&&job.state==='Complete'&&job.revision===doc.cursor&&/^[0-9a-f]{32}$/.test(job.id),
    'Choose a completed inspection from this revision.')
  const settings=pick(job.settings,'positions radius site')
  const raw=settings.site?inspectionPDB(doc.model):toPDB(doc.model)
  valid(job.digest===await hashText(raw)&&typeof job.report==='string','Inspection input changed.')
  const lines=job.report.split(/\r?\n/)
  const result=inspectGeometry(doc.model,settings)
  valid(lines[1]==='SHA256 '+job.digest&&result.coverage.every(c=>lines.includes('Chain '+(c.chain||'(blank)')+'   '+c.count+' positions   '+c.first+'–'+c.last))&&
    (!settings.site||lines[3]==='Exact site '+settings.site&&Number(lines[4]?.split(' ')[1])===settings.radius&&
    lines[6]===result.contacts.length+' contacting residues. Full table in contacts.csv.'),'Incomplete or mismatched Scheduler inspection.')
  return {id:job.id,kind:'inspect',revision:job.revision,digest:job.digest,reportSha256:await hashText(job.report),settings,result}
}
// Surface jobs are signed off by Scheduler before handoff. Keep only the
// method, settings and residue rows, never the output folder from its report.
const fields='ri chain number icode name hetero altloc atoms area_A2 isolated_A2 buried_A2'
const areas=['area_A2','isolated_A2','buried_A2']
function surfaceResult(model,payload){
  const message='The archived surface measurement does not match this structure.'
  valid(payload?.method==='heavy-atom-sr-v1'&&payload.units==='angstrom^2'&&Array.isArray(payload.rows)&&
    payload.rows.length>0&&payload.rows.length<=model.residues.length,message)
  let last=-1
  const rows=payload.rows.map(row=>{
    const clean=pick(row,fields),r=model.residues[clean.ri]
    valid(Number.isInteger(clean.ri)&&clean.ri>last&&r&&['chain','number','icode','name','hetero'].every(k=>r[k]===clean[k])&&
      Number.isInteger(clean.atoms)&&clean.atoms>0&&clean.atoms<=r.atoms.length&&/^[A-Za-z0-9]?$/.test(clean.altloc)&&
      areas.every(k=>Number.isFinite(clean[k])&&clean[k]>=0)&&Math.abs(clean.area_A2+clean.buried_A2-clean.isolated_A2)<1e-5,message)
    last=clean.ri
    return clean
  })
  for(const k of [...areas,'atoms'])valid(Number.isFinite(payload[k])&&Math.abs(rows.reduce((a,r)=>a+r[k],0)-payload[k])<1e-5,message)
  return {...pick(payload,'method units atoms area_A2 isolated_A2 buried_A2'),rows}
}
function surfaceSettings(x){
  valid(x&&Number.isFinite(x.probe)&&x.probe>=0&&x.probe<=3&&Number.isSafeInteger(x.points)&&x.points>=96&&x.points<=4096,
    'Check the archived surface settings.')
  return pick(x,'probe points')
}
async function verifiedSurface(doc,job){
  const {kind,revision,digest,id,payload}=job
  valid(kind==='surface'&&revision===doc.cursor&&job.state==='Complete'&&/^[0-9a-f]{32}$/.test(id)&&
    digest===await hashText(toPDB(doc.model))&&payload?.digest===digest,'Choose a completed surface measurement on this revision.')
  const settings=surfaceSettings(job.settings)
  valid(same(settings,surfaceSettings(payload.settings)),'The surface settings changed.')
  const result=surfaceResult(doc.model,payload)
  return {id,kind,revision,digest,reportSha256:await hash({settings,result}),settings,result}
}
async function replay(model,key,sketch,revision,run,designer){
  const parsed=parseScaffold(JSON.stringify(sketch),key)
  valid(same(JSON.parse(serializeScaffold(parsed,key)),sketch),'The sketch contains unrelated fields.')
  const occupied=Array.from(voxels(model,parsed.grid).sites.values(),v=>v.cell)
  const input={...parsed,occupied}
  return exportCheck(input,await run(input),revision,designer)
}
function ready(doc){
  valid(doc&&!doc.preview,'Open a project and finish any pending edits first.')
  const model=doc.model,cursor=doc.cursor,selected=doc.options.selected
  return ()=>valid(doc.model===model&&doc.cursor===cursor&&!doc.preview&&doc.options.selected===selected,
    'The project changed. Reopen the check before continuing.')
}
export async function buildPackage(doc,options={},run=layouts){
  const done=ready(doc),revision=doc.cursor,key=await identity(doc.model)
  const structureHash=await hashText(inspectionPDB(doc.model)),lineage=await revisionLineage(doc)
  const project=options.source?source(doc):null
  if(options.sketch)valid(doc.sketch?.[key],'No matching sketch at this revision.')
  const sketch=options.sketch?JSON.parse(serializeScaffold(doc.sketch[key],key)):null
  const report=sketch?await replay(doc.model,key,sketch,revision,run):null
  const archive=options.job?await (options.job.kind==='surface'?verifiedSurface:verifiedInspection)(doc,options.job):null
  const observation=options.observation?await verifyLink(doc,doc.observation):null
  const witness={revision,coordinates:key,structureHash,lineage,site:options.site?site(doc,doc.options.selected):null}
  if(project){
    const copy=restoreSource(project)
    valid(await identity(copy.model)===key&&await hashText(inspectionPDB(copy.model))===structureHash,
      'This source cannot preserve the original coordinates in PDB format. Leave source unchecked and use the original project to replay.')
    if(witness.site)await verifySite(copy,witness)
    if(observation)await createLink(copy,observation.reference,observation.site,observation.radius)
  }
  done()
  const body={format,witness,project,sketch,report,archive,observation}
  return {...body,sha256:await hash(body)}
}
export async function verifyPackage(data,current=null,run=layouts){
  valid(data?.format===format,'Select a version 1 Peptide Studio check package.')
  const {witness:w,project,sketch,report,archive,observation,sha256}=data
  const body={format,witness:w,project,sketch,report,archive,observation}
  valid(same(data,{...body,sha256})&&sha256===await hash(body),'The package checksum changed. Use the original file.')
  valid(sha(w?.coordinates)&&sha(w.structureHash)&&sha(w.lineage)&&Number.isInteger(w.revision)&&w.revision>=0&&w.revision<=5000)
  const doc=project?restoreSource(project):current
  valid(doc,'This check has no source. Open the matching project revision first.')
  const done=ready(doc)
  valid(doc.cursor===w.revision&&await identity(doc.model)===w.coordinates&&await hashText(inspectionPDB(doc.model))===w.structureHash,mismatch)
  const lineage=await revisionLineage(doc)
  if(!project)valid(w.lineage===lineage,mismatch)
  if(w.site)await verifySite(doc,w)
  if(observation){
    const ref=await checkedLink(observation)
    valid(same(ref,observation)&&ref.lineage===w.lineage&&ref.structureHash===w.structureHash&&ref.revision===w.revision,mismatch)
    const mapped=await createLink(doc,ref.reference,ref.site,ref.radius)
    if(project)doc.observation=ref.lineage===lineage?ref:mapped
  }
  if(archive){
    valid(['surface','inspect'].includes(archive.kind)&&archive.revision===w.revision&&sha(archive.reportSha256)&&sha(archive.digest)&&/^[0-9a-f]{32}$/.test(archive.id))
    if(archive.settings.site)valid(archive.digest===w.structureHash,mismatch)
    else if(!project)valid(archive.digest===await hashText(toPDB(doc.model)),mismatch)
    if(archive.kind==='surface'){
      const settings=surfaceSettings(archive.settings),result=surfaceResult(doc.model,archive.result)
      valid(same(archive.settings,settings)&&same(archive.result,result)&&archive.reportSha256===await hash({settings,result}),'Surface report changed.')
    }else valid(same(archive.result,inspectGeometry(doc.model,archive.settings)),'The Scheduler contact archive did not reproduce.')
  }
  valid(Boolean(report)===Boolean(sketch))
  if(sketch){
    const actual=await replay(doc.model,w.coordinates,sketch,w.revision,run,report.designer)
    valid(same(actual,report),'The layout report did not reproduce. Check the project, sketch and seed.')
    if(project)doc.sketch={[w.coordinates]:parseScaffold(JSON.stringify(sketch),w.coordinates)}
  }
  done()
  if(project){
    if(w.site)doc.options.selected=w.site.ri
    doc.saved=-1
    doc.dirty=true
  }
  return {doc,canRestore:!!project,remapped:lineage!==w.lineage}
}
