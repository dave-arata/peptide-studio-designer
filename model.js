// Angstroms, degrees, zero-based indices. All documents can round-trip through JSON.
export const AA = Object.freeze({
  A:'ALA', R:'ARG', N:'ASN', D:'ASP', C:'CYS', Q:'GLN', E:'GLU', G:'GLY',
  H:'HIS', I:'ILE', L:'LEU', K:'LYS', M:'MET', F:'PHE', P:'PRO', S:'SER',
  T:'THR', W:'TRP', Y:'TYR', V:'VAL'
})
const letters = new Map(Object.entries(AA).map(([k,v])=>[v,k]))
const rad = Math.PI/180
const xyz = ({x,y,z}) => [x,y,z]
const vec = ([x,y,z]) => ({x,y,z})
const add = (a,b) => a.map((v,i)=>v+b[i])
const sub = (a,b) => a.map((v,i)=>v-b[i])
const scale = (a,s) => a.map(v=>v*s)
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross = ([a,b,c],[d,e,f]) => [b*f-c*e,c*d-a*f,a*e-b*d]
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
function unit(v) {
  const norm = Math.hypot(...v)
  if (!(norm>1e-8)) throw Error('Degenerate geometry. Choose distinct, non-collinear atoms.')
  return scale(v,1/norm)
}
function dihedral(a,b,c,d) {
  const axis = unit(sub(c,b))
  const u = unit(cross(sub(b,a),axis)), v = unit(cross(axis,sub(d,c)))
  return Math.atan2(dot(cross(u,v),axis),dot(u,v))/rad
}
function rotate(p,pivot,axis,degrees) {
  const v = sub(p,pivot), c = Math.cos(degrees*rad), s = Math.sin(degrees*rad)
  const radial = add(scale(v,c),scale(cross(axis,v),s))
  return add(pivot,add(radial,scale(axis,dot(axis,v)*(1-c))))
}
function place(a,b,c,length,theta,torsion) {
  const x = unit(sub(c,b)), z = unit(cross(sub(b,a),x)), y = cross(z,x)
  const yz = add(scale(y,Math.cos(torsion*rad)),scale(z,Math.sin(torsion*rad)))
  return add(c,scale(sub(scale(yz,Math.sin(theta*rad)),scale(x,Math.cos(theta*rad))),length))
}

export function measure(model,indices) {
  if (!Array.isArray(indices) || indices.length<2 || indices.length>4)
    throw Error('Pick two, three or four atoms.')
  const [a,b,c,d] = indices.map(i=>{
    if (!Number.isInteger(i) || !model.atoms[i]) throw Error('Atom index out of range.')
    return xyz(model.atoms[i])
  })
  if (d) return dihedral(a,b,c,d)
  if (!c) return Math.hypot(...sub(a,b))
  const cosine = dot(unit(sub(a,b)),unit(sub(c,b)))
  return Math.acos(Math.min(1,Math.max(-1,cosine)))/rad
}

const compatible = (a,b) => !a.altloc || !b.altloc || a.altloc===b.altloc
const heavy = a => a.element!=='H' && a.element!=='D'
function residue(model,ri) {
  if (!Number.isInteger(ri) || !model.residues[ri]) throw Error('Select a residue first.')
  return model.residues[ri]
}
export function nearestContacts(model,ri,cutoff=4) {
  if (!Number.isFinite(cutoff) || cutoff<=0) throw Error('Choose a positive distance.')
  const src = residue(model,ri).atoms.filter(i=>heavy(model.atoms[i])), found = new Map()
  model.atoms.forEach((b,atomB)=>{
    if (b.ri===ri || !heavy(b)) return
    for (const atomA of src) {
      const a = model.atoms[atomA]
      if (!compatible(a,b) || Math.abs(a.x-b.x)>cutoff || Math.abs(a.y-b.y)>cutoff) continue
      const d = distance(a,b)
      if (d<=cutoff && d<(found.get(b.ri)?.distance??Infinity))
        found.set(b.ri,{ri:b.ri,distance:d,atomA,atomB})
    }
  })
  return [...found.values()].sort((a,b)=>a.distance-b.distance)
}

