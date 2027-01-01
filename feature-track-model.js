import {csv} from './reports.js'

const maxSites=48000
const groups=['distance','torsion','groupA','groupB','fit','shape']
const pocketRadii={C:1.70,O:1.52,N:1.55,S:1.80,P:1.80,SE:1.90}
const volumes=['freeA3','maskedA3','obstructionA3']
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max
const within=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max
const label=x=>typeof x==='string'&&x.trim()!==''&&!/[\u0000-\u001f\u007f-\u009f]/u.test(x)
const threshold=x=>Number.isFinite(x)&&x>=0.01&&x<=30
const list=(x,min,max)=>Array.isArray(x)&&integer(x.length,min,max)
function requireValid(condition,message){
  if(!condition)throw Error(message)
}
function checkAtoms(atoms,sites,name){
  requireValid(list(atoms,0,sites)&&atoms.every(i=>integer(i,1,sites))&&new Set(atoms).size===atoms.length,
    name+' must use distinct playback atom numbers from 1 to '+sites+'.')
}

const centerXYZ=x=>list(x,3,3)&&x.every(v=>within(v,-1e6,1e6))
function checkGrid({radius,grid}){
  requireValid(within(radius,0.5,12),'Choose a pocket radius from 0.5 to 12 Å.')
  requireValid(within(grid,0.25,2),'Choose a grid spacing from 0.25 to 2 Å.')
}

// Match the Cartesian grid used by Scheduler. Count one octant and reflect
// nonzero indices only. Include boundary points without rounding the radius.
export function pocketGridCount({radius,grid}){
  checkGrid({radius,grid})
  const n=Math.floor(radius/grid),r2=radius*radius
  const squares=Array.from({length:n+1},(_,i)=>(i*grid)*(i*grid))
  let total=0
  for(let i=0;i<=n;i++){
    let k=n // The largest included z can only decrease as y increases.
    for(let j=0;j<=n;j++){
      const xy=squares[i]+squares[j]
      if(xy>r2)break
      while(xy+squares[k]>r2)k--
      total+=(i?2:1)*(j?2:1)*(2*k+1)
    }
  }
  return total
}

function checkPocket(p,sites){
  requireValid(p&&Object.keys(p).length===6,'Specify one pocket center, a mask, radius, grid and probe.')
  checkGrid(p)
  requireValid(within(p.probe,0,5),'Choose a probe radius from 0 to 5 Å.')
  requireValid(list(p.atoms,0,32)&&Array.isArray(p.xyz)&&(p.atoms.length?p.xyz.length===0:centerXYZ(p.xyz)),
    'Choose 1 to 32 center atoms or enter three coordinates in the input frame.')
  requireValid(list(p.mask,0,256),'Choose up to 256 atoms to exclude from the second pocket measurement.')
  checkAtoms(p.atoms,sites,'Pocket center')
  checkAtoms(p.mask,sites,'Pocket mask')
}

// Keep user order, especially the central bond of a signed torsion.
export function parseTrackAtoms(text,sites=maxSites){
  requireValid(typeof text==='string'&&integer(sites,1,maxSites),'Choose a trajectory and enter playback atom numbers.')
  if(!text.trim())return []
  const ids=[]
  for(const token of text.trim().replace(/\s*-\s*/g,'-').replace(/\s*,\s*/g,',').split(/,|\s+/)){
    const match=/^(\d+)(?:-(\d+))?$/.exec(token)
    const start=Number(match?.[1]),end=Number(match?.[2]??start)
    requireValid(integer(start,1,sites)&&integer(end,start,sites)&&ids.length+end-start<sites,
      'Enter unique atom numbers or ascending ranges, for example 3, 5-7, within 1 to '+sites+'.')
    for(let i=start;i<=end;i++)ids.push(i)
  }
  checkAtoms(ids,sites,'Each group')
  return ids
}

