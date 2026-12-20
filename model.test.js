import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AA, parsePDB, toPDB, buildPeptide, mutate, measure,
  backboneAngles, setTorsion, nearestContacts
} from './model.js'

const id = (m,ri,name) => m.residues[ri].atoms.find(i=>m.atoms[i].name===name)
const close = (a,b,tol=1e-6) => assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const point = ({x,y,z}) => [x,y,z]
const signed = (m,ri) => {
  const [center,a,b,c] = ['CA','N','C','CB'].map(k=>point(m.atoms[id(m,ri,k)]))
  const [[x,y,z],[i,j,k],[u,v,w]] = [a,b,c].map(p=>p.map((f,n)=>f-center[n]))
  return x*(j*w-k*v)-y*(i*w-k*u)+z*(i*v-j*u)
}

test('all 20 templates have a connected heavy-atom graph and L chirality',()=>{
  const seq = Object.keys(AA).join('')
  const m = buildPeptide(seq)
  assert.equal(m.atoms.length,168)
  assert.equal(m.residues.map(r=>r.letter).join(''),seq)
  const connected = new Set([0])
  for (const i of connected) for (const [a,b] of m.bonds) {
    if (i===a) connected.add(b)
    if (i===b) connected.add(a)
    const d = measure(m,[a,b])
    assert.ok(d>1.15 && d<1.9,'bond '+a+'–'+b+' has length '+d)
  }
  assert.equal(connected.size,m.atoms.length)
  m.residues.forEach((r,i)=>{
    if (r.letter!=='G') assert.ok(signed(m,i)>0,r.name)
    for (const j of r.atoms) assert.equal(m.atoms[j].ri,i)
  })
  assert.equal(new Set(m.atoms.map(a=>a.serial)).size,m.atoms.length)
})

test('internal coordinates, distance, angles and per-residue dihedrals',()=>{
  for (const [shape,phi,psi] of [['helix',-57,-47],['strand',-135,135],['extended',180,180]]) {
    const m = buildPeptide(' AAAA ',shape)
    const angles = backboneAngles(m,1)
    close(measure(m,[0,1]),1.458)
    close(measure(m,[0,1,2]),111.2)
    close(Math.abs(angles.omega),180)
    close(angles.phi===-180?180:angles.phi,phi)
    close(angles.psi===-180?180:angles.psi,psi)
    assert.equal(backboneAngles(m,0).phi,null)
    assert.equal(backboneAngles(m,3).psi,null)
  }
})

test('mutation leaves the input, backbone and surrounding residues unchanged',()=>{
  const m = buildPeptide('ACA')
  const before = JSON.stringify(m)
  for (const key of Object.keys(AA)) for (const rot of [0,1,2]) {
    const n = mutate(m,1,key,rot)
    assert.equal(n.residues[1].letter,key)
    assert.deepEqual(n.residues[2].atoms.map(i=>n.atoms[i]),m.residues[2].atoms.map(i=>m.atoms[i]))
    for (const k of ['N','CA','C','O']) assert.deepEqual(point(n.atoms[id(n,1,k)]),point(m.atoms[id(m,1,k)]))
    if (!'APG'.includes(key)) {
      const gamma = ['CG','CG1','SG','OG','OG1'].find(k=>id(n,1,k)!=null)
      const chi = measure(n,['N','CA','CB',gamma].map(k=>id(n,1,k)))
      close(rot===2?Math.abs(chi):chi,[-60,60,180][rot])
    }
    assert.equal(parsePDB(toPDB(n)).bonds.length,n.bonds.length)
  }
  assert.equal(JSON.stringify(m),before)
})

test('rigid downstream torsions maintain every bond, refuse proline rings and chain breaks',()=>{
  const m = buildPeptide('AAAP')
  const p = setTorsion(setTorsion(m,1,'phi',-105),1,'psi',152)
  close(backboneAngles(p,1).phi,-105)
  close(backboneAngles(p,1).psi,152)
  assert.deepEqual(m.atoms[0],p.atoms[0])
  for (const edge of m.bonds) close(measure(m,edge),measure(p,edge))
  assert.throws(()=>setTorsion(m,3,'phi',10),/ring/)
  assert.throws(()=>setTorsion(m,0,'phi',10),/break/)
  m.residues[1].segment=1
  const broken = parsePDB(toPDB(m))
  assert.equal(backboneAngles(broken,0).psi,null)
})

