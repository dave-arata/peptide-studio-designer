// Keep project data local. A shortcut sends only its displayed public identifier
// or a generic search term and only when someone explicitly selects it.
const entry=/^(?:[1-9][A-Z0-9]{3}|PDB_[A-Z0-9]{8})$/
const standard=/^(?:HOH|DOD|WAT|H2O|NA|CA|K|CL|MG|SO4|PO4|EDO|GOL|PEG|ZN|MN|CU|BR|I|DMS|MSE)$/
const terms={component:'Component',gene:'Gene',accession:'UniProt',id:'PDB'}
export function relatedTerms(hit){
  const out=[]
  for(const [field,values] of [['accession',hit.accessions],['gene',hit.genes],['component',hit.ligands]]){
    for(const term of (values||[]).slice(0,12)){
      if(typeof term!=='string'||!term.trim()||term.length>35)continue
      out.push({field,query:term,label:terms[field]+' '+term})
    }
  }
  return out
}
export function projectTerms(doc) {
  const residues=doc?.model?.residues||[]
  if(!residues.length)return []
  const selected=residues[doc.options?.selected]
  const headers=doc.model.header||[]
  const refs=headers.filter(x=>x.startsWith('DBREF ')).map(x=>({
    chain:x.slice(12,13).trim(),kind:x.slice(26,32).trim(),id:x.slice(33,41).trim()
  })).filter(x=>x.kind==='UNP'&&/^[A-Z0-9]{6,10}$/.test(x.id))
  refs.sort((a,b)=>Number(b.chain===selected?.chain)-Number(a.chain===selected?.chain))
  const accessions=[...new Set(refs.map(x=>x.id))].slice(0,2)
  const compounds=residues.filter(r=>r.hetero&&!standard.test(r.name)&&/^[A-Z0-9]{2,5}$/.test(r.name))
    .sort((a,b)=>Number(b===selected)-Number(a===selected)||(b.atoms?.length||0)-(a.atoms?.length||0))
  const ligands=[...new Set(compounds.map(r=>r.name))].slice(0,2)
  const out=relatedTerms({accessions,ligands})
  const code=headers.find(x=>x.startsWith('HEADER'))?.slice(62,66).trim().toUpperCase()
    ||/^RCSB PDB (\w+)$/i.exec(doc.source||'')?.[1]?.toUpperCase()
  if(code&&entry.test(code))out.unshift({field:'id',query:code,label:'PDB '+code})
  const roles=Object.values(doc.roles||{}).map(c=>c.role)
  if(roles.includes('Heavy')||roles.includes('Light'))out.push({label:'Antibodies',family:'Antibody'})
  if(roles.includes('Peptide'))out.push({label:'Short chains',family:'Peptide'})
  if(/\bkinase\b/i.test(doc.model.title||''))out.push({label:'Kinases',family:'Kinase'})
  return out.slice(0,5)
}

// Standalone Designer ships the four examples below. A configured Scheduler
// supplies its own larger catalog and checked coordinate cache.
const examples=[
  ['1UBQ','protein','Ubiquitin','Protein','A 76','Homo sapiens',1.8],
  ['1L2Y','peptide','Trp-cage','Peptide','A 20','Synthetic',null],
  ['1FDL','antibody','Fab D1.3 and lysozyme','Antibody','L 214, H 218, Y 129','Mus musculus, Gallus gallus',2.5],
  ['1N8Z','1N8Z','HER2 and trastuzumab Fab','Antibody','A 214, B 220, C 607','Mus musculus, Homo sapiens',2.52]
]
export function localExamples({query='',filters={}}={}) {
  const hits=[]
  for(const [code,example,title,family,chains,organisms,resolution] of examples){
    if(filters.family&&filters.family!==family)continue
    if(filters.chains&&filters.chains!==(chains.includes(',')?'multiple':'single'))continue
    if(filters.resolution&&(!resolution||resolution>Number(filters.resolution)))continue
    if(filters.method&&filters.method!==(resolution?'xray':'nmr'))continue
    const detail=(resolution?'X-ray · '+resolution+' Å':'Solution NMR')+' · '+family
    const search=[code,title,detail,organisms].join(' ').toLowerCase()
    if(!query.toLowerCase().trim().split(/\s+/).every(word=>search.includes(word)))continue
    hits.push({code,title,protein:true,detail,chains,organisms,resolution,bundled:true,example})
  }
  if(filters.sort==='resolution')hits.sort((a,b)=>(a.resolution||Infinity)-(b.resolution||Infinity))
  return {hits,total:hits.length}
}
export function coordinateTrace(model) {
  const legend=[],points=[]
  let prior
  for(const residue of model.residues){
    if(residue.hetero)continue
    const a=residue.atoms.map(i=>model.atoms[i]).find(atom=>atom.name==='CA')
    if(!a){prior=null;continue}
    if(!legend.includes(residue.chain))legend.push(residue.chain)
    const chain=legend.indexOf(residue.chain)
    const join=!!prior&&prior[3]===chain&&Math.hypot(a.x-prior[0],a.y-prior[1],a.z-prior[2])<4.5
    prior=[a.x,a.y,a.z,chain,join]
    points.push(prior)
    if(points.length>15000)throw Error('This structure is too large for a trace preview.')
  }
  return {points,legend}
}
