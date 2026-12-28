import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB} from './model.js'
import {chainInfo,mapping,suggest,pairedRows,compareContacts,shiftedControl} from './patient-contacts-model.js'

const text=readFileSync(new URL('examples/1FDL.pdb',import.meta.url),'utf8')
const ref=parsePDB(text),model=parsePDB(shiftedControl(text))
const group=chainInfo(ref).map(({id})=>({side:id==='Y'?'B':'A',id}))
const pairs=(a=ref,b=model,config=group)=>pairedRows(a,b,mapping(chainInfo(a),chainInfo(b),config).matches)
const rows=pairs()

test('1FDL distances, retained, lost and extra residue pairs describe a shifted control',()=>{
  const r=compareContacts(rows,5)
  assert.deepEqual(r.counts,{Retained:31,Lost:11,Extra:19,Uncertain:0})
  assert.equal(new Set(r.contacts.map(p=>p.ref.sites.join())).size,61)
  for(const c of r.contacts){
    const within=value=>value.distance<=5
    assert.equal(c.state,within(c.ref)?within(c.pose)?'Retained':'Lost':'Extra')
    assert.deepEqual(c.ref.sites,c.pose.sites)
    assert.deepEqual(c.ref.labels,c.pose.labels)
  }
  assert.deepEqual(compareContacts(pairs(ref,ref),5).counts,{Retained:42,Lost:0,Extra:0,Uncertain:0})
  assert.deepEqual(compareContacts(pairs(model,ref),5).counts,{Retained:31,Lost:19,Extra:11,Uncertain:0})
  assert.ok(!JSON.stringify(rows).includes('D1.3'))
})

test('homomer assignment cannot be inferred by chain letter, duplicates are rejected, explicit mapping is supported',()=>{
  const homomer=[...chainInfo(ref)].slice(0,1)
  homomer.push({...homomer[0],id:'Z'})
  assert.deepEqual(suggest(homomer,homomer).map(s=>s.id),[null,null])
  const assignment=[{side:'A',id:'Z'},{side:'B',id:null}]
  assert.throws(()=>mapping(homomer,homomer,assignment),/Ambiguous/)
  assignment[1].id='Z'
  assert.throws(()=>mapping(homomer,homomer,assignment),/cannot represent/)
  assignment[1].id='L'
  assert.match(mapping(homomer,homomer,assignment).warnings.join(),/Ambiguous/)
  assignment[1].side='omit'
  assert.throws(()=>mapping(homomer,homomer,assignment),/each partner/)
})

test('renumbered exact chains map in sequence order, substitutions require author continuity',()=>{
  const edited=structuredClone(model),ids=chainInfo(edited)
  const first=edited.residues[ids[0].rows[0].ri]
  first.number+=777
  assert.match(mapping(chainInfo(ref),chainInfo(edited),group).warnings.join(),/numbering/)
  first.letter=first.letter==='A'?'L':'A'
  assert.throws(()=>mapping(chainInfo(ref),chainInfo(edited),group),/No compatible/)
  first.number-=777
  assert.equal(suggest(chainInfo(ref),chainInfo(edited))[0].id,null)
  assert.equal(mapping(chainInfo(ref),chainInfo(edited),group).changes,1)
  edited.residues[ids[0].rows[1].ri].number=first.number
  assert.throws(()=>mapping(chainInfo(edited),chainInfo(ref),group),/Duplicate/)
})

test('distance cutoff includes the boundary, and a mismatch in atom coverage remains uncertain',()=>{
  const row=(i,x,side)=>({side,ref:{atoms:[[x,0,0,'C']],ri:i},pose:{atoms:[[x,0,0,'C']],ri:i}})
  const selected=[row(0,-5,'A'),row(1,0,'B')]
  assert.equal(compareContacts(selected,5).counts.Retained,1)
  assert.equal(compareContacts(selected,4.999).contacts.length,0)
  selected[1].partial=true
  assert.equal(compareContacts(selected,5).counts.Uncertain,1)
  for(const c of [1,9,Infinity,NaN])assert.throws(()=>compareContacts(rows,c),/cutoff/)
})

test('alternates and invalid coordinates cannot silently enter a contact table',()=>{
  const m=structuredClone(model)
  m.atoms[0].altloc='A'
  assert.throws(()=>pairs(ref,m),/alternate/)
  m.atoms[0].altloc=''
  m.atoms[0].x=NaN
  assert.throws(()=>pairs(ref,m),/finite/)
})
