// Reuse Scheduler's sealed production-only replica analyses. The renderer
// checks the revision mapping and summaries without reading trajectory paths.
import {AA,toPDB} from './model.js'
import {identity,parseScaffold,serializeScaffold} from './scaffold-model.js'
import {hashText,revisionLineage} from './observation-link.js'
import {createSession} from './trajectory.js'
import {samplePlan,replicaIds} from './ensemble.js'
import {submitted} from './agent-effects.js'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const key=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b))
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const sameSet=(a,b)=>Array.isArray(a)&&same([...a].sort(),[...b].sort())
const site=r=>r.chain+':'+r.number+(r.icode||'')
const rule='Choose a completed Replica comparison for all residues and all Cα fit sites, with no contact partners.'
const stale='This draft or trajectory changed. Refresh the linked simulations.'
const approach=[
  'Production frames only. Scheduler fits all mapped Cα atoms to each simulation’s own submitted coordinates by rigid least squares, without reflections.',
  'Each run reports the square root of the mean squared distance to that run’s aligned average Cα position in Å. Replicas receive equal weight. SD describes between-run variation.',
  'The trajectory fingerprint records the blocks read during analysis. This review verifies the stored result and parent mapping without rereading every frame.',
  'Fitting can suppress apparent motion, especially in short peptides. Check sampling and periodic imaging. RMSF describes simulated motion under this protocol and cannot establish binding or experimental flexibility.'
]

function caMap(model){
  const sites=new Map()
  model.residues.forEach((r,ri)=>{
    if(r.hetero)return
    const label=site(r),ca=r.atoms.map(j=>model.atoms[j]).filter(a=>a.name==='CA'&&a.element==='C')
    check(!sites.has(label)&&ca.length===1&&!ca[0].altloc&&ca[0].occupancy!==0,'Resolve repeated or missing Cα positions before comparing simulations.')
    sites.set(label,{site:label,ri,address:(r.chain||'–')+' '+r.number+(r.icode||''),name:r.name,atom:ca[0]})
  })
  check(sites.size>=3&&sites.size<=512,'Select a draft with 3 to 512 resolved Cα positions.')
  return sites
}

async function sources(doc){
  const {model,original,properties:p,cursor,entryId}=doc
  const ref=p?.['Scaffold reference SHA256'],peptide=p?.['Scaffold peptide SHA256']
  const first=original?.model,sketch=doc.sketch?.[ref],sequence=p?.['Draft sequence']
  check(!doc.preview&&first&&sha(ref)&&sketch&&sha(peptide),'Trajectory review requires a saved Easy-Scaffold draft with a starting coordinate checksum.')
  check(typeof sequence==='string'&&first.residues.length===sequence.length&&
    first.residues.every((r,i)=>!r.hetero&&AA[sequence[i]]===r.name)&&await identity(first)===peptide,
    'Starting coordinates or sequence differ from the saved peptide.')
  const sketchText=serializeScaffold(sketch,ref)
  parseScaffold(sketchText,ref)
  const sketchHash=await hashText(sketchText)
  function fresh(){
    check(doc.cursor===cursor&&doc.model===model&&!doc.preview&&doc.original?.model===first&&doc.entryId===entryId&&
      doc.sketch?.[ref]===sketch&&doc.properties?.['Scaffold peptide SHA256']===peptide&&
      doc.properties?.['Scaffold reference SHA256']===ref&&doc.properties?.['Draft sequence']===sequence,stale)
  }
  async function record(role,m,revision,roles){
    const pdb=toPDB(m),lineage=await revisionLineage({...doc,cursor:revision,roles})
    const digest=await hashText(pdb),geometry=await identity(m)
    fresh()
    return {role,pdb,revision,lineage,digest,geometry,entryId,ref,peptide,sketchHash,fresh,model:m}
  }
  const a=await record(cursor?'start':'both',first,0,original.roles)
  if(!cursor){
    check(model===first||await identity(model)===peptide,stale)
    return [a]
  }
  return [a,await record('current',model,cursor,doc.roles)]
}

async function history(io,source){
  const {pdb,lineage,revision,digest}=source
  const rows=await io.scheduler('history',{pdb,lineage,revision,kind:'dynamics',settings:{}})
  source.fresh()
  check(Array.isArray(rows)&&rows.every(r=>key(r?.id)&&r.revision===revision&&r.digest===digest)&&
    new Set(rows.map(r=>r.id)).size===rows.length,stale)
  return rows
}

