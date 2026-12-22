import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {AA,buildPeptide,mutate,parsePDB,setTorsion,toPDB} from './model.js'
import {analyzeStructure,atomKey} from './quality.js'

const example=id=>parsePDB(readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8'))
const idOf=(m,ri,name)=>m.residues[ri].atoms.find(i=>m.atoms[i].name===name)
const atom=(m,ri,name)=>m.atoms[idOf(m,ri,name)]
const keys=m=>m.atoms.map((_,i)=>atomKey(m,i))
const total=(m,code)=>analyzeStructure(m).byCode[code]??0

test('site keys survive replacement of an earlier side chain, coordinate edits and renumbering of serials',()=>{
  const m=buildPeptide('WLDAT')
  const changed=setTorsion(mutate(m,0,'G'),1,'psi',-38)
  const renumbered=structuredClone(changed)
  renumbered.atoms.forEach((a,i)=>a.serial=5000+i)
  const exported=parsePDB(toPDB(renumbered))
  assert.deepEqual(keys(exported),keys(changed))
  assert.notEqual(idOf(m,2,'CA'),idOf(changed,2,'CA'))
  assert.equal(atomKey(m,idOf(m,2,'CA')),atomKey(changed,idOf(changed,2,'CA')))
  assert.equal(atomKey(m,idOf(m,0,'CA')),atomKey(changed,idOf(changed,0,'CA')))
  assert.throws(()=>atomKey(m,-1))
})

test('repeated chains, alternates and insertion codes have distinct site identities',()=>{
  const m=parsePDB([
    'ATOM      1  CA AALA H  26       0.000   0.000   0.000  0.60 20.00           C',
    'ATOM      2  CA BALA H  26       0.100   0.000   0.000  0.40 20.00           C',
    'ATOM      3  CA  ALA H  26A      5.000   0.000   0.000  1.00 20.00           C',
    'TER',
    'ATOM      4  CA AALA H  26      10.000   0.000   0.000  1.00 20.00           C',
    'END'
  ].join('\n'))
  assert.equal(new Set(keys(m)).size,4)
  assert.equal(total(m,'clash'),0)
  const report=analyzeStructure(m)
  assert.equal(report.byCode.missingBackbone,3)
  assert.equal(report.byCode.missingSidechain,3)
  assert.equal(report.counts.error,3)
  assert.match(report.issues[1].message,/26A/)
})

test('published example structures have intact backbones and the Fab records nine disulfides',()=>{
  const fab=example('1FDL'), snapshot=toPDB(fab)
  const report=analyzeStructure(fab)
  assert.deepEqual(report.counts,{error:0,warning:20,info:9})
  assert.deepEqual(report.byCode,{disulfide:9,peptidePlane:6,ramachandran:5,rotamer:9})
  assert.equal(report.byCode.disulfide,9)
  assert.ok(report.issues.some(x=>x.code==='disulfide'&&fab.residues[x.ri].chain!==fab.residues[x.rj].chain))
  assert.equal(toPDB(fab),snapshot)
  assert.equal(new Set(keys(fab)).size,fab.atoms.length)
  assert.deepEqual(analyzeStructure(example('1UBQ')).byCode,{rotamer:5})
  assert.equal(analyzeStructure(example('1L2Y')).total,0)
})

test('declared disulfide length and unlinked sulfur contacts are distinguished',()=>{
  const m=buildPeptide('CC')
  const i=idOf(m,0,'SG'), j=idOf(m,1,'SG')
  const a=m.atoms[i], b=m.atoms[j]
  Object.assign(b,{x:a.x+2.05,y:a.y,z:a.z})
  assert.equal(total(m,'possibleDisulfide'),1)
  m.bonds.push([i,j])
  assert.equal(total(m,'disulfide'),1)
  assert.equal(total(m,'possibleDisulfide'),0)
  b.x=a.x+3
  assert.equal(total(m,'disulfideLength'),1)
})

test('backbone checks distinguish peptide breaks from intentional termini and author numbering gaps',()=>{
  const m=buildPeptide('AGA')
  m.residues[1].number=77
  assert.equal(total(m,'chainBreak'),0)
  for (const i of m.residues[2].atoms) m.atoms[i].x+=6
  assert.equal(total(m,'chainBreak'),1)
  m.residues[2].segment=1
  assert.equal(total(m,'chainBreak'),0)
  atom(m,1,'O').x+=7
  assert.equal(total(m,'backboneBond'),1)
  atom(m,1,'O').x=NaN
  assert.equal(total(m,'coordinates'),1)
  assert.equal(total(m,'missingBackbone'),1)
  atom(m,2,'CB').occupancy=0
  assert.equal(total(m,'missingSidechain'),1)
})

test('handedness detects reversed standard Cα and Cβ centers without rejecting glycine or L cysteine',()=>{
  const m=buildPeptide(Object.keys(AA).join(''))
  assert.equal(total(m,'chirality'),0)
  const ri=m.residues.findIndex(r=>r.name==='CYS')
  const ca=atom(m,ri,'CA'), cb=atom(m,ri,'CB')
  for (const axis of ['x','y','z']) cb[axis]=2*ca[axis]-cb[axis]
  for (const name of ['ILE','THR']) {
    const i=m.residues.findIndex(r=>r.name===name)
    const a=atom(m,i,name==='ILE'?'CG1':'OG1'), b=atom(m,i,'CG2')
    for (const axis of ['x','y','z']) [a[axis],b[axis]]=[b[axis],a[axis]]
  }
  assert.equal(total(m,'chirality'),3)
})

// Minimal explicit graphs keep these tests independent of bond inference.
function graph(xs,bonds=[]) {
  return {
    residues:xs.map((_,i)=>({chain:'X',number:i+1,name:'LIG',atoms:[i],hetero:true})),
    atoms:xs.map((x,ri)=>({ri,x,y:0,z:0,element:'C',name:'C',occupancy:1})),bonds
  }
}

test('contact screen includes 1–4 pairs but excludes 1–2, 1–3, incompatible alternates, H/D/T and zero occupancy',()=>{
  const m=graph([-.2,.2,.3,.4],[[0,1],[1,2],[2,3]])
  const report=analyzeStructure(m)
  assert.equal(report.total,1)
  assert.equal(report.issues[0].atomA,0)
  assert.equal(report.issues[0].atomB,3)
  m.atoms[0].altloc='A'
  m.atoms[3].altloc='B'
  assert.equal(total(m,'clash'),0)
  m.atoms[3].altloc=''
  assert.equal(total(m,'clash'),1)
  m.atoms[3].occupancy=0
  assert.equal(total(m,'clash'),0)
  m.atoms[3].occupancy=1
  for (const element of ['H','D','T']) {
    m.atoms[3].element=element
    assert.equal(total(m,'clash'),0)
  }
  assert.equal(total(graph([-2,0]),'clash'),0)
})

test('UI report limits retain counts and distinguish partial scans from abbreviated output',()=>{
  const report=analyzeStructure(graph([.1,.2,.3,.4,.5]),{maxIssues:2})
  assert.equal(report.issues.length,2)
  assert.equal(report.counts.warning,10)
  assert.equal(report.total,10)
  assert.ok(report.truncated&&report.complete)
  const dense=analyzeStructure(graph(Array(500).fill(0)),{maxIssues:3})
  assert.ok(!dense.complete && dense.truncated)
  assert.match(dense.notes[0],/incomplete/)
  assert.throws(()=>analyzeStructure(graph([]),{maxIssues:0}))
})

test('3D grid agrees with exhaustive severe contacts across positive and negative cell boundaries',()=>{
  const m=graph(Array(75).fill(0))
  for (const [i,a] of m.atoms.entries()) {
    a.x=Math.cos(i)*3.4
    a.y=Math.sin(2*i+1)*2.9
    a.z=Math.cos(5*i)*2.8
  }
  const expected=[]
  for (const [i,a] of m.atoms.entries()) {
    for (let j=i+1;j<m.atoms.length;j++) {
      const b=m.atoms[j]
      if (Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<2) expected.push([i,j])
    }
  }
  const report=analyzeStructure(m,{maxIssues:1000})
  const actual=report.issues.map(issue=>[issue.atomA,issue.atomB])
  assert.deepEqual(actual.sort((a,b)=>a[0]-b[0]||a[1]-b[1]),expected)
})
