// Resolve sequence coverage on the same protein. Intervals are inclusive.
const mapped='rcsb_polymer_entity_align{reference_database_name reference_database_accession aligned_regions{entity_beg_seq_id ref_beg_seq_id length}}'
const assemblyFields='assemblies{rcsb_id pdbx_struct_assembly{oligomeric_count oligomeric_details} rcsb_assembly_info{polymer_entity_count_protein}}'
function parse({assembly='',coverage=''}={}){
  if(!['','partner','one','many'].includes(assembly))throw Error('Unknown assembly filter.')
  if(coverage==='')return assembly?{assembly}:null
  const m=typeof coverage==='string'&&/^([A-Z0-9]{6,10}(?:-\d{1,3})?):([1-9]\d{0,5})(?:-([1-9]\d{0,5}))?$/.exec(coverage.toUpperCase())
  if(!m||Number(m[3]||m[2])<Number(m[2]))throw Error('Specify UniProt coverage as Q16288:696 or Q16288:680-700.')
  return {assembly,ref:m[1],first:Number(m[2]),last:Number(m[3]||m[2])}
}
function mapsFor(entity){
  return (entity.rcsb_polymer_entity_align||[]).filter(a=>a.reference_database_name==='UniProt').map(a=>({
    ref:a.reference_database_accession,chains:entity.entity_poly?.pdbx_strand_id,
    segments:(a.aligned_regions||[]).filter(s=>[s.ref_beg_seq_id,s.entity_beg_seq_id,s.length].every(n=>Number.isInteger(n)&&n>0))
      .map(s=>({start:s.ref_beg_seq_id,end:s.ref_beg_seq_id+s.length-1,entity:s.entity_beg_seq_id})).sort((a,b)=>a.start-b.start)
  }))
}
function matches(entry,{assembly,ref,first,last},gene,change){
  if(assembly&&!(entry.assemblies||[]).some(a=>{
    const n=a.pdbx_struct_assembly?.oligomeric_count
    return assembly==='partner'?a.rcsb_assembly_info?.polymer_entity_count_protein>1:assembly==='one'?n===1:n>1
  }))return false
  if(!ref)return true
  return (entry.polymer_entities||[]).some(p=>{
    if(gene&&!(p.rcsb_entity_source_organism||[]).some(o=>o.rcsb_gene_name?.some(g=>g.value.toUpperCase()===gene)))return false
    if(change&&!(p.rcsb_polymer_entity?.pdbx_mutation||'').toUpperCase().split(/[^A-Z0-9]+/).includes(change))return false
    return mapsFor(p).some(m=>{
      if(m.ref!==ref)return false
      let next=first
      for(const s of m.segments){
        if(s.start>next)break
        next=Math.max(next,s.end+1)
      }
      return next>last
    })
  })
}
async function refine(ids,range,data,read){
  const exact=data.filters.state==='exact'
  const accepted=new Set(),gene=exact||data.filters.field==='gene'?data.query.trim().toUpperCase():''
  for(let i=0;i<ids.length;i+=40){
    const batch=ids.slice(i,i+40)
    const query='{entries(entry_ids:'+JSON.stringify(batch)+'){rcsb_id '+(range.assembly?assemblyFields:'')+
      (range.ref?' polymer_entities{'+mapped+' rcsb_entity_source_organism{rcsb_gene_name{value}} rcsb_polymer_entity{pdbx_mutation}}':'')+'}}'
    const raw=await read('https://data.rcsb.org/graphql?query='+encodeURIComponent(query))
    const reply=raw&&JSON.parse(raw),group=reply?.data?.entries
    if(reply?.errors?.length||!Array.isArray(group)||batch.some(id=>!group.some(x=>x?.rcsb_id===id)))throw Error('Incomplete assembly or alignment records. Narrow search and retry.')
    for(const entry of group)if(matches(entry,range,gene,exact&&data.filters.change))accepted.add(entry.rcsb_id)
  }
  return ids.filter(id=>accepted.has(id))
}
module.exports={parse,mapped,assemblyFields,mapsFor,matches,refine}