async function verifyParent(io,source,row){
  const meta=await io.compute('playback',{id:row.id})
  source.fresh()
  check(meta.id===row.id&&meta.revision===source.revision&&meta.digest===source.digest&&sha(meta.token)&&meta.fit==='Cα',
    'Playback does not match this submitted revision or Cα fit.')
  const expected=caMap(source.model),actual=caMap(createSession(meta).source)
  check(meta.replicas.length===row.settings?.replicas,'The saved replica count differs from the submitted simulation.')
  check(actual.size===expected.size,'The trajectory does not cover every peptide position.')
  for(const [label,item] of expected){
    const matched=actual.get(label)
    check(matched?.name===item.name&&['x','y','z'].every(k=>matched.atom[k]===Math.fround(item.atom[k])),
      'Submitted Cα coordinates or identity differ at '+label+'.')
  }
  return {meta,expected}
}

function analyses(rows,id){
  return rows.filter(r=>r.kind==='ensemble'&&r.settings?.parent===id)
}

export async function listSketchMotion(io,doc){
  const results=[]
  for(const source of await sources(doc)){
    const rows=await history(io,source)
    for(const row of rows.filter(r=>r.kind==='dynamics')){
      const item={id:row.id,role:source.role,revision:source.revision,state:row.state,progress:row.progress,
        name:'Dynamics · r'+source.revision+' · '+row.id.slice(0,8),token:null,replicas:[],production:null,stride:null,jobs:analyses(rows,row.id)}
      results.push(item)
      if(row.state!=='Complete')continue
      try{
        const {meta}=await verifyParent(io,source,row)
        Object.assign(item,{name:meta.name||item.name,token:meta.token,replicas:meta.replicas,production:meta.production,stride:meta.stride})
      }catch(e){source.fresh();item.error=e.message}
    }
  }
  return results
}

async function resolve(io,doc,{id,token}){
  check(key(id)&&sha(token),stale)
  for(const source of await sources(doc)){
    const rows=await history(io,source)
    const row=rows.find(r=>r.id===id&&r.kind==='dynamics'&&r.state==='Complete')
    if(!row)continue
    const {meta,expected}=await verifyParent(io,source,row)
    check(meta.token===token,stale)
    return {source,meta,expected,jobs:analyses(rows,id),seed:row.settings.seed}
  }
  throw Error(stale)
}

// Only explicit button actions call this. The usual Designer receipt and
// Scheduler's Held/duplicate handling apply, with no automatic job release.
export async function queueSketchMotion(io,doc,{id,token}){
  const {meta,source}=await resolve(io,doc,{id,token})
  const settings={runs:'all',region:'all',partner:'',fit:'all',cutoff:4,skip:0,end:0,every:1,blocks:2,clusters:0}
  samplePlan(meta,settings)
  source.fresh()
  return submitted(io.compute('ensemble',{action:'submit',target:'local',id,token,settings}),'local')
}

function checkRun(run,n,frames,p){
  const valid=(part,first,count)=>part.count===count&&part.first===first&&part.last===first+(count-1)*frames.step&&
    Array.isArray(part.rmsf)&&part.rmsf.length===n&&part.rmsf.every(v=>Number.isFinite(v)&&v>=0)&&part.hits==null
  check(valid(run,frames.first,frames.count)&&run.blocks?.length===p.blocks,'Invalid production frames or Cα RMSF values.')
  for(let k=0;k<p.blocks;k++){
    const start=Math.floor(k*frames.count/p.blocks),end=Math.floor((k+1)*frames.count/p.blocks)
    check(valid(run.blocks[k],frames.first+start*frames.step,end-start),'A time block differs from the requested production clock.')
  }
}

