import test from 'node:test'
import assert from 'node:assert/strict'
import {interpret,localPick,describeHit,states} from './explorer.js'
import archive from './pdb-archive.cjs'

const {buildQuery,search,hit}=archive
const textBuffer=value=>Buffer.from(JSON.stringify(value))
const exact={query:'ntrk3',filters:{field:'gene',state:'exact',change:'G696A'}}

test('Explorer local filters keep a request for a PDB ID separate from a gene search',()=>{
  const question='Which public inhibitor complex on this page has the highest resolution? Cite its ID.'
  assert.deepEqual(interpret(question),{state:'inhibitor',sort:'resolution'})
  assert.deepEqual(interpret('PDB ID 6KZD'),{field:'id',query:'6KZD'})
  assert.deepEqual(interpret('6kzd'),{field:'id',query:'6KZD'})
  assert.equal(localPick([{protein:true,code:'4YMJ',resolution:2},{protein:true,code:'6KZD'}],'PDB 6KZD').code,'6KZD')
  assert.deepEqual(interpret('PDB ID for human EGFR with inhibitor'),{
    field:'gene',query:'EGFR',limit:'human',state:'inhibitor'
  })
  assert.deepEqual(interpret('gene ntrk3 G696A, human, 2.5 Å X-ray'),{
    field:'gene',query:'NTRK3',state:'exact',change:'G696A',method:'xray',resolution:'2.5',limit:'human'
  })
  assert.deepEqual(interpret('G696A'),{state:'exact',change:'G696A'})
  assert.equal(buildQuery({query:'6kzd',filters:{field:'id'}}).query.parameters.value,'6KZD')
  assert.throws(()=>buildQuery({query:'EGFR',filters:{field:'id'}}),/PDB accession/)
})

test('Explorer local phrases distinguish apo, variant, reference and ligand evidence',()=>{
  for(const [phrase,state] of [
    ['no ligands','apo'],['unbound','apo'],['ligand bound','compound'],['wild-type','reference'],
    ['mutant','mutant'],['DrugBank','drug'],['affinity','affinity'],['inhibitor bound','inhibitor']
  ])assert.equal(interpret(phrase).state,state,phrase)
  assert.deepEqual(interpret('NMR, newest first'),{method:'nmr',sort:'newest'})
  assert.deepEqual(interpret('electron microscopy, 3.0 angstrom'),{method:'em',resolution:'3'})
})

function polymer(gene,changes='',count=changes?1:0){
  return {
    entity_poly:{type:'polypeptide(L)',rcsb_mutation_count:count,pdbx_strand_id:'A'},
    rcsb_polymer_entity:{pdbx_mutation:changes},
    rcsb_entity_source_organism:[{rcsb_gene_name:[{value:gene}]}]
  }
}
const record=(id,...polymers)=>({rcsb_id:id,polymer_entities:polymers})

test('construct flags use only the requested gene and require an explicit zero for WT-like',()=>{
  const mixed=hit(record('1A01',polymer('NTRK3'),polymer('OTHER','G696A')))
  const description=describeHit(mixed,'NTRK3','G696A')
  assert.equal(description.status,'WT-like')
  assert.equal(description.exact,false)
  const missing=hit(record('1A02',polymer('NTRK3','',null)))
  assert.equal(describeHit(missing,'NTRK3').status,'')
  const multiple=hit(record('1A03',polymer('NTRK3','G696A1'),polymer('NTRK3','G696V')))
  assert.equal(describeHit(multiple,'NTRK3','G696A').exact,false)
  assert.equal(describeHit(multiple,'NTRK3','G696V').status,'Reported G696V')
})

test('local page comparison prioritizes reported changes over resolution and excludes unsuitable entries',()=>{
  const rows=[
    {...hit(record('1A01',polymer('NTRK3'))),resolution:1.2},
    {...hit(record('1A02',polymer('NTRK3','G696A'))),resolution:2.5},
    {...hit(record('1A03',polymer('NTRK3','G696A'))),resolution:1,atoms:100001},
    {...hit(record('1A04',polymer('NTRK3','G696A'))),resolution:1,protein:false}
  ]
  const prior=structuredClone(rows)
  const picked=localPick(rows,'NTRK3 G696A')
  assert.equal(picked.code,'1A02')
  assert.match(picked.text,/reported change/i)
  assert.equal(localPick(rows,'NTRK3 WT').code,'1A01')
  assert.equal(localPick(rows.slice(2),'NTRK3 G696A').code,undefined)
  assert.deepEqual(rows,prior)
})

test('inhibition evidence is distinct from ligand size and the presence of a reported assay',()=>{
  const first={code:'1A01',protein:true,title:'Complex',evidence:['ABC Kd'],resolution:1.5}
  const second={...first,code:'1A02',resolution:2.5,evidence:['ABC Ki'],compounds:[{id:'MIN',weight:149},{id:'ABC',weight:150}]}
  assert.equal(describeHit(first).reason,'')
  assert.equal(describeHit(second).reason,'ABC Ki')
  assert.deepEqual(describeHit(second).compounds.map(c=>c.id),['ABC'])
  assert.equal(localPick([first,second],'Which inhibitor?').code,'1A02')
  assert.match(describeHit({...first,citation:'An inhibitor study'}).reason,/Publication/)
  assert.match(describeHit({...first,title:'Inhibition study'}).reason,/Title/)
})