export function validateTrackDefinition(d,sites=maxSites){
  requireValid(d&&integer(sites,1,maxSites),'Select a trajectory before choosing atoms.')
  const pocket=Object.hasOwn(d,'pocket')
  requireValid(Object.keys(d).length===groups.length+(pocket?3:2),'Unexpected measurement settings.')
  if(pocket)checkPocket(d.pocket,sites)
  for(const name of groups)checkAtoms(d[name],sites,name)
  requireValid(!d.distance.length||d.distance.length===2,'Distance needs two atoms.')
  requireValid(!d.torsion.length||d.torsion.length===4,'Torsion needs four atoms in bond order.')
  requireValid(d.groupA.length<=256&&d.groupB.length<=256&&!!d.groupA.length===!!d.groupB.length&&
    !d.groupA.some(i=>d.groupB.includes(i)),'Choose two non-overlapping contact groups of up to 256 atoms each.')
  requireValid(threshold(d.cutoff),'Contact cutoff must be 0.01 to 30 Å.')
  requireValid(d.shape.length<=256,'Choose up to 256 atoms for the shape comparison.')
  requireValid(list(d.features,0,32),'Choose up to 32 features.')
  requireValid(d.fit.length?integer(d.fit.length,3,4096):!d.shape.length&&!d.features.length&&!pocket,
    'Shape, pocket and feature comparisons require 3 to 4,096 alignment atoms.')
  const ids=new Set()
  for(const f of d.features){
    requireValid(f&&Object.keys(f).length===4,'Each feature needs a number, type, atoms and tolerance.')
    requireValid(integer(f?.id,1,1e6)&&!ids.has(f.id),'Use a different feature number from 1 to 1,000,000 for each feature.')
    ids.add(f.id)
    requireValid(label(f.type)&&[...f.type].length<=40&&!/[\p{C}\p{Z}]/u.test(f.type.replaceAll(' ','')),
      'Give each feature a printable name of up to 40 characters.')
    requireValid(threshold(f.tolerance),'Feature tolerance must be 0.01 to 30 Å.')
    requireValid(list(f.atoms,1,32),'Each feature needs 1 to 32 atoms.')
    checkAtoms(f.atoms,sites,'Feature '+f.id)
  }
  requireValid(d.distance.length||d.torsion.length||d.groupA.length||d.shape.length||d.features.length||pocket,
    'Choose a distance, torsion, contact, shape, pocket or feature to track.')
  return d
}

const scalar=['distance','torsion','closest','shape','rmsd','matched',...volumes]
const bit=x=>typeof x==='boolean'?Number(x):null
export function trackValue(row,metric){
  if(!row||row.status==='missing'||row.status==='failed')return null
  if(metric==='contact')return bit(row.contact)
  if(scalar.includes(metric))return Number.isFinite(row[metric])?row[metric]:null
  const key=/^(hit|feature):([1-9]\d*)$/.exec(metric)
  if(!key)return null
  const f=row.features?.find(f=>f.id===Number(key[2]))
  if(key[1]==='hit')return bit(f?.match)
  return Number.isFinite(f?.distance)?f.distance:null
}

export function trackSummary(report,metric){
  const circular=metric==='torsion',rad=Math.PI/180
  return report.runs.map(({replica,frames})=>{
    let n=0,mean=0,m2=0,sin=0,cos=0
    for(const row of frames){
      const x=trackValue(row,metric)
      if(x===null)continue
      n++
      if(circular){
        sin+=Math.sin(x*rad)
        cos+=Math.cos(x*rad)
      }else{
        const delta=x-mean
        mean+=delta/n
        m2+=delta*(x-mean)
      }
    }
    let sd=null
    if(!n)mean=null
    else if(circular){
      // Opposing angles can cancel. A zero resultant has no mean direction.
      const length=Math.min(1,Math.hypot(sin,cos)/n)
      mean=length>1e-12?Math.atan2(sin,cos)/rad:null
      if(n>1&&mean!==null)sd=Math.sqrt(Math.max(0,-2*Math.log(length)))/rad
    }else if(n>1)sd=Math.sqrt(m2/(n-1))
    return {replica,n,total:frames.length,mean,sd}
  })
}

