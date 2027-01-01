import {csv} from './reports.js'
import {importSeries} from './series-model.js'

export function groupInput(rows,coreText,selectedPair=0){
  const cores=coreText.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  if(!cores.length||cores.length>4||new Set(cores).size!==cores.length)
    throw Error('Enter one to four distinct cores, one SMILES per line.')
  if(!rows.length||rows.length>32)throw Error('Choose between 1 and 32 records for comparison.')
  return {cores,records:rows.map(({id,name,source,text})=>({id,name,source,text})),selectedPair}
}
export function groupText(text){
  return importSeries({text,name:'Pasted collection'})
}
export function fragmentInput(text,method,cuts=[],previous=null,draft=null){
  if(!text.trim())throw Error('Select a compound or paste SMILES, MOL or SDF.')
  if(!['manual','brics','recap'].includes(method))throw Error('Select a fragmentation method.')
  const params={text,method,cuts:method==='manual'?[...cuts]:[]}
  if(params.cuts.length>12||new Set(params.cuts).size!==params.cuts.length||params.cuts.some(n=>!Number.isInteger(n)||n<0))
    throw Error('Choose up to 12 distinct bonds.')
  if(draft){
    if(!previous?.sourceKey||!previous.joined||method==='recap'||previous.method!==method||
        !draft.length||draft.length!==previous.pieces.length||draft.some(s=>!s.trim())||
        (method==='manual'&&String(previous.cuts)!==String(params.cuts)))throw Error('Check the cut positions and supply one complete mapped fragment per field.')
    params.sourceKey=previous.sourceKey
    params.pieces=draft.map(s=>s.trim())
  }
  return params
}
export function copyText(analysis,rowIndex){
  if(!analysis)return ''
  if(analysis.rows){
    const r=analysis.rows[rowIndex]
    return r?.status==='matched'&&r.verified?r.rebuilt||'':''
  }
  return analysis.joined?.verified?analysis.joined.smiles:''
}
const numbered=atoms=>(atoms||[]).map(x=>x+1).join(' ')
export function reviewCSV(data){
  if(data.rows)return csv([
    ['Name','ID','Source','Status','Reason','Original SMILES','Core number','All matching cores','Placements','Labeled core',...data.labels,'Rebuilt SMILES','Verified','RDKit'],
    ...data.rows.map(r=>[r.name,r.id,r.source,r.status,r.reason,r.smiles,r.coreIndex>=0?r.coreIndex+1:'',numbered(r.coreMatches),r.mappingCount,r.core,
      ...data.labels.map(l=>r.groups?.[l]),r.rebuilt,!!r.verified,data.rdkit])])
  return csv([['Piece','Mapped SMILES','Original atoms (1-based)','Labels','Modified','Method','Cut bonds (1-based)','Parent SMILES','Source SHA-256','Joined SMILES','Identical','RDKit'],
    ...data.pieces.map(p=>[p.id,p.smiles,numbered(p.atoms),p.labels.join(' '),p.edited,data.method,numbered(data.cuts),
      data.smiles,data.sourceKey,data.joined?.smiles,data.joined?.identical,data.rdkit])])
}
export function pairCSV(data){
  return csv([['Left ID','Left name','Right ID','Right name','Changed position','Left group','Right group','Left atoms (1-based)','Right atoms (1-based)','RDKit'],
    ...data.pairs.map(p=>{
      const l=data.rows[p.left],r=data.rows[p.right]
      return [l.id,l.name,r.id,r.name,p.label,l.groups[p.label],r.groups[p.label],numbered(p.leftAtoms),numbered(p.rightAtoms),data.rdkit]
    })])
}
// Export only single-ended branches of the displayed core. Repeated
// choices keep distinct row IDs so downstream deduplication remains auditable.
export function siteCatalog(data,core){
  const labels=s=>Array.from((s||'').matchAll(/\[\*:(\d+)\]/g),m=>Number(m[1]))
  const needed=labels(core)
  if(needed.length<2||needed.length>4||new Set(needed).size!==needed.length)return null
  const choices=[]
  function accept(smiles,id){
    const sites=labels(smiles)
    if(sites.length!==1||!needed.includes(sites[0])||smiles.includes('.')||smiles.includes('[H]'))return false
    choices.push([sites[0],id,smiles]);return true
  }
  if(data.rows){
    for(const [i,r] of data.rows.entries()){
      if(!r.verified||r.core!==core)continue
      const groups=Object.entries(r.groups)
      if(groups.length!==needed.length||!groups.every(([k,v])=>accept(v,'row'+(i+1)+'-'+k)))return null
    }
  }else if(data.joined?.verified){
    for(const p of data.pieces){
      if(p.smiles===core)continue
      if(!accept(p.smiles,p.id))return null
    }
  }
  if(!needed.every(site=>choices.some(c=>c[0]===site)))return null
  return csv([['site','id','smiles'],...choices])
}
export function makeReport(input,data,origin){
  const {svg,leftSvg,rightSvg,pieces,bonds,...clean}=data
  if(pieces)clean.pieces=pieces.map(({svg,...p})=>p)
  if(bonds)clean.bonds=bonds.map(({midpoint,...b})=>b)
  return {format:'ps-fragment-review/1',indexing:'Atom, bond and row indices are zero-based, attachment labels start at one.',
    origin,input,analysis:clean,scope:'Local graph review. A verified rebuild does not establish synthetic feasibility, activity or binding.'}
}
