import {buildPeptide,substitutionSite} from './model.js'
import {chi1Angle} from './packing.js'
import {csv} from './reports.js'
import {fabDomains} from './fab.js'
import {defineRegions} from './antibody-regions.js'

const xyz=a=>[a.x,a.y,a.z]
const author=r=>String(r.number)+(r.icode||'')
const distance=(a,b)=>Math.hypot(...a.map((x,k)=>x-b[k]))
const integer=(n,min,max)=>Number.isInteger(n)&&min<=n&&n<=max
const names=['N','CA','C','O']
const atom=(m,i,key)=>m.atoms[m.residues[i].atoms.find(n=>m.atoms[n].name===key)]
const cache=new Map()
function template(letter){
  if(!cache.has(letter)){
    // Use an idealized tripeptide, independent of the observed loop coordinates.
    const m=buildPeptide('G'+letter+'G')
    const list=m.residues[1].atoms.map(i=>{
      const {name,element,x,y,z}=m.atoms[i]
      return {name,element,x:+x.toFixed(3),y:+y.toFixed(3),z:+z.toFixed(3)}
    })
    cache.set(letter,list)
  }
  return structuredClone(cache.get(letter))
}
export function rangeName(m,ids){
  const start=m.residues[ids[0]],end=m.residues[ids.at(-1)]
  return (start.chain||'–')+' '+author(start)+'–'+author(end)
}
export function loopRegions(doc,maps={},preset={}){
  const {model:m}=doc,regions=[]
  function add(label,ids){
    if(!ids?.length||ids.some(i=>!m.residues[i]))return
    if(regions.some(r=>r.ids.length===ids.length&&r.ids.every((v,i)=>v===ids[i])))return
    regions.push({label:label+' · '+rangeName(m,ids),ids})
  }
  if(preset?.ids)add(preset.name||'Workbench selection',preset.ids)
  const domains=fabDomains(doc,maps)
  for(const d of domains.sort((a,b)=>a.role.localeCompare(b.role))){
    const mapped=defineRegions(d,d.definition||'imgt',d.display||'author')
    for(const c of mapped.cdrs)add(d.role+' '+c.name,mapped.positions.filter(p=>p.region===c.name).map(p=>p.ri))
  }
  for(const [id,role] of Object.entries(doc.roles||{})){
    if(role.numberingStale||domains.some(d=>d.id===id))continue
    const ids=m.residues.flatMap((r,i)=>r.chain===id&&!r.hetero?[i]:[])
    for(const c of role.cdrs||[]){
      const [a,b]=[c.start,c.end].map(s=>ids.findIndex(i=>author(m.residues[i])===s))
      if(a>=0&&a<=b)add(role.role+' '+c.name,ids.slice(a,b+1))
    }
  }
  const marked=doc.options?.marked
  if(marked?.length>1)add('Selection',[...marked].sort((a,b)=>a-b))
  return regions
}

