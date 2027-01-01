import {chainInfo} from './chain-names.js'
import {contactsFor} from './pockets.js'
const clean=s=>String(s??'').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim()
const code=s=>clean(s).replace(/[^\w.-]/g,'').slice(0,16)
const site=r=>(code(r.chain)||'_')+':'+r.number+code(r.icode)
const key=r=>site(r)+' '+code(r.name)
const cache=new WeakMap()
function inventory(d){
  const m=d.model
  if(cache.has(m))return cache.get(m)
  const components=[],chains=new Map()
  let water=0,polymer=0
  m.residues.forEach((r,ri)=>{
    if(r.hetero){
      if(/^(HOH|WAT|DOD|H2O)$/i.test(r.name)){water++;return}
      const count=r.atoms.filter(i=>!['H','D','T'].includes(m.atoms[i].element)).length
      components.push({ri,id:code(r.name),address:site(r),count})
      return
    }
    polymer++
    if(!chains.has(r.chain))chains.set(r.chain,{first:r,last:r,count:0})
    const group=chains.get(r.chain)
    group.last=r
    group.count++
  })
  const header=m.header||[]
  const lines=kind=>clean(header.filter(s=>s.startsWith(kind)).map(s=>s.slice(10).trim()).join(' '))
  const head=header.find(s=>s.startsWith('HEADER'))||''
  const scalar=tag=>d.original.model.archive?.[tag]?.join(' / ')
  const id=[head.slice(62,66).trim(),scalar('entry.id'),d.source?.match(/\bPDB\s+(\d\w{3})\b/i)?.[1]].find(x=>/^[0-9][a-z0-9]{3}$/i.test(x||''))?.toUpperCase()
  const fields=lines('COMPND')+'; '+lines('SOURCE')
  const extract=label=>[...new Set([...fields.matchAll(new RegExp('\\b'+label+':\\s*([^;]+)','g'))].map(m=>m[1]))].join(' / ')
  const info=[]
  if(id){
    info.push('Source PDB '+id,clean(m.title).slice(0,400),head.slice(10,50).trim())
    for(const [name,value] of [
      ['Molecules',extract('MOLECULE')||scalar('entity.pdbx_description')],
      ['Organism',extract('ORGANISM_SCIENTIFIC')||scalar('entity_src_gen.pdbx_gene_src_scientific_name')||scalar('entity_src_nat.pdbx_organism_scientific')],
      ['Genes',extract('GENE')],['Method',lines('EXPDTA')||scalar('exptl.method')],
      ['Resolution Å',header.find(s=>s.startsWith('REMARK   2 RESOLUTION.'))?.match(/(\d+\.\d+)\s+ANGSTROM/)?.[1]||scalar('refine.ls_d_res_high')||scalar('em_3d_reconstruction.resolution')]]){
      if(value)info.push(name+' '+clean(value).slice(0,360))
    }
    for(const entry of lines('COMPND').split(/\bMOL_ID:\s*\d+;/).slice(1,33)){
      const molecule=entry.match(/\bMOLECULE:\s*([^;]+)/)?.[1]
      const members=entry.match(/\bCHAIN:\s*([^;]+)/)?.[1]
      if(molecule&&members)info.push(('Deposited chains '+members+' · '+molecule).slice(0,270))
    }
  }else info.push(d.input.kind==='sequence'?'Local idealized '+d.input.shape+' peptide':'Local '+d.input.kind.toUpperCase()+' structure without PDB accession')
  const data={components,chains,water,polymer,info:info.filter(Boolean),id}
  cache.set(m,data)
  return data
}
export function structureFacts(doc){
  const {chains,components,water,polymer,info}=inventory(doc)
  const {options:o,model:m}=doc
  const facts=[...info,'Current model r'+doc.cursor+' · '+polymer+' polymer residues, '+components.length+' other components, '+water+' waters.']
  if(components.length)facts.push('Nonwater heterogens (component, address, heavy atoms) '+components.slice(0,50).map(c=>c.id+' '+c.address+' '+c.count).join(', ').slice(0,960))
  for(const [chain,{first,last,count}] of chains)facts.push('Chain '+(code(chain)||'_')+' · '+code(doc.roles[chain]?.role||'polymer')+' · '+count+' residues · '+first.number+code(first.icode)+'…'+last.number+code(last.icode))
  for(const id of new Set([...chains.keys(),...components.map(c=>m.residues[c.ri].chain),...Object.keys(doc.chainNames||{})])){
    const {custom,deposited}=chainInfo(doc,id)
    if(custom||deposited)facts.push('Chain ID '+(code(id)||'blank')+(custom?' · display name '+JSON.stringify(custom):'')+(deposited?' · deposited name '+JSON.stringify(deposited):''))
  }
  const selected=o.marked.length?o.marked:o.selected>=0?[o.selected]:[]
  facts.splice(1,0,selected.length===m.residues.length?'All sites selected. The active edit target is only one member.':selected.length?'Selected '+selected.length+' sites · '+selected.slice(0,32).map(i=>key(m.residues[i])).join(', '):'Nothing selected. Use the whole model for an overview.')
  if(doc.cursor)facts.splice(2,0,'Source annotations describe the starting model. Current revision may differ.')
  return facts
}
export function directSelection(doc,command,value=''){
  const {model:m,options:o}=doc
  if(command==='select-sites'){
    const labels=[...new Set(value.split(/[,\s]+/).filter(Boolean))]
    if(!labels.length||labels.length>32)throw Error('Specify 1–32 addresses, for example A:12,B:15.')
    const sites=labels.map(s=>{
      const matches=m.residues.flatMap((r,i)=>site(r)===s?[i]:[])
      if(matches.length!==1)throw Error('Expected one exact site for '+s+'. Check chain and insertion code.')
      return matches[0]
    })
    return {sites,detail:'Selected '+sites.map(i=>key(m.residues[i])).join(', ')}
  }
  const {components,chains}=inventory(doc)
  const token=value.trim()||'auto'
  let choices
  if(token.toLowerCase()==='auto'){
    const active=components.filter(c=>!o.marked.length&&c.ri===o.selected)
    choices=active.length?active:components.filter(c=>c.count>=8)
    if(!choices.length&&components.length===1)choices=components
  }else choices=components.filter(c=>c.id===token.toUpperCase()||c.address===token)
  if(choices.length!==1){
    const list=(choices.length?choices:components).slice(0,9).map(c=>c.id+' '+c.address).join(', ')
    throw Error(list?'Choose a single ligand address from '+list+'.':'No bound nonwater component. Choose a residue or provide a ligand.')
  }
  const ligand=choices[0],contacts=contactsFor(m,[ligand.ri],4,{chains:[...chains.keys()]})
  if(!contacts.length)throw Error('No occupied protein heavy atoms within 4 Å of '+ligand.address+'.')
  const sites=contacts.map(c=>c.ri).reverse()
  return {sites,ligand:ligand.ri,detail:ligand.id+' '+ligand.address+' · '+contacts.length+' protein sites within 4 Å. Nearest heavy atoms (Å) '+
    contacts.slice(0,32).map(c=>key(m.residues[c.ri])+' '+c.distance.toFixed(2)).join(', ')+'. Geometric contacts only. Binding importance remains unmeasured.'}
}
