import {interfaceContacts} from './interface.js'
import {csv} from './reports.js'
import {resolveBookmark} from './bookmarks.js'

const backbone=new Set(['N','CA','C','O','OXT','OT1','OT2','OC1','OC2'])
const position=r=>String(r.number)+(r.icode||'')
const siteKey=r=>JSON.stringify([r.chain,String(r.number),r.icode||''])
const chemicalElement=a=>(a.element || a.name.replace(/^\d+/,'')[0] || '').toUpperCase()
const xyz=a=>[a.x,a.y,a.z]
const center=(a,b)=>[a.x-b[0],a.y-b[1],a.z-b[2]]
const degenerate=()=>Error('A unique rigid fit requires at least three non-collinear matched Cα pairs.')

// Identify sites by author IDs, independent of order, residue identity and serial
// numbers. A repeated site is unusable even if only one occurrence has a Cα.
function sites(model) {
  if (!Array.isArray(model?.residues) || !Array.isArray(model.atoms))
    throw Error('Select two valid molecular structures.')
  const table=new Map()
  model.residues.forEach((r,ri)=>{
    if (r.hetero) return
    if (typeof r.chain!=='string' || r.number==null || !Array.isArray(r.atoms))
      throw Error('Missing author identifiers or residue atom list.')
    const key=siteKey(r)
    if (table.has(key)) {table.set(key,null);return}
    const byName=new Map()
    for (const index of r.atoms) {
      const a=model.atoms[index]
      if (!a?.name || !xyz(a).every(Number.isFinite) || (a.ri!=null && a.ri!==ri))
        throw Error('Check atom coordinates and residue assignments before comparison.')
      const name=a.name.trim().toUpperCase()
      // Do not resolve alternate positions or duplicate labels by file order.
      if (byName.has(name) || a.altloc?.trim() || !((a.occupancy??1)>0) ||
          ['H','D','T'].includes(chemicalElement(a))) byName.set(name,null)
      else byName.set(name,a)
    }
    const alpha=byName.get('CA')
    table.set(key,{ri,r,byName,ca:alpha && chemicalElement(alpha)==='C'?alpha:null})
  })
  return table
}

// Symmetric 4×4 Jacobi eigensolver. A tied largest eigenvalue would permit
// multiple equally good rotations, e.g. around a collinear set of fit points.
function largestEigenvector(matrix) {
  const scale=Math.max(...matrix.flat().map(Math.abs))
  if (!(scale>0 && Number.isFinite(scale))) throw degenerate()
  const m=matrix.map(row=>row.map(x=>x/scale))
  const v=m.map((row,i)=>row.map((_,j)=>Number(i===j)))
  for (let step=0;step<80;step++) {
    let p=0,q=1
    for (let i=0;i<4;i++) for (let j=i+1;j<4;j++)
      if (Math.abs(m[i][j])>Math.abs(m[p][q])) {p=i;q=j}
    const pq=m[p][q]
    if (Math.abs(pq)<1e-15) {
      const [first,second]=[0,1,2,3].sort((a,b)=>m[b][b]-m[a][a])
      if (m[first][first]-m[second][second]<1e-11) throw degenerate()
      const length=Math.hypot(...v.map(row=>row[first]))
      return v.map(row=>row[first]/length)
    }
    const tau=(m[q][q]-m[p][p])/(2*pq)
    const t=(tau<0?-1:1)/(Math.abs(tau)+Math.hypot(1,tau))
    const c=1/Math.hypot(1,t),s=t*c
    m[p][p]-=t*pq
    m[q][q]+=t*pq
    m[p][q]=m[q][p]=0
    for (let k=0;k<4;k++) {
      if (k!==p && k!==q) {
        const a=m[k][p],b=m[k][q]
        m[k][p]=m[p][k]=c*a-s*b
        m[k][q]=m[q][k]=s*a+c*b
      }
      const a=v[k][p],b=v[k][q]
      v[k][p]=c*a-s*b
      v[k][q]=s*a+c*b
    }
  }
  throw Error('Rigid alignment did not converge.')
}

function centroid(atoms) {
  const result=[0,0,0]
  for (const atom of atoms) {
    result[0]+=atom.x
    result[1]+=atom.y
    result[2]+=atom.z
  }
  return result.map(x=>x/atoms.length)
}

