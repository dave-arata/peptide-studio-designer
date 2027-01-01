// The renderer supplies a small set of typed filters, never a URL or GraphQL expression.
const METHODS={xray:'X-RAY DIFFRACTION',nmr:'SOLUTION NMR',em:'ELECTRON MICROSCOPY'}
const TYPES=['','Protein','Peptide','Antibody','Kinase']
const coverage=require('./pdb-coverage.cjs')
const PAGE=15
const ENTRY=/^(?:[1-9][A-Z0-9]{3}|PDB_[A-Z0-9]{8})$/
function normalizeCode(value) {
  if(typeof value!=='string'||!ENTRY.test(value.toUpperCase()))throw Error('Choose a valid PDB accession.')
  return value.toUpperCase().replace(/^PDB_0000([1-9][A-Z0-9]{3})$/,'$1')
}
function buildQuery({query='',start=0,filters={}}={}) {
  if(!Number.isSafeInteger(start)||start<0||start>10000000||typeof query!=='string'||query.length>150)
    throw Error('Check search terms and page.')
  const {method='',resolution='',chains='',sort='',family='',field='',limit=''}=filters
  for (const [value,choices] of [[method,['',...Object.keys(METHODS)]],[family,TYPES],[resolution,['','1.5','2','2.5','3','4']],
    [chains,['','single','multiple']],[sort,['','resolution','newest']],[field,['','gene','accession','component','organism','id']],
    [limit,['','human','components','small']]])if(!choices.includes(value))throw Error('Unknown archive filter.')
  const nodes=[]
  const add=(attribute,operator,value)=>nodes.push({type:'terminal',service:'text',parameters:{attribute,operator,value}})
  const words=value=>nodes.push({type:'terminal',service:'full_text',parameters:{value}})
  const text=query.trim(),upper=text.toUpperCase()
  if(field&&!text)throw Error('Enter a value for the selected search field, or choose All fields.')
  if(field==='id'||(!field&&ENTRY.test(upper)))add('rcsb_entry_container_identifiers.entry_id','exact_match',normalizeCode(upper))
  else if(field==='gene')add('rcsb_entity_source_organism.rcsb_gene_name.value','exact_match',upper)
  else if(field==='organism')add('rcsb_entity_source_organism.ncbi_scientific_name','contains_phrase',text)
  else if(field==='accession'){
    if(!/^[A-Z0-9]{6,10}(?:-\d{1,3})?$/.test(upper))throw Error('Enter a UniProt accession such as P0CG48.')
    add('rcsb_polymer_entity_container_identifiers.reference_sequence_identifiers.database_accession','exact_match',upper)
    add('rcsb_polymer_entity_container_identifiers.reference_sequence_identifiers.database_name','exact_match','UniProt')
  }else if(field==='component'){
    if(!/^[A-Z0-9]{1,5}$/.test(upper))throw Error('Enter a chemical component ID such as ATP.')
    add('rcsb_nonpolymer_entity_container_identifiers.nonpolymer_comp_id','exact_match',upper)
  }else if(text)words(text)
  if(family==='Protein')add('rcsb_entry_info.polymer_entity_count_protein','greater',0)
  if(family==='Peptide'){
    add('entity_poly.rcsb_entity_polymer_type','exact_match','Protein')
    add('entity_poly.rcsb_sample_sequence_length','less_or_equal',50)
  }
  if(family==='Antibody'||family==='Kinase')words(family.toLowerCase())
  const state=filters.state||''
  if(!['','reference','mutant','compound','inhibitor','drug','apo','exact','affinity'].includes(state))throw Error('Choose a supported structure filter.')
  if(state==='reference'||state==='mutant')add('entity_poly.rcsb_mutation_count',state==='reference'?'equals':'greater',0)
  if(state==='apo')add('rcsb_entry_info.nonpolymer_entity_count','equals',0)
  if(['compound','drug','inhibitor'].includes(state))add('rcsb_entry_info.nonpolymer_entity_count','greater',0)
  if(state==='compound')add('chem_comp.formula_weight','greater_or_equal',150)
  if(state==='drug')add('drugbank_container_identifiers.drugbank_id','exists')
  if(state==='inhibitor')words('inhibitor')
  if(state==='affinity')add('rcsb_binding_affinity.type','exists')
  if(state==='exact'){
    if(!/^[ACDEFGHIKLMNPQRSTVWY][1-9][0-9]{0,4}[ACDEFGHIKLMNPQRSTVWY]$/.test(filters.change||''))throw Error('Enter one change such as G696A.')
    if(field!=='gene'||!/^[A-Z][A-Z0-9-]{0,30}$/.test(upper))throw Error('For a specific change, choose Gene and enter a gene symbol.')
    add('entity_poly.rcsb_mutation_count','greater',0)
  }
  if(method)add('exptl.method','exact_match',METHODS[method])
  if(resolution)add('rcsb_entry_info.resolution_combined','less_or_equal',Number(resolution))
  if(chains)add('rcsb_entry_info.deposited_polymer_entity_instance_count',chains==='single'?'equals':'greater',1)
  if(limit==='human')add('rcsb_entity_source_organism.ncbi_scientific_name','exact_match','Homo sapiens')
  if(limit==='components')add('rcsb_entry_info.nonpolymer_entity_count','greater',0)
  if(limit==='small')add('rcsb_entry_info.deposited_atom_count','less_or_equal',100000)
  if(!nodes.length)add('rcsb_entry_container_identifiers.entry_id','exists')
  const options={paginate:{start,rows:PAGE},results_content_type:['experimental']}
  if(sort==='resolution')options.sort=[{sort_by:'rcsb_entry_info.resolution_combined',direction:'asc'}]
  else if(sort==='newest'||(!sort&&!text))options.sort=[{sort_by:'rcsb_accession_info.initial_release_date',direction:'desc'}]
  return {query:nodes.length===1?nodes[0]:{type:'group',logical_operator:'and',nodes},return_type:'entry',request_options:options}
}
async function get(url,limit=4_000_000) {
  let res
  try{res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(22000)})}
  catch{throw Error('Cannot reach RCSB. Check the connection or use suggested molecules.')}
  if(res.status===404||res.status===204)return null
  if(res.status===429)throw Error('RCSB is limiting requests. Wait a moment and try again.')
  if(!res.ok)throw Error('RCSB returned HTTP '+res.status+'. Check the query or try again.')
  let size=0
  const parts=[]
  for await(const chunk of res.body){
    size+=chunk.byteLength
    if(size>limit)throw Error('The RCSB response exceeds the '+(limit/1e6)+' MB limit. Choose a smaller entry.')
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}
const fields=coverage.assemblyFields+' rcsb_id struct{title} rcsb_primary_citation{title} rcsb_binding_affinity{comp_id type} exptl{method} rcsb_accession_info{initial_release_date} '+
  'rcsb_entry_info{resolution_combined deposited_atom_count} '+
  'polymer_entities{'+coverage.mapped+' rcsb_polymer_entity{pdbx_description pdbx_mutation} entity_poly{rcsb_mutation_count pdbx_strand_id type rcsb_sample_sequence_length} '+
  'rcsb_entity_source_organism{ncbi_scientific_name rcsb_gene_name{value}} rcsb_polymer_entity_container_identifiers{uniprot_ids}} '+
  'nonpolymer_entities{pdbx_entity_nonpoly{comp_id} nonpolymer_comp{chem_comp{id name formula_weight} drugbank{drugbank_container_identifiers{drugbank_id}}}}'
