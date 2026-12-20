import test from 'node:test'
import assert from 'node:assert/strict'
import {parsePDB} from './model.js'
import {pocketSites} from './neighborhood.js'

const sample=parsePDB([
  'ATOM      1  CA  ALA A  11A     -3.000   4.000   0.000  1.00 10.00           C  ',
  'ATOM      2  CA  GLY A  11B     -3.001   4.000   0.000  1.00 10.00           C  ',
  'ATOM      3  CA  GLY B  11A      0.000   0.000   2.000  1.00 10.00           C  ',
  'HETATM    4  C1  LIG A  11A      0.000   0.000   0.000  1.00 10.00           C  ',
  'HETATM    5  N1  LIG A  11A      1.000   0.000   0.000  1.00 10.00           N  ',
  'HETATM    6  O   HOH W  65       0.000   1.500   0.000  1.00 10.00           O  ',
  'HETATM    7 ZN    ZN Z  14       5.500   0.000   0.000  1.00 10.00          ZN  ',
  'HETATM    8  C1  LIG A  12       7.500   0.000   0.000  1.00 10.00           C  ',
  'END'
].join('\n'))

test('ligand, water and metal neighborhoods use inclusive distances to any center atom',()=>{
  const before=JSON.stringify(sample)
  assert.deepEqual(pocketSites(sample,3,2),[3,2,4])
  assert.deepEqual(pocketSites(sample,3,5),[3,0,2,4,5])
  assert.deepEqual(pocketSites(sample,3,5.01),[3,0,1,2,4,5])
  assert.deepEqual(pocketSites(sample,4,2),[4,3])
  assert.deepEqual(pocketSites(sample,3,15),[3,0,1,2,4,5,6])
  assert.equal(JSON.stringify(sample),before)
})

function structure(sites) {
  const atoms=[],residues=sites.map((site,ri)=>({
    atoms:site.map(a=>atoms.push({ri,x:0,y:0,z:0,element:'C',...a})-1)
  }))
  return {atoms,residues}
}

test('compatible conformers only, including shared atoms and occupied minor sites',()=>{
  const m=structure([
    [{altloc:'A',occupancy:0.9},{x:10,altloc:'B',occupancy:0.1},{x:20}],
    [{x:1,altloc:'B'}],[{x:1,altloc:'A'}],[{x:9,altloc:'B'}],[{x:19,altloc:'A'}],
    [{x:10,altloc:'A'}],[{x:11},{x:12}]
  ])
  assert.deepEqual(pocketSites(m,0,2),[0,2,3,4,6])
})

test('both sides exclude unoccupied atoms, hydrogen isotopes and invalid coordinates',()=>{
  const excluded=[{occupancy:0},{occupancy:-1},{element:'H'},{element:'D'},{element:'T'},
    {x:NaN},{z:Infinity}]
  const m=structure([[{}],excluded,[...excluded,{x:3,element:'Hg'}],[]])
  assert.deepEqual(pocketSites(m,0,2),[0])
  assert.deepEqual(pocketSites(m,0,3),[0,2])
  assert.deepEqual(pocketSites(m,1,15),[1])
  assert.deepEqual(pocketSites(m,3,15),[3])
})

test('grid matches an independent exhaustive scan across signed spatial cell boundaries',()=>{
  let state=713
  const random=()=>((state=(1664525*state+1013904223)>>>0)/2**32)
  const atom=()=>({x:60*random()-30,y:60*random()-30,z:60*random()-30,
    altloc:['','A','B'][Math.floor(random()*3)]})
  const m=structure(Array.from({length:400},(_,i)=>Array.from({length:i===99?80:3},atom)))
  for (const r of [2,3.5,7,15]) {
    const expected=[99], center=m.residues[99].atoms.map(i=>m.atoms[i])
    m.residues.forEach(({atoms},j)=>{
      if (j===99) return
      if (atoms.some(i=>{
        const b=m.atoms[i]
        return center.some(a=>(!a.altloc || !b.altloc || a.altloc===b.altloc)
          && Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=r)
      })) expected.push(j)
    })
    assert.deepEqual(pocketSites(m,99,r),expected)
  }
})

test('out-of-range selection or radius cannot silently hide the structure',()=>{
  for (const i of [-1,0.5,'0',sample.residues.length]) assert.throws(()=>pocketSites(sample,i,5),/residue/)
  for (const r of [1.99,15.01,Infinity,NaN,'5',undefined]) assert.throws(()=>pocketSites(sample,0,r),/radius/)
})
