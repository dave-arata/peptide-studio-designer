// Heavy-atom edits only. All atom indices are zero-based in the active model.
// New covalent edges are written to both the graph and PDB CONECT records.
import {AA,buildPeptide,measure} from './model.js'

// PDB Chemical Component Dictionary identifiers, checked against Gemmi's
// tabulated D amino acids. The one-letter parent alone cannot encode chirality.
export const D_NAMES=Object.freeze({
  A:'DAL',R:'DAR',N:'DSG',D:'DAS',C:'DCY',Q:'DGN',E:'DGL',H:'DHI',I:'DIL',
  L:'DLE',K:'DLY',M:'MED',F:'DPN',P:'DPR',S:'DSN',T:'DTH',W:'DTR',Y:'DTY',V:'DVA'
})
const backbone=new Set(['N','CA','C','O','OXT'])
const xyz=a=>[a.x,a.y,a.z]
const coordinates=([x,y,z])=>({x,y,z})
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i])
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u]
function unit(v) {
  const length=Math.hypot(...v)
  if (!(length>1e-8)) throw Error('Degenerate geometry prevents this edit.')
  return v.map(x=>x/length)
}
const neighbors=(m,i)=>m.bonds.filter(([a,b])=>a===i||b===i).map(([a,b])=>a===i?b:a)
const id=(m,r,name)=>r.atoms.find(i=>m.atoms[i].name===name)
const position=(m,r,name)=>xyz(m.atoms[id(m,r,name)])
const separation=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)

function selected(m,ri) {
  const r=m.residues[ri]
  if (!Number.isInteger(ri)||!r||r.hetero||r.name!==AA[r.letter])
    throw Error('Choose a standard L amino acid.')
  const names=new Set()
  for (const i of r.atoms) {
    const a=m.atoms[i]
    if (a.altloc||a.occupancy<=0||names.has(a.name)||!xyz(a).every(Number.isFinite))
      throw Error('Resolve alternate, missing or duplicate atoms first.')
    if (['H','D','T'].includes(a.element)) throw Error('This edit requires a heavy-atom residue without explicit hydrogens.')
    names.add(a.name)
  }
  const template=buildPeptide(r.letter).atoms.filter(a=>a.name!=='OXT')
  if (template.some(a=>!names.has(a.name)) || names.size!==template.length+Number(names.has('OXT')))
    throw Error('This edit requires a complete standard residue.')
  return r
}

function record(m,i,j) {
  const a=m.atoms[i].serial,b=m.atoms[j].serial
  if (!m.conect.some(([x,y])=>x===a&&y===b)) m.conect.push([a,b])
  if (!m.conect.some(([x,y])=>x===b&&y===a)) m.conect.push([b,a])
}
function link(m,i,j) {
  if (neighbors(m,i).includes(j)) throw Error('The selected atoms are already linked.')
  m.bonds.push([i,j])
  record(m,i,j)
}
function checkOverlaps(m,changed) {
  for (const i of changed) {
    const near=neighbors(m,i), exclude=new Set([i,...near,...near.flatMap(j=>neighbors(m,j))])
    for (let j=0;j<m.atoms.length;j++) {
      const b=m.atoms[j]
      if (exclude.has(j)||b.occupancy===0||['H','D','T'].includes(b.element)) continue
      if (separation(m.atoms[i],b)<1.6)
        throw Error('The modification creates a severe close contact under 1.6 Å.')
    }
  }
}

function invert(m,ri,r) {
  if (!D_NAMES[r.letter]) throw Error('Glycine does not have a chiral alpha carbon.')
  const moved=r.atoms.filter(i=>!backbone.has(m.atoms[i].name))
  const external=moved.some(i=>neighbors(m,i).some(j=>m.atoms[j].ri!==ri))
  if (external) throw Error('A disulfide or external side-chain link prevents inversion.')
  const ca=position(m,r,'CA'), n=position(m,r,'N'), c=position(m,r,'C')
  const normal=unit(cross(sub(n,ca),sub(c,ca)))
  if (dot(normal,sub(position(m,r,'CB'),ca))<0.3)
    throw Error('The starting alpha carbon does not have clear L geometry.')
  if (r.letter==='I'||r.letter==='T') {
    const cb=position(m,r,'CB'), branch=position(m,r,r.letter==='I'?'CG1':'OG1')
    const beta=unit(cross(sub(ca,cb),sub(branch,cb)))
    if (dot(beta,sub(position(m,r,'CG2'),cb))<0.3)
      throw Error('The starting beta carbon does not have standard handedness.')
  }
  // Reflect all side-chain atoms as a single isometry. This also inverts
  // the beta stereocenter of Ile and Thr and keeps the Pro ring closed.
  for (const i of moved) {
    const a=m.atoms[i], p=xyz(a)
    m.atoms[i]={...a,...coordinates(add(p,normal,-2*dot(normal,sub(p,ca)))),anisou:null}
  }
  checkOverlaps(m,moved)
  m.residues[ri]={...r,name:D_NAMES[r.letter],stereo:'D',rotamer:null,chi1:null}
  // A reader without a D-residue template can recover the complete topology.
  for (const [i,j] of m.bonds) if (m.atoms[i].ri===ri||m.atoms[j].ri===ri) record(m,i,j)
}