// Horn's unit-quaternion least-squares solution. Only proper rotations (det +1)
// are representable. Distances are evaluated after centering both structures,
// so no fitted coordinates need to be written back to either model.
function rigidFit(pairs) {
  if (pairs.length<3) throw degenerate()
  const origin=centroid(pairs.map(p=>p.current.ca))
  const target=centroid(pairs.map(p=>p.reference.ca))
  const covariance=[[0,0,0],[0,0,0],[0,0,0]]
  for (const {reference,current} of pairs) {
    const u=center(current.ca,origin),v=center(reference.ca,target)
    for (let i=0;i<3;i++) for (let j=0;j<3;j++) covariance[i][j]+=u[i]*v[j]
  }
  const [[xx,xy,xz],[yx,yy,yz],[zx,zy,zz]]=covariance
  const [w,x,y,z]=largestEigenvector([
    [xx+yy+zz,yz-zy,zx-xz,xy-yx],
    [yz-zy,xx-yy-zz,xy+yx,zx+xz],
    [zx-xz,xy+yx,yy-xx-zz,yz+zy],
    [xy-yx,zx+xz,yz+zy,zz-xx-yy]
  ])
  const rotation=[
    [1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
    [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
    [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]
  ]
  return {rotation,origin,target}
}

// Display the fitted current structure without editing either source.
export function pointTransform(pairs) {
  const {rotation,origin,target}=rigidFit(pairs)
  return atom=>{
    const [a,b,c]=center(atom,origin)
    const [x,y,z]=rotation.map((row,i)=>a*row[0]+b*row[1]+c*row[2]+target[i])
    return {x,y,z}
  }
}

function alignment(pairs) {
  const {rotation,origin,target}=rigidFit(pairs)
  return (ref,cur)=>{
    const [a,b,c]=center(cur,origin),t=center(ref,target)
    let squared=0
    for (let i=0;i<3;i++) {
      const row=rotation[i]
      squared+=(a*row[0]+b*row[1]+c*row[2]-t[i])**2
    }
    if (!Number.isFinite(squared)) throw Error('Coordinates are outside the supported range.')
    return squared
  }
}

function sideRMSD({reference,current},squared) {
  if (!reference.r.name || reference.r.name!==current.r.name) return null
  let n=0,total=0
  for (const [name,atom] of current.byName) {
    const previous=reference.byName.get(name)
    if (!atom || !previous || backbone.has(name) || chemicalElement(atom)!==chemicalElement(previous)) continue
    total+=squared(previous,atom)
    n++
  }
  return n?Math.sqrt(total/n):null
}

const cutoff=4
// Compare only shared, unique author sites. Project both models into the
// same order to make contact identities independent of mutations and gaps.
function contacts(model,pairs,which) {
  const residues=[],atoms=[]
  pairs.forEach((pair,ri)=>{
    const r=pair[which].r
    const indices=r.atoms.map(i=>{
      const atom=model.atoms[i]
      return atoms.push({...atom,ri,element:chemicalElement(atom)})-1
    })
    residues.push({chain:r.chain,atoms:indices})
  })
  const out=new Map()
  for (const {ri,rj} of interfaceContacts({residues,atoms},cutoff)) out.set(ri*pairs.length+rj,[ri,rj])
  return out
}

function contactChanges(rows,a,b,kind) {
  const partner=row=>[row.chain||'–',kind==='gained'?row.to:row.from,row.site].join(' ')
  let total=0
  for (const [key,[i,j]] of a) {
    if (b.has(key)) continue
    rows[i][kind].push(partner(rows[j]))
    rows[j][kind].push(partner(rows[i]))
    total++
  }
  return total
}

// Resolve inclusive author IDs on the current chain *before* matching. This
// preserves sequence order for insertions (including reverse insertion runs)
// and gaps where an endpoint has no observed counterpart in the reference.
function fitInterval(current,chain,range) {
  if (range==null) return [0,current.residues.length-1]
  if (typeof chain!=='string') throw Error('Select a chain before choosing a residue range.')
  const endpoint=value=>{
    const id=String(value??'').trim()
    if (!id) throw Error('Enter both author positions, including any insertion codes.')
    let index=-1
    current.residues.forEach((r,i)=>{
      if (r.hetero || r.chain!==chain || position(r)!==id) return
      if (index!==-1) throw Error('Author position '+id+' is ambiguous on the selected chain.')
      index=i
    })
    if (index===-1) throw Error('Author position '+id+' was not found on the selected chain.')
    return index
  }
  const start=endpoint(range.start),end=endpoint(range.end)
  if (end<start) throw Error('Choose the endpoints in sequence order on the selected chain.')
  return [start,end]
}

// matched/skipped partition the union of polymer author sites by whether an
// unambiguous Cα pair exists. Rows also retain common sites lacking a Cα.
export function compareStructures(reference,current,fitChain=null,fitRange=null) {
  const before=sites(reference),after=sites(current)
  const selection=fitRange?.selection
  const onReference=fitRange?.onReference===true
  const [start,end]=fitInterval(current,fitChain,selection?null:fitRange)
  let selected
  if(selection){
    if(fitChain!==null)throw Error('Choose all chains for a saved selection.')
    const owner=onReference?reference:current
    const {sites:indices,missing}=resolveBookmark(owner,selection)
    if(missing)throw Error('This selection contains unavailable sites. Check the source revision.')
    selected=new Set(indices)
  }
  const pairs=[]
  for (const [key,site] of after) {
    const original=before.get(key)
    if (!site || !original) continue
    const usable=!!(original.ca && site.ca)
    pairs.push({reference:original,current:site,usable,
      fit:usable && (selected?selected.has(onReference?original.ri:site.ri):
        site.ri>=start && site.ri<=end && (fitChain===null || fitChain===site.r.chain))})
  }
  const mask=pairs.filter(p=>p.fit)
  if(selected && mask.length!==selected.size)
    throw Error(mask.length+' of '+selected.size+' selected sites have a unique shared protein Cα. Check chain IDs, insertion codes and missing atoms before fitting.')
  const squared=alignment(mask)
  let sum=0,matched=0
  const rows=pairs.map(pair=>{
    const {reference,current,usable,fit}=pair
    const {ri,r}=current
    const d2=usable?squared(reference.ca,current.ca):null
    if (fit) sum+=d2
    if (usable) matched++
    return {ri,chain:r.chain,site:position(r),from:reference.r.name,to:r.name,
      ca:usable?Math.sqrt(d2):null,side:sideRMSD(pair,squared),gained:[],lost:[],fit}
  })
  let gained=0,lost=0
  if (new Set(rows.map(r=>r.chain)).size>1) {
    const old=contacts(reference,pairs,'reference'),now=contacts(current,pairs,'current')
    gained=contactChanges(rows,now,old,'gained')
    lost=contactChanges(rows,old,now,'lost')
  }
  const total=new Set([...before.keys(),...after.keys()]).size
  const result={rmsd:Math.sqrt(sum/mask.length),fitCount:mask.length,matched,skipped:total-matched,gained,lost,rows}
  if(selection)result.selection={name:selection.name,source:onReference?'reference':'current'}
  return result
}

export function comparisonCSV(result,referenceLabel,currentLabel) {
  const {rmsd,fitCount,matched,skipped,gained,lost,rows}=result
  const value=n=>n==null?'':n.toFixed(6)
  const shared=[referenceLabel,currentLabel,fitCount,matched,skipped,
    (100*matched/(matched+skipped)).toFixed(3),value(rmsd),cutoff,gained,lost]
  return csv([
    ['reference','current','fit_ca_count','matched_ca_count','skipped_sites','ca_coverage_percent',
      'fit_rmsd_A','interchain_cutoff_A','gained_pairs','lost_pairs','chain','author_position',
      'reference_residue','current_residue','in_fit','ca_shift_A','shared_side_chain_rmsd_A',
      'gained_partners','lost_partners','fit_selection','selection_source'],
    ...rows.map(r=>[...shared,r.chain,r.site,r.from,r.to,r.fit?'yes':'no',value(r.ca),
      value(r.side),r.gained.join('; '),r.lost.join('; '),result.selection?.name,result.selection?.source])
  ])
}
