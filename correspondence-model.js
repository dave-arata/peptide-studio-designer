import {pointTransform} from './comparison.js'
import {AA} from './model.js'

const format='peptide-studio-correspondence'
const water=new Set(['HOH','WAT','H2O','DOD'])
const ions=new Set('LI NA K RB CS MG CA SR BA AL MN FE CO NI CU ZN CD HG CL BR I F AG AU PT PB CR V'.split(' '))
const heavy=a=>!['H','D','T'].includes(a.element)
const valid=a=>heavy(a)&&!a.altloc?.trim()&&(a.occupancy??1)>0
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const site=(r,ri)=>({ri,chain:r.chain,number:r.number,icode:r.icode||'',segment:r.segment,name:r.name,letter:r.letter||'X'})
const atom=(a,index)=>({index,name:a.name,serial:a.serial,element:a.element})
const xyz=a=>[a.x,a.y,a.z]
const identity={rotation:[[1,0,0],[0,1,0],[0,0,1]],translation:[0,0,0]}
const sorted=(a,b)=>a<b?-1:a>b?1:0

import {projectPoint,align,pairChains} from './chain-matching.js'
export {projectPoint,align}

// Extract the affine basis from the same proper-rotation solver as the
// Designer comparison view. Never write fitted coordinates into a document.
function rigid(pairs){
  const move=pointTransform(pairs.map(([a,b])=>({reference:{ca:a},current:{ca:b}})))
  const translation=xyz(move({x:0,y:0,z:0}))
  const cols=['x','y','z'].map(key=>xyz(move({x:0,y:0,z:0,[key]:1})))
  const rotation=translation.map((v,i)=>cols.map(c=>c[i]-v))
  return {rotation,translation}
}

