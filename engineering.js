import {csv} from './reports.js'
import {chi1Angle} from './packing.js'
import {defineRegions,schemeNames} from './antibody-regions.js'

const polymer=(model,id)=>model.residues.filter(r=>!r.hetero&&r.chain===id)
const position=r=>String(r.number)+(r.icode||'')
export function sequences(model) {
  const data=new Map()
  for(const r of model.residues) if(!r.hetero) {
    if(!data.has(r.chain)) data.set(r.chain,[])
    data.get(r.chain).push(r.name.length===3&&!r.stereo?r.letter:'X')
  }
  return [...data].map(([id,letters])=>({id,sequence:letters.join('')}))
}
export function mapNumbering(model,reply){
  const rows=[]
  for(const chain of reply.chains){
    if(!chain.ok) {rows.push(chain);continue}
    const rr=polymer(model,chain.id)
    if(!['Light','Heavy'].includes(chain.role)||!chain.positions?.length) throw Error('Unexpected antibody chain.')
    const occupied=new Set()
    const positions=chain.positions.map(p=>{
      if(!Number.isInteger(p.index)||!rr[p.index]||occupied.has(p.index)||!/^([1-9]\d{0,2})[A-Z]*$/.test(p.imgt))
        throw Error('Numbering does not match the selected chain.')
      occupied.add(p.index)
      return {...p,author:position(rr[p.index]),letter:rr[p.index].letter}
    })
    const cdrs=chain.cdrs.map(c=>{
      if(!occupied.has(c.start)||!occupied.has(c.end)) throw Error('Invalid CDR endpoints.')
      return {name:c.name,start:position(rr[c.start]),end:position(rr[c.end])}
    })
    const row={...chain,cdrs,positions,version:reply.version}
    if(cdrs.length===3){
      const verified=defineRegions(row)
      if(cdrs.some((c,i)=>['name','start','end'].some(k=>c[k]!==verified.cdrs[i][k])))
        throw Error('IMGT loop boundaries disagree with the returned numbering.')
      rows.push(verified)
    }else rows.push(row) // Earlier saved partial-domain results.
  }
  return rows
}
export function numberingCSV(rows) {
  return csv([['chain','role','author_position','amino_acid','IMGT','Kabat','Chothia','IMGT_region','ANARCII_version',
      'CDR_definition','selected_region','display_scheme','display_position'],
    ...rows.filter(r=>r.ok).flatMap(r=>{
      const imgt=r.definition&&r.definition!=='imgt'?defineRegions(r).positions:r.positions
      return r.positions.map((p,i)=>[r.id,r.role,p.author,p.letter,p.imgt,p.kabat,p.chothia,imgt[i].region,r.version,
        schemeNames[r.definition||'imgt'],p.region,schemeNames[r.display||'author'],p.displayLabel||p.author])
    })])
}
export function applyRelaxation(model,edit) {
  const {ri,positions,before,after}=edit
  const r=model.residues[ri]
  if(!r||r.hetero||!positions||!Number.isFinite(before)||!Number.isFinite(after)||after>before+.001)
    throw Error('Invalid relaxation result.')
  const side=new Set(r.atoms.filter(i=>!['CA','C','N','O','OXT'].includes(model.atoms[i].name)))
  if(!side.size||side.size!==Object.keys(positions).length) throw Error('Incomplete heavy atom mapping.')
  const atoms=model.atoms.map((a,i)=>{
    if(!side.has(i))return a
    const p=positions[a.name]
    if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||
       Math.hypot(p[0]-a.x,p[1]-a.y,p[2]-a.z)>8)
      throw Error('Unexpected site or large displacement. Check the starting structure.')
    return {...a,x:p[0],y:p[1],z:p[2],anisou:null}
  })
  for(const [i,j] of model.bonds) if(side.has(i)||side.has(j)){
    const a=atoms[i],b=atoms[j],d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
    if(d<1.1||d>2.2) throw Error('Unreasonable bond after relaxation.')
  }
  const out={...model,atoms,residues:model.residues.slice(),edited:true}
  out.residues[ri]={...r,chi1:chi1Angle(out,ri),rotamer:null}
  return out
}
