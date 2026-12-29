import {sourceMetadata} from './inspection-model.js'
import {toPDB} from './model.js'
import {nearBox} from './dock-context.js'

// Only use complete REMARK 350 operations in the original Cartesian frame.
// Do not substitute crystal symmetry or guess an assembly from proximity.
const moved=(a,op)=>{
  const e=op.matrix.elements
  return {x:a.x*e[0]+a.y*e[3]+a.z*e[6]+op.t.x,
          y:a.x*e[1]+a.y*e[4]+a.z*e[7]+op.t.y,
          z:a.x*e[2]+a.y*e[5]+a.z*e[8]+op.t.z}
}
const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const unavailable=reason=>({units:[],reason})
export function assemblySource(doc){
  if(doc.input?.kind!=='pdb')return unavailable('No PDB assembly check. Open deposited assembly coordinates to check other partners.')
  const m=doc.model
  const header=m.header.filter(line=>line.startsWith('REMARK 350'))
  if(!header.some(l=>l.includes('BIOMT1')))return unavailable('No PDB assembly operators. Additional partners cannot be ruled out.')
  if(m.edited||doc.cursor!==0||m.header.some(l=>l.startsWith('REMARK 999 EDITED')))
    return unavailable('Check the original coordinates for biological assembly partners. Edited models can have stale operations.')
  if(header.some(line=>/BIOMOLECULE:/.test(line)&&!/BIOMOLECULE:\s*\d+\s*$/.test(line)))
    return unavailable('Complex assembly definitions. Open the deposited assembly instead.')
  const text=header.join('\n').replace(/IN ADDITION APPLY THE FOLLOWING TO CHAINS/g,'APPLY THE FOLLOWING TO CHAINS')
  const {assembly}=sourceMetadata({...doc,input:{kind:'pdb',text}})
  if(!assembly.length||assembly.length*3!==header.filter(l=>/^REMARK 350\s+BIOMT\d/.test(l)).length)
    return unavailable('Incomplete or unsupported PDB assembly operations. Open the deposited assembly instead.')
  if(assembly.length>384||assembly.length*m.atoms.length>6e6)
    return unavailable('Too many assembly operations for local review. Open the deposited assembly instead.')
  const known=new Set(m.residues.map(r=>r.chain)),units=new Map()
  for(const op of assembly){
    const {matrix,t,unit}=op
    if(!unit||!op.chains.length||Math.abs(matrix.determinant()-1)>.001)
      return unavailable('Invalid PDB assembly operation. Open the deposited assembly instead.')
    const identity=matrix.elements.every((x,i)=>Math.abs(x-(i%4?0:1))<.00001)&&t.length()<.0001
    if(!units.has(unit))units.set(unit,new Map())
    const copies=units.get(unit)
    const key=JSON.stringify([...matrix.elements,...t.toArray()])
    if(!copies.has(key))copies.set(key,{op,identity,chains:new Set()})
    const copy=copies.get(key)
    for(const c of op.chains){
      const chain=c==='NULL'?'':c
      if(!known.has(chain)||copy.chains.has(chain))
        return unavailable('Missing or repeated chain in the assembly instructions. Load a complete deposited assembly.')
      copy.chains.add(chain)
    }
  }
  return {units:[...units].map(([unit,copies])=>({unit,copies:[...copies.values()]}))}
}

export function assembliesAt(m,source,chains,grid) {
  if(source.reason)return source
  const units=[]
  for(const {unit,copies} of source.units){
    const origin=copies.find(c=>c.identity&&chains.some(id=>c.chains.has(id)))
    if(!origin)continue
    const nearby=[]
    for(const {op,identity,chains:ids} of copies){
      if(identity)continue
      const hits=new Set()
      for(const r of m.residues){
        if(r.hetero||!ids.has(r.chain)||hits.has(r.chain))continue
        if(r.atoms.some(i=>{
          const a=m.atoms[i]
          return a.occupancy>0&&!['H','D','T'].includes(a.element)&&nearBox(moved(a,op),grid)
        }))hits.add(r.chain)
      }
      for(const id of hits)nearby.push((id||'blank')+' × '+op.id)
    }
    units.push({unit,copies,nearby,origin:[...origin.chains]})
  }
  return units.length?{units}:unavailable('No identity operator on a selected chain. Check the deposited assembly and coordinate frame.')
}

export function assemblyPDB(m,unit) {
  if(!unit?.copies?.some(x=>x.identity))throw Error('Choose a supported assembly first.')
  if(m.header.some(l=>/^(LINK  |MODRES)/.test(l))||m.warnings.some(w=>/SSBOND|links remain/.test(w)))
    throw Error('Linked or modified components need a curated assembly. Open the deposited assembly instead.')
  const out={header:[],atoms:[],residues:[],conect:[],title:'Biological assembly '+unit.unit+' from REMARK 350'}
  const reserve=new Set(unit.copies.filter(c=>c.identity).flatMap(c=>[...c.chains]))
  let bridges=0,segment=0
  for(const {identity,chains,op} of unit.copies){
    const ids=new Map(),serials=new Map()
    for(const id of chains) {
      const next=identity?id:[...letters].find(c=>!reserve.has(c))
      if(next==null)throw Error('Assembly exceeds the PDB chain limit.')
      ids.set(id,next)
      reserve.add(next)
      out.header.push('REMARK 981 ASSEMBLY '+unit.unit+' BIOMT '+op.id+' CHAIN '+(id||'NULL')+' TO '+(next||'NULL'))
    }
    let previous
    for(const r of m.residues){
      if(!ids.has(r.chain))continue
      if(!previous||previous.segment!==r.segment||previous.chain!==r.chain)segment++
      previous=r
      const ri=out.residues.length
      out.residues.push({...r,chain:ids.get(r.chain),segment})
      for(const i of r.atoms){
        const a=m.atoms[i],serial=out.atoms.length+1
        if(serial>99999)throw Error('Assembly exceeds the PDB atom limit.')
        serials.set(a.serial,serial)
        out.atoms.push({...a,...moved(a,op),serial,ri,anisou:undefined})
      }
    }
    for(const [a,b] of m.conect){
      if(serials.has(a)!==serials.has(b))throw Error('A bond crosses the assembly boundary. Open the deposited assembly.')
      if(serials.has(a))out.conect.push([serials.get(a),serials.get(b)])
    }
    for(const s of m.header){
      if(!s.startsWith('SSBOND'))continue
      const [a,b]=[15,29].map(i=>s.slice(i,i+1).trim())
      if(!ids.has(a)&&!ids.has(b))continue
      if(!ids.has(a)||!ids.has(b)||++bridges>999||[59,66].some(i=>!['','1555'].includes(s.slice(i,i+6).trim())))
        throw Error('Unsupported disulfide in the assembly. Open the deposited assembly.')
      out.header.push('SSBOND '+String(bridges).padStart(3)+s.slice(10,15)+(ids.get(a)||' ')+s.slice(16,29)+(ids.get(b)||' ')+s.slice(30))
    }
  }
  const chains=[...new Set(out.residues.filter(r=>!r.hetero).map(r=>r.chain))]
  if(!chains.length||chains.length>62)throw Error('Choose a biological assembly with 1–62 protein chains.')
  return {text:toPDB(out),chains}
}
