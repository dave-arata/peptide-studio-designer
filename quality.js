// Local, read-only geometric checks. Thresholds are screening heuristics in Å.
// All references in an issue point to the supplied model, even for alternates.
import {measure} from './model.js'
import {chi1Angle} from './packing.js'
export const sidechains = new Map(Object.entries({
  ALA:'CB', ARG:'CB CG CD NE CZ NH1 NH2', ASN:'CB CG OD1 ND2', ASP:'CB CG OD1 OD2',
  CYS:'CB SG', GLN:'CB CG CD OE1 NE2', GLU:'CB CG CD OE1 OE2', GLY:'',
  HIS:'CB CG ND1 CD2 CE1 NE2', ILE:'CB CG1 CG2 CD1', LEU:'CB CG CD1 CD2',
  LYS:'CB CG CD CE NZ', MET:'CB CG SD CE', PHE:'CB CG CD1 CD2 CE1 CE2 CZ',
  PRO:'CB CG CD', SER:'CB OG', THR:'CB OG1 CG2',
  TRP:'CB CG CD1 CD2 NE1 CE2 CE3 CZ2 CZ3 CH2',
  TYR:'CB CG CD1 CD2 CE1 CE2 CZ OH', VAL:'CB CG1 CG2'
}).map(([name,atoms])=>[name,atoms?atoms.split(' '):[]]))

// Models are immutable revisions. Keys identify *sites* across coordinate edits,
// substitutions and PDB serial renumbering. In ambiguous input, use file order
// among residues with the same author ID, then among atoms with the same label.
const keysByModel = new WeakMap()
export function atomKey(model,index) {
  if (!Number.isInteger(index) || !model.atoms[index]) throw Error('Atom index out of range.')
  if (!keysByModel.has(model)) {
    const keys=[], seen=new Map()
    for (const r of model.residues) {
      const site=[r.chain,r.number,r.icode||'',!!r.hetero]
      const id=JSON.stringify(site), occurrence=seen.get(id)??0
      seen.set(id,occurrence+1)
      const duplicates=new Map()
      for (const i of r.atoms) {
        const a=model.atoms[i], label=[a.name,a.element,a.altloc||'']
        const local=JSON.stringify(label), copy=duplicates.get(local)??0
        duplicates.set(local,copy+1)
        keys[i]=JSON.stringify([...site,occurrence,...label,copy])
      }
    }
    keysByModel.set(model,keys)
  }
  return keysByModel.get(model)[index]
}

const compatible=(a,b)=>!a.altloc || !b.altloc || a.altloc===b.altloc
const occupied=a=>(a.occupancy??1)>0
const finite=a=>Number.isFinite(a.x)&&Number.isFinite(a.y)&&Number.isFinite(a.z)
const heavy=a=>!['H','D','T'].includes(a.element)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const nameOf=r=>(r.chain||'–')+' '+r.name+' '+r.number+(r.icode||'')
const atomOf=a=>a.name+(a.altloc?' ('+a.altloc+')':'')
const length=d=>d.toFixed(2)+' Å'
const squared=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
const backbone=['N','CA','C','O']

// A proper rotation preserves this normalized scalar triple product. The
// ordering used below is positive in standard L residues, including cysteine.
function handedness(o,a,b,c) {
  const x=a.x-o.x, y=a.y-o.y, z=a.z-o.z
  const i=b.x-o.x, j=b.y-o.y, k=b.z-o.z
  const l=c.x-o.x, m=c.y-o.y, n=c.z-o.z
  const scale=distance(o,a)*distance(o,b)*distance(o,c)
  return scale ? (x*(j*n-k*m)+y*(k*l-i*n)+z*(i*m-j*l))/scale : 0
}

// Choose a single conformer for each backbone. Shared atoms are always used.
export function representative(atoms,ids) {
  const occupancy=new Map()
  for (const i of ids) {
    const a=atoms[i]
    if (!a.altloc || !occupied(a)) continue
    const group=occupancy.get(a.altloc)??{sum:0,n:0}
    group.sum+=a.occupancy??1
    group.n++
    occupancy.set(a.altloc,group)
  }
  let preferred='', best=-1
  for (const key of [...occupancy.keys()].sort()) {
    const {sum,n}=occupancy.get(key)
    if (sum/n>best+1e-8) {preferred=key; best=sum/n}
  }
  const sites=new Map()
  for (const i of ids) {
    const a=atoms[i]
    if (!occupied(a) || !finite(a) || (a.altloc&&a.altloc!==preferred)) continue
    if (!sites.has(a.name) || a.altloc) sites.set(a.name,i)
  }
  return sites
}

