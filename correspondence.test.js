import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPeptide,parsePDB} from './model.js'
import {makeProject} from './project.js'
import {packWorkspace,unpackWorkspace} from './workspace.js'
import {renumbered} from './correspondence-fixture.js'
import {correspondence,projectPoint,reopenCorrespondence,checkBudget} from './correspondence-model.js'

const original=readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8')
const project=(text,name)=>makeProject({kind:'pdb',text},{name})
const triplet=()=>[project(original,'Same name'),project(renumbered(original),'Same name'),project(renumbered(original,200,true),'Other')]
const compare=(docs,settings)=>correspondence(docs,docs[0].entryId,settings)
const minimal=(entryId,seq='AEGFHIK')=>({entryId,name:entryId,model:buildPeptide(seq),cursor:0})
const roundtrip=x=>JSON.parse(JSON.stringify(x))

test('renumbered and reordered workspace recovers the exact frame, matched atoms, chains and missing observations',async()=>{
  const docs=triplet()
  const before=JSON.stringify(docs.map(d=>d.model))
  const report=await compare(docs)
  assert.equal(report.consensus.groups.length,58)
  assert.equal(report.consensus.groups.filter(g=>g.support===3).length,57)
  const partial=report.consensus.groups.find(g=>g.support===2)
  assert.deepEqual(partial.missing,[docs[2].entryId])
  assert.deepEqual(partial.noRecord,[])
  assert.equal(partial.items[0].site.number,77)
  assert.equal(report.consensus.eligible.length,3)
  const f=report.fits.find(f=>f.entryId===docs[1].entryId)
  assert.equal(f.fitCount,76)
  assert.ok(f.rmsd<1e-10)
  assert.equal(f.rows[8].moving.icode,'A')
  assert.equal(f.rows[8].moving.number,109)
  assert.equal(f.rows[8].reference.number,9)
  assert.equal(f.regions[0].fitCount,76)
  assert.equal(f.excluded[0].chain,'X')
  assert.equal(f.excluded[0].reason,'Unmatched chain')
  const pair=f.rows[8].atoms[0]
  const a=docs[0].model.atoms[pair.reference.index],b=docs[1].model.atoms[pair.moving.index]
  assert.equal(pair.name,'CA')
  assert.equal(pair.reference.serial,a.serial)
  const point=projectPoint(f.frame,b)
  assert.ok(Math.hypot(point.x-a.x,point.y-a.y,point.z-a.z)<1e-10)
  assert.equal(JSON.stringify(docs.map(d=>d.model)),before)
  const reopened=unpackWorkspace(roundtrip(packWorkspace(docs,0))).docs.reverse()
  assert.deepEqual(await reopenCorrespondence(reopened,roundtrip(report)),report)
  assert.deepEqual(await correspondence(reopened,docs[0].entryId),report)
})

test('a saved report refuses missing, duplicate, stale, branched and tampered sources',async()=>{
  const docs=triplet(),report=await compare(docs)
  await assert.rejects(reopenCorrespondence(docs.slice(0,2),report),/Missing source/)
  const duplicate=roundtrip(report)
  duplicate.entries[1].entryId=report.referenceId
  await assert.rejects(reopenCorrespondence(docs,duplicate),/version 1/)
  const tampered=roundtrip(report)
  tampered.fits[0].rows[0].atoms[0].reference.index=77
  await assert.rejects(reopenCorrespondence(docs,tampered),/differ/)
  docs[2].cursor++
  await assert.rejects(reopenCorrespondence(docs,report),/changed/)
  docs[2].cursor--
  docs[1].model.atoms.at(-1).x+=.001
  await assert.rejects(reopenCorrespondence(docs,report),/changed/)
})

test('binding-site and atom masks recover heavy atoms and preserve excluded sites',async()=>{
  const docs=triplet().slice(0,2)
  const site=await compare(docs,{mode:'binding',center:47,radius:4})
  const f=site.fits[0]
  assert.ok(f.fitCount>4&&f.rmsd<1e-9)
  assert.ok(f.rows.some(r=>r.reason==='Outside selection'))
  assert.ok(f.rows[47].atoms.some(a=>a.name==='NZ'))
  const selection=docs[0].model.residues[8].atoms.slice(0,4)
  const selected=await compare(docs,{mode:'selected',selection})
  assert.equal(selected.fits[0].fitCount,4)
  assert.deepEqual(selected.fits[0].rows[8].atoms.map(a=>a.name),['N','CA','C','O'])
  assert.deepEqual(await reopenCorrespondence(docs,roundtrip(selected)),selected)
  await assert.rejects(compare(docs,{mode:'selected',selection:[1,1,2]}),/distinct/)
  await assert.rejects(compare(docs,{mode:'binding',center:12345}),/center/)
})

test('geometry refinement drops a displaced site from the final sequence-seeded fit',async()=>{
  const docs=triplet().slice(0,2)
  const model=docs[1].model
  model.atoms[model.residues[7].atoms.find(i=>model.atoms[i].name==='CA')].x+=10
  const sequence=(await compare(docs)).fits[0]
  assert.ok(sequence.rmsd>1)
  const structure=(await compare(docs,{mode:'structure'})).fits[0]
  assert.equal(structure.fitCount,75)
  assert.equal(structure.regions[0].gaps,2)
  assert.ok(structure.rmsd<1e-9)
})