function summarize(result,job,{source,expected,meta,seed}){
  const p=job.settings,r=result
  check(r?.version===1&&r.kind==='analysis_replicas'&&r.token===meta.token&&r.digest===source.digest&&
    r.revision===source.revision&&sha(r.trajectory)&&r.params?.parent===meta.id&&
    sameSet(Object.keys(r.params),Object.keys(p))&&Object.keys(p).every(k=>r.params[k]===p[k]),stale)
  check(!p.partner&&r.partnerSites?.length===0&&r.fitCount===expected.size&&sameSet(r.fitSites,[...expected.keys()])&&
    Array.isArray(r.sites)&&sameSet(r.sites.map(s=>s.site),[...expected.keys()])&&
    r.sites.every(s=>s.residue===expected.get(s.site).name),rule)
  const runs=replicaIds(meta,p.runs),frames={...samplePlan(meta,p),step:p.every*meta.stride}
  check(r.stepPs===frames.step&&Array.isArray(r.replicas)&&same(runs,r.replicas.map(r=>r.replica))&&
    r.rmsf?.mean?.length===expected.size&&(runs.length===1?r.rmsf.sd===null:r.rmsf.sd?.length===expected.size),
    'Replica numbers, frame spacing or site counts changed.')
  r.replicas.forEach(run=>checkRun(run,expected.size,frames,p))
  const sites=r.sites.map(({site},i)=>{
    const {ri,address,name}=expected.get(site),values=r.replicas.map(run=>run.rmsf[i])
    const mean=values.reduce((a,b)=>a+b,0)/runs.length
    const sd=runs.length===1?null:Math.sqrt(values.reduce((s,v)=>s+(v-mean)**2,0)/(runs.length-1))
    check(near(mean,r.rmsf.mean[i])&&(sd===null||near(sd,r.rmsf.sd[i])),'Per-replica and summary RMSF values disagree.')
    return {site,ri,address,name,mean,sd,values}
  }).sort((a,b)=>a.ri-b.ri)
  check(Array.isArray(r.warnings)&&r.warnings.every(w=>typeof w==='string'),'Malformed trajectory warnings.')
  return {format:'peptide-studio-sketch-rmsf/1',id:meta.id,job:job.id,token:meta.token,role:source.role,
    trajectory:r.trajectory,entryId:source.entryId,revision:source.revision,digest:source.digest,geometry:source.geometry,
    referenceHash:source.ref,startHash:source.peptide,sketchHash:source.sketchHash,lineage:source.lineage,
    seed,settings:p,fitSites:r.fitSites,units:'angstrom',
    sites,runs,firstPs:frames.first,lastPs:frames.last,stepPs:frames.step,framesPerRun:frames.count,
    warnings:[...r.warnings],limitations:[...approach]}
}

export async function readSketchMotion(io,doc,{id,token,job}){
  const context=await resolve(io,doc,{id,token})
  const record=context.jobs.find(j=>j.id===job&&j.state==='Complete')
  check(record,rule)
  const data=await io.compute('ensemble',{action:'result',id,token,job})
  context.source.fresh()
  return summarize(data,record,context)
}

export async function contrastSketchMotion(io,doc,start,current){
  // Re-read the two sealed results. Never trust statistics passed back by a UI.
  const model=doc.model,cursor=doc.cursor
  const a=await readSketchMotion(io,doc,start),b=await readSketchMotion(io,doc,current)
  check(a.role==='start'&&b.role==='current'&&a.id!==b.id&&a.trajectory!==b.trajectory&&a.geometry!==b.geometry,
    'Choose distinct simulations of the starting and edited peptides.')
  check(same(a.sites.map(r=>r.site),b.sites.map(r=>r.site))&&sameSet(a.fitSites,b.fitSites)&&
    same(a.runs,b.runs)&&['firstPs','lastPs','stepPs','framesPerRun','startHash','referenceHash','sketchHash','entryId'].every(k=>a[k]===b[k])&&
    ['blocks','cutoff'].every(k=>a.settings[k]===b.settings[k]),
    'Choose matching site addresses, fit masks, replicas and production windows.')
  // The read-only match action validates the underlying dynamics protocols.
  // Never substitute "pair", which can submit another analysis.
  const match=await io.compute('ensemble',{action:'match',id:a.id,token:a.token,job:a.job,other:b.id})
  check(match?.state==='Complete'&&match.id===b.job&&match.result?.trajectory===b.trajectory&&
    match.result?.digest===b.digest&&match.result?.token===b.token,'The edited peptide needs a completed analysis with identical Scheduler settings.')
  check(cursor===doc.cursor&&model===doc.model&&!doc.preview&&b.revision===cursor,stale)
  return {format:'peptide-studio-sketch-rmsf-delta/1',start:a,current:b,units:'angstrom',
    sites:b.sites.map((r,i)=>({ri:r.ri,site:r.site,address:r.address,start:a.sites[i].mean,current:r.mean,delta:r.mean-a.sites[i].mean})),
    warnings:[...new Set([...a.warnings,...b.warnings,...(a.seed===b.seed?['Both simulations used the same starting seed. Treat this contrast as descriptive.']:[])])],
    limitations:[...approach,'Differences are current minus starting mean RMSF. Fit sites match, but reference geometry differs. Differences do not imply independent sampling or statistical significance.']}
}