export async function fingerprint(model){
  const bytes=new TextEncoder().encode(JSON.stringify([
    model.residues.map(r=>[r.chain,r.number,r.icode,r.segment,r.name,r.letter,r.hetero,r.stereo,r.atoms]),
    model.atoms.map(a=>[a.ri,a.serial,a.name,a.element,a.altloc,a.occupancy,a.x,a.y,a.z])
  ]))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

function chains({atoms,residues}){
  const groups=[],addresses=new Map()
  let last
  for(const [ri,r] of residues.entries()){
    if(r.hetero){last=null;continue}
    if(!last||last.chain!==r.chain||last.segment!==r.segment){
      last={chain:r.chain,segment:r.segment,items:[]}
      groups.push(last)
    }
    const names=new Map()
    for(const i of r.atoms){
      const a=atoms[i]
      names.set(a.name,names.has(a.name)||!valid(a)?null:i)
    }
    const letter=AA[r.letter]===r.name&&!r.stereo?r.letter:'X'
    const ca=atoms[names.get('CA')]
    const item={site:site(r,ri),names,letter,ca:ca?.element==='C'?ca:null}
    const address=JSON.stringify([r.chain,r.number,r.icode||''])
    if(addresses.has(address))addresses.get(address).duplicate=item.duplicate=true
    addresses.set(address,item)
    last.items.push(item)
  }
  if(groups.length>64)throw Error('Compare at most 64 protein segments per entry.')
  return groups
}

function settings(model,raw){
  const {mode='sequence',tolerance=1.5,center,radius=6,selection=[]}=raw
  if(!['sequence','structure','binding','selected'].includes(mode))throw Error('Unknown alignment mode.')
  if(!Number.isFinite(tolerance)||tolerance<.1||tolerance>5)throw Error('Choose a molecule tolerance between 0.1 and 5 Å.')
  if(mode==='binding'){
    if(!Number.isInteger(center)||!model.residues[center])throw Error('Select a binding-site center on the reference.')
    if(!Number.isFinite(radius)||radius<1||radius>20)throw Error('Use a site radius between 1 and 20 Å.')
    return {mode,tolerance,center,radius}
  }
  if(mode==='selected'){
    if(!Array.isArray(selection)||selection.length<3||selection.length>12000||new Set(selection).size!==selection.length||
      selection.some(i=>!Number.isInteger(i)||!model.atoms[i]||!heavy(model.atoms[i])||model.residues[model.atoms[i].ri].hetero))
      throw Error('Select 3 to 12,000 distinct reference protein heavy atoms.')
    return {mode,tolerance,selection:selection.slice().sort((a,b)=>a-b)}
  }
  return {mode,tolerance}
}

function atomMask(model,opt){
  if(opt.mode==='selected')return new Set(opt.selection)
  if(opt.mode!=='binding')return null
  const center=model.residues[opt.center].atoms.map(i=>model.atoms[i]).filter(heavy)
  if(!center.length||!center.every(valid)||new Set(center.map(a=>a.name)).size!==center.length)
    throw Error('Choose a binding-site center with occupied, unique heavy atoms and no alternates.')
  if(center.length*model.atoms.length>15000000)throw Error('Choose a smaller binding-site center or reference entry.')
  const mask=new Set()
  for(const [i,a] of model.atoms.entries()){
    if(model.residues[a.ri].hetero||!heavy(a))continue
    if(center.some(b=>distance(a,b)<=opt.radius))mask.add(i)
  }
  return mask
}

function match(reference,moving,ref,mob,opt,mask,budget){
  const {pairs,excluded}=pairChains(ref,mob,budget)
  let paths=pairs.map(({x,y})=>align(x.items,y.items))
  let error=pairs.length?null:'No unique related chain pair'
  if(opt.mode==='structure'&&!error){
    const anchors=paths.flatMap(p=>p.rows.filter(({ambiguous,x,y})=>
      !ambiguous&&x?.ca&&y?.ca&&x.letter!=='X'&&y.letter!=='X').map(r=>[r.x.ca,r.y.ca]))
    try{
      const seed=rigid(anchors)
      paths=pairs.map(({x,y})=>align(x.items,y.items,seed))
    }catch{error='Insufficient non-collinear Cα pairs for a structure seed'}
  }
  const points=[],rows=[],regions=[]
  for(const [k,path] of paths.entries()){
    const {x:refGroup,y:mobGroup}=pairs[k]
    const start=rows.length
    for(const {x,y,ambiguous} of path.rows){
      const row={reference:x?.site??null,moving:y?.site??null,atoms:[],reason:null}
      rows.push(row)
      if(ambiguous){row.reason='Ambiguous match';continue}
      if(!x||!y){row.reason=x?'Gap in moving entry':'Gap in reference';continue}
      if(x.letter==='X'||y.letter==='X'){row.reason='Unsupported residue';continue}
      const indices=mask?reference.residues[x.site.ri].atoms.filter(i=>mask.has(i)):[x.names.get('CA')]
      if(!indices.length){row.reason='Outside selection';continue}
      for(const i of indices){
        const a=reference.atoms[i],name=a?.name||'CA',j=y.names.get(name),b=moving.atoms[j]
        const entry={name,reference:a?atom(a,i):null,moving:b?atom(b,j):null,reason:null,shift:null}
        row.atoms.push(entry)
        if(i===null||j===null||x.names.get(name)===null)entry.reason='Duplicate, alternate or unoccupied atom'
        else if(!a||!b)entry.reason='Missing atom'
        else if(a.element!==b.element||name==='CA'&&a.element!=='C')entry.reason='Element mismatch'
        else if(x.letter!==y.letter&&!['N','CA','C','O'].includes(name))entry.reason='Side chain differs'
        else points.push([a,b,entry,k])
      }
      if(row.atoms.every(a=>a.reason))row.reason=row.atoms[0].reason
    }
    const section=rows.slice(start)
    regions.push({reference:refGroup.chain,moving:mobGroup.chain,referenceSegment:refGroup.segment,movingSegment:mobGroup.segment,
      identity:path.paired?path.same/path.paired:null,paired:path.paired,referenceLength:refGroup.items.length,movingLength:mobGroup.items.length,
      gaps:section.filter(r=>!r.reference||!r.moving).length,ambiguous:section.filter(r=>r.reason==='Ambiguous match').length,
      start,end:rows.length,fitCount:0,rmsd:null})
  }
  let frame=null,rmsd=null
  if(!error){
    try{frame=rigid(points)}
    catch{error='Need at least three non-collinear matched atom pairs'}
  }
  if(frame){
    let sum=0
    for(const [a,b,entry,k] of points){
      const d=distance(a,projectPoint(frame,b))
      entry.shift=d
      sum+=d*d
      regions[k].fitCount++
      regions[k].rmsd=(regions[k].rmsd??0)+d*d
    }
    for(const r of regions)if(r.fitCount)r.rmsd=Math.sqrt(r.rmsd/r.fitCount)
    rmsd=Math.sqrt(sum/points.length)
  }
  return {frame,error,fitCount:frame?points.length:0,rmsd,regions,excluded,rows}
}

function centroid(points){
  const result={x:0,y:0,z:0}
  for(const p of points)for(const k of ['x','y','z'])result[k]+=p[k]
  for(const k of ['x','y','z'])result[k]/=points.length
  return result
}

function observations({model,entryId},frame,rejected){
  const items=[]
  for(const [ri,r] of model.residues.entries()){
    if(!r.hetero)continue
    const indices=r.atoms.filter(i=>heavy(model.atoms[i]))
    const atoms=indices.map(i=>model.atoms[i])
    const isWater=water.has(r.name)
    const ion=atoms.length===1&&ions.has(atoms[0].element)
    const kind=isWater?'Water':ion?'Ion':'Ligand'
    const name=isWater?'H2O':ion?atoms[0].element:r.name
    const source={entryId,site:site(r,ri),indices,kind,name}
    if(!atoms.length||!atoms.every(valid)||new Set(atoms.map(a=>a.name)).size!==atoms.length||
      isWater&&(atoms.length!==1||atoms[0].element!=='O')){
      rejected.push({...source,reason:'Missing, duplicate, alternate or unoccupied heavy atoms'})
      continue
    }
    items.push({...source,point:projectPoint(frame,centroid(atoms))})
  }
  return items
}

// Equal compound labels, complete-link distance. If a connected component
// spans more than the cutoff, retain every observation but flag the whole
// group instead of turning a bridge into a claimed recurring site.
function clusters(observations,tolerance){
  if(observations.length>12000)throw Error('Use a set with at most 12,000 hetero molecules.')
  const buckets=new Map(),parent=observations.map((_,i)=>i)
  function root(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  let budget=2000000
  for(const [i,item] of observations.entries()){
    const [x,y,z]=xyz(item.point).map(v=>Math.floor(v/tolerance))
    const key=(a,b,c)=>JSON.stringify([item.kind,item.name,a,b,c])
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++){
      for(const j of buckets.get(key(x+a,y+b,z+c))||[]){
        if(--budget<0)throw Error('Dense molecule neighborhood. Reduce the tolerance or set size.')
        if(distance(item.point,observations[j].point)<=tolerance+1e-8)parent[root(i)]=root(j)
      }
    }
    const id=key(x,y,z)
    if(!buckets.has(id))buckets.set(id,[])
    buckets.get(id).push(i)
  }
  const sets=new Map()
  for(const [i,item] of observations.entries()){
    const id=root(i)
    if(!sets.has(id))sets.set(id,[])
    sets.get(id).push(item)
  }
  return [...sets.values()].map(items=>{
    const {kind,name}=items[0]
    const center=centroid(items.map(t=>t.point))
    const members=[...new Set(items.map(t=>t.entryId))]
    const ambiguous=items.some((t,i)=>items.some((u,j)=>j<i&&distance(t.point,u.point)>tolerance+1e-8))
    return {kind,name,center,members,items,ambiguous,support:ambiguous?null:members.length}
  })
}

function consensus(docs,fits,tolerance){
  const eligible=[],ineligible=[],rejected=[],all=[]
  for(const [i,doc] of docs.entries()){
    const frame=i?fits[i-1].frame:identity
    if(!frame){ineligible.push(doc.entryId);continue}
    eligible.push(doc.entryId)
    all.push(...observations(doc,frame,rejected))
  }
  const observed=new Map(eligible.map(id=>[id,new Set()]))
  for(const item of all)observed.get(item.entryId).add(JSON.stringify([item.kind,item.name]))
  const groups=clusters(all,tolerance)
  for(const group of groups){
    const key=JSON.stringify([group.kind,group.name])
    group.missing=eligible.filter(id=>!group.members.includes(id))
    group.noRecord=group.missing.filter(id=>!observed.get(id).has(key))
  }
  groups.sort((a,b)=>b.support-a.support||sorted(a.kind,b.kind)||sorted(a.name,b.name))
  return {eligible,ineligible,rejected,groups}
}

export function checkBudget(docs){
  if(!Array.isArray(docs)||docs.length<2||docs.length>12)throw Error('Include a reference and 1–11 other open entries.')
  if(docs.some(d=>!d.entryId||!d.model||d.preview)||new Set(docs.map(d=>d.entryId)).size!==docs.length)
    throw Error('Choose distinct entries and apply or cancel previews first.')
  if(docs.reduce((n,d)=>n+d.model.atoms.length,0)>150000||docs.reduce((n,d)=>n+d.model.residues.length,0)>35000)
    throw Error('Compare at most 150,000 atoms and 35,000 residues in one set.')
}

// The reference is explicit. Sorting every other entry by persistent identity
// keeps saved results stable across tab reorders and duplicate display names.
export async function correspondence(docs,referenceId,raw={}){
  checkBudget(docs)
  const ref=docs.find(d=>d.entryId===referenceId)
  if(!ref)throw Error('The reference entry is unavailable.')
  const ordered=[ref,...docs.filter(d=>d!==ref).sort((a,b)=>sorted(a.entryId,b.entryId))]
  const options=settings(ref.model,raw)
  const mask=atomMask(ref.model,options),groups=chains(ref.model),budget={cells:16000000}
  const entries=[],fits=[]
  for(const doc of ordered){
    const {model,entryId,name,cursor,source}=doc
    if(model.atoms.some(a=>!xyz(a).every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6)))throw Error('Check for invalid coordinates.')
    entries.push({entryId,name,source,revision:cursor,sha256:await fingerprint(model)})
    if(doc===ref)continue
    fits.push({entryId,...match(ref.model,model,groups,chains(model),options,mask,budget)})
  }
  return {format,version:1,referenceId,units:'Å',options,entries,fits,consensus:consensus(ordered,fits,options.tolerance)}
}

