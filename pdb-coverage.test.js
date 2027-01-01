import {test} from 'node:test'
import assert from 'node:assert/strict'
import c from './pdb-coverage.cjs'
import a from './pdb-archive.cjs'
function p(start,length,ref='Q16288'){
  return {rcsb_polymer_entity_align:[{reference_database_accession:ref,reference_database_name:'UniProt',aligned_regions:[
    {entity_beg_seq_id:1,ref_beg_seq_id:start,length}]}],
    rcsb_entity_source_organism:[{rcsb_gene_name:[{value:'NTRK3'}]}],rcsb_polymer_entity:{pdbx_mutation:'G696A'}}
}
test('Only exact accession, isoform, gene and contiguous reference coverage within the same entity count',()=>{
  const range=c.parse({coverage:'Q16288:695-698'})
  const matches=(...polymers)=>c.matches({polymer_entities:polymers},range,'NTRK3','G696A')
  assert.ok(matches(p(695,4)))
  assert.ok(!matches(p(695,4,'Q16288-2')))
  assert.ok(!matches(p(695,2),p(697,2)))
  assert.ok(!matches({...p(695,4),rcsb_polymer_entity:{}},p(696,1)))
  const linked=p(695,2)
  linked.rcsb_polymer_entity_align[0].aligned_regions.push({entity_beg_seq_id:4,ref_beg_seq_id:698,length:3})
  assert.ok(!matches(linked))
  for(const coverage of ['123','Q16288:0','Q16288:10-1','../','G696A'])assert.throws(()=>c.parse({coverage}))
})
test('Filter the full candidate list before pagination. Multimer does not imply distinct proteins.',async()=>{
  const entries=Array.from({length:21},(_,i)=>({rcsb_id:String(1000+i),assemblies:[{
    pdbx_struct_assembly:{oligomeric_count:2},rcsb_assembly_info:{polymer_entity_count_protein:i<3?1:2}}],polymer_entities:[p(691,20)]}))
  const read=async link=>{
    assert.ok(!decodeURIComponent(link).includes('Q16288:696'))
    return JSON.stringify(link.includes('rcsbsearch')?{result_set:entries.map(r=>({identifier:r.rcsb_id})),total_count:21}:{data:{entries}})
  }
  const page=await a.search({query:'NTRK3',start:15,filters:{field:'gene',coverage:'Q16288:696',assembly:'partner'}},read)
  assert.equal(page.total,18)
  assert.deepEqual(page.hits.map(h=>h.code),['1018','1019','1020'])
  assert.ok(c.matches(entries[0],c.parse({assembly:'many'})))
  assert.throws(()=>c.parse({assembly:'invalid'}))
})
