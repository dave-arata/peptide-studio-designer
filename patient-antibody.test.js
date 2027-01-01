import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {newAntibody,sequence,comparisonPair,publicTemplates,demoAntibody,collectionOptions,pairedRecords} from './patient-antibody-model.js'

const cache=JSON.parse(readFileSync(new URL('./examples/fab-domains.json',import.meta.url),'utf8'))
const example=demoAntibody(cache)

test('training chart references only the observed deposited 1FDL variable domains',()=>{
  assert.deepEqual([example.heavy.length,example.light.length],[116,107])
  assert.equal(example.version,'v1')
  assert.equal(example.scheme,'imgt')
  const chain=cache['1FDL'].chains.find(c=>c.id==='H')
  assert.equal(example.heavy,chain.positions.map(p=>chain.sequence[p.index]).join(''))
  assert.throws(()=>demoAntibody({}),/heavy/)
})

test('sequence input strips a single header, rejects mixed records and unsupported alphabets',()=>{
  assert.equal(sequence('>private identifier\n'+example.heavy.toLowerCase().match(/.{1,20}/g).join('\n'),'heavy'),example.heavy)
  assert.equal(sequence('x'.repeat(20),'light'),'X'.repeat(20))
  for(const value of ['A'.repeat(801),'M'.repeat(19),example.heavy+'-',example.heavy+'Z','>'+example.light,example.heavy+'\n>other\n'+example.light])
    assert.throws(()=>sequence(value,'heavy'),/heavy/)
})

test('saved pairs distinguish collection, library and immutable reference and reject duplicates',()=>{
  const a=newAntibody(example)
  assert.equal(a.date,example.date)
  assert.equal(a.specimen,example.specimen)
  assert.equal(a.library,example.library)
  assert.throws(()=>newAntibody(example,[a]),/already saved/)
  for(const input of [{scheme:'x'},{version:''},{specimen:' '},{library:'x\ny'},{date:'2025-02-30'}])
    assert.throws(()=>newAntibody({...example,...input}))
  for(const input of [{library:'Pool B'},{date:'2026-02-18'},{scheme:'chothia'},{version:'v2'}])
    assert.notEqual(newAntibody({...example,...input},[a]).id,a.id)
})

test('specimen picker merges source tables and keeps separate collections of the same specimen code',()=>{
  const a={specimen:'S',date:'2025-03-04'},b={...a,date:'2025-03-08'}
  const chart={sites:[{...a,gene:'UBB'},{}],labs:[a,b],antibodies:[example]}
  assert.deepEqual(collectionOptions(chart),[{specimen:example.specimen,date:example.date},a,b])
  assert.deepEqual(collectionOptions({sites:[],labs:[]}),[])
  assert.deepEqual(pairedRecords(chart,example),[example])
  assert.deepEqual(pairedRecords(chart,{...example,date:'2025-02-01'}),[])
  assert.deepEqual(pairedRecords(chart,{...example,specimen:'Core B'}),[])
})

test('Designer receives only the comparison fields and the public lookup receives no chart or project',async()=>{
  const record={...example,library:'private',specimen:'sensitive',heavy:'>secret\n'+example.heavy}
  const comparison=comparisonPair(record)
  assert.deepEqual(Object.keys(comparison).sort(),['heavy','light','scheme','version'])
  assert.equal(comparison.heavy,example.heavy)
  const io={}
  let called=false
  await publicTemplates(io,async (access,doc,settings)=>{
    called=true
    assert.equal(access,io)
    assert.equal(doc,null)
    assert.deepEqual(settings,{archive:true,query:'antibody Fab',defer:true})
  },record)
  assert.ok(called)
})
