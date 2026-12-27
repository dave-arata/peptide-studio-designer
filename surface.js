// Preview geometry is the union of heavy-atom spheres expanded by the probe.
// An atom's local envelope is not a test of accessibility from bulk solvent.
const radius = new Map(Object.entries({
  C:1.70, N:1.55, O:1.52, S:1.80, P:1.80, F:1.47, CL:1.75, BR:1.85, I:1.98, SE:1.90,
}))
const bounded=(v,lo,hi,fallback)=>Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):fallback
export function surfaceSettings(s) {
  return {
    enabled:s?.enabled===true,
    probe:bounded(s?.probe,0,3,1.4),
    opacity:bounded(s?.opacity,.1,1,.75),
    color:['chain','element','hydrophobicity'].includes(s?.color)?s.color:'chain',
    scope:['visible','protein','selection'].includes(s?.scope)?s.scope:'visible',
    pick:s?.pick!==false,
  }
}

// Qualitative residue classes for spatial inspection, not a calibrated scale.
export function hydrophobicColor(letter) {
  if (letter?.length===1) {
    if ('ILVFWAMC'.includes(letter)) return 0xe49342
    if ('NQHSTDEKR'.includes(letter)) return 0x3d86c0
    if ('GPY'.includes(letter)) return 0xe5e1d7
  }
  return 0x96a5b0
}

function conformer(model,residue) {
  const scores=new Map()
  for (const id of residue.atoms) {
    const {altloc,occupancy=1,element}=model.atoms[id]
    if (!altloc || occupancy<=0 || /^(H|D|T)$/i.test(element)) continue
    const count=scores.get(altloc) || {sum:0,n:0}
    count.sum+=occupancy
    count.n++
    scores.set(altloc,count)
  }
  let label='', maximum=-1
  for (const alt of [...scores.keys()].sort()) {
    const {sum,n}=scores.get(alt)
    if (sum/n>maximum) { label=alt; maximum=sum/n }
  }
  return label
}

// Cap interactive rendering and reject overlarge inputs as a whole instead of
// displaying a plausible but incomplete structure.
export const previewLimit=25000
export function surfaceAtoms(model,visible,scope,selected) {
  const ids=[],radii=[]
  let approximate=0
  for (const [ri,r] of model.residues.entries()) {
    if (!visible[ri] || /^(HOH|DOD|WAT|H2O)$/i.test(r.name) ||
        (scope==='protein' && r.hetero) || (scope==='selection' && !selected.has(ri))) continue
    const chosen=conformer(model,r)
    for (const id of r.atoms) {
      const a=model.atoms[id]
      if (model.hiddenAtoms?.has(id) || a.occupancy<=0 || (a.altloc && a.altloc!==chosen)) continue
      const symbol=a.element?.trim().toUpperCase()
      if (/^(H|D|T)$/.test(symbol)) continue
      if (ids.length===previewLimit) return {ids:[],radii:[],overflow:true}
      if (!radius.has(symbol)) approximate++
      ids.push(id)
      radii.push(radius.get(symbol)??1.7)
    }
  }
  return {ids,radii,approximate}
}

// Same first intersection as the fragment shader. A shell pick identifies the
// atom defining that patch. Measurements always use original atom coordinates.
export function surfaceHit(ray,model,atoms,probe,minimum=0,maximum=Infinity) {
  const {origin:o,direction:v}=ray
  let nearest=-1
  for (let i=0;i<atoms.ids.length;i++) {
    const id=atoms.ids[i],atom=model.atoms[id]
    const x=atom.x-o.x, y=atom.y-o.y, z=atom.z-o.z
    const t=x*v.x + y*v.y + z*v.z
    const r=atoms.radii[i]+probe
    if (t<=0 || t-r>maximum) continue
    const disc=r*r-(x*x+y*y+z*z-t*t)
    if (disc<0) continue
    const hit=t-Math.sqrt(disc)
    if (hit>=minimum && hit<maximum) {
      maximum=hit
      nearest=id
    }
  }
  return nearest
}