export const longLoop='anchored-loop-v3'
export const enhanced='anchored-loop-v2'
export const consensus='consensus-v1'
export const classic='anchored-loop-v1'
export function loopSettings(m,ids,attempts=128,keep=5,seed=13,options={}){
  const {method=classic,repeats=1,ranking}=options
  if(ranking!==undefined&&(ranking!==consensus||![enhanced,longLoop].includes(method)||![3,5].includes(repeats)))
    throw Error('Consensus ranking requires three or five Guided or Long-loop runs.')
  if(![classic,enhanced,longLoop].includes(method)||![1,3,5].includes(repeats)||(method===classic&&repeats!==1))
    throw Error('Choose one classic run or one, three or five enhanced runs.')
  if(!Array.isArray(ids)||!integer(ids.length,2,18))throw Error('Select 2–18 consecutive residues between two fixed anchors.')
  if(!integer(seed,0,2147483647)||!integer(attempts,16,4096)||!integer(keep,1,Math.min(attempts,20)))
    throw Error('Use 16–4,096 starts, 1–20 models (no more than starts) and a whole seed from 0 to 2,147,483,647.')
  if(attempts*repeats>4096)throw Error('This job exceeds 4,096 starts. Choose up to '+Math.floor(4096/repeats)+' starts per run.')
  const start=ids[0],end=ids.at(-1)
  if(ids.some((ri,k)=>!integer(ri,1,m.residues.length-2)||ri!==start+k))
    throw Error('Select a continuous internal segment with a residue on both sides.')
  const first=m.residues[start]
  for(let i=start-1;i<=end+1;i++){
    const r=m.residues[i]
    if(r.hetero||r.chain!==first.chain||r.segment!==first.segment||r.stereo)
      throw Error('The loop and both anchors must be consecutive standard residues on the same chain.')
    for(const key of names){
      const list=r.atoms.map(k=>m.atoms[k]).filter(a=>a.name===key)
      if(list.length!==1||list[0].altloc||!(list[0].occupancy>0))throw Error('Repair missing or alternate backbone atoms at '+author(r)+'.')
    }
    if(i>start-1){
      const d=distance(xyz(atom(m,i-1,'C')),xyz(atom(m,i,'N')))
      if(d<1||d>1.85)throw Error('Resolve the chain break before '+author(r)+'.')
    }
  }
  const sites=ids.map(ri=>{
    const r=m.residues[ri]
    substitutionSite(m,ri)
    const atoms=template(r.letter)
    if(atoms.length!==r.atoms.length||r.atoms.some(i=>!atoms.some(a=>a.name===m.atoms[i].name&&a.element===m.atoms[i].element)))
      throw Error('Use complete heavy atoms only. Remove hydrogens and extra atoms at '+author(r)+'.')
    return {ri,atoms}
  })
  const settings={sites,attempts,keep,seed}
  return method!==classic?{...settings,method,repeats,...(ranking?{ranking}:{})}:settings
}
function identical(a,b){
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&identical(a[k],b[k]))
}
function distances(m,sites,other=null){
  const perSite=sites.map(({ri,positions},i)=>{
    const old=name=>other?other[i].positions[name]:xyz(atom(m,ri,name))
    return {ri,ca:distance(positions.CA,old('CA')),
      backbone:Math.sqrt(names.reduce((n,key)=>n+distance(positions[key],old(key))**2,0)/4)}
  })
  const rms=k=>Math.sqrt(perSite.reduce((n,r)=>n+r[k]**2,0)/perSite.length)
  return {perSite,ca:rms('ca'),backbone:rms('backbone')}
}

// Same topology and atom identity throughout. Revalidate after loading a saved edit.
function checkModel(m,ids,model){
  if(!model||!Number.isFinite(model.score)||model.score<0||!Number.isFinite(model.closure)||model.closure<0||model.closure>.040001||
      !integer(model.clashes,0,1e7)||!Array.isArray(model.sites)||model.sites.length!==ids.length)
    throw Error('Incomplete model or invalid closure report.')
  const coords=new Map()
  for(const [k,ri] of ids.entries()){
    const site=model.sites[k],r=m.residues[ri]
    if(site?.ri!==ri||!site.positions||Object.keys(site.positions).length!==r.atoms.length)
      throw Error('The prediction does not cover the original atoms.')
    for(const i of r.atoms){
      const p=site.positions[m.atoms[i].name]
      if(!Array.isArray(p)||p.length!==3||!p.every(x=>Number.isFinite(x)&&x>=-999.999&&x<=9999.999))
        throw Error('Missing or invalid predicted coordinates.')
      coords.set(i,p)
    }
  }
  for(const [i,j] of m.bonds){
    if(!coords.has(i)&&!coords.has(j))continue
    const d=distance(coords.get(i)||xyz(m.atoms[i]),coords.get(j)||xyz(m.atoms[j]))
    const peptide=m.atoms[i].ri!==m.atoms[j].ri
    if(d<(peptide?1.1:1.0)||d>(peptide?1.58:2.15))throw Error('A modeled bond is outside the supported range.')
  }
  return coords
}
export function checkedRuns(job,m){
  const {payload,settings}=job
  const method=settings?.method??classic
  if(job.kind!=='loops'||job.state!=='Complete'||!job.digest||payload?.method!==method||
     payload.units!=='angstrom'||payload.digest!==job.digest||!identical(payload.settings,settings)||!Array.isArray(settings?.sites)||
     !Array.isArray(payload.models)||!integer(payload.models.length,1,settings.keep))
    throw Error('These loop results do not match the submitted job.')
  const ids=settings.sites.map(s=>s.ri)
  if(!identical(settings,loopSettings(m,ids,settings.attempts,settings.keep,settings.seed,settings)))
    throw Error('The parent sequence or template changed.')
  const runs=method!==classic?payload.runs:[{seed:settings.seed,models:payload.models,error:''}]
  if(!Array.isArray(runs)||runs.length!==(settings.repeats??1)||
     !identical(payload.models,runs.find(r=>r?.models?.length)?.models))
    throw Error('Missing runs or inconsistent lead models.')
  const confirmed=runs.map((run,index)=>{
    if(!run||run.seed!==(settings.seed+index)%2147483648||typeof run.error!=='string'||
      run.error.length>180||run.error.trim()!==run.error||/[\p{C}\p{Z}]/u.test(run.error.replaceAll(' ',''))||
      !Array.isArray(run.models)||run.models.length>settings.keep||Boolean(run.error)===Boolean(run.models.length))
      throw Error('Unexpected seed, model count or error record.')
    const rows=run.models.map((model,i)=>{
      checkModel(m,ids,model)
      if(i&&model.score<run.models[i-1].score)throw Error('The results are out of score order.')
      return {seed:run.seed,rank:i+1,model,...distances(m,model.sites),fromFirst:distances(m,model.sites,run.models[0].sites).ca}
    })
    return {seed:run.seed,error:run.error,rows}
  })
  if(settings.ranking)attachRanking(confirmed,payload.ranking)
  else if(Object.hasOwn(payload,'ranking'))throw Error('Unexpected ranking on an unranked search.')
  return confirmed
}

