// Compare the same observed region/reference-residue pairs on every grid.
// Only the routing step sees voxels. Atom assignments and distances stay fixed.
import {gridSizes,snapSizes,identity,parseScaffold,priority,region,voxels} from './scaffold-model.js'
import {aminoBlocks} from './scaffold-amino.js'
import {layouts} from './layout-core.js'
import {representative} from './quality.js'
import {hashText} from './observation-link.js'
import {normalizeEntryId} from './entry-properties.js'

export const gridFormat='peptide-studio/scaffold-contacts/1'
export const windowSize=32
export const maxReportBytes=6*1024*1024
export const isWater=r=>/^(HOH|WAT|DOD|H2O)$/i.test(r.name)
const xyz=a=>[a.x,a.y,a.z]
const offsets=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
function requireValue(value,message){if(!value)throw Error(message)}

function split(model,partner){
  const {residues,atoms}=model
  let sites
  if(typeof partner?.chain==='string'){
    sites=residues.flatMap((r,i)=>r.chain===partner.chain&&!isWater(r)?[i]:[])
    partner={chain:partner.chain}
  }else{
    sites=partner?.sites
    requireValue(Array.isArray(sites)&&sites.length<=64&&new Set(sites).size===sites.length&&
      sites.every(i=>Number.isInteger(i)&&residues[i]&&!isWater(residues[i])),'Choose up to 64 distinct non-water residues.')
    partner={sites}
  }
  requireValue(sites.length,'Choose a partner chain or a selection in this structure.')
  const selected=new Set(sites),fixed=[],mobile=new Map()
  residues.forEach((r,ri)=>{
    if(isWater(r))return
    const heavy=r.atoms.filter(i=>!/^(H|D|T)$/i.test(atoms[i].element))
    const ids=[...representative(atoms,heavy).values()]
    if(selected.has(ri))mobile.set(ri,ids)
    else for(const id of ids)fixed.push(id)
  })
  requireValue(fixed.length,'Leave at least one occupied heavy atom outside the partner for the reference.')
  return {sites,partner,fixed,mobile}
}

// An observed box circumscribes one residue. The entire partner is held out,
// including residues outside the chosen window. No contact label guides routing.
function observedBox(model,ids){
  if(!ids.length)return null
  const cells=ids.map(i=>xyz(model.atoms[i]).map(Math.floor))
  const min=[0,1,2].map(j=>Math.min(...cells.map(p=>p[j])))
  return region({kind:'flexible',min,size:min.map((x,j)=>Math.max(...cells.map(p=>p[j]))-x+1)})
}

// Sketch support is measured in physical space, including the allowed margin.
// Amino-acid templates use their actual 1 Å shape, not the bounding cuboid.
function insideRegion(model,ids,box){
  if(priority(box)==='excluded')return []
  const pad=box.tolerance||0
  const mask=box.amino&&aminoBlocks(box.amino,box.min,box.direction)
  return ids.filter(i=>{
    const point=xyz(model.atoms[i])
    if(!point.every((x,j)=>x>=box.min[j]-pad&&x<box.min[j]+box.size[j]+pad))return false
    return !mask||mask.some(p=>point.every((x,j)=>x>=p[j]-pad&&x<p[j]+1+pad))
  })
}

function sourceAtom(model,index){
  const {ri,name,element,serial,altloc,occupancy}=model.atoms[index]
  const r=model.residues[ri]
  return {index,ri,chain:r.chain,number:r.number,icode:r.icode||'',segment:r.segment??0,
    residue:r.name,atom:name,element,serial:serial??null,altloc:altloc||'',occupancy:occupancy??1}
}

function measureRegion(model,ids,fixed,cutoff){
  const nearest=new Map()
  let closest
  for(const i of ids){
    const a=model.atoms[i]
    for(const j of fixed){
      const b=model.atoms[j],ri=b.ri,d2=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
      if(d2>=(nearest.get(ri)?.d2??Infinity))continue
      const pair={i,j,ri,d2}
      nearest.set(ri,pair)
      if(!closest||d2<closest.d2)closest=pair
    }
  }
  const observed=new Set([...nearest.values()].filter(p=>p.d2<=cutoff**2).map(p=>p.ri))
  return {observed,nearest,closest}
}

