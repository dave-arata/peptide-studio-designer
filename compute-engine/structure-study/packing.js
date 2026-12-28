// One-residue packing in torsion space. This is a soft overlap penalty, not
// a force field. Frozen coordinates, connectivity and side-chain bond lengths
// stay fixed. Only a cut that disconnects the covalent graph may rotate.
import {buildPeptide,measure} from './model.js'

// Consecutive quadruplets along N–CA–CB–… define χ1 through χ4.
const paths = new Map(Object.entries({
  ARG:'CG CD NE CZ', ASN:'CG OD1', ASP:'CG OD1', CYS:'SG',
  GLN:'CG CD OE1', GLU:'CG CD OE1', HIS:'CG ND1', ILE:'CG1 CD1',
  LEU:'CG CD1', LYS:'CG CD CE NZ', MET:'CG SD CE', PHE:'CG CD1',
  SER:'OG', THR:'OG1', TRP:'CG CD1', TYR:'CG CD1', VAL:'CG1'
}).map(([key,path])=>[key,('N CA CB '+path).split(' ')]))
const backbone=new Set(['N','CA','C','O','OXT'])
const hydrogen=a=>['H','D','T'].includes(a.element)
const expected=new Map()
const degreesToRad=Math.PI/180
const wrap=angle=>((angle+180)%360+360)%360-180
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)

function sidechain(model,ri) {
  const r=model.residues[ri], path=paths.get(r?.name)
  if (!Number.isInteger(ri)||!r||r.hetero||!path)
    throw Error('Choose a standard residue with a rotatable side chain. Gly, Ala and Pro are fixed.')
  if (!expected.has(r.name)) {
    const standard=buildPeptide(r.letter)
    expected.set(r.name,standard.atoms.filter(a=>a.name!=='OXT').map(a=>a.name))
  }
  const labels=new Map()
  for (const i of r.atoms) {
    const a=model.atoms[i]
    if (a.altloc||labels.has(a.name)) throw Error('Resolve alternate or duplicate atom positions before rotating.')
    if (![a.x,a.y,a.z].every(Number.isFinite) || a.occupancy<=0)
      throw Error('Resolve missing or unoccupied sites before rotating.')
    labels.set(a.name,i)
  }
  const absent=expected.get(r.name).filter(name=>!labels.has(name))
  if (absent.length) throw Error('The selected residue is missing '+absent.join(', ')+'.')
  const ids=path.map(name=>labels.get(name))
  return {r,ids,angle:measure(model,ids.slice(0,4))}
}

export function chi1Angle(model,ri) {
  try {return sidechain(model,ri).angle} catch {return null}
}

export function chiAngles(model,ri) {
  const {ids}=sidechain(model,ri)
  return ids.slice(3).map((_,k)=>measure(model,ids.slice(k,k+4)))
}

export function setChi(model,ri,k,degrees) {
  const angles=chiAngles(model,ri)
  if(!Number.isInteger(k)||k<1||k>angles.length||!Number.isFinite(degrees)||Math.abs(degrees)>180)
    throw Error('Choose a valid χ torsion and an angle from −180° to 180°.')
  const context=prepare(model,ri,false)
  const deltas=angles.map((angle,i)=>i===k-1?wrap(degrees-angle):0)
  return apply(context,rotated(context,deltas),null)
}