function disulfide(m,ri,r,rj) {
  const partner=selected(m,rj)
  if (ri===rj || r.name!=='CYS'||partner.name!=='CYS') throw Error('Choose two different cysteines.')
  const i=id(m,r,'SG'), j=id(m,partner,'SG'), a=id(m,r,'CB'), b=id(m,partner,'CB')
  for (const [sg,cb] of [[i,a],[j,b]]) {
    const links=neighbors(m,sg)
    if (links.length!==1||links[0]!==cb) throw Error('The selected sulfur is already linked or has ambiguous bonding.')
    const arm=measure(m,[sg,cb])
    if (arm<1.6||arm>2.0) throw Error('Check the existing cysteine Cβ–S bond length.')
  }
  const distance=measure(m,[i,j])
  if (distance<1.9||distance>2.2) throw Error('Disulfide closure requires sulfur atoms 1.90–2.20 Å apart.')
  const angles=[measure(m,[a,i,j]),measure(m,[i,j,b])]
  const twist=Math.abs(measure(m,[a,i,j,b]))
  if (angles.some(v=>v<85||v>120) || twist<50 || twist>130)
    throw Error('Check Cβ–S–S angles and the disulfide torsion before closure.')
  link(m,i,j)
}

function removeOXT(m,r) {
  const ix=id(m,r,'OXT')
  if (ix===undefined) return
  const links=neighbors(m,ix)
  if (links.length!==1 || links[0]!==id(m,r,'C')) throw Error('Cannot remove a linked terminal oxygen.')
  const serial=m.atoms[ix].serial
  const shift=i=>i>ix?i-1:i
  m.atoms.splice(ix,1)
  m.residues=m.residues.map(res=>({...res,atoms:res.atoms.filter(i=>i!==ix).map(shift)}))
  m.bonds=m.bonds.filter(pair=>!pair.includes(ix)).map(pair=>pair.map(shift))
  m.conect=m.conect.filter(pair=>!pair.includes(serial))
}
function checkEnd(m,r,name) {
  const i=id(m,r,name), linked=neighbors(m,i)
  const expected=name==='N'?(r.name==='PRO'?['CA','CD']:['CA']):['CA','O','OXT'].filter(n=>id(m,r,n)!=null)
  if (linked.length!==expected.length || expected.some(n=>!linked.includes(id(m,r,n))))
    throw Error('The selected terminus is already linked or has incomplete bonding.')
}
function cyclize(m,first,last) {
  const start=selected(m,first), end=selected(m,last)
  checkEnd(m,start,'N')
  checkEnd(m,end,'C')
  if (last-first<2) throw Error('Choose a chain with at least three residues.')
  const a=id(m,end,'CA'),c=id(m,end,'C'),o=id(m,end,'O'),n=id(m,start,'N'),b=id(m,start,'CA')
  for (const [i,j,min,max] of [[a,c,1.32,1.76],[c,o,1.06,1.45],[n,b,1.25,1.68]]) {
    const value=measure(m,[i,j])
    if (value<min||value>max) throw Error('Resolve terminal bond lengths before near-planar closure.')
  }
  const d=measure(m,[c,n])
  if (d<1.2||d>1.5) throw Error('Cyclization requires prepositioned terminal C and N atoms 1.20–1.50 Å apart.')
  const omega=Math.abs(measure(m,[a,c,n,b])), plane=Math.abs(measure(m,[a,c,o,n]))
  const angles=[measure(m,[a,c,n]),measure(m,[c,n,b]),measure(m,[o,c,n])]
  if (angles.some(v=>v<100||v>140)||Math.min(omega,180-omega)>25||plane<155)
    throw Error('The proposed peptide bond requires near-planar closure geometry.')
  link(m,c,n)
  removeOXT(m,end)
}