function atomIndex(m,ri,name) {
  const ids = m.residues[ri]?.atoms.filter(i=>m.atoms[i].name===name)
  return ids?.sort((a,b)=>m.atoms[b].occupancy-m.atoms[a].occupancy)[0]
}
function torsionIds(m,ri) {
  const n = atomIndex(m,ri,'N'), ca = atomIndex(m,ri,'CA'), c = atomIndex(m,ri,'C')
  const prev = atomIndex(m,ri-1,'C'), next = atomIndex(m,ri+1,'N')
  const connected = (i,j)=>m.bonds.some(([a,b])=>(a===i&&b===j)||(a===j&&b===i))
  return {
    phi:[connected(prev,n)?prev:null,n,ca,c],
    psi:[n,ca,c,connected(c,next)?next:null],
    omega:[ca,c,connected(c,next)?next:null,atomIndex(m,ri+1,'CA')]
  }
}
export function backboneAngles(m,ri) {
  residue(m,ri)
  return Object.fromEntries(Object.entries(torsionIds(m,ri)).map(([key,ids])=>{
    if (!ids.every(Number.isInteger)) return [key,null]
    try { return [key,measure(m,ids)] } catch { return [key,null] }
  }))
}
export function setTorsion(m,ri,kind,degrees) {
  const r = residue(m,ri)
  if (!['phi','psi','omega'].includes(kind) || !Number.isFinite(degrees)) throw Error('Select φ, ψ or ω and enter a finite angle.')
  const ids = torsionIds(m,ri)[kind]
  if (!ids.every(Number.isInteger)) throw Error('Missing atoms or chain break at this torsion.')
  const delta = degrees-measure(m,ids)
  const [a,b,c,d] = ids, pivot = xyz(m.atoms[b]), axis = unit(sub(xyz(m.atoms[c]),pivot))
  const neighbors = m.atoms.map(()=>[])
  for (const [i,j] of m.bonds) { neighbors[i].push(j); neighbors[j].push(i) }
  if (!neighbors[b].includes(c)) throw Error('No rotatable bond between the selected atoms.')
  // Disconnect the axis. Only a bridge permits a rigid rotation without breaking other bonds.
  const mobile = new Set([c])
  for (const i of mobile) {
    const atom = m.atoms[i], res = m.residues[atom.ri]
    if (atom.altloc || res.chain!==r.chain || res.segment!==r.segment || atom.ri<ri)
      throw Error('Resolve alternative conformations or interchain links before rotating.')
    for (const j of neighbors[i]) {
      if (i===c && j===b) continue
      if (j===b || j===a) throw Error('A ring or crosslink prevents this rotation.')
      mobile.add(j)
    }
  }
  if (!mobile.has(d)) throw Error('Incomplete bonding around this torsion.')
  const atoms = m.atoms.map((atom,i)=>mobile.has(i)
    ? {...atom,...vec(rotate(xyz(atom),pivot,axis,delta)),anisou:null} : atom)
  return {...m,atoms,edited:true}
}

function sidechain(name,n,ca,c,rotamer) {
  const x = unit(sub(c,ca)), z = unit(cross(x,sub(n,ca))), y = cross(z,x)
  const points = {}
  for (const [id,[dx,dy,dz]] of Object.entries(templates[name][0]))
    points[id] = add(ca,add(scale(x,dx),add(scale(y,dy),scale(z,dz))))
  const gamma = points.CG || points.CG1 || points.SG || points.OG || points.OG1
  if (gamma && name!=='PRO') {
    const angle = [-60,60,180][rotamer]-dihedral(n,ca,points.CB,gamma)
    const axis = unit(sub(points.CB,ca))
    for (const id in points) points[id] = rotate(points[id],ca,axis,angle)
  }
  return points
}

function empty(title='') {
  return {title,atoms:[],residues:[],bonds:[],header:[],conect:[],warnings:[]}
}
function warn(m,message) {
  if (!m.warnings.includes(message)) m.warnings.push(message)
}
function append(m,ri,name,position,serial=m.atoms.length+1) {
  m.residues[ri].atoms.push(m.atoms.length)
  m.atoms.push({...vec(position),ri,serial,name,element:name[0],occupancy:1,bfactor:0,altloc:''})
}

export function buildPeptide(sequence,shape='helix') {
  if (typeof sequence!=='string') throw Error('Enter a one-letter amino acid sequence.')
  const seq = sequence.replace(/\s/g,'').toUpperCase()
  if (!seq.length || [...seq].some(l=>!AA[l])) throw Error('Use the 20 standard one-letter amino acid codes.')
  if (seq.length>9999) throw Error('A PDB chain supports at most 9,999 positive residue numbers.')
  if (!['helix','strand','extended'].includes(shape)) throw Error('Choose helix, strand or extended.')
  const [phi,psi,ss] = {helix:[-57,-47,'helix'],strand:[-135,135,'sheet'],extended:[-180,180,'coil']}[shape]
  const m = empty('Idealized '+shape+' • '+seq.length+' residues')
  let n = [-1.458,0,0], ca = [0,0,0], c = [-1.525*Math.cos(111.2*rad),1.525*Math.sin(111.2*rad),0]
  for (let ri=0;ri<seq.length;ri++) {
    const letter = seq[ri], name = AA[letter]
    m.residues.push({name,letter,chain:'A',number:ri+1,icode:'',ss,hetero:false,segment:0,atoms:[]})
    append(m,ri,'N',n); append(m,ri,'CA',ca); append(m,ri,'C',c)
    append(m,ri,'O',place(n,ca,c,1.231,120.8,psi+180))
    for (const [id,pos] of Object.entries(sidechain(name,n,ca,c,0))) append(m,ri,id,pos)
    if (ri===seq.length-1) { append(m,ri,'OXT',place(n,ca,c,1.25,116.2,psi)); break }
    const nextN = place(n,ca,c,1.329,116.2,psi)
    const nextCA = place(ca,c,nextN,1.458,121.7,180)
    const nextC = place(c,nextN,nextCA,1.525,111.2,seq[ri+1]==='P'?-65:phi)
    n=nextN; ca=nextCA; c=nextC
  }
  m.generated = true
  if (seq.includes('P')) m.warnings.push('Proline uses a constrained φ of −65°.')
  return topology(m)
}

