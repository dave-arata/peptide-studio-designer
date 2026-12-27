import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {buildPeptide,mutate,parsePDB,toPDB} from './model.js'
import {validateReference,sequenceHash,candidates,verifyMapping} from './reference-map.js'

const reference=(sequence='ACDE',position=3)=>({
  version:1,
  projectId:'b22a634b-f04e-4241-a3ba-73d99f64e8e8',
  observationId:'42b13e8d-3c93-4ef4-b8a7-72dc9d776017',
  referenceId:'3b9e81ef-b3c1-4acc-b13b-cdcc08cd48ec',
  accession:'TEST_1.2',isoform:'iso-1',sequence,position,residue:sequence[position-1]
})

function pair(second='B'){
  const m=buildPeptide('ACDEACDE')
  m.residues.forEach((r,i)=>Object.assign(r,{
    chain:i<4?'A':second,segment:i<4?0:1,number:[41,42,42,43][i%4],icode:i%4===2?'A':''
  }))
  return parsePDB(toPDB(m))
}

test('canonical references omit source metadata and fingerprint just the uppercase sequence',async()=>{
  const ref=reference()
  assert.deepEqual(validateReference({...ref,notes:'private'}),ref)
  assert.equal(await sequenceHash(ref),createHash('sha256').update('ACDE').digest('hex'))
  assert.equal(await sequenceHash(ref),await sequenceHash({...ref,isoform:'iso-2'}))
  for(const patch of [{version:'1'},{position:3.1},{position:0},{residue:'A'},{position:'3'},
      {accession:'../file'},{isoform:''},{sequence:'acde'},{sequence:'ACDE*'},{sequence:'ACDE\n'},
      {observationId:ref.projectId},{referenceId:ref.referenceId.toUpperCase()}])
    assert.throws(()=>validateReference({...ref,...patch}))
  assert.throws(()=>validateReference(reference('A',1)))
  assert.throws(()=>validateReference(reference('G'.repeat(10000),1)))
})

test('chain, author position, insertion and segment are all required for a reviewed choice',()=>{
  const m=pair(),ref=reference()
  const choices=candidates(m,ref)
  assert.deepEqual(choices,[
    {ri:2,chain:'A',number:42,icode:'A',segment:0,offset:0},
    {ri:6,chain:'B',number:42,icode:'A',segment:1,offset:0}
  ])
  assert.throws(()=>verifyMapping(m,ref),/explicitly/)
  assert.throws(()=>verifyMapping(m,ref,{number:42}),/changed/)
  const chosen=choices[1]
  assert.deepEqual(verifyMapping(m,ref,chosen),chosen)
  for(const patch of [{ri:2},{chain:'A'},{number:43},{icode:''},{segment:0},{offset:1}])
    assert.throws(()=>verifyMapping(m,ref,{...chosen,...patch}))
  assert.deepEqual(candidates(m,reference('ACDE',2)).map(x=>[x.number,x.icode]),[[42,''],[42,'']])
  assert.equal(candidates(pair('A'),ref).length,0,'different TER segments cannot resolve a duplicate PDB address')
})

test('overlapping repeats retain every placement without inferring author numbering',()=>{
  const fragment=buildPeptide('AAA')
  fragment.residues.forEach((r,i)=>Object.assign(r,{chain:'',number:[-2,5,7][i]}))
  assert.deepEqual(candidates(fragment,reference('AAAAA')).map(x=>[x.ri,x.offset]),[[2,0],[1,1],[0,2]])
  assert.deepEqual(candidates(fragment,reference('AAAAA',1)).map(x=>x.number),[-2])
  assert.deepEqual(candidates(fragment,reference('AAAAA',5)).map(x=>x.number),[7])
  assert.deepEqual(candidates(buildPeptide('AAAAA'),reference('AAA',2)).map(x=>[x.ri,x.offset]),
    [[1,0],[2,-1],[3,-2]])
  assert.equal(candidates(buildPeptide('CD'),reference('ACDE',1)).length,0)
  assert.equal(candidates(buildPeptide('ACDE'),reference('AE',2)).length,0)
  assert.equal(candidates(pair(),reference('DEAC')).length,0)
})

test('a coordinate gap cannot masquerade as a contiguous repeat',()=>{
  const m=buildPeptide('ACDE')
  const n=m.residues[1].atoms.find(i=>m.atoms[i].name==='N')
  m.atoms[n].x+=10
  assert.deepEqual(candidates(m,reference('AACDE',2)),[])
  assert.equal(candidates(m,reference('DE',1)).length,1,'a gap outside the aligned segment is unrelated')
})

test('changing a reference outside a resolved fragment or changing the source invalidates live choices',()=>{
  const ref=reference('VACDEG',4)
  const m=buildPeptide('ACDE')
  const [chosen]=candidates(m,ref)
  assert.deepEqual(verifyMapping(m,ref,chosen),chosen)
  for(const patch of [{sequence:'VACDEF'},{isoform:'iso-2'},{accession:'NEW'}])
    assert.throws(()=>verifyMapping(m,{...ref,...patch},chosen),/reference/)
  assert.throws(()=>verifyMapping(mutate(m,2,'F'),ref,chosen))
  const longer=buildPeptide('GACDE'),short=reference()
  const [choice]=candidates(longer,short)
  assert.throws(()=>verifyMapping(mutate(longer,0,'C'),short,choice),/structure/)
})

test('unresolved sites, incomplete backbones and unsupported addresses fail closed',()=>{
  for(const change of [
    r=>{r.atoms.shift()},r=>{r.number=10000},r=>{r.icode=':'},r=>{r.segment=-1},
    r=>{r.hetero=true},r=>{r.stereo='D'},r=>{r.letter='X'},
    (r,m)=>{m.atoms[r.atoms[0]].altloc='B'},(r,m)=>{m.atoms[r.atoms[1]].occupancy=0},
    (r,m)=>{m.atoms[r.atoms[0]].x=NaN},r=>{r.atoms.push(r.atoms[0])}
  ]){
    const m=buildPeptide('ACDE')
    change(m.residues[2],m)
    assert.deepEqual(candidates(m,reference()),[])
  }
  const m=buildPeptide('ACDE')
  m.warnings.push('Missing author IDs were replaced with label IDs.')
  assert.throws(()=>candidates(m,reference()),/author identifiers/)
})

test('the offline ubiquitin example maps Lys48 without treating waters as protein residues',()=>{
  const m=parsePDB(readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8'))
  const ref=reference('MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG',48)
  const sites=candidates(m,ref)
  assert.equal(sites.length,1)
  const {ri,chain,number,icode}=verifyMapping(m,ref,sites[0])
  assert.deepEqual([chain,number,icode,m.residues[ri].name],['A',48,'','LYS'])
})
