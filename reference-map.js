import {AA} from './model.js'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const label=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/
const chainCode=/^[A-Za-z0-9]?$/
const standard=/^[ACDEFGHIKLMNPQRSTVWY]{2,9999}$/
const matches=(pattern,value)=>typeof value==='string'&&pattern.test(value)
const fields=['ri','chain','number','icode','segment','offset']

// This is also the complete field list allowed on an incoming reference.
// Never spread an untrusted object onto the structure or into a queue request.
export function validateReference(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.version!==1)
    throw Error('Expected a version 1 observation reference.')
  const {version,projectId,observationId,referenceId,accession,isoform,sequence,position,residue}=raw
  const ids=[projectId,observationId,referenceId]
  if(!ids.every(id=>matches(uuid,id))||new Set(ids).size!==3)
    throw Error('Check the project, observation and reference IDs.')
  if(!matches(label,accession)||!matches(label,isoform))
    throw Error('Specify both the reference accession and isoform.')
  if(!matches(standard,sequence))
    throw Error('Use a reference sequence of 2–9,999 standard uppercase amino acids.')
  if(!Number.isInteger(position)||position<1||position>sequence.length||residue!==sequence[position-1])
    throw Error('The reference position and residue do not agree with the sequence.')
  return {version,projectId,observationId,referenceId,accession,isoform,sequence,position,residue}
}

export async function sequenceHash(ref){
  const {sequence}=validateReference(ref)
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sequence))
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
}

// Author indices may jump, repeat with insertion codes, start at zero or run
// backwards. Walk the coordinate records in order. Never align across a TER,
// chain change or non-protein record, or silently delete an unknown residue.
const amino=r=>Object.hasOwn(AA,r.letter)&&AA[r.letter]===r.name&&!r.stereo?r.letter:'X'
function* segments(residues){
  let start=0
  while(start<residues.length){
    const first=residues[start]
    if(first.hetero){start++;continue}
    let end=start+1
    const letters=[amino(first)]
    while(end<residues.length){
      const r=residues[end]
      if(r.hetero||r.segment!==first.segment||r.chain!==first.chain)break
      letters.push(amino(r))
      end++
    }
    if(letters.length>=2)yield {start,sequence:letters.join('')}
    start=end
  }
}

// Align the entire shorter sequence exactly. An offset is the reference
// index minus the segment-local index, with both indices zero based.
// Keep overlapping repeats. A short fragment may have several placements.
function* offsets(observed,reference,position){
  const fragment=observed.length<=reference.length
  const [shorter,longer]=fragment?[observed,reference]:[reference,observed]
  const min=fragment?Math.max(0,position-observed.length):0
  const max=fragment?position-1:observed.length-reference.length
  for(let i=longer.indexOf(shorter,min);i!==-1&&i<=max;i=longer.indexOf(shorter,i+1))
    yield fragment?i:0-i
}

const address=r=>JSON.stringify([r.chain,r.number,r.icode])
// A coordinate gap can hide a deletion, even when a repeated motif gives
// an apparent exact match. Prefix counts let us check each overlap in O(1).
function breaks(m,start,size){
  const counts=new Uint32Array(size)
  const atom=(i,name)=>m.atoms[m.residues[start+i].atoms.find(k=>m.atoms[k]?.name===name)]
  for(let i=1;i<size;i++){
    const c=atom(i-1,'C'),n=atom(i,'N')
    const d=c&&n&&Math.hypot(c.x-n.x,c.y-n.y,c.z-n.z)
    counts[i]=counts[i-1]+(d>=1&&d<=1.85?0:1)
  }
  return counts
}
function usable(m,ri){
  const r=m.residues[ri]
  if(!matches(chainCode,r.chain)||!matches(chainCode,r.icode)||
      !Number.isInteger(r.number)||r.number< -999||r.number>9999||
      !Number.isInteger(r.segment)||r.segment<0)return false
  const seen=new Set()
  for(const i of r.atoms){
    const a=m.atoms[i]
    if(!a||a.ri!==ri||a.altloc||seen.has(a.name)||
        ![a.x,a.y,a.z,a.occupancy??1].every(Number.isFinite)||
        Number((a.occupancy??1).toFixed(2))<=0)return false
    seen.add(a.name)
  }
  return ['N','CA','C','O'].every(key=>seen.has(key))
}

// Retain in-memory provenance separately. Only the six public site fields
// belong to the candidate. A saved link must recheck its own reference and
// coordinate digests and resolve a fresh candidate after reopening.
const provenance=new WeakMap()
export function candidates(m,ref){
  const reference=validateReference(ref)
  if(m.warnings?.some(s=>s.startsWith('Missing author IDs were replaced')))
    throw Error('The mmCIF file lacks author identifiers. Load a structure with complete author IDs.')
  const counts=new Map()
  for(const r of m.residues){
    if(r.hetero)continue
    const key=address(r)
    counts.set(key,(counts.get(key)||0)+1)
  }
  const result=[]
  for(const {start,sequence} of segments(m.residues)){
    let gaps
    for(const offset of offsets(sequence,reference.sequence,reference.position)){
      gaps??=breaks(m,start,sequence.length)
      const first=Math.max(0,-offset),last=Math.min(sequence.length,reference.sequence.length-offset)-1
      if(gaps[first]!==gaps[last])continue
      const ri=start+reference.position-1-offset
      const r=m.residues[ri]
      // An inspection identifies a site by chain, author number and insertion
      // code. Even a unique sequence cannot disambiguate a duplicate address.
      if(counts.get(address(r))!==1||r.letter!==reference.residue||!usable(m,ri))continue
      const {chain,number,icode,segment}=r
      const candidate=Object.freeze({ri,chain,number,icode,segment,offset})
      provenance.set(candidate,{reference,sequence})
      result.push(candidate)
    }
  }
  return result
}

export function verifyMapping(m,ref,chosen){
  if(!chosen)throw Error('Select a chain and author residue explicitly.')
  const reference=validateReference(ref)
  const previous=provenance.get(chosen)
  if(previous&&Object.keys(reference).some(k=>reference[k]!==previous.reference[k]))
    throw Error('The reference sequence, isoform or observation changed. Review the mapping again.')
  const site=candidates(m,reference).find(row=>fields.every(k=>row[k]===chosen[k]))
  if(!site||previous&&provenance.get(site).sequence!==previous.sequence)
    throw Error('The structure sequence or residue address changed. Review the mapping again.')
  return site
}