const mainChain = new Set(['N','CA','C','O','OXT'])
function prepareMutation(m,ri,oneLetter,rotamer) {
  const r = residue(m,ri), letter = String(oneLetter).toUpperCase(), name = AA[letter]
  if (letter.length!==1 || !name || ![0,1,2].includes(rotamer)) throw Error('Choose a standard amino acid and rotamer.')
  if (r.hetero || !letters.has(r.name)) throw Error('Select a standard protein residue.')
  const identity = residueKey(r.chain,r.number,r.icode)
  if (m.header.some(line=>line.startsWith('MODRES') && keyAt(line,16,18)===identity && line.slice(12,15).trim()===r.name))
    throw Error('Resolve the MODRES annotation before mutating this modified residue.')
  if (r.atoms.some(i=>m.atoms[i].altloc)) throw Error('Resolve alternative conformations before mutating this residue.')
  const frame = ['N','CA','C'].map(id=>{
    const a = m.atoms[atomIndex(m,ri,id)]
    if (!a) throw Error('Mutation requires N, CA and C coordinates.')
    return xyz(a)
  })
  const removed = new Set(r.atoms.filter(i=>!mainChain.has(m.atoms[i].name)))
  if (m.bonds.some(([i,j])=>removed.has(i)&&m.atoms[j].ri!==ri || removed.has(j)&&m.atoms[i].ri!==ri))
    throw Error('This sidechain forms a disulfide or external link. Resolve it before mutation.')
  const gone = new Set([...removed].map(i=>m.atoms[i].serial))
  // Backbone atoms retain their serials, but a LINK also names the residue.
  // Never leave a named sidechain link behind, even to a symmetry mate.
  const header = m.header.map(line=>{
    for (const end of partners(line)) {
      if (end.key!==identity || end.residue!==r.name) continue
      if (!mainChain.has(end.atom) || end.altloc ||
          m.residues.some((other,j)=>j!==ri && other.name===r.name &&
            residueKey(other.chain,other.number,other.icode)===identity))
        throw Error('Resolve the disulfide or external link before mutation.')
      line=line.slice(0,end.offset)+name+line.slice(end.offset+3)
    }
    return line
  })
  return {letter,name,removed,frame,gone,header}
}

// Build a batch of single-site inputs from the same frame and safety checks as
// a normal edit. Only a displayed or opened variant needs a new full model.
export function substitutionSite(m,ri) {
  const {frame,removed}=prepareMutation(m,ri,'A',0)
  const r=m.residues[ri]
  const heavy=r.atoms.filter(i=>!['H','D','T'].includes(m.atoms[i].element.toUpperCase()))
  const names=new Set(heavy.map(i=>m.atoms[i].name))
  const required=['N','CA','C','O',...Object.keys(templates[r.name][0])]
  if(heavy.length!==names.size || required.some(k=>!names.has(k)) ||
      heavy.some(i=>Number((m.atoms[i].occupancy??1).toFixed(2))<=0||(!required.includes(m.atoms[i].name)&&m.atoms[i].name!=='OXT')))
    throw Error('Resolve missing, unexpected or unoccupied heavy atoms at this site.')
  const fixed=heavy.filter(i=>!removed.has(i)).map(i=>m.atoms[i])
  return {
    sideAtoms:required.length-4,
    build(letter) {
      if(!Object.hasOwn(AA,letter))throw Error('Choose a standard amino acid.')
      const positions=Object.entries(sidechain(AA[letter],...frame,0))
      const added=positions.map(([name,p])=>({name,element:name[0],...vec(p)}))
      const atoms=[...fixed,...added].map(({name,element,x,y,z})=>({name,element,
        x:+decimal(x,8,3),y:+decimal(y,8,3),z:+decimal(z,8,3)}))
      return {atoms,sideAtoms:added.length}
    }
  }
}