test('a degenerate fit is excluded from support and a disordered binding-site center is rejected',async()=>{
  const docs=[minimal('a'),minimal('b')]
  for(const doc of docs)for(const a of doc.model.atoms)if(a.name==='CA'){
    a.x=a.ri;a.y=a.z=0
  }
  const report=await compare(docs)
  assert.equal(report.fits[0].frame,null)
  assert.equal(report.fits[0].rmsd,null)
  assert.match(report.fits[0].error,/non-collinear/)
  assert.deepEqual(report.consensus.eligible,['a'])
  docs[0].model.atoms[0].altloc='A'
  await assert.rejects(compare(docs,{mode:'binding',center:0}),/alternates/)
})

test('global paths mark ambiguous repeats, insertions and deletions explicitly',async()=>{
  const reference=minimal('ref','AEGGFHIK')
  const f=(await compare([reference,minimal('other')])).fits[0]
  assert.equal(f.regions[0].gaps,1)
  assert.equal(f.regions[0].ambiguous,2)
  assert.deepEqual(f.rows.filter(r=>r.reason==='Ambiguous match').map(r=>r.reference.number),[3,4])
  assert.equal(f.fitCount,6)
  const changed=(await compare([minimal('a'),minimal('b','AEGWFHIK')])).fits[0]
  assert.ok(changed.rows.some(r=>r.reason==='Gap in reference'&&r.moving.name==='TRP'))
})

test('equally good chain assignments are withheld even if the chain labels match',async()=>{
  const ref=project(original,'Ref')
  const lines=original.split(/\r?\n/).filter(l=>l.startsWith('ATOM  '))
  const other=project([...lines,'TER',...lines.map(l=>'ATOM  '+String(+l.slice(6,11)+1000).padStart(5)+l.slice(11,21)+'Z'+l.slice(22))].join('\n'),'Other')
  const report=await compare([ref,other])
  assert.equal(report.fits[0].frame,null)
  assert.equal(report.fits[0].excluded.length,3)
  assert.ok(report.fits[0].excluded.every(r=>r.reason==='Ambiguous chain assignment'))
  assert.deepEqual(report.consensus.ineligible,[other.entryId])
})

test('duplicate positions, alternate locations and zero occupancy are never fit by file order',async()=>{
  const a=minimal('a'),b=minimal('b')
  b.model.residues[0].number=2
  b.model.atoms.find(t=>t.ri===2&&t.name==='CA').altloc='A'
  b.model.atoms.find(t=>t.ri===3&&t.name==='CA').occupancy=0
  const f=(await compare([a,b])).fits[0]
  assert.deepEqual(f.rows.slice(0,2).map(r=>r.reason),['Ambiguous match','Ambiguous match'])
  assert.match(f.rows[2].reason,/alternate/)
  assert.match(f.rows[3].reason,/unoccupied/)
  assert.equal(f.fitCount,3)
})

function add({model},name,element,x,altloc=''){
  const ri=model.residues.length,index=model.atoms.length
  model.residues.push({name,hetero:true,chain:'X',number:ri,atoms:[index]})
  model.atoms.push({name:element,serial:100+index,element,ri,x,y:0,z:0,occupancy:1,altloc})
}

test('consensus distinguishes water, ions, ligands, missing records and non-eligible entries, with one vote per entry',async()=>{
  const docs=['a','b','c'].map(id=>minimal(id))
  for(const d of docs){add(d,'ZN','ZN',1);add(d,'LIG','C',1)}
  add(docs[0],'WAT','O',1)
  add(docs[0],'HOH','O',1.1)
  add(docs[1],'HOH','O',1.2)
  add(docs[2],'HOH','O',1.2,'A')
  const unrelated=minimal('unmatched','WWW')
  add(unrelated,'HOH','O',1)
  const {groups,eligible,ineligible,rejected}= (await compare([...docs,unrelated])).consensus
  assert.deepEqual(eligible,['a','b','c'])
  assert.deepEqual(ineligible,['unmatched'])
  assert.equal(rejected.length,1)
  assert.equal(groups.find(g=>g.kind==='Ion').support,3)
  assert.equal(groups.find(g=>g.kind==='Ligand').support,3)
  const w=groups.find(g=>g.kind==='Water')
  assert.equal(w.items.length,3)
  assert.equal(w.support,2)
  assert.deepEqual(w.noRecord,['c'])
  assert.deepEqual(w.missing,['c'])
})

test('connected water sites wider than the cutoff are ambiguous, not recurrent',async()=>{
  const docs=['a','b','c'].map(id=>minimal(id))
  docs.forEach((d,i)=>add(d,'HOH','O',i*1.2))
  const {groups}=(await compare(docs)).consensus
  assert.equal(groups[0].support,null)
  assert.ok(groups[0].ambiguous)
})

test('reject unrelated packaged examples, oversized jobs and unsafe options',async()=>{
  const docs=['1UBQ','1FDL','1L2Y'].map(id=>({entryId:id,name:id,cursor:0,model:parsePDB(readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8'))}))
  assert.equal((await compare(docs)).consensus.ineligible.length,2)
  assert.throws(()=>checkBudget(Array(13).fill(docs[0])),/1–11/)
  assert.throws(()=>checkBudget([docs[0],docs[0]]),/distinct/)
  await assert.rejects(compare(docs,{tolerance:100}),/tolerance/)
  await assert.rejects(compare(docs,{mode:'unknown'}),/mode/)
})
