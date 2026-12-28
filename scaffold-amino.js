import {AA,buildPeptide,toPDB} from './model.js'
import {pointTransform} from './comparison.js'
import {Quaternion,Vector3} from './node_modules/three/build/three.module.js'
export const aminoCodes=Object.values(AA).sort()
const letter=new Map(Object.entries(AA).map(([k,v])=>[v,k]))
const blocks=new Map()
const choices={flexible:'GSA',donor:'SNT',acceptor:'QNE',nonpolar:'AVL',anchor:'YFW'}
export function requirementFor(code){
  if(['GLY','PRO'].includes(code))return 'flexible'
  if(['ASP','GLU','ASN','GLN'].includes(code))return 'acceptor'
  if(['ARG','LYS','HIS','SER','THR'].includes(code))return 'donor'
  if(['TYR','TRP','PHE'].includes(code))return 'anchor'
  return 'nonpolar'
}
// Voxelize the same idealized heavy atom template as the editor. The local
// +Z axis runs from Cα toward the side chain. No rotamer search is implied.
export function aminoBlocks(code,origin=[0,0,0],direction='any'){
  if(!letter.has(code))throw Error('Choose a standard amino acid.')
  const key=code+direction
  if(!blocks.has(key)){
    const atoms=buildPeptide(letter.get(code)).atoms.filter(a=>a.name!=='OXT')
    const side=atoms.filter(a=>!['CA','C','N','O'].includes(a.name))
    const axis=new Vector3()
    for(const a of side)axis.add(a)
    if(!side.length)axis.set(0,0,1)
    const target=new Vector3()
    target.setComponent(direction==='any'?2:'XYZ'.indexOf(direction[1]),direction[0]==='-'?-1:1)
    const turn=new Quaternion().setFromUnitVectors(axis.normalize(),target)
    const all=new Map()
    for(const atom of atoms){
      const v=new Vector3().copy(atom).applyQuaternion(turn)
      const c=v.toArray().map(Math.floor)
      for(let x=c[0]-1;x<=c[0]+1;x++)for(let y=c[1]-1;y<=c[1]+1;y++)for(let z=c[2]-1;z<=c[2]+1;z++)
        if((x+.5-v.x)**2+(y+.5-v.y)**2+(z+.5-v.z)**2<=1.96)all.set([x,y,z].join(','),[x,y,z])
    }
    const points=[...all.values()],min=origin.map((_,i)=>Math.min(...points.map(p=>p[i])))
    blocks.set(key,points.map(p=>p.map((x,i)=>x-min[i])))
  }
  return blocks.get(key).map(p=>p.map((x,i)=>x+origin[i]))
}
const dist=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]))
// A branched routing tree has no inherent N-to-C order. Visit its occupied
// landmarks from the first placed region, breaking ties by region number.
function trace(layout,grid){
  const remaining=layout.placements.map(p=>({...p,xyz:p.cell.map(i=>(i+.5)*grid)})).sort((a,b)=>a.region-b.region)
  if(!remaining.length)throw Error('Generate a layout with at least one matched requirement.')
  const trace=[remaining.shift()]
  while(remaining.length){
    const previous=trace.at(-1).xyz
    remaining.sort((a,b)=>dist(a.xyz,previous)-dist(b.xyz,previous)||a.region-b.region)
    const next=remaining.shift(),steps=Math.max(1,Math.round(dist(previous,next.xyz)/3.8))
    if(trace.length+steps>256)throw Error('The draft would exceed 256 residues. Move the regions closer together.')
    for(let j=1;j<steps;j++)trace.push({xyz:previous.map((x,k)=>x+(next.xyz[k]-x)*j/steps)})
    trace.push(next)
  }
  return trace
}
export function sequenceFor(layout,regions,grid,variant=0){
  return trace(layout,grid).map(({region},i)=>{
    const r=regions[region]
    if(r?.amino)return letter.get(r.amino)
    const pool=choices[r?.kind]||'GSA'
    return pool[(variant+(r?0:i))%pool.length]
  }).join('')
}
export function draftPeptide(sequence,layout){
  const path=trace(layout,layout.grid)
  if(path.length!==sequence.length)throw Error('This layout has changed. Generate the sequence again.')
  let best
  for(const shape of ['extended','strand','helix']){
    const model=buildPeptide(sequence,shape)
    const pairs=model.atoms.filter(a=>a.name==='CA').map((ca,i)=>({
      current:{ca},reference:{ca:new Vector3(...path[i].xyz)}
    }))
    let transform
    try{transform=pointTransform(pairs)}
    catch{
      const a=pairs[0],b=pairs.at(-1),q=new Quaternion()
      if(a!==b)q.setFromUnitVectors(new Vector3().subVectors(b.current.ca,a.current.ca).normalize(),
        new Vector3().subVectors(b.reference.ca,a.reference.ca).normalize())
      transform=p=>new Vector3().subVectors(p,a.current.ca).applyQuaternion(q).add(a.reference.ca)
    }
    const rms=Math.sqrt(pairs.reduce((s,p)=>s+p.reference.ca.distanceToSquared(transform(p.current.ca)),0)/pairs.length)
    if(!best||rms<best.rms){
      for(const a of model.atoms)Object.assign(a,transform(a))
      best={rms,shape,model}
    }
  }
  best.model.title='Easy-Scaffold draft '+sequence+' / idealized '+best.shape
  return {text:toPDB(best.model),rms:best.rms,shape:best.shape}
}