const strings=values=>[...new Set(values.filter(Boolean))].slice(0,24)
function hit(rec){
  const code=normalizeCode(rec.rcsb_id)
  const polymers=rec.polymer_entities||[]
  const proteins=polymers.filter(x=>/polypeptide/i.test(x.entity_poly?.type))
  const sources=polymers.flatMap(x=>x.rcsb_entity_source_organism||[])
  const names=strings(polymers.map(x=>x.rcsb_polymer_entity?.pdbx_description))
  const organisms=strings(sources.map(x=>x.ncbi_scientific_name))
  const genes=strings(sources.flatMap(x=>x.rcsb_gene_name?.map(n=>n.value)||[]))
  const accessions=strings(proteins.flatMap(x=>x.rcsb_polymer_entity_container_identifiers?.uniprot_ids||[]))
  const ligands=strings((rec.nonpolymer_entities||[]).map(x=>x.pdbx_entity_nonpoly?.comp_id))
  const chains=proteins.map(({entity_poly:p})=>[p.pdbx_strand_id,p.rcsb_sample_sequence_length].filter(Boolean).join(' · ')).join(' / ').slice(0,720)
  const res=rec.rcsb_entry_info?.resolution_combined?.[0]
  const how=strings((rec.exptl||[]).map(x=>({'X-RAY DIFFRACTION':'X-ray','SOLUTION NMR':'Solution NMR','ELECTRON MICROSCOPY':'Electron microscopy'})[x.method]||x.method))
  const date=rec.rcsb_accession_info?.initial_release_date?.slice(0,10)
  const atoms=rec.rcsb_entry_info?.deposited_atom_count
  const constructs=proteins.map(p=>({genes:strings((p.rcsb_entity_source_organism||[]).flatMap(o=>o.rcsb_gene_name?.map(g=>g.value)||[])),
    chains:p.entity_poly?.pdbx_strand_id,count:p.entity_poly?.rcsb_mutation_count??null,changes:p.rcsb_polymer_entity?.pdbx_mutation||''}))
  const compounds=(rec.nonpolymer_entities||[]).map(p=>p.nonpolymer_comp).filter(c=>c?.chem_comp?.id).map(c=>({
    id:c.chem_comp.id,name:c.chem_comp.name,weight:c.chem_comp.formula_weight,drugbank:c.drugbank?.drugbank_container_identifiers?.drugbank_id}))
  const evidence=(rec.rcsb_binding_affinity||[]).map(x=>[x.comp_id,x.type].filter(Boolean).join(' '))
  const assemblies=(rec.assemblies||[]).slice(0,24).map(a=>({id:a.rcsb_id,count:a.pdbx_struct_assembly?.oligomeric_count,proteins:a.rcsb_assembly_info?.polymer_entity_count_protein,description:a.pdbx_struct_assembly?.oligomeric_details}))
  const mappings=proteins.flatMap(coverage.mapsFor).slice(0,48)
  return {code,assemblies,mappings,constructs,compounds,evidence,citation:rec.rcsb_primary_citation?.title||'',resolution:res,title:rec.struct?.title||code,detail:[...how,res&&res+' Å',date?.slice(0,4)].filter(Boolean).join(' · '),
    chains,protein:proteins.length>0,components:ligands.join(', '),organisms:organisms.join(', '),
    names:names.join(' · ').slice(0,650),genes,accessions,ligands,date,atoms}
}
async function search(data,read=get){
  const body=buildQuery(data)
  const exact=data.filters?.state==='exact'
  const refine=coverage.parse(data.filters)
  if(exact||refine)body.request_options.paginate={start:0,rows:exact?1200:300}
  const results=await read('https://search.rcsb.org/rcsbsearch/v2/query?json='+encodeURIComponent(JSON.stringify(body)))
  if(!results)return {hits:[],total:0}
  const {result_set=[],total_count}=JSON.parse(results)
  let ids=result_set.slice(0,exact?1200:refine?300:PAGE).map(x=>normalizeCode(x.identifier))
  let total=total_count
  if(exact){
    // The text index cannot search pdbx_mutation. Match gene-specific annotations locally.
    if(total_count>ids.length)throw Error('Over 1,200 candidate entries. Narrow method or resolution first.')
    const gene=data.query.trim().toUpperCase(),accepted=new Set()
    for(let i=0;i<ids.length;i+=90){
      const batch=ids.slice(i,i+90)
      const filter='{entries(entry_ids:'+JSON.stringify(batch)+'){rcsb_id polymer_entities{rcsb_polymer_entity{pdbx_mutation} rcsb_entity_source_organism{rcsb_gene_name{value}}}}}'
      const chunk=await read('https://data.rcsb.org/graphql?query='+encodeURIComponent(filter))
      const result=chunk&&JSON.parse(chunk).data?.entries
      if(!Array.isArray(result)||batch.some(code=>!result.some(e=>e?.rcsb_id===code)))throw Error('Incomplete mutation metadata. Try narrower filters.')
      for(const e of result)if(e?.polymer_entities?.some(p=>p.rcsb_entity_source_organism?.some(o=>
        o.rcsb_gene_name?.some(g=>g.value.toUpperCase()===gene))&&
        (p.rcsb_polymer_entity?.pdbx_mutation||'').toUpperCase().split(/[^A-Z0-9]+/).includes(data.filters.change)))accepted.add(e.rcsb_id)
    }
    const start=data.start||0
    total=accepted.size
    ids=ids.filter(code=>accepted.has(code))
    if(!refine)ids=ids.slice(start,start+PAGE)
  }
  if(refine){
    if(total>ids.length||ids.length>300)throw Error('Narrow to 300 entries using a gene, method or resolution before filtering assembly or coverage.')
    ids=await coverage.refine(ids,refine,data,read)
    total=ids.length
    const start=data.start||0
    ids=ids.slice(start,start+PAGE)
  }
  if(!ids.length)return {hits:[],total:0}
  const q='{entries(entry_ids:'+JSON.stringify(ids)+'){'+fields+'}}'
  const records=await read('https://data.rcsb.org/graphql?query='+encodeURIComponent(q))
  const entries=records&&JSON.parse(records).data?.entries
  if(!Array.isArray(entries))throw Error('RCSB could not return structure details. Please retry.')
  const rows=entries.filter(Boolean).map(hit)
  const byCode=new Map(rows.map(r=>[r.code,r]))
  return {total,hits:ids.map(code=>byCode.get(code)||{code,title:'Metadata unavailable',detail:'Retry search',protein:false})}
}
async function coordinates(id,read=get){
  const code=normalizeCode(id)
  const base='https://files.rcsb.org/download/'+code
  const pdb=code.length===4?await read(base+'.pdb',12_000_000):null
  if(pdb){
    const text=pdb.toString('utf8')
    if(!text.startsWith('HEADER')||text.slice(62,66).trim().toUpperCase()!==code)throw Error('Unexpected PDB identifier in the response.')
    return {name:code,ext:'.pdb',text,source:'RCSB PDB '+code}
  }
  const cif=await read(base+'.cif',12_000_000)
  if(!cif)throw Error('RCSB coordinates are unavailable for this entry.')
  const text=cif.toString('utf8')
  const found=/^data_(\S+)/i.exec(text)?.[1]
  if(!found||normalizeCode(found)!==code)throw Error('Unexpected mmCIF identifier in the response.')
  return {name:code,ext:'.cif',text,source:'RCSB PDB '+code}
}
async function reference(gene,read=get){
  if(typeof gene!=='string'||!/^[A-Z][A-Z0-9-]{0,30}$/.test(gene))throw Error('Use a human gene symbol.')
  const q='(gene_exact:'+gene+' AND organism_id:9606 AND reviewed:true)'
  const raw=await read('https://rest.uniprot.org/uniprotkb/search?query='+encodeURIComponent(q)+'&fields=accession,gene_names,protein_name,sequence&size=20&format=json')
  const records=JSON.parse(raw).results
  return records.filter(r=>r.genes?.some(g=>[g.geneName,...(g.synonyms||[])].some(n=>n?.value?.toUpperCase()===gene))).map(r=>({
    accession:r.primaryAccession,gene:r.genes[0].geneName?.value,name:r.proteinDescription?.recommendedName?.fullName?.value,
    sequence:r.sequence.value
  }))
}
async function request(data){
  if(data?.action==='reference')return reference(data.gene)
  if(data?.action==='search')return search(data)
  if(data?.action==='coordinates')return coordinates(data.code)
  if(data?.action==='image'){
    const code=normalizeCode(data.code).toLowerCase()
    const id=code.length===4?'pdb_0000'+code:code
    const bytes=await get('https://cdn.rcsb.org/images/structures/pdb/'+id+'_assembly-1.jpeg',2_000_000)
    if(!bytes||bytes[0]!==255||bytes[1]!==216)return null
    return bytes
  }
  throw Error('Unknown PDB browser action.')
}
module.exports={reference,request,buildQuery,search,coordinates,normalizeCode,hit}
