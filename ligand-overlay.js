import {projection} from './chem-editor-model.js'
import {kinds,amino,priority,toleranceBounds} from './scaffold-model.js'
import {aminoBlocks} from './scaffold-amino.js'

const xyz=({x,y,z})=>[x,y,z]
const center=box=>box.min.map((v,i)=>v+box.size[i]/2)
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const inside=(p,box)=>p.every((x,i)=>x>=box.min[i]&&x<box.min[i]+box.size[i])

// Evaluate source atom centers in the sketch frame. Boxes use the same
// half-open intervals as Easy-Scaffold. Tolerance is shown separately.
export function referenceRegions(atoms,sketch){
  const points=atoms.map(xyz)
  return (sketch?.regions||[]).map((box,i)=>{
    const rule=priority(box),middle=center(box),blocks=box.amino?aminoBlocks(box.amino,box.min,box.direction):null
    const cells=blocks&&new Set(blocks.map(p=>p.join(',')))
    const hits=new Set()
    const distances=points.map((p,j)=>{
      if(inside(p,box)&&(!cells||cells.has(p.map((v,k)=>box.min[k]+Math.floor(v-box.min[k])).join(','))))hits.add(j)
      return distance(p,middle)
    })
    const nearest=distances.indexOf(Math.min(...distances))
    const color=rule==='excluded'?kinds.avoid[1]:amino[box.amino]||kinds[box.kind][1]
    const label=(i+1)+' · '+(box.amino||kinds[box.kind][0])+' · '+rule
    return {i,color,label,box,blocks,middle,distances,nearest,hits,margin:toleranceBounds(box,sketch.grid)}
  })
}

// Source atom IDs remain the first part of the projected array. Every edge,
// marker and atom goes through the same rotation and scale on each frame.
export function overlayProjection(atoms,rows,selected){
  const all=selected==='all'
  const visible=all?rows:rows.filter(row=>row.i===selected)
  if(!visible.length)return null
  const points=atoms.slice(),ids=new Map()
  function point(p){
    const key=p.join(',')
    if(!ids.has(key))ids.set(key,points.push({x:p[0],y:p[1],z:p[2]})-1)
    return ids.get(key)
  }
  function wires(boxes){
    const edges=new Map()
    for(const box of boxes){
      const v=Array.from({length:8},(_,bits)=>point(box.min.map((n,k)=>n+((bits>>k)&1)*box.size[k])))
      for(let i=0;i<8;i++)for(const bit of [1,2,4]){
        if(i&bit)continue
        const a=v[i],b=v[i|bit],id=a+'-'+b
        const edge=edges.get(id)||{a,b,count:0}
        edge.count++
        edges.set(id,edge)
      }
    }
    return [...edges.values()].filter(e=>e.count<4)
  }
  const parts=visible.map(row=>{
    const {box,blocks,middle,margin}=row
    const direction=box.direction??'any'
    const axis='XYZ'.indexOf(direction[1])
    const tip=axis<0?null:point(middle.map((v,k)=>v+(k===axis?(direction[0]==='+'?1:-1)*(box.size[k]/2+1):0)))
    return {row,mid:point(middle),tip,edges:wires(!all&&blocks?blocks.map(min=>({min,size:[1,1,1]})):[box]),
      tolerance:!all&&margin?wires([margin]):[]}
  })
  const project=projection(points)
  if(!project)return null
  return (yaw,pitch)=>{
    const view=project(yaw,pitch)
    const xy=i=>view[i].x.toFixed(2)+' '+view[i].y.toFixed(2)
    const path=edges=>edges.map(({a,b})=>'M'+xy(a)+'L'+xy(b)).join('')
    return {coords:view.slice(0,atoms.length),frames:parts.map(({row,mid,tip,edges,tolerance})=>({
      row,mid:view[mid],tip:tip==null?null:view[tip],wire:path(edges),tolerance:path(tolerance),all
    }))}
  }
}

// Arrows in a draft follow mapped atoms only while the original edge exists.
// They do not transfer to another bond after edits or atom renumbering.
export function draftExits(marks,{g,origin}){
  const map=new Map()
  g.atoms.forEach((a,i)=>{
    const source=origin[a.sourceIndex]
    if(Number.isInteger(source))map.set(source,map.has(source)?null:i)
  })
  const exits=[]
  for(const mark of marks.values()){
    if(mark.role!=='exit')continue
    const i=map.get(mark.atom),j=map.get(mark.toward)
    if(i==null||j==null||!g.bonds.some(b=>b.begin===i&&b.end===j||b.begin===j&&b.end===i))continue
    exits.push({i,j})
  }
  return exits
}

export function arrow(shape,a,b,color,scale=1){
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)
  if(d<scale*3)return null
  const x=a.x+dx*.5,y=a.y+dy*.5
  const k=Math.min(scale,d/9)
  return shape('path',{d:'M-3 0H3M0 -2L3 0L0 2',transform:'translate('+x+' '+y+') rotate('+Math.atan2(dy,dx)*180/Math.PI+') scale('+k+')',
    stroke:color,'stroke-width':1.3,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none','pointer-events':'none'})
}

export function renderFrames(shape,scene,frames){
  for(const {row,mid,tip,wire,tolerance,all} of frames){
    const layer=shape('g',{'data-region':row.i,fill:'none','pointer-events':'none'})
    layer.append(shape('path',{d:wire,stroke:row.color,'stroke-width':all||row.blocks ? .55:1.2,opacity:all ? .62 : row.blocks ? .35 : .9}))
    if(tolerance)layer.append(shape('path',{d:tolerance,stroke:'#af6007','stroke-dasharray':'3 2','stroke-width':.9}))
    if(tip){
      const dir=arrow(shape,mid,tip,row.color,2)
      if(dir)layer.append(dir)
    }
    if(all)layer.append(shape('text',{x:mid.x,y:mid.y,fill:'#274553',stroke:'#fff','paint-order':'stroke','stroke-width':2,
      'text-anchor':'middle','dominant-baseline':'middle','font-size':10,'font-weight':700},row.i+1))
    scene.append(layer)
  }
}