export function mutate(m,ri,oneLetter,rotamer=0) {
  const {letter,name,removed,frame,gone,header}=prepareMutation(m,ri,oneLetter,rotamer)
  const model = {...m,atoms:[],residues:m.residues.map(res=>({...res,atoms:[]})),
    header,warnings:[...m.warnings],conect:m.conect.filter(([i,j])=>!gone.has(i)&&!gone.has(j)),edited:true}
  if (header.some(line=>staleAnnotation.test(line)))
    warn(model,'Edited PDB export omits source sequence and secondary structure annotations.')
  Object.assign(model.residues[ri],{letter,name,rotamer})
  let serial = m.atoms.reduce((v,a)=>Math.max(v,a.serial),0)
  const limit = m.openmmIndices ? 99999+6*16**4 : 99999
  let occupied
  if (serial+Object.keys(templates[name][0]).length>limit) {
    // A ligand or solvent may already occupy the highest PDB serial.
    occupied = new Set(m.atoms.filter(a=>!gone.has(a.serial)).map(a=>a.serial))
    serial=0
  }
  function nextSerial() {
    do { serial++ } while (occupied?.has(serial))
    if (serial>limit) throw Error('Mutation exceeds the available PDB atom serials.')
    return serial
  }
  m.residues.forEach((res,index)=>{
    for (const i of res.atoms) {
      if (removed.has(i)) continue
      model.residues[index].atoms.push(model.atoms.length)
      model.atoms.push(index===ri ? {...m.atoms[i],anisou:null} : m.atoms[i])
    }
    if (index===ri)
      for (const [id,pos] of Object.entries(sidechain(name,...frame,rotamer))) append(model,ri,id,pos,nextSerial())
  })
  return topology(model)
}

function residueKey(chain,number,icode) {
  return [chain,number,icode].join(':')
}
function keyAt(line,chain,num) {
  return residueKey(line.slice(chain,chain+1).trim(),Number(line.slice(num,num+4)),line.slice(num+4,num+5).trim())
}
function partners(line) {
  if (line.startsWith('LINK  ')) return [17,47].map(offset=>({
    offset,key:keyAt(line,offset+4,offset+5),residue:line.slice(offset,offset+3).trim(),
    atom:line.slice(offset-5,offset-1).trim(),altloc:line.slice(offset-1,offset).trim()
  }))
  if (line.startsWith('SSBOND')) return [11,25].map(offset=>({
    offset,key:keyAt(line,offset+4,offset+6),residue:line.slice(offset,offset+3).trim(),atom:'SG'
  }))
  return []
}
// Look up annotations by author position. A LINK to one residue should not
// prevent repair of every residue with the same three-letter name.
export function annotatedSites(m) {
  const keys=new Set()
  for(const line of m.header) {
    if(line.startsWith('MODRES'))keys.add(keyAt(line,16,18))
    else for(const p of partners(line))keys.add(p.key)
  }
  const sites=new Set()
  m.residues.forEach(({chain,number,icode},i)=>{
    if(keys.has(residueKey(chain,number,icode)))sites.add(i)
  })
  return sites
}
function annotations(m,lookup) {
  for (const line of m.header) {
    const helix = line.startsWith('HELIX ')
    if (!helix && !line.startsWith('SHEET ')) continue
    const first = lookup.get(helix?keyAt(line,19,21):keyAt(line,21,22))
    const last = lookup.get(helix?keyAt(line,31,33):keyAt(line,32,33))
    if (!first || !last || first.chain!==last.chain) continue
    for (let i=first.ri;i<=last.ri;i++)
      if (!m.residues[i].hetero && m.residues[i].chain===first.chain)
        m.residues[i].ss = helix?'helix':'sheet'
  }
}
function indexed(m) {
  const lookup = new Map()
  m.residues.forEach(({chain,number,icode},ri)=>{
    const key = residueKey(chain,number,icode)
    if (!lookup.has(key)) lookup.set(key,{chain,ri})
  })
  return lookup
}