export function analyzeStructure(model,{maxIssues=250}={}) {
  if (!Number.isInteger(maxIssues) || maxIssues<1 || maxIssues>10000)
    throw Error('Show between 1 and 10,000 findings.')
  const {atoms,residues,bonds}=model
  const levels={error:[],warning:[],info:[]}
  const counts={error:0,warning:0,info:0}, byCode={}
  const neighbors=new Map(), notes=[
    'Standard polymer residues use the major occupied conformer. OXT and hydrogens are optional. Explicit chain boundaries are respected.',
    'Close contacts are occupied heavy atoms under 2 Å apart, excluding incompatible alternates and atoms one or two bonds apart. Metals and incomplete topology can give false positives.',
    'Handedness assumes standard L residues. These geometric screens do not certify chemistry, protonation or suitability for simulation.'
  ]
  let complete=true
  function emit(level,code,ri,message,fields={}) {
    counts[level]++
    byCode[code]=(byCode[code]??0)+1
    if (levels[level].length<maxIssues)
      levels[level].push({level,code,ri,message,...fields})
  }
  function pair(level,code,i,j,d,text) {
    // Count every pair but do not format millions of strings in a dense file.
    if (levels[level].length>=maxIssues) return emit(level,code,atoms[i].ri,'')
    const a=atoms[i], b=atoms[j]
    const msg=nameOf(residues[a.ri])+' '+atomOf(a)+' ↔ '+nameOf(residues[b.ri])+' '+atomOf(b)+' · '+length(d)+' · '+text
    emit(level,code,a.ri,msg,{rj:b.ri,atomA:i,atomB:j,distance:d})
  }
  const sulfur=a=>a.name==='SG' && residues[a.ri].name==='CYS'
  for (const [i,j] of bonds) {
    const a=atoms[i], b=atoms[j]
    if (!neighbors.has(i)) neighbors.set(i,new Set())
    if (!neighbors.has(j)) neighbors.set(j,new Set())
    neighbors.get(i).add(j)
    neighbors.get(j).add(i)
    if (!sulfur(a)||!sulfur(b)||a.ri===b.ri||!compatible(a,b)||!occupied(a)||!occupied(b)||!finite(a)||!finite(b)) continue
    const d=distance(a,b)
    if (d>=1.8 && d<=2.3) pair('info','disulfide',i,j,d,'disulfide link')
    else pair('warning','disulfideLength',i,j,d,'check disulfide length')
  }
  const bonded=(i,j)=>neighbors.get(i)?.has(j)
  function withinTwoBonds(i,j) {
    if (bonded(i,j)) return true
    if (!neighbors.has(i)||!neighbors.has(j)) return false
    if (neighbors.get(i).size>neighbors.get(j).size) [i,j]=[j,i]
    for (const k of neighbors.get(i)) if (bonded(k,j)) return true
    return false
  }
  notes.push('Angle flags use broad screening windows. N–Cα–C outside 95–130°, ω more than 30° from trans and χ1 more than 40° from −60°, 60° or 180° warrant review. Cis peptide bonds can be genuine.',
    'For standard non-Gly residues the φ/ψ screen flags positive φ outside 30–110° or ψ outside −35–90° with positive φ, plus φ below −100° with ψ between 20° and 80°. These are heuristic windows.')
  let previous=null, unsupported=0
  residues.forEach((r,ri)=>{
    if (r.hetero || !sidechains.has(r.name)) {
      if (!r.hetero) unsupported++
      previous=null
      return
    }
    const sites=representative(atoms,r.atoms)
    const missing=backbone.filter(n=>!sites.has(n))
    const absent=sidechains.get(r.name).filter(n=>!sites.has(n))
    if (missing.length) emit('error','missingBackbone',ri,nameOf(r)+' · missing backbone '+missing.join(', '))
    if (absent.length) emit('warning','missingSidechain',ri,nameOf(r)+' · missing side chain '+absent.join(', '))
    for (const [left,right,min,max] of [['N','CA',1.25,1.68],['CA','C',1.32,1.76],['C','O',1.06,1.45]]) {
      const i=sites.get(left), j=sites.get(right)
      if (i==null || j==null) continue
      const d=distance(atoms[i],atoms[j])
      if (d<min || d>max || !bonded(i,j)) pair('warning','backboneBond',i,j,d,'check backbone bond')
    }
    function checkHandedness(center,one,two,three) {
      const ids=[center,one,two,three].map(n=>sites.get(n))
      if (ids.some(i=>i==null)) return
      const h=handedness(...ids.map(i=>atoms[i]))
      if (h<0.2) emit('warning','chirality',ri,nameOf(r)+' · '+center+' '+(h<0?'has inverted handedness':'is nearly planar'),{atomA:ids[0]})
    }
    if (r.name!=='GLY') checkHandedness('CA','N','C','CB')
    if (r.name==='ILE' || r.name==='THR') checkHandedness('CB','CA',r.name==='ILE'?'CG1':'OG1','CG2')
    const prev=residues[ri-1], i=previous?.get('C'), j=sites.get('N')
    function angle(ids) {
      if(ids.includes(undefined))return null
      try{return measure(model,ids)}catch{return null}
    }
    const ca=sites.get('CA'),carbon=sites.get('C')
    const tau=angle([j,ca,carbon])
    if(tau!=null&&(tau<95||tau>130))emit('warning','backboneAngle',ri,nameOf(r)+' · N–Cα–C '+tau.toFixed(1)+'°',{atomA:ca,angle:tau})
    if(!r.atoms.some(i=>atoms[i].altloc)){
      const chi=chi1Angle(model,ri)
      if(chi!=null&&Math.min(...[-180,-60,60,180].map(a=>Math.abs(chi-a)))>40)
        emit('warning','rotamer',ri,nameOf(r)+' · unusual χ1 '+chi.toFixed(1)+'°',{atomA:ca,angle:chi})
    }
    if (i!=null && j!=null && prev.chain===r.chain && prev.segment===r.segment && compatible(atoms[i],atoms[j])) {
      const d=distance(atoms[i],atoms[j])
      if (d>=1.85 || !bonded(i,j)) pair('warning','chainBreak',i,j,d,'peptide chain break')
      else if (d<1.1 || d>1.56) pair('warning','peptideBond',i,j,d,'check peptide bond length')
      if(bonded(i,j)) {
        const prevCA=previous.get('CA'),omega=angle([prevCA,i,j,ca])
        if(omega!=null&&Math.abs(omega)<150)emit('warning','peptidePlane',ri-1,
          nameOf(prev)+' · '+(Math.abs(omega)<30?'cis':'twisted')+' peptide, ω '+omega.toFixed(1)+'°',{rj:ri,atomA:i,angle:omega})
        const psi=angle([previous.get('N'),prevCA,i,j]),phi=previous.phi
        if(phi!=null&&psi!=null&&prev.name!=='GLY'&&
          (phi>0&&(phi<30||phi>110||psi< -35||psi>90)||phi<=0&&psi>20&&psi<80&&phi< -100))
          emit('warning','ramachandran',ri-1,nameOf(prev)+' · review φ '+phi.toFixed(1)+'°, ψ '+psi.toFixed(1)+'°',{atomA:prevCA,phi,psi})
        sites.phi=angle([i,j,ca,carbon])
      }
    }
    previous=sites
  })
  if (unsupported) notes.push(unsupported+' nonstandard polymer residues skipped for template and backbone checks.')

  // A 2.3 Å cell covers both the contact cutoff and potential disulfides.
  // Stop pathological overlapping clouds before a quadratic scan freezes the UI.
  const grid=new Map(), cell=(x,y,z)=>x+','+y+','+z
  let budget=Math.min(5000000,Math.max(100000,atoms.length*100))
  for (let j=0;j<atoms.length;j++) {
    const b=atoms[j]
    if (!finite(b)) {
      emit('error','coordinates',b.ri,nameOf(residues[b.ri])+' '+atomOf(b)+' · invalid coordinates',{atomA:j})
      continue
    }
    if (!complete || !heavy(b) || !occupied(b)) continue
    const x=Math.floor(b.x/2.3), y=Math.floor(b.y/2.3), z=Math.floor(b.z/2.3)
    cells: for (let p=-1;p<=1;p++) for (let q=-1;q<=1;q++) for (let s=-1;s<=1;s++) {
      const local=grid.get(cell(x+p,y+q,z+s))
      if (!local) continue
      for (const i of local) {
        if (--budget<0) { complete=false; break cells }
        const a=atoms[i], sq=squared(a,b)
        if (sq>2.3**2 || !compatible(a,b) || withinTwoBonds(i,j)) continue
        if (sulfur(a) && sulfur(b) && a.ri!==b.ri && sq>=1.8**2)
          pair('warning','possibleDisulfide',i,j,Math.sqrt(sq),'possible unlinked disulfide')
        else if (sq<4)
          pair('warning','clash',i,j,Math.sqrt(sq),'close nonbonded atoms')
      }
    }
    const id=cell(x,y,z)
    if (!grid.has(id)) grid.set(id,[])
    grid.get(id).push(j)
  }
  if (!complete) notes.unshift('Contact scan incomplete due to extreme local density. Contact counts are lower bounds.')
  const total=counts.error+counts.warning+counts.info
  const issues=[...levels.error,...levels.warning,...levels.info].slice(0,maxIssues)
  return {issues,counts,byCode,total,truncated:issues.length<total,complete,notes}
}
