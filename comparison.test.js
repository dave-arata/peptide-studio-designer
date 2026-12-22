import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB,mutate} from './model.js'
import {compareStructures,comparisonCSV} from './comparison.js'
import {makeProject} from './project.js'
import {toolAPI} from './tool-api.js'
import {saveBookmark} from './bookmarks.js'

const fixture=id=>parsePDB(readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8'))
const near=(a,b,tol=1e-10)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<tol,a+' ≠ '+b)
function atom(m,ri,name,[x,y,z],extra={}) {
  const a={name,x,y,z,element:name[0],occupancy:1,ri,...extra}
  m.residues[ri].atoms.push(m.atoms.length)
  m.atoms.push(a)
  return a
}
function points(coords) {
  const m={atoms:[],residues:[]}
  coords.forEach(([x,y,z,chain='A',number=m.residues.length+1,icode=''],i)=>{
    m.residues.push({name:'LEU',chain,number,icode,atoms:[],hetero:false})
    atom(m,i,'CA',[x,y,z])
  })
  return m
}
function rotate(m) {
  const copy=structuredClone(m)
  // 120° about a body diagonal and a translation.
  for (const a of copy.atoms) [a.x,a.y,a.z]=[5+a.z,a.x-16,12+a.y]
  return copy
}
const triangle=[[0,0,0],[4,0,0],[2,3,0]]

test('saved selections fit across tabs by author IDs, not indices, residue names or segment numbering',()=>{
  const ref=points([[1,1,2,'A',9],[0,0,0,'H',2],[4,0,0,'H',2,'A'],[2,3,0,'L',2]])
  const doc={model:ref,options:{marked:[1,2,3]},bookmarks:{selections:[],views:[]}}
  saveBookmark(doc,'selections','Pocket')
  const selection=doc.bookmarks.selections[0]
  const other=rotate(points([[4,0,0,'H',2,'A'],[1,1,7,'A',9],[0,0,0,'H',2],[2,3,0,'L',2]]))
  other.residues[2].name='PHE'
  other.residues[0].segment=2
  for(const [a,b,onReference] of [[ref,other,true],[other,ref,false]]){
    const result=compareStructures(a,b,null,{selection,onReference})
    near(result.rmsd,0)
    assert.equal(result.fitCount,3)
    near(result.rows.find(row=>!row.fit).ca,5)
    assert.match(comparisonCSV(result,'before','after'),/"Pocket","(current|reference)"/)
  }
  other.residues[0].icode='B'
  assert.throws(()=>compareStructures(ref,other,null,{selection,onReference:true}),/2 of 3/)
  assert.throws(()=>compareStructures(ref,other,null,{selection}),/unavailable/)
})

test('a proper fit recovers rotations, including 180°, without changing either input',()=>{
  const reference=points(triangle)
  atom(reference,0,'CB',[1.25,0.75,2])
  const current=rotate(reference)
  for (let a of current.atoms) [a.x,a.y,a.z]=[-a.x,-a.y,a.z]
  const original=structuredClone([reference,current])
  let result=compareStructures(reference,current)
  near(result.rmsd,0)
  near(result.rows[0].side,0)
  assert.equal(result.matched,3)
  assert.equal(result.fitCount,3)
  assert.deepEqual([reference,current],original)
  const halfTurn=structuredClone(reference)
  for (const a of halfTurn.atoms) [a.x,a.y,a.z]=[-a.x+9,-a.y+1,a.z+3]
  result=compareStructures(reference,halfTurn)
  near(result.rmsd,0)
  near(result.rows[0].side,0)
})

test('noisy 3D coordinates agree with an independent SVD least-squares fit',()=>{
  const reference=points([...triangle,[5,1,1],[-2,0,2]])
  const current=points([[4,8,-3],[6,7,-1],[6,12,-3],[6,10,3],[4,7,-6]])
  const result=compareStructures(reference,current)
  // NumPy SVD of centered current.T @ centered reference, enforcing det(R)=1.
  near(result.rmsd,1.6084009607530152)
  const expected=[1.6021622323588833,1.7106083312334481,1.288416650157983,1.9989582155777137,1.3363428299069335]
  result.rows.forEach((row,i)=>near(row.ca,expected[i]))
  near(compareStructures(current,reference).rmsd,result.rmsd)
})

test('a mirrored anisotropic box cannot be superimposed by a proper rotation',()=>{
  const corners=[]
  for (const x of [-1,1]) for (const y of [-2,2]) for (const z of [-3,3]) corners.push([x,y,z])
  const r=points(corners),m=rotate(r)
  for (const a of m.atoms) a.x=-a.x
  // The best proper fit leaves a reflection on the shortest (x) axis.
  near(compareStructures(r,m).rmsd,2)
})

