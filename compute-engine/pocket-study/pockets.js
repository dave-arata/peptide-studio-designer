// Static geometry, Å. No implicit fitting, protonation, periodic wrapping or
// affinity model. Receptor grids omit HETATM records, including the ligand.
import {representative} from './quality.js'

const radii=new Map(Object.entries({C:1.70,N:1.55,O:1.52,S:1.80,P:1.80,SE:1.90}))
const probe=1.4
const element=a=>String(a.element).toUpperCase()
const radius=a=>radii.get(element(a))??1.7
const point=a=>[a.x,a.y,a.z]
const triple=v=>Array.isArray(v)&&v.length===3&&[v[0],v[1],v[2]].every(Number.isFinite)
const product=arr=>arr[0]*arr[1]*arr[2]
const cell=(x,y,z)=>x+','+y+','+z

function siteAtoms(model,r) {
  // A major alternate is chosen for the entire residue. Retain all shared
  // positions and all atom records on an ordinary unambiguous residue.
  const ids=r.atoms.some(i=>model.atoms[i].altloc)?
    [...representative(model.atoms,r.atoms).values()]:r.atoms
  return ids.filter(i=>{
    const a=model.atoms[i]
    return (a.occupancy??1)>0&&!/^(H|D|T)$/i.test(a.element)
      &&Number.isFinite(a.x)&&Number.isFinite(a.y)&&Number.isFinite(a.z)
  })
}

function selection(model,indices) {
  if(!Array.isArray(indices)||!indices.length||indices.some(i=>!Number.isInteger(i)||!model.residues[i]))
    throw Error('Choose one or more residues in this model.')
  const ids=[...new Set(indices)].flatMap(i=>siteAtoms(model,model.residues[i]))
  if(!ids.length)throw Error('The selection has no occupied heavy atoms with coordinates.')
  return ids
}

function chainFilter(options) {
  if(options?.chains===undefined)return null
  if(!Array.isArray(options.chains)||!options.chains.length||options.chains.some(id=>typeof id!=='string'))
    throw Error('Choose at least one receptor chain.')
  return new Set(options.chains)
}

function receptor(model,options) {
  const chains=chainFilter(options)
  const atoms=[]
  model.residues.forEach((r,ri)=>{
    if(r.hetero||chains&&!chains.has(r.chain))return
    for(const id of siteAtoms(model,r))atoms.push({ri,atom:model.atoms[id]})
  })
  if(!atoms.length)throw Error('No occupied protein heavy atoms in the selected chains.')
  return atoms
}

function bounds(atoms,padding) {
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(const a of atoms) {
    const p=point(a)
    for(let i=0;i<3;i++) {
      lo[i]=Math.min(lo[i],p[i])
      hi[i]=Math.max(hi[i],p[i])
    }
  }
  return {center:lo.map((v,i)=>(v+hi[i])/2),size:lo.map((v,i)=>Math.max(4,hi[i]-v+2*padding))}
}

// Full box lengths. Never crop a large selection to the Vina limits.
export function boxFor(model,indices,padding=5) {
  if(!Number.isFinite(padding)||padding<0||padding>30)throw Error('Choose 0–30 Å of padding on each side.')
  return bounds(selection(model,indices).map(i=>model.atoms[i]),padding)
}

// The closest atom pair per outside residue, sorted by distance. "polar" is
// a short N/O pair only. A donor, acceptor or bond is never assigned here.
export function contactsFor(model,indices,radius=4,options={}) {
  if(!Number.isFinite(radius)||radius<0.1||radius>15)throw Error('Choose a contact radius from 0.1 to 15 Å.')
  const ids=selection(model,indices)
  const selected=new Set(indices),chains=chainFilter(options),grid=new Map()
  const atoms=model.atoms,result=[]
  for(const i of ids) {
    const a=atoms[i],key=cell(Math.floor(a.x/radius),Math.floor(a.y/radius),Math.floor(a.z/radius))
    if(!grid.has(key))grid.set(key,[])
    grid.get(key).push(i)
  }
  const {center,size}=bounds(ids.map(i=>atoms[i]),radius)
  let comparisons=0
  model.residues.forEach((r,ri)=>{
    if(selected.has(ri)||chains&&(r.hetero||!chains.has(r.chain)))return
    let best=null
    for(const j of siteAtoms(model,r)) {
      const b=atoms[j]
      if(Math.abs(b.x-center[0])>size[0]/2+1e-9||Math.abs(b.y-center[1])>size[1]/2+1e-9||
        Math.abs(b.z-center[2])>size[2]/2+1e-9)continue
      const x=Math.floor(b.x/radius),y=Math.floor(b.y/radius),z=Math.floor(b.z/radius)
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++) {
        const group=grid.get(cell(x+dx,y+dy,z+dz))
        if(!group)continue
        comparisons+=group.length
        if(comparisons>8_000_000)throw Error('Too many close atom pairs. Select fewer residues or a smaller radius.')
        for(const i of group) {
          const a=atoms[i]
          if(a.altloc&&b.altloc&&a.altloc!==b.altloc)continue
          const d2=(b.x-a.x)**2+(b.y-a.y)**2+(b.z-a.z)**2
          if(d2>radius*radius||best&&d2>=best.d2)continue
          best={a:i,b:j,d2}
        }
      }
    }
    if(best) {
      const {a,b,d2}=best,distance=Math.sqrt(d2)
      const polar=distance<=3.5&&distance>=2.3&&[a,b].every(i=>/^[NO]$/i.test(atoms[i].element))
      result.push({ri,a,b,distance,polar})
    }
  })
  return result.sort((a,b)=>a.distance-b.distance||a.ri-b.ri)
}

