// A bounded CAD routing problem. Cells identify volumes, never atoms or residues.
import {region,snapSizes,maxCells,priority,directions} from './scaffold-model.js'
import {aminoBlocks} from './scaffold-amino.js'
const offsets=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
const plus=(p,d)=>[p[0]+d[0],p[1]+d[1],p[2]+d[2]]
const key=p=>p.join(',')
const dist=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2])
const inside=(p,b)=>p.every((x,i)=>x>=b.lo[i]&&x<=b.hi[i])
const nearest=(p,choices)=>choices.reduce((a,b)=>dist(p,a)<=dist(p,b)?a:b)
export function normalize(input){
  const {grid,seed,regions,occupied}=input||{}
  if(!snapSizes.includes(grid)||!Number.isInteger(seed)||seed<0||seed>2147483647)
    throw Error('Use a supported Å grid and a whole-number seed.')
  if(!Array.isArray(regions)||regions.length>64||!regions.some(r=>r&&priority(r)!=='excluded'))
    throw Error('Include at least one target and at most 64 regions.')
  if(!Array.isArray(occupied)||occupied.length>maxCells(grid)||!occupied.every(p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isInteger(x)&&Math.abs(x)<=1000010/Math.min(1,grid))))
    throw Error('Use up to '+maxCells(grid).toLocaleString('en-US')+' valid occupied grid cells.')
  return {grid,seed,regions:regions.map(region),occupied}
}
function random(seed){
  let state=seed>>>0
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
}
function samples(box,free,adjacent,rng){
  const {lo,hi,kind}=box,dim=lo.map((x,i)=>hi[i]-x+1)
  const volume=dim.reduce((a,b)=>a*b)
  const result=new Map()
  let clear=0,anchors=0,blocked=''
  const add=p=>{
    const cells=box.shape?box.shape.map(v=>plus(v,p)):[p]
    for(const q of cells)if(!free(q)){
      blocked=box.reason(q)
      return
    }
    clear++
    if(kind==='anchor'&&!cells.some(adjacent))return
    anchors++
    const point=box.shape?plus(box.center,p):p
    if(box.step){
      const exit=plus(point,box.step)
      if(!free(exit))return
      cells.push(exit)
    }
    result.set(key(point),{point,cells})
  }
  add(lo.map((x,i)=>Math.floor((x+hi[i])/2)))
  const limit=box.shape?72:1024
  for(let i=0;i<Math.min(limit,volume);i++){
    let value=i
    add(lo.map((x,j)=>{
      if(volume>limit)return x+Math.floor(rng()*dim[j])
      const v=x+value%dim[j]
      value=Math.floor(value/dim[j])
      return v
    }))
  }
  const reason=!clear?'No sampled placement clears '+blocked+'.':
    !anchors?'No open placement shares a face with the reference.':
    'The '+box.direction+' exit is obstructed.'
  return {box,points:[...result.values()],reason}
}
// Re-sample the same measured coordinates at each resolution. A fixed
// residue template translates as one shape, never as independent voxels.
function targetBox(r,i,grid){
  const pad=r.tolerance||0,role=priority(r)
  const box={i,kind:r.kind,role,direction:r.direction,lo:r.min.map(x=>Math.floor((x-pad)/grid)),
    hi:r.min.map((x,j)=>Math.ceil((x+r.size[j]+pad)/grid)-1)}
  if(r.amino){
    const shape=new Map()
    for(const pos of aminoBlocks(r.amino,r.min,r.direction)){
      // Each idealized block is 1 Å across even when a finer snap is used.
      // Rasterize its full volume, including half-offsets at a coarser grid.
      const lo=pos.map(x=>Math.floor(x/grid)),end=pos.map(x=>Math.ceil((x+1)/grid))
      for(let x=lo[0];x<end[0];x++)for(let y=lo[1];y<end[1];y++)for(let z=lo[2];z<end[2];z++){
        const cell=[x,y,z]
        shape.set(key(cell),cell)
      }
    }
    box.shape=[...shape.values()]
    const center=r.min.map((x,j)=>Math.floor((x+.5*r.size[j])/grid))
    box.center=nearest(center,box.shape)
    if(role==='excluded'){
      box.mask=new Set(shape.keys())
      box.pad=Math.ceil(pad/grid)
    }else{
      const shift=Math.floor(pad/grid)
      box.lo=[-shift,-shift,-shift]
      box.hi=[shift,shift,shift]
    }
  }else if(r.direction)box.step=offsets[directions.indexOf(r.direction)-1]
  return box
}
function intersects(p,b){
  if(!inside(p,b))return false
  if(!b.mask)return true
  if(!b.pad)return b.mask.has(key(p))
  return b.shape.some(q=>p.every((x,j)=>Math.abs(x-q[j])<=b.pad))
}
// Best-first routing with deterministic seeded tie breaks. Limits apply even to sealed cavities.
function route(start,end,free,rng,budget){
  if(dist(start,end)>512||budget.left<=0)return null
  const heap=[],best=new Map()
  const push=(p,parent,g)=>{
    const k=key(p)
    if((best.get(k)??Infinity)<=g||!free(p))return
    best.set(k,g)
    const h=dist(p,end)
    const entry={p,parent,g,cost:g+h*1.12+rng()*.7}
    let i=heap.length
    while(i>0){
      const j=(i-1)>>1
      if(heap[j].cost<=entry.cost)break
      heap[i]=heap[j]
      i=j
    }
    heap[i]=entry
  }
  push(start,null,0)
  let remaining=Math.min(2500,budget.left)
  while(heap.length&&remaining-->0){
    budget.left--
    const item=heap[0],last=heap.pop()
    if(heap.length){
      let i=0
      while(i*2+1<heap.length){
        let j=i*2+1
        if(j+1<heap.length&&heap[j+1].cost<heap[j].cost)j++
        if(heap[j].cost>=last.cost)break
        heap[i]=heap[j]
        i=j
      }
      heap[i]=last
    }
    if(!dist(item.p,end)){
      const result=[]
      for(let n=item;n;n=n.parent)result.push(n.p)
      return result
    }
    if(item.g<512)for(const offset of offsets)push(plus(item.p,offset),item,item.g+1)
  }
  return null
}
export function layouts(input,progress=()=>{}){
  const {grid,regions,occupied,seed}=normalize(input)
  const solid=new Set(occupied.map(key)),rng=random(seed)
  const boxes=regions.map((r,i)=>targetBox(r,i,grid))
  const barriers=boxes.filter(b=>b.role==='excluded')
  const blocked=p=>barriers.find(b=>intersects(p,b))
  const free=p=>!solid.has(key(p))&&!blocked(p)
  const adjacent=p=>offsets.some(d=>solid.has(key(plus(p,d))))
  const targets=boxes.filter(b=>b.role!=='excluded')
  const required=targets.filter(b=>b.role==='required').length,optional=targets.length-required
  const sampled=targets.map(box=>{
    box.reason=p=>solid.has(key(p))?'the reference':'excluded region '+(blocked(p).i+1)
    return samples(box,free,adjacent,rng)
  })
  const available=sampled.filter(t=>t.points.length)
  if(!available.length)throw Error(sampled.map(t=>'Region '+(t.box.i+1)+' · '+t.reason).join(' '))
  const results=new Map(),attempts=36
  for(let i=0;i<attempts;i++){
    const budget={left:4800}
    const ordered=available.map(t=>({...t,order:i?rng():t.points.length})).sort((a,b)=>
      Number(a.box.role==='optional')-Number(b.box.role==='optional')||a.order-b.order)
    const cells=new Map(),assigned=new Set(),placements=[],misses=new Map()
    for(const t of sampled)misses.set(t.box.i,t.points.length?'Search budget reached before testing.':t.reason)
    for(const {box,points} of ordered){
      const start=i?Math.floor(rng()*points.length):0
      misses.set(box.i,'Sampled placements overlap another target.')
      for(let j=0;j<Math.min(points.length,5);j++){
        const {point,cells:body}=points[(start+j)%points.length]
        if((box.shape?body:[point]).some(q=>assigned.has(key(q))))continue
        const outlet=box.step?body[1]:point
        const path=cells.size?route(outlet,nearest(outlet,[...cells.values()]),free,rng,budget):[outlet]
        if(!path){misses.set(box.i,'No connected route within the search limits.');continue}
        if(cells.size+path.length+body.length-1>4096&&new Set([...cells.keys(),...path.map(key),...body.map(key)]).size>4096){
          misses.set(box.i,'Path exceeds the 4,096-block limit.')
          continue
        }
        for(const p of path)cells.set(key(p),p)
        for(const p of body)cells.set(key(p),p)
        for(const p of box.shape?body:[point])assigned.add(key(p))
        placements.push({region:box.i,cell:point,...(box.shape?{body}:{})})
        misses.delete(box.i)
        break
      }
      if(budget.left<=0)break
    }
    const signature=[...cells.keys()].sort().join(';')
    const hits=placements.length,total=targets.length,blocks=cells.size
    // An extra target always outranks a shorter route at equal resolution.
    const requiredHits=placements.filter(p=>boxes[p.region].role==='required').length
    const score=+((hits+requiredHits*optional)/(total+required*optional+.25*(1-hits/blocks))).toFixed(6)
    const candidate={hits,total,required,requiredHits,score,blocks,overlap:0,cells:[...cells.values()],placements,
      misses:[...misses].map(([region,reason])=>({region,reason}))}
    if(!results.has(signature)||results.get(signature).score<score)results.set(signature,candidate)
    progress((i+1)/attempts)
  }
  return [...results.values()].sort((a,b)=>b.score-a.score||a.blocks-b.blocks)
    .slice(0,12).map((r,i)=>({...r,index:i+1}))
}