test('reject underdetermined fits, unknown fit chains and invalid coordinates',()=>{
  const reference=points(triangle)
  for (const current of [
    points([[1,2,3],[4,5,6]]),
    points([[0,0,0],[1,1,1],[2,2,2]]),
    points([[7,8,9],[7,8,9],[7,8,9]])
  ]) {
    assert.throws(()=>compareStructures(reference,current),/non-collinear/)
    assert.throws(()=>compareStructures(current,reference),/non-collinear/)
  }
  assert.throws(()=>compareStructures(reference,reference,'X'),/non-collinear/)
  const bad=structuredClone(reference)
  bad.atoms[1].x=NaN
  assert.throws(()=>compareStructures(reference,bad),/coordinates/)
})

test('author identifiers survive gaps, insertion codes, duplicates, missing atoms and alternate Cα atoms',()=>{
  const base=[...triangle,[5,6,7,'A',3,'A'],[6,7,1],[4,9,3],[4,8,9],[4,4,1]]
  const before=points(base)
  const after=points([...base,[12,1,3,'A',8],[4,4,4,'A',9]])
  // Replace site 2 by a new site and duplicate site 8. Only three pairs remain
  // after excluding alternates, zero occupancy and a missing alpha carbon.
  after.residues[1].number=11
  after.atoms[4].altloc='A'
  atom(after,4,'CA',[5,6,7],{altloc:'B'})
  after.atoms[5].occupancy=0
  after.atoms[6].name='C'
  const result=compareStructures(before,after)
  assert.deepEqual(result.rows.map(row=>row.site),['1','3','3A','5','6','7'])
  assert.deepEqual(result.rows.map(row=>row.fit),[true,true,true,false,false,false])
  assert.equal(result.matched,3)
  assert.equal(result.skipped,7)
  assert.equal(result.rows[2].ri,3)
  assert.ok(result.rows.slice(3).every(row=>row.ca===null))
  near(result.rmsd,0)
})

test('shared side-chain RMSD omits ambiguous sites, terminal oxygen, H, isotope labels and substitutions',()=>{
  const r=points(triangle)
  for (const name of ['CB','CG','CD1','CD2','OXT','O','N','C','H','D','T'])
    atom(r,0,name,[1,2,3])
  atom(r,1,'CB',[2,3,4])
  const m=structuredClone(r)
  for (const a of m.atoms) {
    if (a.name==='CA') continue
    a.x+=a.name==='CB'?3:a.name==='CG'?4:100
    if (a.name==='CD2') a.altloc='A'
  }
  atom(m,0,'CD1',[1,2,3])
  m.residues[1].name='VAL'
  const {rows}=compareStructures(r,rotate(m))
  near(rows[0].side,Math.sqrt((3**2+4**2)/2))
  assert.equal(rows[1].side,null)
  assert.equal(rows[1].from,'LEU')
  assert.equal(rows[1].to,'VAL')
  assert.equal(rows[2].side,null)
})

test('contacts use unordered stable site pairs, exclude unmatched sites and count each changed pair once',()=>{
  const base=[[0,0,0,'A',1],[10,0,0,'A',2],[0,10,0,'A',3]]
  const partner=[0,0,3,'B',1,'A']
  const r=points([...base,partner,[0,10,2,'C',1]])
  const m=points([partner,...base])
  m.residues[0].name='VAL'
  const unchanged=compareStructures(r,m,'A')
  assert.equal(unchanged.gained,0)
  assert.equal(unchanged.lost,0)
  assert.equal(unchanged.skipped,1)
  m.atoms[0].x=10
  const result=compareStructures(r,rotate(m),'A')
  assert.equal(result.fitCount,3)
  assert.equal(result.matched,4)
  near(result.rmsd,0)
  assert.equal(result.rows[0].fit,false)
  near(result.rows[0].ca,10)
  assert.equal(result.gained,1)
  assert.equal(result.lost,1)
  assert.deepEqual(result.rows[0].gained,['A LEU 2'])
  assert.deepEqual(result.rows[0].lost,['A LEU 1'])
  assert.deepEqual(result.rows[1].lost,['B LEU 1A'])
  assert.deepEqual(result.rows[2].gained,['B VAL 1A'])
})

test('comparison CSV identifies each model, fit mask, coverage, contact changes and missing measurements',()=>{
  const r=points([...triangle,[4,2,1,'B',3,'A'],[4,4,4,'C',5]])
  const m=points([...triangle,[40,20,10,'B',3,'A']])
  const output=comparisonCSV(compareStructures(r,m,'A'),'=malicious','after, "test"')
  const lines=output.trim().split('\r\n')
  assert.equal(lines.length,5)
  assert.match(lines[0],/"reference","current","fit_ca_count","matched_ca_count","skipped_sites"/)
  assert.match(lines[0],/"in_fit","ca_shift_A","shared_side_chain_rmsd_A"/)
  assert.ok(lines[1].startsWith('"\'=malicious","after, ""test""","3","4","1","80.000"'))
  assert.ok(lines[1].includes('"yes","0.000000",""'))
  assert.match(lines.at(-1),/"B","3A","LEU","LEU","no"/)
  assert.ok(lines.at(-1).includes('A LEU 2'))
})

