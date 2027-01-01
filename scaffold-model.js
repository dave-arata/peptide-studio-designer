// Å Cartesian coordinates in the structure's original frame. A voxel with
// index i occupies [i*grid,(i+1)*grid), including to the left of the origin.
import {aminoBlocks} from './scaffold-amino.js'
// Keep the four historical grids for reproducible contact reports.
export const gridSizes=[1,5,10,30]
export const snapSizes=[.5,...gridSizes]
export const maxCells=step=>step===.5?500000:200000
export const directions=['any','+X','-X','+Y','-Y','+Z','-Z']
export const priority=r=>r.kind==='avoid'?'excluded':r.priority??'required'
export const kinds={
  flexible:['Flexible','#5a73ed'],donor:['H-bond donor','#bc57a5'],
  acceptor:['H-bond acceptor','#169c99'],nonpolar:['Nonpolar','#e58c30'],
  anchor:['Anchor','#399153'],avoid:['Keep clear','#de4b54']
}
export const amino={
  ALA:'#5f9ad9',ARG:'#3763b7',ASN:'#64b897',ASP:'#df515e',CYS:'#e7ad31',
  GLN:'#35a5ac',GLU:'#e47753',GLY:'#a1afbd',HIS:'#9562b3',ILE:'#669d56',
  LEU:'#8daf54',LYS:'#664ec4',MET:'#c3994b',PHE:'#db7997',PRO:'#a87056',
  SER:'#90c5bb',THR:'#4387a1',TRP:'#b15084',TYR:'#ad88b7',VAL:'#519081'
}
export function voxels(model,grid){
  if(!snapSizes.includes(grid))throw Error('Invalid grid size.')
  const sites=new Map()
  const cap=maxCells(grid)
  // At 0.5 and 1 Å, show the cell centers within 1.4 Å of a heavy atom. For coarse
  // steps use the containing cell. Closest-center assignment resolves ties
  // between different residues, with input order breaking exact ties.
  for(const a of model.atoms){
    const r=model.residues[a.ri]
    if(/^(H|D|T)$/i.test(a.element)||/^(HOH|WAT|DOD|H2O)$/i.test(r.name))continue
    const c=[a.x,a.y,a.z]
    if(!c.every(x=>Number.isFinite(x)&&Math.abs(x)<1e6))throw Error('Coordinates are outside the supported range.')
    const lo=c.map(x=>Math.floor(x/grid))
    // The original 1 Å iteration order is part of exported input hashes.
    const pad=grid===.5?3:grid===1?1:0
    for(let x=lo[0]-pad;x<=lo[0]+pad;x++)
      for(let y=lo[1]-pad;y<=lo[1]+pad;y++)
        for(let z=lo[2]-pad;z<=lo[2]+pad;z++){
          const d2=((x+.5)*grid-a.x)**2+((y+.5)*grid-a.y)**2+((z+.5)*grid-a.z)**2
          if(pad&&d2>1.4**2)continue
          const key=x+','+y+','+z
          if(sites.get(key)?.d2<=d2)continue
          sites.set(key,{cell:[x,y,z],ri:a.ri,d2})
          if(sites.size>cap)throw Error('More than '+cap.toLocaleString('en-US')+' occupied cells. Choose a coarser grid.')
        }
  }
  if(!sites.size)throw Error('Choose a structure with non-water heavy atoms.')
  const min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity)
  for(const {cell} of sites.values()){
    for(let k=0;k<3;k++){
      min[k]=Math.min(min[k],cell[k]*grid)
      max[k]=Math.max(max[k],(cell[k]+1)*grid)
    }
  }
  return {sites,min,max,grid}
}

// Only new sketches may pick another resolution automatically. Imported and
// saved layouts always keep the grid on which their geometry was reviewed.
export function initialReference(model){
  for(const step of snapSizes){
    try{return voxels(model,step)}
    catch(e){if(!e.message.includes('occupied cells')||step===snapSizes.at(-1))throw e}
  }
}

// Only visible surface voxels need to be drawn. Keep all interior voxels
// for picking, layout collision tests and exports. A padded binary mask
// avoids allocating six neighbour strings per voxel on larger references.
export function surfaceSites({grid,sites,min,max}){
  const dims=max.map((v,i)=>(v-min[i])/grid+2)
  const volume=dims[0]*dims[1]*dims[2]
  if(sites.size<15000||volume>32*1024*1024)return Array.from(sites.values())
  const y=dims[0],z=y*dims[1],mask=new Uint8Array(volume)
  const base=1+y+z-(min[0]+min[1]*y+min[2]*z)/grid
  const key=p=>base+p[0]+y*p[1]+z*p[2]
  for(const site of sites.values())mask[key(site.cell)]=1
  const visible=[]
  for(const site of sites.values()){
    const k=key(site.cell)
    if(!mask[k-1]||!mask[k+1]||!mask[k-y]||!mask[k+y]||!mask[k-z]||!mask[k+z])visible.push(site)
  }
  return visible
}