const example = [
  'TITLE     Molecular parser example',
  'MODEL        1',
  'ATOM      1  N   ALA A  11A      2.000   2.000   1.000  1.00 10.00           N  ',
  'ATOM      2  CA AALA A  11A      3.000   2.000   1.000  0.60 11.00           C  ',
  'ATOM      3  CA BALA A  11A      3.000   2.100   1.000  0.40 12.00           C  ',
  'TER',
  'HETATM    5  C1  LIG B   9       4.000   2.000   1.000  1.00 13.00           C  ',
  'HETATM    6  O1  LIG B   9       5.200   2.000   1.000  1.00 14.00           O1-',
  'HETATM    7  O   HOH B  12       7.000   2.000   1.000  1.00 11.00           O  ',
  'ENDMDL',
  'MODEL        2',
  'ATOM      1  N   ALA A  11A      2.000   2.000   2.000  1.00 10.00           N  ',
  'ENDMDL',
  'CONECT    5    6    6',
  'CONECT    6    5    5',
  'END'
].join('\n')

test('PDB model, numbering, altloc, ligand CONECT multiplicity and water round-trip',()=>{
  const m = parsePDB(example), p = parsePDB(toPDB(m))
  assert.equal(m.title,'Molecular parser example')
  assert.equal(m.residues[0].icode,'A')
  assert.equal(m.residues[1].chain,'B')
  assert.equal(m.atoms[2].altloc,'B')
  assert.equal(m.atoms[4].charge,'1-')
  assert.equal(m.bonds.length,3)
  assert.equal(m.residues[2].name,'HOH')
  assert.equal(m.warnings.length,2)
  assert.deepEqual(p.atoms,m.atoms)
  assert.deepEqual(p.residues,m.residues)
  assert.deepEqual(p.conect,m.conect)
  assert.deepEqual(nearestContacts(m,0,2),[{ri:1,distance:1,atomA:1,atomB:3}])
  assert.throws(()=>mutate(p,0,'Y'),/alternative/)
  assert.throws(()=>mutate(p,1,'A'),/protein/)
})

test('HELIX and SSBOND records and disulfide protection',()=>{
  const p = buildPeptide('CAAC')
  const m = parsePDB('SSBOND   1 CYS A    1    CYS A    4                          1555   1555  2.06\n'+toPDB(p))
  assert.equal(m.residues[2].ss,'helix')
  assert.equal(m.bonds.length,p.bonds.length+1)
  assert.throws(()=>mutate(m,0,'V'),/disulfide/)
  assert.throws(()=>setTorsion(m,1,'psi',80),/crosslink|links/)
})

test('invalid sequences, documents and nonfinite geometry fail explicitly',()=>{
  assert.throws(()=>parsePDB('END'))
  assert.throws(()=>parsePDB('ATOM      1  CA  GLY A   1'))
  for (const seq of ['','AXY','G12']) assert.throws(()=>buildPeptide(seq))
  const m = buildPeptide('GGA')
  assert.throws(()=>mutate(m,0,'!'))
  assert.throws(()=>mutate(m,1,'A',99))
  assert.throws(()=>setTorsion(m,1,'psi',NaN))
  assert.throws(()=>measure(m,[1,999]))
  m.atoms[0].x = Infinity
  assert.throws(()=>toPDB(m))
})

test('OpenMM solvent numbering past PDB decimal limits',()=>{
  const atoms = 'HETATMA0001  O   HOH 2A00F      36.440  11.329  17.903  1.00  0.00           O  '
  const m = parsePDB('REMARK   1 CREATED WITH OPENMM 8.6.1\n'+atoms)
  assert.equal(m.residues[0].number,10015)
  assert.equal(m.atoms[0].serial,100001)
  assert.equal(parsePDB(toPDB(m)).residues[0].number,10015)
  assert.throws(()=>parsePDB(atoms))
})