const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const job=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
const nonnegative=x=>Number.isFinite(x)&&x>=0
const messages=x=>Array.isArray(x)&&x.every(label)

function validatePocketReport(p,meta,chosen){
  const problem='Pocket geometry does not match the submitted grid or atom mapping.'
  requireValid(meta&&Object.keys(meta).length===5&&centerXYZ(meta.center)&&
    p.xyz.every((v,i)=>v===meta.center[i])&&integer(meta.sites,1,maxSites)&&
    [...chosen].every(i=>i<=meta.sites)&&meta.voxels===pocketGridCount(p)&&
    Number.isFinite(meta.voxelA3)&&Math.abs(meta.voxelA3-p.grid**3)<=1e-12&&
    meta.radii&&Object.keys(meta.radii).length===Object.keys(pocketRadii).length&&
    Object.entries(pocketRadii).every(([element,value])=>meta.radii[element]===value),problem)
}

function validateFrame(row,d,meta){
  const absent=row.status==='missing'||row.status==='failed'
  const problem='Invalid track measurements at '+row.timePs+' ps.'
  requireValid((absent||row.status==='ok'||row.status==='partial')&&messages(row.issues)&&
    (row.status==='ok')===(row.issues.length===0),problem)
  let incomplete=false
  function check(enabled,value,valid=nonnegative){
    if(!enabled||absent)requireValid(value===null,problem)
    else if(value===null)incomplete=true
    else requireValid(valid(value),problem)
  }
  check(d.distance.length,row.distance)
  check(d.torsion.length,row.torsion,x=>Number.isFinite(x)&&Math.abs(x)<=180)
  check(d.groupA.length,row.closest)
  requireValid(row.contact===(row.closest===null?null:row.closest<=d.cutoff),problem)
  check(d.shape.length,row.shape,x=>nonnegative(x)&&x<=1)
  check(d.shape.length,row.rmsd)
  if(d.pocket){
    // All three measurements are counts on one identical grid. Comparing the
    // counts avoids accumulating floating-point error in the volume difference.
    const validVolume=v=>{
      const n=v/meta.voxelA3
      return nonnegative(v)&&Number.isFinite(n)&&Math.round(n)<=meta.voxels&&Math.abs(n-Math.round(n))<=1e-8
    }
    check(true,row.freeA3,validVolume)
    const masked=d.pocket.mask.length&&row.freeA3!==null
    check(masked,row.maskedA3,validVolume)
    check(masked,row.obstructionA3,validVolume)
    if(masked)requireValid(nonnegative(row.maskedA3)&&nonnegative(row.obstructionA3)&&
      Math.round(row.maskedA3/meta.voxelA3)===Math.round(row.freeA3/meta.voxelA3)+Math.round(row.obstructionA3/meta.voxelA3),problem)
  }else requireValid(volumes.every(k=>row[k]==null),problem)
  const count=absent?0:d.features.length
  requireValid(list(row.features,count,count),problem)
  let hits=0,measured=0
  for(const [i,f] of row.features.entries()){
    const ref=d.features[i]
    requireValid(f?.id===ref.id,problem)
    check(true,f.distance)
    requireValid(f.match===(f.distance===null?null:f.distance<=ref.tolerance),problem)
    if(f.match!==null)measured++
    if(f.match)hits++
  }
  requireValid(row.matched===(count&&measured===count?hits:null)&&(row.status==='partial')===incomplete,problem)
}

