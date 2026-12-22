import {proteinChains,proteinPDB} from './dock-model.js'
import {csv} from './reports.js'

export const siteID=r=>r.chain+':'+r.number+(r.icode||'')
export function siteList(text) {return text.trim().split(/[\s,]+/).filter(Boolean)}
export function rolesForDocking(doc) {
  const chains=proteinChains(doc.model)
  const role=c=>doc.roles[c]?.role
  const antibody=chains.some(c=>['Heavy','Light'].includes(role(c)))
  const mobile=chains.filter(c=>['Antigen','Peptide'].includes(role(c)))
  if(!mobile.length&&chains.length>1)mobile.push(chains.at(-1))
  return {kind:antibody?'antibody':mobile.some(c=>role(c)==='Peptide')?'peptide':'protein',
    groups:chains.map(c=>({chain:c,role:role(c)||'Protein',group:mobile.includes(c)?'mobile':'fixed'}))}
}

export function coordinates(model,s,p) {
  const active=new Set([...s.fixed,...s.mobile])
  if(s.mobile.some(c=>s.fixed.includes(c))||!s.mobile.length||!s.fixed.length)
    throw Error('Choose one or more distinct chains on each side.')
  const rotation=p.rotation,t=p.translation
  if(![rotation?.[0],rotation?.[1],rotation?.[2],t].every(v=>v?.length===3&&v.every(Number.isFinite)))
    throw Error('Missing pose coordinates.')
  const [a,b,c]=rotation
  const determinant=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0])
  if(Math.abs(determinant-1)>1e-5||rotation.some(row=>Math.abs(Math.hypot(...row)-1)>1e-5))
    throw Error('Invalid rigid-body rotation.')
  const atoms=model.atoms.map(atom=>{
    const r=model.residues[atom.ri]
    if(r.hetero||!active.has(r.chain)||!s.mobile.includes(r.chain))return atom
    const [x,y,z]=rotation.map(([a,b,c],i)=>a*atom.x+b*atom.y+c*atom.z+t[i])
    return {...atom,x,y,z,anisou:undefined}
  })
  return {...model,atoms,edited:true}
}

export function partnerPDB(m,s,id,rank) {
  const chains=[...s.fixed,...s.mobile]
  if(new Set(chains).size!==chains.length)throw Error('Assign each protein chain to one group.')
  const remark='REMARK 900 DESIGNER PARTNER DOCKING '+String(id).replace(/[^a-z0-9-]/gi,'').slice(0,38)+' POSE '+Number(rank)
  return proteinPDB([{model:m,chains:new Map(chains.map(c=>[c,c])),moving:s.mobile}],remark)
}

// Create a fresh coordinate model so source tabs retain their identity and annotations.
export function combinePartners(fixed,mobile) {
  const used=new Set(),ids='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const parts=[],groups=[]
  for(const model of [fixed,mobile]){
    if(model.header.some(l=>/^(LINK  |MODRES)/.test(l))||
      model.bonds.some(([a,b])=>model.residues[model.atoms[a].ri].hetero!==model.residues[model.atoms[b].ri].hetero))
      throw Error('Resolve modified residues or linked components before combining these structures.')
    const map=new Map()
    for(const chain of proteinChains(model)) {
      const next=chain&&!used.has(chain)&&ids.includes(chain)?chain:[...ids].find(c=>!used.has(c))
      if(!next)throw Error('The combined model exceeds 62 chain IDs.')
      used.add(next)
      map.set(chain,next)
    }
    if(!map.size)throw Error('Both tabs need at least one protein chain.')
    groups.push([...map.values()])
    parts.push({model,chains:map})
  }
  return {pdb:proteinPDB(parts),groups}
}

export function partnerCSV(job) {
  const s=job.settings
  return csv([['task','method','seed','samples','fixed','mobile','rank','fit_score','contacts_5A','pairs_under_2.2A','restraint_violations','mobile_CA_rmsd_A','input_contacts_retained','rotation_row_major','translation_A'],
    ...[job.result.start,...job.result.poses].map((p,i)=>[job.id,s.mode,s.seed,s.samples,s.fixed.join(','),s.mobile.join(','),i?p.rank:'start',p.score,p.contacts,p.clashes,p.violations,p.rmsd,p.fnat,p.rotation.flat().join(' '),p.translation.join(' ')])])
}