test('bundled structures retain polymer coverage and interchain contacts after superposition',()=>{
  for (const [id,total] of [['1L2Y',20],['1UBQ',76],['1FDL',561]]) {
    const m=fixture(id)
    const result=compareStructures(m,rotate(m))
    assert.equal(result.fitCount,total)
    assert.equal(result.skipped,0)
    assert.equal(result.gained+result.lost,0)
    near(result.rmsd,0)
    for (const row of result.rows) {
      near(row.ca,0)
      if (row.side!=null) near(row.side,0)
    }
  }
  const trp=fixture('1L2Y')
  const result=compareStructures(trp,mutate(trp,5,'Y'))
  near(result.rmsd,0)
  assert.deepEqual([result.rows[5].from,result.rows[5].to,result.rows[5].side],['TRP','TYR',null])
})

test('moving lysozyme away from the 1FDL Fab leaves the heavy chain fit unchanged',()=>{
  const r=fixture('1FDL'),m=structuredClone(r)
  for (const atom of m.atoms) if (m.residues[atom.ri].chain==='Y') atom.x+=200
  const result=compareStructures(r,m,'H')
  assert.equal(result.fitCount,218)
  assert.equal(result.matched,561)
  near(result.rmsd,0)
  for (const row of result.rows) near(row.ca,row.chain==='Y'?200:0)
  assert.equal(result.lost,30)
  assert.equal(result.gained,0)
})

test('inclusive fit range keeps insertion codes and reports shifts and contacts outside the fit',()=>{
  const reference=points([
    [10,1,0,'A',10],[0,0,0,'A',10,'A'],[0,0,3,'B',10,'A'],
    [5,0,0,'A',10,'B'],[2,4,0,'A',11],[18,4,0,'A',12]
  ])
  const before=structuredClone(reference)
  before.atoms[0].x+=11
  before.atoms[2].z+=10
  before.atoms[5].z+=8
  const result=compareStructures(reference,rotate(before),'A',{start:'10A',end:'11'})
  assert.equal(result.fitCount,3)
  assert.equal(result.matched,6)
  assert.equal(result.skipped,0)
  assert.deepEqual(result.rows.filter(r=>r.fit).map(r=>r.chain+r.site),['A10A','A10B','A11'])
  near(result.rmsd,0)
  near(result.rows[0].ca,11)
  near(result.rows[2].ca,10)
  near(result.rows[5].ca,8)
  assert.equal(result.lost,1)
  assert.deepEqual(result.rows[2].lost,['A LEU 10A'])
  const report=comparisonCSV(result,'initial','edited').trim().split('\r\n')
  assert.equal(report.length,7)
  assert.match(report[1],/"A","10","LEU","LEU","no","11.000000"/)
  assert.match(report[2],/"A","10A","LEU","LEU","yes","0.000000"/)
})

test('fit follows current author sequence order, including reverse insertion runs and reference gaps',()=>{
  const base=[[0,0,0,'',100,'A'],[4,0,0,'',100],[2,3,0,'',101],[0,3,4,'',119]]
  const current=points([[0,1,2,'',100,'B'],...base])
  const result=compareStructures(points(base),current,'',{start:'100B',end:101})
  assert.equal(result.fitCount,3)
  assert.equal(result.matched,4)
  assert.equal(result.skipped,1)
  assert.deepEqual(result.rows.filter(r=>r.fit).map(r=>r.site),['100A','100','101'])
  near(result.rmsd,0)
  const negative=points(triangle.map((p,i)=>[...p,'A',i-2]))
  assert.equal(compareStructures(negative,negative,'A',{start:-2,end:0}).fitCount,3)
})

test('range errors never silently broaden the fit',()=>{
  const m=points([...triangle,[7,8,9,'A',4],[9,4,2,'A',4]])
  const range=(start,end,chain='A')=>compareStructures(m,m,chain,{start,end})
  assert.throws(()=>range('1','3',null),/select a chain/i)
  assert.throws(()=>range('1',''),/both author positions/)
  assert.throws(()=>range('3','1'),/sequence order/)
  assert.throws(()=>range('1','3B'),/not found/)
  assert.throws(()=>range('1','4'),/ambiguous/)
  assert.throws(()=>range('1','2'),/non-collinear/)
  assert.equal(range('1','3').fitCount,3)
  assert.equal(compareStructures(m,m,'A').fitCount,3)
})

test('comparison controller uses the assigned 1FDL CDRs without narrowing the displacement report',()=>{
  const text=readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')
  const doc=makeProject({kind:'pdb',text},{example:'antibody'})
  const api=toolAPI(doc,{},()=>doc,()=>{})
  const reference=api.references()[0]
  const loop=api.differences(reference,'H',doc.roles.H.cdrs[2])
  assert.equal(loop.fitCount,10)
  assert.equal(loop.matched,561)
  assert.equal(loop.rows.length,561)
  assert.deepEqual(loop.rows.filter(r=>r.fit).map(r=>r.site),Array.from({length:10},(_,i)=>String(96+i)))
  assert.equal(api.differences(reference,'H').fitCount,218)
  assert.equal(api.differences(reference,null).fitCount,561)
})