function prepare(model,ri,single) {
  const {atoms,bonds}=model, {r,ids,angle}=sidechain(model,ri)
  const adjacent=new Map(r.atoms.map(i=>[i,[]]))
  for (const [i,j] of bonds) {
    adjacent.get(i)?.push(j)
    adjacent.get(j)?.push(i)
  }
  if (r.name==='CYS') {
    const s=atoms[ids[3]]
    for (const a of atoms) if (a.ri!==ri && a.name==='SG' && a.occupancy!==0 && model.residues[a.ri].name==='CYS') {
      const d=distance(a,s)
      if (d>=1.8 && d<=2.3) throw Error('Check the possible disulfide before rotating this cysteine.')
    }
  }
  const axes=[]
  for (let k=0;k<(single?1:ids.length-3);k++) {
    const [a,b,c,d]=ids.slice(k,k+4)
    if (!adjacent.get(a).includes(b)||!adjacent.get(b).includes(c)||!adjacent.get(c).includes(d))
      throw Error('The selected side chain has incomplete bonding.')
    const mobile=new Set([c])
    for (const i of mobile) {
      for (const j of adjacent.get(i)) {
        if (i===c && j===b) continue
        if (atoms[j].ri!==ri||j===b||backbone.has(atoms[j].name))
          throw Error('A ring, disulfide or external link prevents this side-chain rotation.')
        mobile.add(j)
      }
    }
    if (!k) {
      for (const id of r.atoms) {
        const atom=atoms[id]
        if (!hydrogen(atom) && !backbone.has(atom.name) && !mobile.has(id))
          throw Error('The selected side chain contains disconnected atoms.')
        if (hydrogen(atom) && !adjacent.get(id).length)
          throw Error('Resolve unbonded hydrogens before rotating this residue.')
      }
    }
    mobile.delete(c)
    if (distance(atoms[b],atoms[c])<1e-6) throw Error('Zero-length torsion axis.')
    axes.push({b,c,mobile})
  }
  return {model,ri,r,angle,axes,adjacent}
}

// Rebuild each trial from the input to avoid accumulating coordinate drift.
// Child axes are read from the already rotated parent coordinates.
function rotated(context,deltas) {
  const {model,axes}=context, positions=new Map()
  const point=i=>positions.get(i)??model.atoms[i]
  axes.forEach(({b,c,mobile},k)=>{
    if (!deltas[k]) return
    const origin=point(c), start=point(b), inv=1/distance(origin,start)
    const u=(origin.x-start.x)*inv,v=(origin.y-start.y)*inv,w=(origin.z-start.z)*inv
    const angle=deltas[k]*degreesToRad, cos=Math.cos(angle), sin=Math.sin(angle)
    for (const i of mobile) {
      const p=point(i), x=p.x-origin.x, y=p.y-origin.y, z=p.z-origin.z
      const parallel=(x*u+y*v+z*w)*(1-cos)
      positions.set(i,{
        x:origin.x+x*cos+sin*(v*z-w*y)+u*parallel,
        y:origin.y+y*cos+sin*(w*x-u*z)+v*parallel,
        z:origin.z+z*cos+sin*(u*y-v*x)+w*parallel
      })
    }
  })
  return positions
}

function apply(context,positions,rotamer) {
  const {model,ri,r}=context
  if (!positions.size) return model
  const result={...model,atoms:model.atoms.slice(),residues:model.residues.slice(),edited:true}
  for (const [i,p] of positions) result.atoms[i]={...model.atoms[i],...p,anisou:null}
  result.residues[ri]={...r,rotamer,chi1:chi1Angle(result,ri)}
  return result
}

export function setChi1(model,ri,degrees) {
  if (!Number.isFinite(degrees)||degrees < -180||degrees>180)
    throw Error('Enter a χ1 angle between −180° and 180°.')
  const context=prepare(model,ri,true), delta=wrap(degrees-context.angle)
  if (Math.abs(delta)<1e-9) return model
  return apply(context,rotated(context,[delta]),null)
}

