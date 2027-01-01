import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {peptideReview,peptideDefinitions,peptideCSV} from './peptide-review-model.js'
import {makeProject,change,restore,serialize} from './project.js'
import {buildPeptide,toPDB} from './model.js'
import {D_NAMES} from './peptide.js'

const peptide=sequence=>makeProject({kind:'sequence',sequence,shape:'extended'},{name:'Local model'})
const edit=(doc,kind,ri=0)=>change(doc,{action:'chemistry',kind,ri})
const reopen=doc=>restore(JSON.parse(JSON.stringify(serialize(doc))))
const site=(m,ri,name)=>m.residues[ri].atoms.map(i=>m.atoms[i]).find(a=>a.name===name)

test('Standard sequence, provenance and geometry survive a project round trip',()=>{
  const letters='ACDEFGHIKLMNPQRSTVWY',source=peptide(letters),r=peptideReview(source)
  assert.equal(r.readiness.sequence,letters)
  assert.equal(r.generated,true)
  assert.equal(r.readiness.parameterized,false)
  assert.equal(r.chains[0].topology,'Linear')
  assert.equal(r.chains[0].nTerminus,'No external link')
  assert.equal(r.chains[0].cTerminus,'No external link')
  assert.equal(r.links.length,19)
  assert.equal(r.sites.filter(r=>r.geometry==='Achiral').length,1)
  assert.ok(r.sites.every(s=>s.issues.length===0))
  assert.deepEqual(peptideReview(reopen(source)),r)
  assert.equal(peptideCSV(r).trim().split('\n').length,21)
})
test('Versioned heavy atom definitions carry provenance and are independent of the active model',()=>{
  const defs=peptideDefinitions()
  assert.equal(defs.length,41)
  assert.equal(new Set(defs.map(d=>d.code)).size,41)
  for(const d of defs){
    assert.match(d.version,/^studio-peptide\/1$/)
    assert.match(d.rights,/MIT/)
    assert.ok(d.source&&d.use&&d.atoms.length&&d.bonds.every(p=>p.every(a=>d.atoms.includes(a))))
  }
  defs[0].atoms.pop()
  assert.notDeepEqual(peptideDefinitions()[0],defs[0])
})
test('D forms are recognized from deposited IDs, including when project labels are unavailable',()=>{
  for(const [letter,code] of Object.entries(D_NAMES)){
    const doc=makeProject({kind:'sequence',sequence:'G'+letter+'G',shape:'helix'})
    edit(doc,'invert',1)
    const raw=toPDB(doc.model)
    for(const project of [doc,reopen(doc),makeProject({kind:'pdb',text:raw})]){
      const r=peptideReview(project)
      assert.equal(r.sites[1].geometry,'D',code)
      assert.equal(r.sites[1].stereo,'D')
      assert.equal(r.sites[1].code,code)
      assert.deepEqual(r.sites[1].issues,[])
      assert.equal(r.readiness.sequence,null)
      assert.match(r.readiness.blocks.join(' '),/D stereo/)
    }
  }
})
test('Terminal caps and inversion remain explicit and block a lossy simple sequence',()=>{
  const doc=peptide('ACTI')
  edit(doc,'acetyl',1)
  edit(doc,'amide',1)
  edit(doc,'invert',1)
  const before=toPDB(doc.model),r=peptideReview(doc)
  assert.deepEqual(peptideReview(reopen(doc)),r)
  assert.equal(toPDB(doc.model),before)
  assert.equal(r.chains.length,1)
  assert.match(r.chains[0].nTerminus,/ACE/)
  assert.match(r.chains[0].cTerminus,/NH2/)
  assert.equal(r.chains[0].encoded,'A[DCY]TI')
  assert.equal(r.links.filter(l=>l.kind==='Terminal cap').length,2)
  assert.equal(r.readiness.sequence,null)
  assert.match(r.readiness.blocks.join(' '),/caps/)
  assert.deepEqual(r.changes.map(e=>e.kind),['acetyl','amide','invert'])
  assert.equal(r.readiness.preparation.single.Drop,2)
})
// Six ideal trans peptide units in a plane, as in peptide.test.js. Load from
// coordinates and close through the actual project edit so replay is exercised.
function ringInput(){
  const m=buildPeptide('GGGGGG')
  const vector=(r,d)=>[r*Math.cos(d*Math.PI/180),r*Math.sin(d*Math.PI/180)]
  const [x0,y0]=vector(1.525,116.2),[x1,y1]=vector(1.458,-58.3)
  const dx=1.329+x1-x0,dy=y1-y0,R=Math.hypot(dx,dy)
  for(let i=0;i<6;i++){
    const [x,y]=vector(R,i*60),[u,v]=vector(R,i*60+60)
    const c=(dx*(u-x)+dy*(v-y))/R**2,s=(dx*(v-y)-dy*(u-x))/R**2
    const put=(r,n,a,b)=>Object.assign(site(m,r,n),{x:x+(a-x0)*c-(b-y0)*s,y:y+(b-y0)*c+(a-x0)*s,z:0})
    put(i,'CA',x0,y0)
    put(i,'C',0,0)
    put(i,'O',...vector(1.231,-122))
    put((i+1)%6,'N',1.329,0)
  }
  return {kind:'pdb',text:toPDB(m)}
}
test('Explicit cyclic closure is distinct from nearby termini, break and disulfide',()=>{
  const doc=makeProject(ringInput(),{source:'Synthetic geometry'})
  assert.equal(peptideReview(doc).chains[0].topology,'Linear')
  edit(doc,'cycle')
  const report=peptideReview(doc)
  assert.equal(report.chains[0].topology,'Cyclic')
  assert.deepEqual(report.links.find(l=>l.kind==='Head to tail').issues,[])
  assert.equal(report.links.find(l=>l.kind==='Head to tail').geometry.angles.length,3)
  assert.equal(report.links.find(l=>l.kind==='Head to tail').evidence,'CONECT')
  assert.equal(report.readiness.sequence,null)
  assert.equal(report.source,'Synthetic geometry')
  assert.deepEqual(peptideReview(reopen(doc)),report)
  const roundtrip=makeProject({kind:'pdb',text:toPDB(doc.model)})
  assert.equal(peptideReview(roundtrip).chains[0].topology,'Cyclic')
  const {model:m}=roundtrip
  site(m,0,'N').x+=4
  assert.match(peptideReview(roundtrip).links.find(l=>l.kind==='Head to tail').issues.join(' '),/Closure/)
  m.bonds=m.bonds.filter(([a,b])=>!(m.atoms[a].ri===1&&m.atoms[b].ri===2))
  assert.equal(peptideReview(roundtrip).chains[0].topology,'Interrupted')
})
test('A multichain Fab shows its nine deposited S–S connections, independent of backbone closure',()=>{
  const doc=makeProject({kind:'pdb',text:readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')},{example:'antibody'})
  const r=peptideReview(doc)
  assert.equal(r.chains.length,3)
  assert.ok(r.chains.every(g=>g.topology==='Linear'))
  assert.equal(r.links.filter(l=>l.kind==='Disulfide').length,9)
  assert.equal(r.readiness.sequence,null)
  assert.match(r.readiness.blocks.join(' '),/disulfide/)
})
test('Contradictory coordinates, unrecognized residues, gaps and explicit linkers stay visible',()=>{
  const doc=peptide('ACTI')
  edit(doc,'invert',1)
  const m=doc.model
  m.residues[1].name='CYS'
  m.residues[2].name='UNK'
  const ri=m.residues.length,k=m.atoms.length
  m.residues.push({ri,name:'LNK',number:20,chain:'A',hetero:true,atoms:[k],segment:0})
  m.atoms.push({...m.atoms[0],name:'X',ri,serial:1000})
  m.bonds.push([k,m.residues[0].atoms[1]],[k,m.residues[1].atoms[1]])
  const r=peptideReview(doc)
  assert.equal(r.readiness.sequence,null)
  assert.match(r.sites[1].issues.join(' '),/disagrees/)
  assert.match(r.sites[2].issues.join(' '),/No built-in definition/)
  assert.equal(r.links.filter(l=>l.kind==='Possible linker').length,2)
  doc.preview={}
  assert.throws(()=>peptideReview(doc),/Finish the current edit/)
})
