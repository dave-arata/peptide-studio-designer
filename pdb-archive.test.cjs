const test=require('node:test')
const assert=require('node:assert/strict')
const {request,buildQuery,search,coordinates,normalizeCode}=require('./pdb-archive.cjs')

test('blank archive browsing requests all experimental entries, with server pagination',()=>{
  const q=buildQuery({start:30})
  assert.equal(q.query.parameters.attribute,'rcsb_entry_container_identifiers.entry_id')
  assert.equal(q.query.parameters.operator,'exists')
  assert.deepEqual(q.request_options.paginate,{start:30,rows:15})
  assert.equal(q.request_options.sort[0].direction,'desc')
  assert.deepEqual(q.request_options.results_content_type,['experimental'])
  assert.throws(()=>buildQuery({start:-1}))
  assert.throws(()=>buildQuery({filters:{sort:'unsupported'}}))
})

test('exact identifiers and filters share the same query. Four-character genes can override PDB interpretation',()=>{
  const options={query:'1ubq',filters:{method:'xray',chains:'single',resolution:'2',limit:'human',sort:'resolution'}}
  const q=buildQuery(options)
  assert.deepEqual(q.query.nodes.map(n=>n.parameters.value),['1UBQ','X-RAY DIFFRACTION',2,1,'Homo sapiens'])
  assert.equal(q.request_options.sort[0].direction,'asc')
  assert.equal(buildQuery({query:'1abc',filters:{field:'gene'}}).query.parameters.attribute,'rcsb_entity_source_organism.rcsb_gene_name.value')
  assert.equal(buildQuery({query:'ATP',filters:{field:'component'}}).query.parameters.value,'ATP')
  assert.equal(buildQuery({query:'P0CG48',filters:{field:'accession'}}).query.nodes.length,2)
  assert.equal(buildQuery({query:'kinase'}).query.service,'full_text')
  assert.deepEqual(buildQuery({filters:{family:'Peptide'}}).query.nodes.map(n=>n.parameters.value),['Protein',50])
  assert.equal(normalizeCode('pdb_00001ubq'),'1UBQ')
  assert.equal(normalizeCode('pdb_1234ABCD'),'PDB_1234ABCD')
  assert.throws(()=>buildQuery({query:'??',filters:{field:'component'}}))
  assert.throws(()=>buildQuery({filters:{field:'gene'}}))
})

test('archive keeps the original result order and lets nonprotein entries be inspected',async()=>{
  const urls=[]
  const hits=[{rcsb_id:'1UBQ',polymer_entities:[{entity_poly:{pdbx_strand_id:'A',type:'polypeptide(L)',rcsb_sample_sequence_length:76},rcsb_polymer_entity_container_identifiers:{uniprot_ids:['P0CG48']}}]},
    {rcsb_id:'100D',polymer_entities:[{entity_poly:{type:'polyribonucleotide'}}]}]
  const read=async url=>{
    urls.push(url)
    return Buffer.from(JSON.stringify(urls.length===1?{result_set:[{identifier:'100D'},{identifier:'1UBQ'}],total_count:150}:{data:{entries:hits}}))
  }
  const page=await search({query:'protein'},read)
  assert.equal(page.total,150)
  assert.deepEqual(page.hits.map(x=>x.code),['100D','1UBQ'])
  assert.equal(page.hits[0].protein,false)
  assert.deepEqual(page.hits[1].accessions,['P0CG48'])
  assert.equal(page.hits[1].chains,'A · 76')
  assert.equal(new URL(urls[1]).hostname,'data.rcsb.org')
  assert.deepEqual(await search({query:'novalue'},async()=>null),{hits:[],total:0})
})

test('coordinate imports check identity, restrict archive endpoints and fall back to mmCIF',async()=>{
  const calls=[]
  const result=await coordinates('1UBQ',async url=>{
    calls.push(url)
    return url.endsWith('.cif')?Buffer.from('data_1UBQ\n'):null
  })
  assert.equal(result.ext,'.cif')
  assert.equal(calls.length,2)
  assert.equal(result.source,'RCSB PDB 1UBQ')
  await assert.rejects(()=>coordinates('1UBQ',async()=>Buffer.from('HEADER'.padEnd(62)+'1N8Z')),/identifier/)
  await assert.rejects(()=>coordinates('PDB_1234ABCD',async()=>Buffer.from('data_1UBQ\n')),/identifier/)
  await assert.rejects(()=>request({action:'image',code:'https://example.test'}),/valid PDB/)
  await assert.rejects(()=>request({action:'other'}),/Unknown PDB/)
})
