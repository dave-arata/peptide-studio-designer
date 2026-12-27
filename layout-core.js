// A bounded CAD routing problem. Cells identify volumes, never atoms or residues.
import {region,gridSizes} from './scaffold-model.js'
const offsets=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
const plus=(p,d)=>[p[0]+d[0],p[1]+d[1],p[2]+d[2]]
const key=p=>p.join(',')
const dist=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2])
const inside=(p,b)=>p.every((x,i)=>x>=b.lo[i]&&x<=b.hi[i])
const nearest=(p,choices)=>choices.reduce((a,b)=>dist(p,a)<=dist(p,b)?a:b)
export function normalize(input){
  const {grid,seed,regions,occupied}=input||{}
  if(!gridSizes.includes(grid)||!Number.isInteger(seed)||seed<0||seed>2147483647)
    throw Error('Use a supported Å grid and a whole-number seed.')
  if(!Array.isArray(regions)||regions.length>64||!regions.some(r=>r?.kind!=='avoid'))
    throw Error('Include at least one target and at most 64 regions.')
  if(!Array.isArray(occupied)||occupied.length>200000||!occupied.every(p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isInteger(x)&&Math.abs(x)<=1000010)))
    throw Error('Use up to 200,000 valid occupied grid cells.')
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
  const add=p=>{
    if(free(p)&&(kind!=='anchor'||adjacent(p)))result.set(key(p),p)
  }
  add(lo.map((x,i)=>Math.floor((x+hi[i])/2)))
  for(let i=0;i<Math.min(1024,volume);i++){
    let value=i
    add(lo.map((x,j)=>{
      if(volume>1024)return x+Math.floor(rng()*dim[j])
      const v=x+value%dim[j]
      value=Math.floor(value/dim[j])
      return v
    }))
  }
  return [...result.values()]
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
  const boxes=regions.map((r,i)=>({i,kind:r.kind,lo:r.min.map(x=>Math.floor(x/grid)),
    hi:r.min.map((x,j)=>Math.ceil((x+r.size[j])/grid)-1)}))
  const barriers=boxes.filter(b=>b.kind==='avoid')
  const free=p=>!solid.has(key(p))&&!barriers.some(b=>inside(p,b))
  const adjacent=p=>offsets.some(d=>solid.has(key(plus(p,d))))
  const targets=boxes.filter(b=>b.kind!=='avoid')
  const available=targets.map(box=>({box,points:samples(box,free,adjacent,rng)})).filter(t=>t.points.length)
  if(!available.length)throw Error('No accessible targets found. Move a target outside the structure, check anchors or use a finer grid.')
  const results=new Map(),attempts=36
  for(let i=0;i<attempts;i++){
    const budget={left:4800}
    const ordered=available.map(t=>({...t,order:i?rng():t.points.length})).sort((a,b)=>a.order-b.order)
    const cells=new Map(),assigned=new Set(),placements=[]
    for(const {box,points} of ordered){
      const start=i?Math.floor(rng()*points.length):0
      for(let j=0;j<Math.min(points.length,5);j++){
        const point=points[(start+j)%points.length]
        if(assigned.has(key(point)))continue
        const path=cells.size?route(point,nearest(point,[...cells.values()]),free,rng,budget):[point]
        if(!path||cells.size+path.length>4097)continue
        for(const p of path)cells.set(key(p),p)
        assigned.add(key(point))
        placements.push({region:box.i,cell:point})
        break
      }
      if(budget.left<=0)break
    }
    const signature=[...cells.keys()].sort().join(';')
    const hits=placements.length,total=targets.length,blocks=cells.size
    // An extra target always outranks a shorter route at equal resolution.
    const score=+(hits/(total+.25*(1-hits/blocks))).toFixed(6)
    const candidate={hits,total,score,blocks,overlap:0,cells:[...cells.values()],placements}
    if(!results.has(signature)||results.get(signature).score<score)results.set(signature,candidate)
    progress((i+1)/attempts)
  }
  return [...results.values()].sort((a,b)=>b.score-a.score||a.blocks-b.blocks)
    .slice(0,12).map((r,i)=>({...r,index:i+1}))
}