// Only use local distance inference for hydrogens and residues without a
// protein template or internal CONECT records. These are display edges.
const radii = {C:0.76,N:0.71,O:0.66,H:0.31,D:0.31,F:0.57,P:1.07,S:1.05,CL:1.02,BR:1.2,I:1.39,SE:1.2}
export function topology(m) {
  const seen = new Set(), explicit = new Set()
  const serials = new Map(m.atoms.map((a,i)=>[a.serial,i]))
  m.bonds = []
  function bond(i,j) {
    if (i===j || i==null || j==null || !compatible(m.atoms[i],m.atoms[j])) return
    const key = Math.min(i,j)*m.atoms.length+Math.max(i,j)
    if (!seen.has(key)) { seen.add(key); m.bonds.push([i,j]) }
  }
  function connect(ri,name,rj,other,limit=Infinity) {
    const a = m.residues[ri], b = m.residues[rj]
    if (!a || !b) return
    for (const i of a.atoms) {
      if (m.atoms[i].name!==name) continue
      for (const j of b.atoms)
        if (m.atoms[j].name===other && distance(m.atoms[i],m.atoms[j])<limit) bond(i,j)
    }
  }
  for (const [from,to] of m.conect) {
    const i = serials.get(from), j = serials.get(to)
    if (i==null || j==null) continue
    bond(i,j)
    if (m.atoms[i].ri===m.atoms[j].ri) explicit.add(m.atoms[i].ri)
  }
  m.residues.forEach((r,ri)=>{
    const prev = m.residues[ri-1]
    if (letters.has(r.name)) {
      const pairs = ('N-CA CA-C C-O C-OXT '+templates[r.name][1]).trim().split(' ')
      for (const pair of pairs) {
        const [a,b] = pair.split('-')
        connect(ri,a,ri,b)
      }
      if (prev && letters.has(prev.name) && prev.chain===r.chain && prev.segment===r.segment)
        connect(ri-1,'C',ri,'N',1.85)
    }
    if (r.atoms.length>500 || (!letters.has(r.name) && explicit.has(ri))) return
    for (const i of r.atoms) for (const j of r.atoms) {
      if (j<=i) continue
      const a = m.atoms[i], b = m.atoms[j]
      if (letters.has(r.name) && heavy(a) && heavy(b)) continue
      if (!heavy(a) && !heavy(b)) continue
      const d = distance(a,b)
      if (d>0.35 && d<radii[a.element]+radii[b.element]+0.32) bond(i,j)
    }
  })
  // LINK addresses include the residue name and alternate location. Numbering
  // alone can coincide between a protein and a heterogen or across TER records.
  const links = m.header.filter(line=>line.startsWith('SSBOND') || line.startsWith('LINK  '))
  if (!links.length) return m
  const lookup = new Map()
  for (const r of m.residues) {
    const id=residueKey(r.chain,r.number,r.icode)+':'+r.name
    if (!lookup.has(id)) lookup.set(id,r)
    else lookup.set(id,null)
  }
  for (const line of links) {
    // Symmetry-related contacts reference atoms outside the imported asymmetric unit.
    const sym1 = line.slice(59,65).trim(), sym2 = line.slice(66,72).trim()
    if ((sym1 && sym1!=='1555') || (sym2 && sym2!=='1555')) {
      warn(m,'Symmetry-related PDB links remain in the header only.')
      continue
    }
    const [left,right]=partners(line).map(({key,residue,atom,altloc})=>{
      const r=lookup.get(key+':'+residue)
      return r?.atoms.filter(i=>m.atoms[i].name===atom && (altloc===undefined || m.atoms[i].altloc===altloc)) || []
    })
    let resolved=false
    if (line.startsWith('SSBOND') || (left.length===1 && right.length===1)) {
      for (const i of left) for (const j of right) {
        if (i===j || !compatible(m.atoms[i],m.atoms[j])) continue
        bond(i,j)
        resolved=true
      }
    }
    if (!resolved) warn(m,'Unresolved or ambiguous PDB LINK or SSBOND retained in the header only. Check alternate locations and residue IDs.')
  }
  return m
}

// OpenMM uses shifted hex for indices past the decimal field width. Only
// enable this extension for its own files, as hybrid-36 looks similar.
function readId(field,openmm) {
  const width = field.length
  if (openmm && /^[A-F][0-9A-F]+$/.test(field))
    return parseInt(field,16)-10*16**(width-1)+10**width
  return /^-?\d+$/.test(field.trim()) ? Number(field) : NaN
}
function writeId(value,width,openmm) {
  if (!Number.isInteger(value)) throw Error('Invalid PDB identifier.')
  if (openmm && value>=10**width)
    return field((value-10**width+10*16**(width-1)).toString(16).toUpperCase(),width)
  return field(value,width)
}