// Match Easy-Scaffold's anchor rule, including the assigned owner of a voxel
// shared by several residues. Connectors do not belong to a target.
function adjacent(placement,sites,model,fixed){
  const faces=new Map()
  if(placement)for(const cell of placement.body||[placement.cell]){
    for(const d of offsets){
      const neighbor=cell.map((v,i)=>v+d[i])
      const site=sites.get(neighbor.join(','))
      if(!site)continue
      const index=fixed[site.ri],ri=model.atoms[index].ri
      if(!faces.has(ri))faces.set(ri,{cell,neighbor,owner:sourceAtom(model,index)})
    }
  }
  return faces
}

function predictGrid(model,regions,fixed,voxelInput,seed,grid){
  const indices=regions.flatMap((r,i)=>r?[i]:[])
  if(!indices.length)return {grid,unavailable:'No partner atoms were available to define the boxes.'}
  try{
    const {sites}=voxels(voxelInput,grid)
    const [best]=layouts({grid,regions:indices.map(i=>regions[i]),seed,occupied:Array.from(sites.values(),v=>v.cell)})
    const placements=new Map(best.placements.map(p=>[indices[p.region],{...p,region:indices[p.region]}]))
    const misses=new Map(best.misses.map(m=>[indices[m.region],m.reason]))
    const predictions=regions.map((_,index)=>{
      const placement=placements.get(index)??null
      return {placement,reason:misses.get(index)??null,faces:adjacent(placement,sites,model,fixed)}
    })
    const totals={hit:0,miss:0,falseMatch:0,unplaced:misses.size}
    return {grid,blocks:best.blocks,placed:best.hits,targets:best.total,totals,predictions}
  }catch(e){
    // A failed search is inconclusive. Never count it as zero errors.
    if(!/^(Region \d+ ·|More than (?:200|500),000 occupied cells)/.test(e.message))throw e
    return {grid,unavailable:e.message}
  }
}

function compareRegion(model,{observed,nearest,closest},prediction,index){
  const {placement,reason,faces}=prediction.predictions?.[index]??{
    placement:null,reason:null,faces:new Map()
  }
  const pairs=[]
  if(closest){
    const union=new Set([...observed,...faces.keys()])
    // A representative negative records the nearest pair when neither
    // method reports a contact. It is excluded from contact counts.
    for(const ri of union.size?union:[closest.ri]){
      const face=faces.get(ri),actual=observed.has(ri)
      const outcome=prediction.unavailable?'unscored':face?(actual?'hit':'falseMatch'):(actual?'miss':'clear')
      if(outcome!=='clear'&&outcome!=='unscored')prediction.totals[outcome]++
      const {i,j,d2}=nearest.get(ri)
      pairs.push({outcome,actual,distance:Math.sqrt(d2),partner:sourceAtom(model,i),reference:sourceAtom(model,j),...(face&&{face})})
    }
  }
  return {region:index,placement,reason,pairs}
}