// Same nominal radii as the viewport. Atoms with unknown radii receive 1.6 Å.
const radii=new Map(Object.entries({C:1.7,O:1.52,N:1.55,P:1.8,S:1.8,CL:1.75,F:1.47,BR:1.85,I:1.98}))
const radius=a=>radii.get(a.element)??1.6
const scored=a=>!hydrogen(a)&&a.occupancy!==0
function interactions({model,axes,adjacent}) {
  const {atoms}=model, {c:anchor,mobile}=axes[0]
  // The path length from CB bounds the reach of every candidate, even when
  // a distal dihedral swings a long side chain into a previously distant site.
  const reach=new Map([[anchor,0]])
  for (const [i,d] of reach)
    for (const j of adjacent.get(i)) if (mobile.has(j)&&!reach.has(j)) reach.set(j,d+distance(atoms[i],atoms[j]))
  const max=Math.max(...reach.values())+3.4
  const nearby=[]
  for (let j=0;j<atoms.length;j++) {
    const a=atoms[j]
    if (scored(a) && distance(atoms[anchor],a)<=max) nearby.push(j)
  }
  const pairs=[]
  for (const i of mobile) {
    if (!scored(atoms[i])) continue
    const excluded=new Set([i,...adjacent.get(i)])
    for (const k of adjacent.get(i)) for (const j of adjacent.get(k)) excluded.add(j)
    for (const j of nearby) {
      if (excluded.has(j) || (mobile.has(j)&&i>=j)) continue
      if (mobile.has(j)&&axes.every(axis=>axis.mobile.has(i)===axis.mobile.has(j))) continue
      if (pairs.length>=50000) throw Error('The local environment is too dense for interactive packing.')
      pairs.push({i,j,limit:0.85*(radius(atoms[i])+radius(atoms[j]))})
    }
  }
  return pairs
}

// Lower is better. Units are Å². Only the selected residue moves. The current
// coordinates always compete as a zero-restraint candidate and win ties.
export function packSideChain(model,ri,{minimize=true}={}) {
  if (typeof minimize!=='boolean') throw Error('Choose whether to refine the side-chain torsions.')
  const context=prepare(model,ri,false)
  const {angle,axes}=context, pairs=interactions(context)
  const zero=axes.map(()=>0)
  let evaluations=0
  function trial(center,rotamer,offsets) {
    evaluations++
    const deltas=offsets.slice()
    deltas[0]+=center
    const positions=rotated(context,deltas)
    let overlap=0
    for (const {i,j,limit} of pairs) {
      const a=positions.get(i)??model.atoms[i], b=positions.get(j)??model.atoms[j]
      const sq=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
      if (sq<limit*limit) overlap+=(limit-Math.sqrt(sq))**2
    }
    const restraint=0.0005*offsets.reduce((sum,d)=>sum+d*d,0)
    return {positions,rotamer,offsets,overlap,restraint,objective:overlap+restraint}
  }
  const initial=trial(0,null,zero), centers=[-60,60,180]
  let best=initial
  for (const rotamer of [null,0,1,2]) {
    if (best.objective<1e-10) break
    const center=rotamer===null?0:wrap(centers[rotamer]-angle)
    if (rotamer!==null&&Math.abs(center)<1e-9) continue
    let local=rotamer===null?initial:trial(center,rotamer,zero)
    // Bounded coordinate descent with a quadratic angular restraint around
    // each starting geometry. No template placement or bond stretching.
    if (minimize) for (const step of [12,6,3,1.5]) {
      if (local.objective<1e-10) break
      for (let pass=0;pass<3;pass++) {
        const previous=local
        for (let k=0;k<axes.length;k++) {
          const start=local.offsets
          for (const direction of [-1,1]) {
            const offsets=start.slice()
            offsets[k]+=direction*step
            if (Math.abs(offsets[k])>24) continue
            const candidate=trial(center,rotamer,offsets)
            if (candidate.objective<local.objective-1e-10) local=candidate
          }
        }
        if (local===previous) break
      }
    }
    if (local.objective<best.objective-1e-10) best=local
  }
  const result=apply(context,best.positions,best.rotamer)
  return {model:result,before:initial.overlap,after:best.overlap,rotamer:best.rotamer,
    chi1:chi1Angle(result,ri),previousChi1:angle,changed:result!==model,evaluations,
    offsets:best.offsets,restraint:best.restraint}
}