export function parsePDB(text) {
  if (typeof text!=='string') throw Error('Expected a PDB text file.')
  const m = empty(), titles = [], serials = new Map()
  const openmm = /^REMARK\s+1 CREATED WITH OPENMM\b/im.test(text)
  if (openmm) m.openmmIndices=true
  let segment = 0, models = 0, skip = false, inModel = false, lastKey = '', lineNo = 0
  for (const line of text.replace(/^\uFEFF/,'').split(/\r\n?|\n/)) {
    lineNo++
    const record = line.slice(0,6).trim()
    if (!record) continue
    if (record==='END') break
    if (record==='MODEL') { inModel=true; skip = ++models>1; continue }
    if (record==='ENDMDL') { inModel=false; skip = true; continue }
    if (record==='CONECT') {
      if (inModel && skip) continue
      const from = readId(line.slice(6,11),openmm)
      for (let start=11;start<31 && start<line.length;start+=5) {
        const id = readId(line.slice(start,start+5),openmm)
        if (Number.isInteger(from) && Number.isInteger(id)) m.conect.push([from,id])
      }
      continue
    }
    if (skip) continue
    if (record==='TER') { segment++; continue }
    if (record==='ANISOU') {
      const a = serials.get(readId(line.slice(6,11),openmm))
      if (a) a.anisou=line.slice(28)
      continue
    }
    if (record!=='ATOM' && record!=='HETATM') {
      if (record==='TITLE') titles.push(line.slice(10).trim())
      else if (!['MASTER','NUMMDL','SIGATM','SIGUIJ'].includes(record)) m.header.push(line)
      continue
    }
    const num = (start,size,def)=>{
      const field = line.slice(start,start+size).trim()
      if (!field && def!==undefined) return def
      if (!field || !Number.isFinite(+field)) throw Error('Invalid numeric field on PDB line '+lineNo+'.')
      return +field
    }
    const serial = readId(line.slice(6,11),openmm), number = readId(line.slice(22,26),openmm)
    if (![serial,number].every(Number.isInteger) || serials.has(serial))
      throw Error('Invalid or repeated PDB identifier on line '+lineNo+'.')
    const name = line.slice(12,16).trim(), altloc = line.slice(16,17).trim()
    const resName = line.slice(17,20).trim(), chain = line.slice(21,22).trim(), icode = line.slice(26,27).trim()
    if (!name || !resName) throw Error('Missing atom or residue name on line '+lineNo+'.')
    const hetero = record==='HETATM'
    const key = [segment,chain,number,icode,resName,hetero].join(':')
    if (key!==lastKey) {
      const letter = letters.get(resName) || 'X'
      m.residues.push({name:resName,letter,chain,number,icode,hetero,segment,ss:'coil',atoms:[]})
      lastKey = key
    }
    const ri = m.residues.length-1
    const fallback = !hetero || line[12]===' ' ? name.replace(/^\d/,'')[0] : name.match(/^[a-z]{1,2}/i)?.[0]
    const element = (line.slice(76,78).trim() || fallback || 'X').toUpperCase()
    const a = {serial,name,altloc,ri,element,x:num(30,8),y:num(38,8),z:num(46,8),
      occupancy:num(54,6,1),bfactor:num(60,6,0),charge:line.slice(78,80).trim(),segid:line.slice(72,76).trim()}
    m.residues[ri].atoms.push(m.atoms.length)
    m.atoms.push(a)
    serials.set(serial,a)
  }
  if (!m.atoms.length) throw Error('No ATOM or HETATM records in the first PDB model.')
  // A dangling serial must never become a bond to an atom added during editing.
  m.conect=m.conect.filter(([a,b])=>{
    if (a!==b && serials.has(a) && serials.has(b)) return true
    warn(m,'Ignored self-links or CONECT references to atoms absent from the first model.')
    return false
  })
  if (models>1) m.warnings.push('Imported the first of '+models+' models.')
  if (m.atoms.some(a=>a.altloc)) m.warnings.push('Alternate atom locations retained.')
  if (m.header.some(line=>line.startsWith('MODRES')))
    warn(m,'MODRES annotations retained. Modified residues are not converted to their standard parent residues.')
  m.title = titles.join(' ') || m.header.find(line=>line.startsWith('HEADER'))?.slice(10,50).trim() || 'Imported structure'
  annotations(m,indexed(m))
  return topology(m)
}