// Keep the original seed lists and rank numbers intact for comparisons and exports.
// The Scheduler owns scoring. Check the cross-run references before displaying them.
function attachRanking(runs,ranking){
  const valid=runs.filter(r=>r.rows.length)
  const byKey=new Map(valid.flatMap(r=>r.rows.map(row=>[row.seed+'/'+row.rank,row])))
  if(!Array.isArray(ranking)||ranking.length!==(valid.length>=2?byKey.size:0))
    throw Error('Incomplete consensus ranking.')
  let last
  for(const [i,item] of ranking.entries()){
    const {seed,rank,score,support,distance:nearest}=item||{}
    const key=seed+'/'+rank,row=byKey.get(key)
    if(!row||Object.keys(item).length!==5||seed!==row.seed||rank!==row.rank||!Number.isFinite(score)||score<0||
       !integer(support,0,valid.length-1)||!Number.isFinite(nearest)||nearest<0||
       last&&(score<last.score||score===last.score&&(seed<last.seed||seed===last.seed&&rank<=last.rank)))
      throw Error('Invalid or duplicate consensus rank.')
    const distances=valid.filter(run=>run.seed!==seed).map(run=>Math.min(...run.rows.map(other=>{
      const sites=row.model.sites
      const sum=sites.reduce((s,a,j)=>s+distance(a.positions.CA,other.model.sites[j].positions.CA)**2,0)
      return Math.sqrt(sum/sites.length)
    })))
    if(Math.abs(Math.hypot(...distances)/Math.sqrt(distances.length)-nearest)>1e-6||
       support<distances.filter(x=>x<2-1e-9).length||support>distances.filter(x=>x<=2+1e-9).length)
      throw Error('Consensus distances or supporting runs do not match the coordinates.')
    row.consensus={position:i+1,score,support,distance:nearest,otherSeeds:valid.length-1}
    byKey.delete(key)
    last=item
  }
}
export function rankedRows(runs){
  return runs.flatMap(run=>run.rows.filter(row=>row.consensus)).sort((a,b)=>a.consensus.position-b.consensus.position)
}
export function checkedLoops(job,m){
  return checkedRuns(job,m).find(r=>r.rows.length).rows
}