export function validateTrack(r){
  requireValid(r?.version==='ps-track/1'&&job(r.id)&&job(r.parent)&&sha(r.token)&&sha(r.digest)&&
    integer(r.revision,0,Number.MAX_SAFE_INTEGER)&&label(r.name)&&messages(r.warnings),'Track provenance is incomplete.')
  if(Object.hasOwn(r,'preparation'))requireValid(job(r.preparation)&&![r.id,r.parent].includes(r.preparation),'Invalid preparation link.')
  const d=validateTrackDefinition(r.definition)
  const selected=new Set([...groups.flatMap(k=>d[k]),...d.features.flatMap(f=>f.atoms)])
  if(d.pocket){
    for(const id of [...d.pocket.atoms,...d.pocket.mask])selected.add(id)
    validatePocketReport(d.pocket,r.pocket,selected)
  }else requireValid(!Object.hasOwn(r,'pocket'),'Unexpected pocket geometry.')
  const prepared=new Set()
  const mapError='The track atom map does not match the measurement definition.'
  requireValid(list(r.atoms,selected.size,selected.size),mapError)
  for(const a of r.atoms){
    requireValid(selected.delete(a?.id)&&integer(a.prepared,1,Number.MAX_SAFE_INTEGER)&&!prepared.has(a.prepared)&&
      typeof a.chain==='string'&&(!a.chain||label(a.chain))&&label(a.position)&&label(a.residue)&&label(a.name)&&label(a.element),mapError)
    if(d.pocket)requireValid(Object.hasOwn(r.pocket.radii,a.element),mapError)
    prepared.add(a.prepared)
  }
  const timeError='The track sampling schedule is inconsistent.'
  requireValid(integer(r.production,1,1e9)&&integer(r.eq,0,1e9)&&integer(r.startPs,0,r.production)&&
    integer(r.endPs,Math.max(1,r.startPs),r.production)&&integer(r.every,1,1e6)&&integer(r.stride,1,1e6)&&
    integer(r.eqStride,1,1e6)&&integer(r.step,1,1000)&&r.eq%r.step===0&&r.production%r.step===0&&
    (!r.eq||r.step%r.eqStride===0)&&r.step%r.stride===0&&list(r.runs,1,32),timeError)
  const first=Math.max(1,Math.ceil(r.startPs/r.stride))*r.stride,delta=r.every*r.stride
  const count=Math.floor((r.endPs-first)/delta)+1,total=count*r.runs.length
  requireValid(count>0&&total<=(d.shape.length||d.pocket?2000:10000)&&total*d.features.length<=150000,timeError)
  const seen=new Set()
  for(const run of r.runs){
    requireValid(integer(run?.replica,1,1e6)&&!seen.has(run.replica)&&list(run.frames,count,count)&&
      list(run.blocks,0,count),timeError)
    seen.add(run.replica)
    const ends=new Set(),selectedBlocks=new Set()
    for(const b of run.blocks){
      requireValid(integer(b?.endPs,r.eq+first,r.eq+r.production)&&!ends.has(b.endPs)&&
        b.endPs%r.step===0&&sha(b.sha256),'Invalid trajectory block fingerprint.')
      ends.add(b.endPs)
    }
    for(const [i,row] of run.frames.entries()){
      const t=first+i*delta
      requireValid(row?.timePs===t&&row.index===r.eq/r.eqStride+t/r.stride,timeError)
      validateFrame(row,d,r.pocket)
      const end=Math.ceil((r.eq+t)/r.step)*r.step
      selectedBlocks.add(end)
      if(row.status==='ok'||row.status==='partial')requireValid(ends.has(end),'Missing trajectory block fingerprint.')
      if(row.status==='missing')requireValid(!ends.has(end),'Missing frames cannot have a verified source block.')
    }
    for(const end of ends)requireValid(selectedBlocks.has(end),'Unexpected trajectory block fingerprint.')
  }
  return r
}