export async function identity(model){
  const text=JSON.stringify([model.residues.map(r=>[r.name,r.chain,r.number,r.icode]),
    model.atoms.map(a=>[a.ri,a.name,a.element,a.x,a.y,a.z])])
  const bytes=new TextEncoder().encode(text)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
}
function check(value,message){if(!value)throw Error(message)}
const halfStep=x=>typeof x==='number'&&Number.isSafeInteger(2*x)
const triple=(v,min,max)=>Array.isArray(v)&&v.length===3&&v.every(x=>halfStep(x)&&x>=min&&x<=max)
export function region(r){
  check(r&&typeof r.kind==='string'&&Object.hasOwn(kinds,r.kind),'Choose a known region type.')
  check(triple(r.min,-1e6,1e6)&&triple(r.size,.5,10000),'Use 0.5 Å increments and sizes from 0.5 to 10,000 Å.')
  const out={kind:r.kind,min:r.min.slice(),size:r.size.slice()}
  check(['required','optional','excluded'].includes(r.priority??'required'),'Choose required, optional or excluded.')
  check(directions.includes(r.direction??'any'),'Choose one of the six axis directions or Any.')
  check(halfStep(r.tolerance??0)&&(r.tolerance??0)>=0&&(r.tolerance??0)<=30,'Use a tolerance from 0 to 30 Å.')
  // Preserve the original v1 representation and checksums for default boxes.
  if(priority(r)!=='required'&&r.kind!=='avoid')out.priority=priority(r)
  if(r.direction&&r.direction!=='any')out.direction=r.direction
  if(r.tolerance)out.tolerance=r.tolerance
  if(r.amino!=null){
    check(typeof r.amino==='string'&&Object.hasOwn(amino,r.amino),'Choose a standard amino acid.')
    out.amino=r.amino
    const cells=aminoBlocks(r.amino,[0,0,0],r.direction)
    out.size=[0,1,2].map(j=>1+Math.max(...cells.map(p=>p[j])))
  }
  return out
}
export function parseScaffold(text,digest){
  let data
  try{data=JSON.parse(text)}catch{throw Error('Choose a valid Easy-Scaffold file.')}
  check(data?.format==='Easy-Scaffold'&&[1,2,3].includes(data.version)&&snapSizes.includes(data.grid),'Choose a supported Easy-Scaffold file.')
  check(data.structureSha256===digest,'The structure or coordinates differ. Reopen the original revision first.')
  check(Array.isArray(data.regions)&&data.regions.length<=64,'Use up to 64 regions.')
  check(Number.isInteger(data.seed)&&data.seed>=1&&data.seed<=999999,'Choose a seed from 1 to 999999.')
  return {grid:data.grid,regions:data.regions.map(region),seed:data.seed}
}
export function serializeScaffold(state,digest){
  const regions=state.regions.map(region)
  const fine=state.grid===.5||regions.some(r=>[...r.min,...r.size,r.tolerance??0].some(n=>!Number.isInteger(n)))
  const version=fine?3:regions.some(r=>r.priority||r.direction||r.amino||r.tolerance)?2:1
  return JSON.stringify({format:'Easy-Scaffold',version,structureSha256:digest,
    grid:state.grid,seed:state.seed,regions},null,2)
}
export function readSketches(input){
  if(input==null)return {}
  check(typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length<=5001,'Invalid project sketches.')
  const out={}
  for(const [digest,data] of Object.entries(input)){
    check(/^[0-9a-f]{64}$/.test(digest),'Invalid sketch coordinate identity.')
    out[digest]=parseScaffold(JSON.stringify({format:'Easy-Scaffold',version:2,structureSha256:digest,...data}),digest)
  }
  return out
}
export function resizeBox(original,axis,direction,steps,grid){
  const box=region(original)
  const smallest=grid===.5||box.size[axis]<1 ? .5 : 1
  const delta=Math.max(smallest-box.size[axis],Math.min(10000-box.size[axis],steps*grid))
  box.size[axis]+=delta
  if(direction<0)box.min[axis]-=delta
  return region(box)
}
// Review the marker at its drawn position, before routing or tolerance.
// This is intentionally separate from the layout worker and its scoring.
export function inspectMarker(r,ref){
  if(!r||priority(r)==='excluded')return null
  const g=ref.grid,visited=new Set(),overlaps=[],sites=new Set()
  const blocks=r.amino?aminoBlocks(r.amino,r.min,r.direction):[r.min]
  for(const p of blocks){
    const lo=p.map(v=>Math.floor(v/g)),end=p.map((v,k)=>Math.ceil((v+(r.amino?1:r.size[k]))/g))
    if(end.reduce((v,n,i)=>v*(n-lo[i]),1)>32768)return {limited:true}
    for(let x=lo[0];x<end[0];x++)for(let y=lo[1];y<end[1];y++)for(let z=lo[2];z<end[2];z++){
      const key=x+','+y+','+z
      if(visited.has(key))continue
      visited.add(key)
      const hit=ref.sites.get(key)
      if(hit){
        overlaps.push(hit.cell)
        sites.add(hit.ri)
      }
    }
  }
  return {cells:visited.size,overlaps,sites:[...sites]}
}

