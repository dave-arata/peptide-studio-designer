import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPeptide,parsePDB,toPDB,measure,mutate} from './model.js'
import {modifyPeptide,D_NAMES} from './peptide.js'

const edit=(model,kind,ri=0,rj)=>modifyPeptide(model,{kind,ri,rj})
const id=(m,ri,name)=>m.residues.at(ri).atoms.find(i=>m.atoms[i].name===name)
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' differs from '+y)
function roundTrip(m) {
  const again=parsePDB(toPDB(m))
  const edges=t=>t.bonds.map(pair=>pair.map(i=>t.atoms[i].serial).sort((a,b)=>a-b).join(',')).sort()
  assert.equal(again.atoms.length,m.atoms.length)
  assert.deepEqual(edges(again),edges(m))
  assert.deepEqual(again.residues.map(r=>r.name),m.residues.map(r=>r.name))
}

test('all 19 D identifiers export with explicit edges, unchanged backbone and bond lengths',()=>{
  assert.equal(Object.keys(D_NAMES).length,19)
  for (const [letter,code] of Object.entries(D_NAMES)) {
    const m=buildPeptide('G'+letter+'G'), before=toPDB(m)
    const d=edit(m,'invert',1)
    assert.equal(d.residues[1].name,code)
    assert.equal(d.residues[1].stereo,'D')
    for (const name of ['N','CA','C','O']) {
      const i=id(m,1,name)
      assert.deepEqual(m.atoms[i],d.atoms[i])
    }
    for (const pair of m.bonds) near(measure(m,pair),measure(d,pair))
    assert.equal(toPDB(m),before)
    assert.throws(()=>mutate(d,1,'A'))
    assert.throws(()=>edit(d,'invert',1))
    roundTrip(d)
  }
  assert.throws(()=>edit(buildPeptide('G'),'invert'),/Glycine/)
})

test('N-acetyl and C-amide caps compose in either order without moving existing atoms',()=>{
  for (const [kind,second] of [['acetyl','amide'],['amide','acetyl']]) {
    const m=buildPeptide('ACTI'), source=toPDB(m)
    const n=edit(edit(m,kind,1),second,1)
    assert.equal(toPDB(m),source)
    assert.equal(n.atoms.length,m.atoms.length+3)
    assert.ok(!n.atoms.some(a=>a.name==='OXT'))
    assert.deepEqual(n.atoms.slice(0,m.atoms.length-1),m.atoms.slice(0,-1))
    const ace=n.residues.findIndex(r=>r.name==='ACE'), amide=n.residues.findIndex(r=>r.name==='NH2')
    near(measure(n,[id(n,ace,'C'),id(n,0,'N')]),1.329)
    near(measure(n,[id(n,3,'C'),id(n,amide,'N')]),1.329)
    near(measure(n,[id(n,ace,'C'),id(n,0,'N'),id(n,0,'CA'),id(n,0,'C')]),-57)
    assert.throws(()=>edit(n,kind,2),/already linked/)
    assert.throws(()=>edit(n,'cycle',1),/already linked/)
    roundTrip(n)
  }
  const imported=parsePDB(toPDB(buildPeptide('AA')))
  assert.throws(()=>edit(imported,'acetyl'),/builder/)
})

test('a deposited disulfide can be reconnected in place only in valid geometry',()=>{
  const m=parsePDB(readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8'))
  const a=id(m,22,'SG'),b=id(m,87,'SG')
  assert.throws(()=>edit(m,'disulfide',22,87),/linked/)
  assert.throws(()=>edit(m,'invert',22),/link/)
  m.bonds=m.bonds.filter(p=>!(p.includes(a)&&p.includes(b)))
  m.conect=m.conect.filter(p=>!(p.includes(m.atoms[a].serial)&&p.includes(m.atoms[b].serial)))
  m.header=m.header.filter(line=>!line.startsWith('SSBOND'))
  const linked=edit(m,'disulfide',22,87)
  assert.equal(linked.bonds.length,m.bonds.length+1)
  assert.deepEqual(linked.atoms,m.atoms)
  roundTrip(linked)
  assert.throws(()=>edit(buildPeptide('CAAC'),'disulfide',0,3),/sulfur/)
  assert.throws(()=>edit(buildPeptide('AA'),'disulfide',0,1),/cysteines/)
})

// Synthetic test of closure geometry only. Arrange six trans peptide units
// as the edges of a hexagon, with Cα at its vertices.
function ringFixture() {
  const m=buildPeptide('GGGGGG')
  const point=(x,len,deg)=>[x+len*Math.cos(deg*Math.PI/180),len*Math.sin(deg*Math.PI/180)]
  const [x0,y0]=point(0,1.525,116.2), [x1,y1]=point(1.329,1.458,-58.3)
  const dx=x1-x0, dy=y1-y0, radius=Math.hypot(dx,dy)
  for (let i=0;i<6;i++) {
    const [x,y]=point(0,radius,i*60), [u,v]=point(0,radius,(i+1)*60)
    const cos=(dx*(u-x)+dy*(v-y))/radius**2, sin=(dx*(v-y)-dy*(u-x))/radius**2
    function place(ri,name,[a,b]) {
      Object.assign(m.atoms[id(m,ri,name)],{x:x+(a-x0)*cos-(b-y0)*sin,y:y+(b-y0)*cos+(a-x0)*sin,z:0})
    }
    place(i,'CA',[x0,y0])
    place(i,'C',[0,0])
    place(i,'O',point(0,1.231,-122))
    place((i+1)%6,'N',[1.329,0])
  }
  return m
}
test('cycle removes only OXT and closes a prepositioned peptide without forced movement',()=>{
  const m=ringFixture(), n=edit(m,'cycle',2)
  assert.deepEqual(n.atoms,m.atoms.slice(0,-1))
  near(measure(n,[id(n,-1,'C'),id(n,0,'N')]),1.329)
  assert.throws(()=>edit(n,'cycle'),/linked/)
  assert.throws(()=>edit(buildPeptide('GGGGGG'),'cycle'),/prepositioned/)
  const oxygen=m.atoms[id(m,-1,'O')]
  const carbon=m.atoms[id(m,-1,'C')]
  Object.assign(oxygen,{x:carbon.x,y:carbon.y,z:1.231})
  assert.throws(()=>edit(m,'cycle'),/planar/)
  roundTrip(n)
})

test('explicit H, ambiguous conformers and source chain breaks block unsupported edits',()=>{
  const m=buildPeptide('AGA')
  m.atoms[0].altloc='A'
  assert.throws(()=>edit(m,'invert'),/alternate/)
  m.atoms[0].altloc=''
  m.atoms[0].element='H'
  assert.throws(()=>edit(m,'acetyl'),/hydrogens/)
  m.atoms[0].element='N'
  m.atoms[id(m,1,'N')].x+=8
  assert.throws(()=>edit(m,'amide'),/breaks/)
})