// Use one rectangular CSV. Group, mapping and source records appear once even
// for large fits. Frame records retain both clocks and all gaps in each replica.
export function trackCSV(report){
  const r=validateTrack(report),d=r.definition
  const cols=['record','replica','production_ps','elapsed_ps','playback_index_0based','status','distance_A','torsion_deg',
    'contact','closest_A','shape_tanimoto','rmsd_A','matched',...d.features.flatMap(f=>['feature_'+f.id+'_A','hit_'+f.id]),
    'message','group','ordered_atom_ids','threshold_A','feature_id','feature_type','playback_atom_1based','prepared_atom_1based',
    'chain','position','residue','name','element','block_end_ps','block_sha256','version','job','parent','source_token',
    'input_sha256','revision','start_ps','end_ps','every','stride_ps','production_length_ps','eq_ps','eq_stride_ps','block_ps']
  if(d.pocket)cols.push('pocket_free_A3','pocket_masked_A3','pocket_obstruction_A3','center_source',
    'center_x_A','center_y_A','center_z_A','sphere_radius_A','grid_A','probe_radius_A','voxel_count',
    'voxel_A3','playback_sites','element_radius_A')
  if(r.preparation)cols.push('preparation_job')
  const rows=[cols]
  const add=(record,data)=>rows.push([record,...cols.slice(1).map(k=>data[k])])
  add('source',{version:r.version,job:r.id,parent:r.parent,preparation_job:r.preparation,name:r.name,source_token:r.token,input_sha256:r.digest,
    revision:r.revision,start_ps:r.startPs,end_ps:r.endPs,every:r.every,stride_ps:r.stride,
    production_length_ps:r.production,eq_ps:r.eq,eq_stride_ps:r.eqStride,block_ps:r.step})
  for(const message of r.warnings)add('warning',{message})
  for(const group of groups)if(d[group].length)add('group',{group,ordered_atom_ids:d[group].join(' '),
    threshold_A:group==='groupA'||group==='groupB'?d.cutoff:null})
  for(const f of d.features)add('feature',{feature_id:f.id,feature_type:f.type,ordered_atom_ids:f.atoms.join(' '),threshold_A:f.tolerance})
  if(d.pocket){
    const {atoms,mask,radius,grid,probe}=d.pocket
    const {center:[x,y,z],voxels,voxelA3,sites,radii}=r.pocket
    add('pocket',{center_source:atoms.length?'input_centroid':'input_xyz',ordered_atom_ids:atoms.join(' '),
      center_x_A:x,center_y_A:y,center_z_A:z,sphere_radius_A:radius,grid_A:grid,probe_radius_A:probe,
      voxel_count:voxels,voxel_A3:voxelA3,playback_sites:sites})
    if(mask.length)add('group',{group:'pocket_mask',ordered_atom_ids:mask.join(' ')})
    for(const [element,radius] of Object.entries(radii))add('radius',{element,element_radius_A:radius})
  }
  for(const a of r.atoms)add('atom',{playback_atom_1based:a.id,prepared_atom_1based:a.prepared,
    chain:a.chain,position:a.position,residue:a.residue,name:a.name,element:a.element})
  for(const {replica,blocks,frames} of r.runs){
    for(const b of blocks)add('block',{replica,block_end_ps:b.endPs,block_sha256:b.sha256})
    for(const row of frames){
      const entry={replica,production_ps:row.timePs,elapsed_ps:r.eq+row.timePs,playback_index_0based:row.index,
        block_end_ps:Math.ceil((r.eq+row.timePs)/r.step)*r.step,
        status:row.status,distance_A:row.distance,torsion_deg:row.torsion,contact:bit(row.contact),closest_A:row.closest,
        shape_tanimoto:row.shape,rmsd_A:row.rmsd,matched:row.matched,message:row.issues.join(' | ')}
      if(d.pocket)Object.assign(entry,{pocket_free_A3:row.freeA3,pocket_masked_A3:row.maskedA3,
        pocket_obstruction_A3:row.obstructionA3})
      for(const f of row.features){
        entry['feature_'+f.id+'_A']=f.distance
        entry['hit_'+f.id]=bit(f.match)
      }
      add('frame',entry)
    }
  }
  return csv(rows)
}