// Sample at voxel centers. The grid exactly covers its box, including
// noninteger dimensions. Inflate the exclusion mask by the probe radius.
function makeGrid({center,size},target,minStep,maxStep) {
  let h=Math.max(minStep,Math.cbrt(product(size)/target))
  let dims=size.map(v=>Math.ceil(v/h))
  while(product(dims)>target&&h<=maxStep) {
    h*=1.03
    dims=size.map(v=>Math.ceil(v/h))
  }
  if(h>maxStep||product(dims)>target)
    throw Error('The assembly is too spread out for a pocket scan. Choose fewer receptor chains.')
  const step=dims.map((n,i)=>size[i]/n)
  const origin=center.map((v,i)=>v-(size[i]-step[i])/2)
  const [nx,ny]=dims,plane=nx*ny,n=product(dims)
  const indexToPoint=i=>[i%nx,Math.floor(i/nx)%ny,Math.floor(i/plane)].map((j,k)=>origin[k]+step[k]*j)
  const mask=new Uint8Array(n)
  let work=0
  // Iterate only cells in the intersection of each atom sphere and the grid.
  function sphere(atom,r,visit) {
    const p=point(atom)
    const lo=p.map((v,i)=>Math.max(0,Math.ceil((v-r-origin[i])/step[i])))
    const hi=p.map((v,i)=>Math.min(dims[i]-1,Math.floor((v+r-origin[i])/step[i])))
    if(lo[0]>hi[0]||lo[1]>hi[1]||lo[2]>hi[2])return
    work+=(hi[0]-lo[0]+1)*(hi[1]-lo[1]+1)*(hi[2]-lo[2]+1)
    if(work>105_000_000)throw Error('The pocket scan is too dense. Choose a smaller region or fewer chains.')
    for(let z=lo[2];z<=hi[2];z++) {
      const dz2=(origin[2]+z*step[2]-atom.z)**2
      for(let y=lo[1];y<=hi[1];y++) {
        const yz2=dz2+(origin[1]+y*step[1]-atom.y)**2
        if(yz2>r*r)continue
        const base=z*plane+y*nx
        for(let x=lo[0];x<=hi[0];x++) {
          const d2=yz2+(origin[0]+x*step[0]-atom.x)**2
          if(d2<=r*r)visit(base+x,d2)
        }
      }
    }
  }
  return {n,dims,step,mask,indexToPoint,sphere,spacing:Math.max(...step),cellVolume:product(step)}
}

function liningSites(grid,atoms,group,regions) {
  for(const {ri,atom} of atoms) {
    grid.sphere(atom,radius(atom)+probe+1.8,i=>{
      const id=group(i)
      if(id)regions[id-1].add(ri)
    })
  }
  return regions.map(set=>[...set])
}

// Free probe-center volume inside the full box. It includes exposed solvent
// and sealed voids, and will generally differ from a detected cavity volume.
export function analyzeBox(model,center,size,options={}) {
  if(!triple(center)||!triple(size)||center.some(v=>Math.abs(v)>1e6)||size.some(v=>v<0.1||v>100))
    throw Error('Use three finite coordinates and full dimensions from 0.1 to 100 Å.')
  const atoms=receptor(model,options)
  const grid=makeGrid({center,size},500_000,0.75,1.5)
  for(const {atom} of atoms)grid.sphere(atom,radius(atom)+probe,i=>{grid.mask[i]=1})
  let free=0
  for(const blocked of grid.mask)if(!blocked)free++
  const [lining]=liningSites(grid,atoms,i=>grid.mask[i]?0:1,[new Set()])
  const fraction=free/grid.n
  return {volume:fraction*product(size),fraction,lining,spacing:grid.spacing,probe}
}