// Compare the first rank of each successful run in the fixed framework frame.
// Dispersion describes reproducibility and does not require a crystal loop.
export function seedSpread(runs){
  const top=runs.flatMap(r=>r.rows.length?[r.rows[0]]:[])
  if(top.length<2)return null
  const pairs=[]
  const sites=top[0].model.sites.map(({ri})=>({ri,ms:0}))
  for(let i=0;i<top.length;i++)for(let j=0;j<i;j++){
    const d=distances(null,top[i].model.sites,top[j].model.sites)
    pairs.push({a:top[j].seed,b:top[i].seed,ca:d.ca})
    d.perSite.forEach(({ca,ri},k)=>{
      if(ri!==sites[k].ri||ri!==top[j].model.sites[k].ri)throw Error('Mismatched residue indices.')
      sites[k].ms+=ca**2
    })
  }
  return {pairs,maximum:Math.max(...pairs.map(p=>p.ca)),
    rms:Math.sqrt(pairs.reduce((s,p)=>s+p.ca*p.ca,0)/pairs.length),
    perSite:sites.map(({ri,ms})=>({ri,ca:Math.sqrt(ms/pairs.length)}))}
}
export function predictionEdit(job,row){
  return {action:'loopPrediction',candidate:structuredClone(row.model),rank:row.rank,
    ...(row.consensus?{ranking:consensus,selection:{...row.consensus}}:{}),
    digest:job.digest,jobId:job.id,seed:row.seed??job.settings.seed,attempts:job.settings.attempts,keep:job.settings.keep,
    ...(job.settings.method?{method:job.settings.method,baseSeed:job.settings.seed,repeats:job.settings.repeats}:{})}
}
export function applyLoop(m,edit){
  const {candidate,rank,seed,attempts,keep}=edit
  if(!integer(rank,1,keep)||!Array.isArray(candidate?.sites)||!/^[a-f0-9]{64}$/.test(edit.digest)||
      !integer(seed,0,2147483647)||!integer(keep,1,20)||!integer(attempts,16,4096))
    throw Error('Missing loop prediction provenance.')
  const ids=candidate.sites.map(s=>s.ri)
  if(edit.method!==undefined){
    if(![enhanced,longLoop].includes(edit.method)||!integer(edit.baseSeed,0,2147483647)||![1,3,5].includes(edit.repeats)||
       (seed-edit.baseSeed+2147483648)%2147483648>=edit.repeats)throw Error('Invalid loop seed provenance.')
  }
  if(edit.ranking!==undefined||edit.selection!==undefined){
    const x=edit.selection
    if(edit.ranking!==consensus||!x||!integer(x.otherSeeds,1,edit.repeats-1)||
       !integer(x.position,1,keep*(x.otherSeeds+1))||!integer(x.support,0,x.otherSeeds)||
       !Number.isFinite(x.score)||x.score<0||!Number.isFinite(x.distance)||x.distance<0)
      throw Error('Invalid consensus provenance.')
  }
  loopSettings(m,ids,attempts,keep,seed,edit)
  const coords=checkModel(m,ids,candidate)
  const atoms=m.atoms.map((a,i)=>{
    if(!coords.has(i))return a
    const [x,y,z]=coords.get(i)
    return {...a,x,y,z,anisou:null,occupancy:1,bfactor:0}
  })
  const label='REMARK 999 PREDICTED LOOP '+rangeName(m,ids).replace('–','-')+' MODEL '+rank+' SEED '+seed
  const header=[...m.header,label]
  if(edit.method)header.push('REMARK 999 '+edit.method.toUpperCase()+' STARTS '+attempts+' BASE SEED '+edit.baseSeed+' RUNS '+edit.repeats)
  if(edit.selection){
    const {position,support,otherSeeds,distance}=edit.selection
    header.push('REMARK 999 CONSENSUS-V1 RANK '+position+' SUPPORT '+support+'/'+otherSeeds+' NEAREST RMS '+distance.toFixed(3)+' A')
  }
  const out={...m,atoms,residues:m.residues.slice(),edited:true,header}
  for(const ri of ids)out.residues[ri]={...m.residues[ri],ss:'coil',rotamer:null,chi1:chi1Angle(out,ri)}
  return out
}
export function loopCSV(job,m,rows,runs=null){
  const spread=runs?seedSpread(runs):null
  const data=runs||[{seed:job.settings.seed,rows}]
  const ranking=job.settings.ranking||''
  return csv([['job','parent_pdb_sha256','revision','method','seed','starts','max_models','rank','penalty',
    'closure_A','clash_pairs','CA_RMSD_to_parent_A','backbone_RMSD_to_parent_A','CA_RMSD_to_first_A',
    'chain','author_position','amino_acid','CA_shift_A','backbone_shift_A','error','rank1_seed_spread_A','rank1_site_spread_A',
    'ranking','overall_rank','consensus_score','other_seeds_within_2A','other_seeds','nearest_seed_rms_A'],
    ...data.flatMap(run=>{
      const meta=[job.id,job.digest,job.revision,job.payload.method,run.seed,job.settings.attempts,job.settings.keep]
      if(run.error)return [[...meta,...Array(12).fill(''),run.error,'','',ranking,'','','','','']]
      return run.rows.flatMap(r=>r.perSite.map((d,k)=>{
        const a=m.residues[d.ri],pick=r.consensus
        return [...meta,r.rank,r.model.score,r.model.closure,r.model.clashes,r.ca,r.backbone,r.fromFirst,
          a.chain,author(a),a.letter,d.ca,d.backbone,'',spread?.rms??'',spread?.perSite[k].ca??'',
          ranking,pick?.position??'',pick?.score??'',pick?.support??'',pick?.otherSeeds??'',pick?.distance??'']
      }))
    })])
}
