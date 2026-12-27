import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AA,buildPeptide,mutate,toPDB,parsePDB} from './model.js'
import {goTo,makeProject,serialize,restore} from './project.js'
import {planVariants,checkedVariants,variantsCSV} from './variant-batch.js'
import {toolAPI} from './tool-api.js'

const parent=()=>buildPeptide('AGSV')
const example=()=>makeProject({kind:'pdb',text:readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')},{example:'antibody'})
const coords=(m,i)=>m.residues[i].atoms.map(id=>m.atoms[id]).map(({name,element,x,y,z})=>({name,element,x,y,z}))

test('a scan varies one site at a time and counts work without changing its parent',()=>{
  const m=parent(),input=toPDB(m)
  const p=planVariants(m,[2,0,0],'ASVA',4)
  assert.deepEqual(p.settings.variants.map(v=>[v.ri,v.to]),[[0,'SER'],[0,'VAL'],[2,'ALA'],[2,'VAL']])
  assert.equal(p.changed,2)
  assert.equal(p.protectedCount,2)
  assert.equal(p.pairs,(1+2+1+3)*(m.atoms.length-5)+(2+1+2+3)*(m.atoms.length-6))
  assert.equal(toPDB(m),input)
})

test('batch coordinates match the ordinary editor for every replacement, including terminal OXT',()=>{
  const m=parent(),plan=planVariants(m,[0,3],Object.keys(AA),4)
  for(const v of plan.settings.variants){
    const letter=Object.keys(AA).find(l=>AA[l]===v.to)
    const rebuilt=parsePDB(toPDB(mutate(m,v.ri,letter,0)))
    assert.deepEqual(v.atoms,coords(rebuilt,v.ri))
    for(const i of [0,1,2,3])if(i!==v.ri)assert.deepEqual(coords(rebuilt,i),coords(parsePDB(toPDB(m)),i))
  }
})

test('reject empty, identical, ambiguous, incomplete, linked and oversized scans',()=>{
  for(const args of [[[],'A',4],[[0],'A',4],[[0],'',4],[[0],'BZ',4],[[9],'V',4],[[0],'V',8.1],[[0],'G',NaN]])
    assert.throws(()=>planVariants(parent(),...args))
  for(const corrupt of [
    m=>m.atoms[0].altloc='A',m=>m.atoms[1].occupancy=0,
    m=>m.residues[0].atoms.pop(),m=>m.residues[0].hetero=true,m=>m.bonds.push([4,7])
  ]){
    const m=parent()
    corrupt(m)
    assert.throws(()=>planVariants(m,[0],'V',4))
  }
  const m=buildPeptide('A'.repeat(21))
  assert.throws(()=>planVariants(m,m.residues.map((_,i)=>i),Object.keys(AA),4),/399 variants/)
})

function sample(){
  const m=parent(),{settings}=planVariants(m,[0],'S',4),digest='d'.repeat(64)
  const row={ri:0,parent:'ALA',to:'SER',clashes:0,beforeClashes:1,
    contacts:[{ri:1,before:null,dist:3,pair:['CB','CA']},{ri:2,before:3,dist:null},{ri:3,before:4,dist:3.5,pair:['OG','N']}]}
  return {m,job:{id:'test',revision:7,settings,digest,payload:{method:'fixed-parent-sidechain-v1',units:'angstrom',digest,cutoff:4,results:[row]}}}
}

test('readback validates identities, distinguishes gained, retained and lost partners, and exports controls',()=>{
  const {m,job}=sample(),rows=checkedVariants(job,m)
  const {gained,lost,retained}=rows[0]
  assert.deepEqual([gained,lost,retained],[1,1,1])
  const report=variantsCSV(job,m,rows)
  assert.equal(report.trim().split('\n').length,4)
  for(const field of ['parent_clash_pairs','parent_A','variant_A','gained','lost','retained',job.digest])
    assert.ok(report.includes(field))
  job.payload.results[0].contacts=[]
  assert.match(variantsCSV(job,m,checkedVariants(job,m)),/"none"/)
})

test('reject stale geometry, changed settings, corrupt partners or duplicate results',()=>{
  for(const corrupt of [
    j=>j.digest='bad',j=>j.settings.cutoff=6,j=>j.settings.variants[0].atoms[0].x+=.1,
    j=>j.payload.results.push(j.payload.results[0]),j=>j.payload.results[0].parent='VAL',
    j=>j.payload.results[0].to='VAL',j=>j.payload.results[0].clashes=-1,
    j=>j.payload.results[0].contacts[0].ri=0,j=>j.payload.results[0].contacts[0].ri=2,
    j=>j.payload.results[0].contacts[0].dist=5,j=>j.payload.results[0].contacts[0].dist=null
  ]){
    const {m,job}=sample()
    corrupt(job)
    assert.throws(()=>checkedVariants(job,m))
  }
})

test('Fab design opens an undoable new revision, keeping the parent tab unchanged',()=>{
  const doc=example(),ri=doc.options.selected
  const {settings}=planVariants(doc.model,[ri],'ASV',4)
  assert.equal(settings.variants.length,3)
  let fork,sent
  const api=toolAPI(doc,{},()=>doc,()=>{},[],null,{add:target=>{fork=target},send:action=>{sent=action}})
  api.forkVariant(ri,'S','H 100')
  assert.equal(sent,'isolate')
  assert.equal(doc.cursor,0)
  assert.equal(doc.model.residues[ri].name,'ASP')
  assert.equal(fork.model.residues[ri].name,'SER')
  assert.equal(fork.compare,true)
  const loaded=restore(serialize(fork))
  assert.equal(loaded.model.residues[ri].name,'SER')
  goTo(loaded,0)
  assert.equal(toPDB(loaded.model),toPDB(doc.model))
})