function field(value,width,alignLeft=false) {
  const text = String(value??'')
  if (text.length>width || /[\r\n]/.test(text)) throw Error('PDB field too wide or invalid. Check chain IDs, residue numbers and coordinates.')
  return alignLeft ? text.padEnd(width) : text.padStart(width)
}
function decimal(v,width,places) {
  if (!Number.isFinite(v)) throw Error('PDB export requires finite coordinates and metadata.')
  return field(v.toFixed(places),width)
}
function genSecondary(m) {
  // A single extended strand has no sheet partner. Do not assert sheet registration.
  if (!m.generated || m.edited || m.residues[0].ss!=='helix' || m.residues.length<4) return []
  const a = m.residues[0], b = m.residues.at(-1)
  return ['HELIX    1   1 '+a.name+' A    1  '+b.name+' A '+field(b.number,4)+'  1'+field(m.residues.length,36)]
}
const staleAnnotation = /^(SEQRES|HELIX |SHEET |TURN  |DBREF |DBREF1|DBREF2|SEQADV)/
export function toPDB(m) {
  if (!m.atoms?.length) throw Error('No coordinates to export.')
  const lines = [], title = (m.title||'').replace(/[^\x20-\x7e]/g,' ').trim()
  for (const line of m.header) if (line.startsWith('HEADER')) lines.push(line)
  for (let i=0;i<title.length && i<6930;i+=70)
    lines.push('TITLE   '+field(i?1+i/70:'',2)+title.slice(i,i+70))
  if (m.edited) lines.push('REMARK 999 EDITED COORDINATES. SOURCE ANNOTATIONS MAY BE OUT OF DATE.')
  for (const line of m.header) {
    if (line.startsWith('HEADER')) continue
    if (m.edited && staleAnnotation.test(line)) continue
    lines.push(line)
  }
  lines.push(...genSecondary(m))
  let prev = null
  for (const a of m.atoms) {
    const r = m.residues[a.ri]
    if (prev && (prev.segment!==r.segment || (!prev.hetero && prev.chain!==r.chain))) lines.push('TER')
    const atomName = a.element.length===1 && a.name.length<4 && !/^\d/.test(a.name)?' '+a.name:a.name
    const id = writeId(a.serial,5,m.openmmIndices)+' '+field(atomName,4,true)+field(a.altloc,1)+field(r.name,3)+' '+
      field(r.chain,1)+writeId(r.number,4,m.openmmIndices)+field(r.icode,1)
    const record = (r.hetero?'HETATM':'ATOM  ')+id+'   '+
      [a.x,a.y,a.z].map(v=>decimal(v,8,3)).join('')+decimal(a.occupancy??1,6,2)+decimal(a.bfactor??0,6,2)+
      '      '+field(a.segid,4,true)+field(a.element,2)+field(a.charge,2)
    lines.push(record)
    if (a.anisou) lines.push('ANISOU'+id+' '+a.anisou)
    prev = r
  }
  if (prev && !prev.hetero) lines.push('TER')
  const conect = new Map()
  for (const [from,to] of m.conect) {
    if (!conect.has(from)) conect.set(from,[])
    conect.get(from).push(to)
  }
  for (const [from,others] of conect)
    for (let i=0;i<others.length;i+=4) lines.push('CONECT'+[from,...others.slice(i,i+4)].map(v=>writeId(v,5,m.openmmIndices)).join(''))
  return [...lines,'END',''].join('\n')
}