test('archive state choices produce typed predicates for each supported evidence filter',()=>{
  const predicates={
    reference:[['entity_poly.rcsb_mutation_count','equals',0]],
    mutant:[['entity_poly.rcsb_mutation_count','greater',0]],
    apo:[['rcsb_entry_info.nonpolymer_entity_count','equals',0]],
    compound:[['rcsb_entry_info.nonpolymer_entity_count','greater',0],['chem_comp.formula_weight','greater_or_equal',150]],
    drug:[['rcsb_entry_info.nonpolymer_entity_count','greater',0],['drugbank_container_identifiers.drugbank_id','exists',undefined]],
    inhibitor:[['rcsb_entry_info.nonpolymer_entity_count','greater',0],[undefined,undefined,'inhibitor']],
    affinity:[['rcsb_binding_affinity.type','exists',undefined]]
  }
  for(const [state,expected] of Object.entries(predicates)){
    assert.ok(states.some(([id])=>id===state),state)
    const {query}=buildQuery({filters:{state}})
    const nodes=query.nodes||[query]
    assert.deepEqual(nodes.map(({parameters:p})=>[p.attribute,p.operator,p.value]),expected,state)
    if(state==='inhibitor')assert.equal(nodes[1].service,'full_text')
  }
  assert.throws(()=>buildQuery({filters:{state:'made-up'}}),/supported structure filter/)
  assert.throws(()=>buildQuery({...exact,filters:{...exact.filters,change:'G696A or G696V'}}),/one change/)
  assert.throws(()=>buildQuery({...exact,filters:{...exact.filters,field:''}}),/choose Gene/)
})

// Inject a local transport at the archive boundary. Inspect decoded requests,
// including both GraphQL passes. No request reaches a public service.
function mockArchive(records,{count=records.length,omit=false}={}){
  const calls=[]
  async function read(url){
    const u=new URL(url)
    assert.doesNotMatch(decodeURIComponent(url),/G696A/i)
    calls.push(u)
    if(u.hostname==='search.rcsb.org'){
      return textBuffer({total_count:count,result_set:records.map(r=>({identifier:r.rcsb_id}))})
    }
    assert.equal(u.hostname,'data.rcsb.org')
    const q=u.searchParams.get('query')
    const selected=records.filter(r=>q.includes('"'+r.rcsb_id+'"')).reverse()
    if(omit)selected.pop()
    return textBuffer({data:{entries:selected}})
  }
  return {calls,read}
}

test('archive exact-change search sends only broad gene and mutant filters, then matches whole tokens on the same polymer locally',async()=>{
  const records=[
    record('1A01',polymer('NTRK3','G696A1')),
    record('1A02',polymer('NTRK3','A15G, G696A')),
    record('1A03',polymer('NTRK3','G696V'),polymer('OTHER','G696A')),
    record('1A04',polymer('ntrk3','g696a')),
    record('1A05',polymer('NTRK3','',1))
  ]
  const {calls,read}=mockArchive(records)
  const result=await search(exact,read)
  assert.equal(calls.length,3)
  const body=JSON.parse(calls[0].searchParams.get('json'))
  assert.deepEqual(body.request_options.paginate,{start:0,rows:1200})
  assert.deepEqual(body.query.nodes.map(n=>n.parameters.value),['NTRK3',0])
  assert.match(calls[1].searchParams.get('query'),/pdbx_mutation/)
  assert.doesNotMatch(calls[2].searchParams.get('query'),/1A01|1A03|1A05/)
  assert.equal(result.total,2)
  assert.deepEqual(result.hits.map(h=>h.code),['1A02','1A04'])
})

test('exact-change pagination follows local filtering and preserves the archive order across batches',async()=>{
  const records=Array.from({length:94},(_,i)=>record(String(1000+i),polymer('NTRK3',i%3?'G696V':'G696A')))
  const {read,calls}=mockArchive(records)
  const second=await search({...exact,start:15},read)
  assert.equal(second.total,32)
  assert.equal(calls.length,4)
  assert.deepEqual(second.hits.map(h=>h.code),Array.from({length:15},(_,i)=>String(1045+i*3)))
  assert.deepEqual(JSON.parse(calls[0].searchParams.get('json')).request_options.paginate,{start:0,rows:1200})
})

test('incomplete exact-change metadata raises an error, while a verified miss returns no results',async()=>{
  const records=[record('1A01',polymer('NTRK3','G696V'))]
  const truncated=mockArchive(records,{count:1201})
  await assert.rejects(search(exact,truncated.read),/1,200/)
  assert.equal(truncated.calls.length,1)
  await assert.rejects(search(exact,mockArchive(records,{omit:true}).read),/Incomplete mutation metadata/)
  const miss=mockArchive(records)
  assert.deepEqual(await search(exact,miss.read),{hits:[],total:0})
  assert.equal(miss.calls.length,2)
})
