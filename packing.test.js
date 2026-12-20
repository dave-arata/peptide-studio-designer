import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AA,buildPeptide,mutate,parsePDB,toPDB} from './model.js'
import {packSideChain,setChi1,chi1Angle} from './packing.js'

function checkLengths(m,n) {
  assert.equal(n.atoms.length,m.atoms.length)
  assert.deepEqual(n.bonds,m.bonds)
  assert.deepEqual(n.conect,m.conect)
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
  for (const [i,j] of m.bonds)
    assert.ok(Math.abs(distance(m.atoms[i],m.atoms[j])-distance(n.atoms[i],n.atoms[j]))<1e-9)
}
function checkFrozen(m,n,ri) {
  checkLengths(m,n)
  for (const [i,a] of m.atoms.entries()) {
    if (a.ri!==ri || ['N','CA','C','O','OXT','CB'].includes(a.name))
      assert.deepEqual(a,n.atoms[i])
  }
}
const example=id=>parsePDB(readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8'))

test('manual χ1 reaches its requested angle on all 17 supported side chains',()=>{
  const m=buildPeptide(Object.keys(AA).join(''))
  for (const [ri,r] of m.residues.entries()) {
    if (['A','P','G'].includes(r.letter)) {
      assert.equal(chi1Angle(m,ri),null)
      assert.throws(()=>packSideChain(m,ri),/fixed/)
      assert.throws(()=>setChi1(m,ri,120),/fixed/)
      continue
    }
    for (const degrees of [112,-75,0]) {
      const n=setChi1(m,ri,degrees)
      checkFrozen(m,n,ri)
      assert.ok(Math.abs(chi1Angle(n,ri)-degrees)<1e-8)
      assert.ok(Math.abs(chi1Angle(m,ri)+60)<1e-8)
      assert.equal(n.edited,true)
    }
  }
})

test('observed geometry competes with discrete starts and wins ties',()=>{
  const m=buildPeptide('GSG')
  const result=packSideChain(m,1)
  assert.equal(result.changed,false)
  assert.equal(result.model,m)
  assert.equal(result.before,0)
  assert.equal(result.after,0)
  const observed=example('1UBQ')
  const coarse=packSideChain(observed,47,{minimize:false})
  assert.ok(coarse.after<coarse.before)
  assert.ok([0,1,2].includes(coarse.rotamer))
  assert.equal(coarse.restraint,0)
  checkFrozen(observed,coarse.model,47)
})

test('bounded local minimization reduces overlap beyond the discrete search and preserves the rest of a complex',()=>{
  const m=mutate(example('1FDL'),313,'K',0)
  const pdb=toPDB(m)
  const coarse=packSideChain(m,313,{minimize:false})
  const result=packSideChain(m,313)
  assert.equal(result.changed,true)
  assert.ok(result.after+result.restraint<coarse.after)
  assert.ok(result.after<result.before)
  assert.equal(result.offsets.length,4)
  assert.ok(result.offsets.every(value=>Math.abs(value)<=24))
  assert.ok(result.offsets.slice(1).some(value=>value!==0))
  assert.equal(toPDB(m),pdb)
  checkFrozen(m,result.model,313)
  assert.deepEqual(result,packSideChain(m,313))
})

test('side-chain hydrogens follow their parent heavy atoms',()=>{
  const m=example('1L2Y'), n=setChi1(m,5,35)
  checkFrozen(m,n,5)
  assert.ok(m.atoms.some((a,i)=>a.ri===5 && a.element==='H' && a.x!==n.atoms[i].x))
})

test('alternate atoms, missing side chains, disulfides, invalid angles and external links fail safely',()=>{
  const fab=example('1FDL')
  assert.throws(()=>packSideChain(fab,22),/disulfide/)
  assert.throws(()=>setChi1(fab,22,-40),/disulfide/)
  const m=buildPeptide('GKG')
  for (const invalid of [181,NaN,Infinity,'60']) assert.throws(()=>setChi1(m,1,invalid))
  assert.throws(()=>packSideChain(m,1,{minimize:1}))
  const nz=m.atoms.findIndex(a=>a.name==='NZ')
  m.atoms[nz].altloc='A'
  assert.throws(()=>setChi1(m,1,70),/alternate/)
  m.atoms[nz].altloc=''
  m.atoms[nz].name='X'
  assert.throws(()=>packSideChain(m,1),/missing NZ/)
  m.atoms[nz].name='NZ'
  m.bonds.push([nz,0])
  assert.throws(()=>packSideChain(m,1),/external link/)
})