export function reportIds(data){
  if(data?.format!==format||data.version!==1||!Array.isArray(data.entries)||data.entries.length<2||data.entries.length>12||
    data.entries.some(e=>typeof e?.entryId!=='string')||new Set(data.entries.map(e=>e.entryId)).size!==data.entries.length||
    data.referenceId!==data.entries[0].entryId)throw Error('Expected a version 1 Designer alignment report.')
  return data.entries.map(e=>e.entryId)
}

export async function reopenCorrespondence(docs,data){
  const selected=reportIds(data).map(id=>docs.find(doc=>doc.entryId===id))
  if(selected.some(d=>!d))throw Error('Missing source entry. Reopen the original workspace or projects before loading this report.')
  const fresh=await correspondence(selected,data.referenceId,data.options)
  for(const [i,entry] of fresh.entries.entries()){
    const saved=data.entries[i]
    if(saved.entryId!==entry.entryId||entry.revision!==saved.revision||entry.sha256!==saved.sha256)
      throw Error('Source coordinates, identifiers or revision changed for '+entry.name+'. Run a new alignment.')
  }
  // Always navigate from recomputed rows. No indices or transforms supplied by
  // a file are applied to an entry. Display titles can legitimately change.
  const normalized={...data,entries:fresh.entries}
  if(JSON.stringify(normalized)!==JSON.stringify(fresh))throw Error('The saved alignment or molecule results differ from the recomputed report.')
  return fresh
}