// Cast the 26 signed lattice directions in 13 opposite pairs. Search for
// nearby protein surface within 10 Å. For rays use the atomic envelope,
// without the extra probe thickness used to decide where a probe can sit.
function scoreCells(grid) {
  const {dims:[nx,ny,nz],step:[sx,sy,sz],mask}=grid
  const plane=nx*ny
  const dirs=[]
  for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++)for(let w=-1;w<=1;w++) {
    const stride=u+nx*v+plane*w
    if(stride>0)dirs.push({u,v,w,stride,count:Math.floor(10/Math.hypot(u*sx,v*sy,w*sz))})
  }
  const buckets=Array.from({length:40},()=>[]),hits=new Uint8Array(grid.n)
  function blocked(i,x,y,z,d,sign) {
    for(let j=0;j<d.count;j++) {
      x+=sign*d.u;y+=sign*d.v;z+=sign*d.w
      if(x<0||x>=nx||y<0||y>=ny||z<0||z>=nz)break
      i+=sign*d.stride
      if(mask[i]===3)return 1
    }
    return 0
  }
  for(let i=0;i<grid.n;i++) {
    if(mask[i]!==1)continue
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/plane)
    let count=0,paired=0
    for(const d of dirs) {
      const a=blocked(i,x,y,z,d,1),b=blocked(i,x,y,z,d,-1)
      count+=a+b
      paired+=a*b
    }
    // Require a strict majority and at least three bracketed axes.
    if(count>=14&&paired>=3) {
      hits[i]=count
      buckets[count+paired].push(i)
    }
  }
  return {hits,buckets}
}

// Grow a face-connected region around each highest remaining local score.
// The 9 Å growth limit separates distant lobes of a continuous groove.
export function detectPockets(model,options={}) {
  const atoms=receptor(model,options)
  const region=bounds(atoms.map(a=>a.atom),8.1)
  const grid=makeGrid(region,700_000,1,2.25)
  const {mask,dims:[nx,ny],cellVolume,indexToPoint}=grid
  for(const {atom} of atoms) {
    const r=radius(atom),hard=r*r,block=(r+probe)**2
    grid.sphere(atom,r+5,(i,d2)=>{
      mask[i]=Math.max(mask[i],d2<=hard?3:d2<=block?2:1)
    })
  }
  const {hits,buckets}=scoreCells(grid)
  const seen=new Uint8Array(grid.n),ids=new Int32Array(grid.n)
  const neighbors=[-1,1,-nx,nx,-nx*ny,nx*ny],groups=[]
  // The margin exceeds 6.9 Å of shell plus half of the largest grid step.
  // Consequently a candidate has six valid neighbors, even across row ends.
  for(const starts of buckets.reverse())for(const start of starts) {
    if(seen[start])continue
    const peak=indexToPoint(start)
    const cells=[start]
    seen[start]=1
    let sum=0
    for(let k=0;k<cells.length;k++) {
      const i=cells[k]
      sum+=hits[i]
      for(const delta of neighbors) {
        const j=i+delta
        if(!hits[j]||seen[j])continue
        const p=indexToPoint(j)
        if((p[0]-peak[0])**2+(p[1]-peak[1])**2+(p[2]-peak[2])**2>81)continue
        cells.push(j)
        seen[j]=1
      }
    }
    const volume=cells.length*cellVolume
    if(cells.length<5||volume<12)continue
    for(const i of cells)ids[i]=groups.length+1
    const points=cells.map(indexToPoint)
    const box=bounds(points.map(([x,y,z])=>({x,y,z})),5+grid.spacing/2)
    const occlusion=sum/(26*cells.length)
    groups.push({...box,volume,occlusion,peak,spacing:grid.spacing,probe,
      points:points.filter((_,i)=>i%Math.ceil(cells.length/400)===0)})
  }
  const lining=liningSites(grid,atoms,i=>ids[i],groups.map(()=>new Set()))
  return groups.map((group,i)=>({...group,lining:lining[i]}))
    .filter(g=>g.lining.length>=3)
    .sort((a,b)=>b.volume*b.occlusion-a.volume*a.occlusion)
    .slice(0,16)
}