function cap(m,kind,ri) {
  if (!m.generated) throw Error('Terminal caps currently require a peptide made in the sequence builder.')
  const r=selected(m,ri), ace=kind==='acetyl'
  checkEnd(m,r,ace?'N':'C')
  const number=r.number+(ace?-1:1)
  if (number>9999||number< -999||m.residues.some(t=>t.chain===r.chain&&t.number===number))
    throw Error('No free residue number for a cap at that end.')
  const out={chain:r.chain,segment:r.segment,number,icode:'',ss:'coil',hetero:true,
    letter:'X',name:ace?'ACE':'NH2',atoms:[]}
  const serial=m.atoms.reduce((v,a)=>Math.max(v,a.serial),0)
  const append=(name,p)=>{
    const ix=m.atoms.length
    m.atoms.push({ri:m.residues.length,serial:serial+out.atoms.length+1,name,element:name[0],...coordinates(p),occupancy:1,bfactor:0,altloc:''})
    out.atoms.push(ix)
    return ix
  }
  if (ace) {
    // The N-terminal peptide plane is oriented by the builder's starting φ.
    const n=position(m,r,'N'), ca=position(m,r,'CA'), c=position(m,r,'C')
    const x=unit(sub(n,ca)), z=unit(cross(sub(ca,c),x)), y=cross(z,x)
    const phi=(r.name==='PRO'?-65:r.ss==='helix'?-57:r.ss==='sheet'?-135:-180)*Math.PI/180
    const ortho=add(y.map(t=>t*Math.cos(phi)),z,Math.sin(phi))
    const along=(p,u,v,angle,len)=>add(add(p,u,len*Math.cos(angle*Math.PI/180)),v,len*Math.sin(angle*Math.PI/180))
    const carbon=along(n,x,ortho,58.3,1.329)
    const axis=unit(sub(n,carbon)), radial=unit(cross(cross(axis,sub(ca,n)),axis))
    const stem=append('C',carbon)
    link(m,stem,id(m,r,'N'))
    link(m,stem,append('O',along(carbon,axis,radial,122.0,1.231)))
    link(m,stem,append('CH3',along(carbon,axis,radial,-116.2,1.525)))
  } else {
    if (id(m,r,'OXT')==null) throw Error('C-terminal amidation requires a terminal OXT atom.')
    const c=position(m,r,'C'), direction=unit(sub(position(m,r,'OXT'),c))
    removeOXT(m,r)
    link(m,id(m,m.residues[ri],'C'),append('N',add(c,direction,1.329)))
  }
  m.residues.push(out)
  checkOverlaps(m,out.atoms)
}

export function modifyPeptide(model,edit) {
  const {kind,ri,rj}=edit
  const m={...model,atoms:model.atoms.slice(),residues:model.residues.slice(),bonds:model.bonds.slice(),conect:model.conect.slice(),edited:true}
  const r=selected(m,ri)
  if (kind==='invert') invert(m,ri,r)
  else if (kind==='disulfide') disulfide(m,ri,r,rj)
  else if (['cycle','acetyl','amide'].includes(kind)) {
    const chain=m.residues.flatMap((t,i)=>!t.hetero&&t.chain===r.chain&&t.segment===r.segment?[i]:[])
    const edges=new Set(m.bonds.map(([i,j])=>Math.min(i,j)*m.atoms.length+Math.max(i,j)))
    for (let k=1;k<chain.length;k++) {
      const a=id(m,m.residues[chain[k-1]],'C'), b=id(m,m.residues[chain[k]],'N')
      if (!edges.has(Math.min(a,b)*m.atoms.length+Math.max(a,b)) ||
          separation(m.atoms[a],m.atoms[b])<1.1 || separation(m.atoms[a],m.atoms[b])>1.56)
        throw Error('Resolve chain breaks before editing the termini.')
    }
    if (kind==='cycle') cyclize(m,chain[0],chain.at(-1))
    else cap(m,kind,kind==='acetyl'?chain[0]:chain.at(-1))
  } else throw Error('Unknown peptide modification.')
  if (m.atoms.some(a=>a.serial>99999)&&!m.openmmIndices) throw Error('Cap exceeds PDB atom number limits.')
  return m
}