export async function reviewGrid({model,entryId,revision,params,sketches},progress=()=>{}){
  requireValue(typeof entryId==='string'&&normalizeEntryId(entryId)===entryId&&Number.isSafeInteger(revision)&&revision>=0,
    'Choose a Designer entry and revision.')
  const {mode,cutoff}=params??{}
  requireValue(['observed','sketch'].includes(mode),'Choose observed boxes or a project sketch.')
  requireValue(Number.isFinite(cutoff)&&cutoff>=1&&cutoff<=10,'Use a contact distance of 1 to 10 Å.')
  requireValue(model.atoms.length<=100000&&model.atoms.every(a=>xyz(a).every(v=>Number.isFinite(v)&&Math.abs(v)<1e6)),
    'Use up to 100,000 atoms with valid coordinates.')
  const {sites,partner,mobile,fixed}=split(model,params.partner)
  const structure=await identity(model)
  const metadata=await hashText(JSON.stringify([model.residues.map(r=>[r.segment,r.hetero]),
    model.atoms.map(a=>[a.serial,a.altloc,a.occupancy])]))
  const settings={mode,partner,cutoff}
  let regions,ids,seed=17,steps=gridSizes
  if(mode==='sketch'){
    const sketch=sketches?.[structure]
    requireValue(sketch,'Open a matching sketch in Easy-Scaffold at this revision first.')
    const parsed=parseScaffold(JSON.stringify({format:'Easy-Scaffold',version:2,structureSha256:structure,...sketch}),structure)
    regions=parsed.regions
    seed=parsed.seed
    if(parsed.grid===.5)steps=snapSizes
    requireValue(regions.some(b=>priority(b)!=='excluded'),'Include a target in your sketch.')
    const all=Array.from(mobile.values()).flat()
    ids=regions.map(box=>insideRegion(model,all,box))
  }else{
    const start=params.start??0
    requireValue(Number.isInteger(start)&&start>=0&&start<sites.length&&start%windowSize===0,'Choose a window in the partner.')
    settings.start=start
    ids=sites.slice(start,start+windowSize).map(ri=>mobile.get(ri))
    regions=ids.map(list=>observedBox(model,list))
  }
  const work=ids.reduce((sum,list)=>sum+list.length,0)*fixed.length
  requireValue(work<=20000000,'This comparison exceeds 20 million atom pairs. Narrow the selection or sketch.')
  // voxels returns the winning atom's residue index. A private row per atom
  // retains the exact winner without changing geometry, names or tie order.
  // The atom nearest the voxel center can differ from the closest pair.
  const voxelInput={
    residues:fixed.map(i=>model.residues[model.atoms[i].ri]),
    atoms:fixed.map((i,ri)=>{
      const {x,y,z,element}=model.atoms[i]
      return {x,y,z,element,ri}
    })
  }
  const predictions=steps.map(grid=>{
    progress(grid)
    return predictGrid(model,regions,fixed,voxelInput,seed,grid)
  })
  const grids=predictions.map(({predictions:_,...grid})=>({...grid,results:[]}))
  let contacts=0
  // Discard non-contact minima after each region, even for large references.
  const support=ids.map((list,index)=>{
    const measurement=measureRegion(model,list,fixed,cutoff)
    contacts+=measurement.observed.size
    requireValue(contacts<=1500,'More than 1,500 region contacts. Use fewer sites or a smaller cutoff.')
    predictions.forEach((prediction,i)=>grids[i].results.push(compareRegion(model,measurement,prediction,index)))
    const box=regions[index]
    return {region:index,box,atoms:list.length,contacts:list.length?measurement.observed.size:null,
      ...(mode==='observed'&&{ri:sites[settings.start+index]}),
      status:box&&priority(box)==='excluded'?'excluded':list.length?'measured':'missing'}
  })
  return {format:gridFormat,source:{entryId,revision,structure,metadata},settings,seed,
    rule:'Closest occupied major heavy-atom pair per region and reference residue, inclusive cutoff in Å. Excludes water. Top layout, shared voxel face at a target. Indices are zero-based.',
    partnerSites:sites.length,referenceAtoms:fixed.length,contacts:work?contacts:null,support,grids}
}

export async function replayGrid(input,report,progress){
  requireValue(report?.format===gridFormat,'Choose an Easy-Scaffold contact report.')
  requireValue(report.source?.entryId===input.entryId&&report.source?.revision===input.revision,
    'Open the original project at the reported revision first.')
  const fresh=await reviewGrid({...input,params:report.settings},progress)
  requireValue(JSON.stringify(fresh)===JSON.stringify(report),'The source, sketch or report changed. Run a new comparison.')
  return fresh
}