// The orange frame describes the nominal tolerance extent. Residue translations
// are quantized to whole snap steps. An excluded residue uses an expanded mask.
export function toleranceBounds(r,grid){
  if(!r?.tolerance)return null
  const step=r.amino&&priority(r)!=='excluded'?Math.floor(r.tolerance/grid)*grid:r.tolerance
  if(!step)return null
  return {min:r.min.map(v=>v-step),size:r.size.map(v=>v+2*step)}
}

export function reviewLayout(state,ref,candidate){
  const places=new Map(candidate?.placements.map(x=>[x.region,x]))
  const misses=new Map(candidate?.misses.map(x=>[x.region,x.reason]))
  const rows=state.regions.map((r,i)=>{
    const p=places.get(i),rule=priority(r)
    const label=(i+1)+' · '+(r.amino||kinds[r.kind][0])+' · '+rule
    const status=rule==='excluded'?'excluded':!candidate?'sketch':p?'met':misses.has(i)?'missed':'unknown'
    const position=p?.cell.map(v=>(v+.5)*state.grid)
    return {label,rule,status,position,reason:misses.get(i)}
  })
  const clashes=candidate?.cells.filter(p=>ref.sites.has(p.join(',')))??[]
  return {rows,clashes}
}

export function draftContext(state,digest,candidate,review,revision){
  return {
    sourceSketch:{[digest]:structuredClone(state)},
    review:{
      'Scaffold reference SHA256':digest,'Scaffold reference revision':revision,
      'Scaffold layout':candidate.index,'Scaffold grid (Å)':state.grid,'Scaffold seed':state.seed,
      'Required regions met':candidate.requiredHits+' / '+candidate.required,
      'Optional regions met':(candidate.hits-candidate.requiredHits)+' / '+(candidate.total-candidate.required),
      'Unmatched regions':review.rows.flatMap((r,i)=>r.status==='missed'?[i+1]:[]).join(', ')||'None',
      'Route cells in reference':review.clashes.length,
      'Scaffold evidence':'Grid geometry only. Draft folding and binding are untested.'
    }
  }
}

export function addToFace(point,normal,grid,kind){
  const min=point.map((v,i)=>grid*Math.floor((v+normal[i]*.0001)/grid))
  // Along the normal, start flush with the face. Keep this true even
  // when the user has entered an exact dimension smaller than one step.
  for(let i=0;i<3;i++)if(normal[i])min[i]=Math.round(point[i]*2)/2-(normal[i]<0?grid:0)
  return region({kind,min,size:[grid,grid,grid]})
}
// Start a small editable example on the highest occupied layer. Even if the
// structure sits well away from the origin, the demo follows the reference.
export function exampleRegions(ref){
  const g=ref.grid
  let top=null,best=Infinity
  const xy=ref.max.slice(0,2).map((x,i)=>(x+ref.min[i])/(2*g)-.5)
  for(const {cell} of ref.sites.values()){
    if((cell[2]+1)*g!==ref.max[2])continue
    const d=Math.hypot(cell[0]-xy[0],cell[1]-xy[1])
    if(d<best){top=cell;best=d}
  }
  const n=Math.max(1,Math.round(4/g))
  const block=(kind,offset,size)=>region({
    kind,min:offset.map((x,i)=>(top[i]+x*n+(i===2?1:0))*g),
    size:size.map(x=>x*n*g)
  })
  return [block('anchor',[0,0,0],[1,1,1]),block('flexible',[1,-4,1],[2,2,1]),
    block('donor',[-3,-5,2],[1,2,1]),block('nonpolar',[5,-3,2],[2,2,1])]
}
export function history(initial){
  let past=[],future=[],current=structuredClone(initial)
  return {
    get current(){return current},
    get canUndo(){return past.length>0},
    get canRedo(){return future.length>0},
    set(next){
      if(JSON.stringify(next)===JSON.stringify(current))return false
      past.push(current)
      if(past.length>80)past.shift()
      current=structuredClone(next)
      future=[]
      return true
    },
    undo(){if(past.length){future.push(current);current=past.pop()}},
    redo(){if(future.length){past.push(current);current=future.pop()}}
  }
}
