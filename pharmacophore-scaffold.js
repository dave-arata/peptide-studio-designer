// Transfers stay in the original Cartesian frame. Neither conversion fits
// molecules or claims that a geometric region has the claimed chemistry.
import {priority,region} from './scaffold-model.js'
import {patternCopy} from './pharmacophore-model.js'

const types=new Map([['donor','Donor'],['acceptor','Acceptor'],['nonpolar','Hydrophobic']])
const kinds=new Map(Array.from(types,([kind,type])=>[type,kind]))
const inside=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=999)
const radiusOK=r=>Number.isFinite(r)&&r>=.01&&r<=30
const check=(condition,message)=>{if(!condition)throw Error(message)}

function asSphere(r){
  const position=r.min.map((v,k)=>v+r.size[k]/2)
  const halfWidths=r.size.map(x=>x/2+(r.tolerance||0))
  if(priority(r)==='excluded')return {position,radius:Math.hypot(...halfWidths)}
  if(r.amino||!types.has(r.kind))return null
  return {position,type:types.get(r.kind),tolerance:Math.min(...halfWidths),required:priority(r)==='required'}
}

export function fromScaffold(regions){
  check(Array.isArray(regions)&&regions.length<=64,'Choose a sketch with at most 64 regions.')
  const features=[],excluded=[],warnings=[]
  for(const [index,raw] of regions.entries()){
    const r=region(raw),sphere=asSphere(r)
    const label='Region '+(index+1)
    if(!sphere){
      warnings.push(label+' · '+(r.amino||r.kind)+' has no direct feature equivalent and was skipped.')
      continue
    }
    if(!inside(sphere.position)||!radiusOK(sphere.radius??sphere.tolerance)){
      warnings.push(label+' falls outside the ±999 Å center or 30 Å radius limit and was skipped.')
      continue
    }
    if(sphere.radius!=null){
      excluded.push(sphere)
      if(r.amino)warnings.push(label+' uses the entire residue bounding box for exclusion.')
    }else{
      features.push({id:index+1,...sphere})
      if(r.direction)warnings.push(label+' · the '+r.direction+' layout extension is omitted.')
    }
  }
  check(features.length<=32&&excluded.length<=32,'Reduce the sketch to at most 32 chemical targets and 32 exclusions before transfer.')
  if(features.length)warnings.push('Each target becomes a sphere inside its box plus tolerance. Box corners and long ends lie outside the sphere.')
  if(excluded.length)warnings.push('Each exclusion sphere encloses the entire box plus tolerance and may block additional atom centers.')
  return {pattern:patternCopy({features,distances:[],excluded}),warnings}
}

function asBox(sphere){
  const excluded=sphere.radius!=null
  const radius=excluded?sphere.radius:sphere.tolerance
  const min=sphere.position.map(v=>Math.floor(2*(v-radius))/2)
  const size=sphere.position.map((v,i)=>Math.ceil(2*(v+radius))/2-min[i])
  return region({kind:excluded?'avoid':kinds.get(sphere.type),min,size,
    priority:excluded?'excluded':sphere.required?'required':'optional'})
}

function sameSphere(a,b){
  return a&&a.type===b.type&&a.required===b.required&&
    Math.abs((a.radius??a.tolerance)-(b.radius??b.tolerance))<1e-9&&
    a.position.every((x,i)=>Math.abs(b.position[i]-x)<1e-9)
}

// One atomic append. Never merge two dissimilar constraints or trim a
// reviewed transfer to make it fit the remaining sketch capacity.
export function appendConstraints(existing,proposed){
  check(Array.isArray(existing)&&Array.isArray(proposed),'Expected two lists of regions.')
  const regions=existing.map(region),keys=new Set(regions.map(r=>JSON.stringify(r)))
  for(const value of proposed){
    const r=region(value),key=JSON.stringify(r)
    if(keys.has(key))continue
    regions.push(r)
    keys.add(key)
  }
  check(regions.length<=64,'This transfer would exceed 64 regions. Reduce the pattern or remove unused boxes.')
  const added=regions.length-existing.length
  return {regions,added,skipped:proposed.length-added}
}

export function toScaffold(input,existing=[]){
  const pattern=patternCopy(input)
  const warnings=[],boxes=[]
  // Recognize the displayed sphere of an unchanged original box, including
  // non-cubic boxes. Repeated transfer must never enlarge an exclusion.
  const originals=existing.map(r=>asSphere(region(r)))
  let unchanged=0
  const add=sphere=>{
    const box=asBox(sphere)
    if(originals.some(old=>sameSphere(old,sphere)))unchanged++
    else boxes.push(box)
  }
  for(const f of pattern.features){
    if(!kinds.has(f.type)){
      warnings.push('Feature '+f.id+' · '+f.type+' has no equivalent box and was skipped.')
      continue
    }
    add(f)
  }
  for(const sphere of pattern.excluded)add(sphere)
  if(pattern.distances.length)warnings.push('Easy-Scaffold does not enforce pair distances. These limits stay in the pattern.')
  const {regions,added,skipped}=appendConstraints(existing,boxes)
  if(unchanged+skipped)warnings.push('Already represented or duplicate regions skipped · '+(unchanged+skipped)+'.')
  if(added)warnings.push('Boxes enclose the spheres and round outward to 0.5 Å. Corners add space, and layout resolution depends on the current grid. Check the original pattern after placing a molecule.')
  return {regions:regions.slice(existing.length),warnings}
}