/*
Sidechain coordinates transformed to the local CA frame from the canonical
residue PDB templates in OpenMM PDBFixer 1.7 (github.com/openmm/pdbfixer).
Connectivity derived from those templates. PDBFixer license notice follows.

Portions copyright (c) 2013-2025 Stanford University and the Authors.
Authors: Peter Eastman
Contributors:

Permission is hereby granted, free of charge, to any person obtaining a
copy of this software and associated documentation files (the "Software"),
to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS, CONTRIBUTORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
const templates = {
  ALA: [{"CB":[-0.5578,-0.7548,-1.2116]}, "CA-CB"],
  ARG: [{"CB":[-0.58,-0.8092,-1.179],"CG":[-0.2014,-2.3092,-1.1568],"CD":[-0.8924,-3.0984,-0.0307],"NE":[-0.3177,-4.4492,0.1821],"CZ":[-0.4382,-5.5167,-0.5846],"NH1":[-0.9606,-5.4595,-1.7813],"NH2":[-0.0763,-6.6963,-0.1512]}, "CA-CB CB-CG CD-CG CD-NE CZ-NE CZ-NH1 CZ-NH2"],
  ASN: [{"CB":[-0.5395,-0.7959,-1.2002],"CG":[-2.0535,-0.9349,-1.1915],"OD1":[-2.6348,-1.6211,-0.3702],"ND2":[-2.7418,-0.3066,-2.1115]}, "CA-CB CB-CG CG-OD1 CG-ND2"],
  ASP: [{"CB":[-0.6603,-0.812,-1.1408],"CG":[-0.8593,-0.1053,-2.5001],"OD1":[-0.0934,0.8137,-2.8611],"OD2":[-1.8731,-0.4804,-3.1412]}, "CA-CB CB-CG CG-OD1 CG-OD2"],
  CYS: [{"CB":[-0.5576,-0.8355,-1.1517],"SG":[-2.2969,-1.274,-0.8224]}, "CA-CB CB-SG"],
  GLN: [{"CB":[-0.6002,-0.9237,-1.0884],"CG":[-0.2771,-0.553,-2.537],"CD":[-0.6852,-1.638,-3.5463],"OE1":[-1.7455,-1.5982,-4.1564],"NE2":[0.1373,-2.6434,-3.7661]}, "CA-CB CB-CG CD-CG CD-OE1 CD-NE2"],
  GLU: [{"CB":[-0.5949,-0.777,-1.1962],"CG":[-0.2957,-2.2894,-1.1875],"CD":[-1.001,-3.0881,-2.3046],"OE1":[-0.3329,-3.4003,-3.3288],"OE2":[-2.1851,-3.4618,-2.1325]}, "CA-CB CB-CG CD-CG CD-OE1 CD-OE2"],
  GLY: [{}, ""],
  HIS: [{"CB":[-0.6179,-0.756,-1.1899],"CG":[-2.1278,-0.7754,-1.1354],"ND1":[-2.9668,0.0388,-1.8937],"CE1":[-4.2116,-0.18,-1.4443],"NE2":[-4.1961,-1.0852,-0.4502],"CD2":[-2.8877,-1.4889,-0.2413]}, "CA-CB CB-CG CG-ND1 CE1-ND1 CE1-NE2 CD2-CG CD2-NE2"],
  ILE: [{"CB":[-0.6298,-0.805,-1.1665],"CG2":[-0.0135,-2.2161,-1.2644],"CG1":[-2.1608,-0.915,-1.0063],"CD1":[-2.902,-1.274,-2.2945]}, "CA-CB CB-CG2 CB-CG1 CD1-CG1"],
  LEU: [{"CB":[-0.5241,-0.7882,-1.2203],"CG":[-1.9902,-1.2452,-1.1282],"CD1":[-2.4497,-1.8252,-2.4685],"CD2":[-2.1602,-2.3403,-0.0744]}, "CA-CB CB-CG CD1-CG CD2-CG"],
  LYS: [{"CB":[-0.5234,-0.7479,-1.2474],"CG":[-2.0105,-1.0843,-1.2658],"CD":[-2.3918,-1.6112,-2.6573],"CE":[-3.7525,-2.2931,-2.6589],"NZ":[-3.6241,-3.7634,-2.6471]}, "CA-CB CB-CG CD-CG CD-CE CE-NZ"],
  MET: [{"CB":[-0.5578,-0.8294,-1.1751],"CG":[-2.0687,-1.0733,-1.0416],"SD":[-2.71,-2.4357,-2.0465],"CE":[-2.2772,-1.9051,-3.7293]}, "CA-CB CB-CG CG-SD CE-SD"],
  PHE: [{"CB":[-0.5756,-0.7986,-1.1805],"CG":[-0.319,-2.3077,-1.2258],"CD1":[0.0915,-3.0456,-0.0955],"CE1":[0.2767,-4.4365,-0.1835],"CZ":[0.0549,-5.0985,-1.4044],"CE2":[-0.3711,-4.3703,-2.5217],"CD2":[-0.5528,-2.9884,-2.4364]}, "CA-CB CB-CG CD1-CG CD1-CE1 CE1-CZ CE2-CZ CD2-CG CD2-CE2"],
  PRO: [{"CD":[-1.5823,1.3968,-1.1145],"CG":[-1.8961,-0.0521,-1.4717],"CB":[-0.5625,-0.7474,-1.2077]}, "CD-N CD-CG CB-CG CA-CB"],
  SER: [{"CB":[-0.4879,-0.84,-1.1864],"OG":[-1.8955,-0.9997,-1.1935]}, "CA-CB CB-OG"],
  THR: [{"CB":[-0.5584,-0.8146,-1.176],"CG2":[-0.1107,-2.2693,-1.1867],"OG1":[-1.9621,-0.8721,-1.0856]}, "CA-CB CB-CG2 CB-OG1"],
  TRP: [{"CB":[-0.5855,-0.8174,-1.1645],"CG":[0.0043,-2.1893,-1.2756],"CD1":[-0.4477,-3.3104,-0.6727],"NE1":[0.4075,-4.3519,-0.961],"CE2":[1.4627,-3.9523,-1.7473],"CZ2":[2.5797,-4.6264,-2.2599],"CH2":[3.5081,-3.903,-3.0329],"CZ3":[3.2521,-2.5685,-3.363],"CE3":[2.0944,-1.9256,-2.8844],"CD2":[1.1997,-2.585,-2.0257]}, "CA-CB CB-CG CD1-CG CD1-NE1 CE2-NE1 CE2-CZ2 CH2-CZ2 CH2-CZ3 CE3-CZ3 CD2-CG CD2-CE2 CD2-CE3"],
  TYR: [{"CB":[-0.5446,-0.8043,-1.1961],"CG":[-2.0589,-0.8417,-1.193],"CD1":[-2.7928,-0.0256,-2.0866],"CE1":[-4.1846,0.0885,-1.9304],"CZ":[-4.8363,-0.5949,-0.8845],"OH":[-6.1569,-0.4117,-0.6414],"CE2":[-4.1212,-1.4694,-0.0442],"CD2":[-2.7293,-1.5835,-0.2004]}, "CA-CB CB-CG CD1-CG CD1-CE1 CE1-CZ CZ-OH CE2-CZ CD2-CG CD2-CE2"],
  VAL: [{"CB":[-0.5845,-0.8625,-1.1371],"CG1":[0.1222,-2.2136,-1.3064],"CG2":[-2.068,-1.1622,-0.8902]}, "CA-CB CB-CG1 CB-CG2"],
}

