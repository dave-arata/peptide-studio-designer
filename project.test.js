import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  annotate, change, closePairs, fromFASTA, goTo, highlights, makeProject, pairs, restore, samples, serialize,
} from './project.js'

const peptide = () => makeProject({kind:'sequence',sequence:'GAKLSDW',shape:'helix'})
const mutation = (ri,letter) => ({action:'mutate',ri,letter,rotamer:1})
const torsion = {action:'torsion',ri:2,kind:'phi',degrees:-88}
const json = data => JSON.parse(JSON.stringify(data))
const region = (name,start,end) => ({name,start,end})
const annotation = {
  action:'annotate',chain:'H',role:'Heavy',
  cdrs:[region('CDR1','26A','27')],
}

// Residue 26A lies between 26 and 27 in file order. Only the two outer
// residues of H are close to Y, so CDR and contact views are disjoint.
function insertionProject() {
  return makeProject({kind:'pdb',text:[
    'ATOM      1  CA  ALA H  26       0.000   0.000   0.000  1.00 20.00           C',
    'ATOM      2  CA  ALA H  26A      5.000   0.000   0.000  1.00 20.00           C',
    'ATOM      3  CA  ALA H  27      10.000   0.000   0.000  1.00 20.00           C',
    'ATOM      4  CA  ALA H  28      15.000   0.000   0.000  1.00 20.00           C',
    'TER',
    'ATOM      5  CA  ALA Y   1      15.000   3.000   0.000  1.00 20.00           C',
    'ATOM      6  CA  ALA Y   2       0.000   3.000   0.000  1.00 20.00           C',
    'END',
  ].join('\n')})
}

test('plain sequences and one-record FASTA build all three peptide conformations',()=>{
  const sequence = fromFASTA('  >test record\r\n g a K \r\nlsD W \r\n')
  assert.equal(sequence,'GAKLSDW')
  assert.equal(fromFASTA('gaK\nlsd W'),sequence)
  assert.throws(()=>fromFASTA('>first\nGA\n>second\nSD'))
  for (const [shape,ss] of [['helix','helix'],['strand','sheet'],['extended','coil']]) {
    const d = makeProject({kind:'sequence',sequence,shape})
    assert.equal(d.model.residues.map(r=>r.letter).join(''),sequence)
    assert.ok(d.model.residues.every(r=>r.ss===ss))
    assert.equal(d.roles.A.role,'Peptide')
    assert.equal(d.options.style,'cartoon')
    assert.equal(d.dirty,true)
    assert.equal(d.saved,-1)
  }
  assert.equal(makeProject({kind:'sequence',sequence:'GA'}).options.style,'sticks')
  for (const text of ['>empty\n','A*G','ALX']) {
    assert.throws(()=>makeProject({kind:'sequence',sequence:fromFASTA(text)}))
  }
  assert.throws(()=>makeProject({kind:'sequence',sequence,shape:'bad'}))
})

test('bundled examples open the intended structure, chain roles and starting residue',()=>{
  const cases = [
    ['antibody','1FDL',561,{L:'Light',H:'Heavy',Y:'Antigen'},'H',100,'ASP'],
    ['protein','1UBQ',76,{A:'Protein'},'A',48,'LYS'],
    ['peptide','1L2Y',20,{A:'Peptide'},'A',6,'TRP'],
  ]
  for (const [example,id,count,roles,chain,number,name] of cases) {
    const text = readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8')
    const d = makeProject({kind:'pdb',text},{example})
    assert.equal(d.name,samples[example].name)
    assert.equal(d.source,'PDB '+id)
    assert.equal(d.model.residues.filter(r=>!r.hetero).length,count)
    const selected = d.model.residues[d.options.selected]
    assert.deepEqual([selected.chain,selected.number,selected.name],[chain,number,name])
    for (const [id,role] of Object.entries(roles)) assert.equal(d.roles[id].role,role)
    assert.equal(d.dirty,false)
    if(example==='antibody') {
      const loops=highlights(d).map(i=>d.model.residues[i])
      assert.equal(loops.length,43)
      assert.ok(loops.includes(selected))
      assert.equal(loops.filter(r=>r.chain==='H').length,25)
      assert.equal(loops.filter(r=>r.chain==='L').length,18)
      assert.equal(loops.filter(r=>r.chain==='Y').length,0)
    } else assert.deepEqual(highlights(d),[])
  }
})

test('short-contact flag ignores peptide bonds, same-residue atoms and hydrogens',()=>{
  const d=peptide()
  const m=d.model
  const before=closePairs(m,3)
  assert.equal(before,0)
  const a=m.atoms[m.residues[3].atoms[1]]
  const b=m.atoms[m.residues[0].atoms[0]]
  Object.assign(b,{x:a.x,y:a.y,z:a.z})
  assert.ok(closePairs(m,3)>before)
  b.element='H'
  assert.equal(closePairs(m,3),before)
})

test('undo and branching discard the abandoned redo and invalidate its saved position',()=>{
  const d = peptide()
  const op = mutation(1,'Y')
  change(d,op)
  op.letter = 'Q'
  assert.equal(d.history[0].letter,'Y')
  const first = d.model
  change(d,mutation(3,'V'))
  d.saved = 2
  goTo(d,1)
  assert.deepEqual(d.model,first)
  assert.ok(d.dirty)
  goTo(d,2)
  assert.equal(d.dirty,false)
  assert.equal(d.model.residues[3].letter,'V')
  goTo(d,1)
  change(d,mutation(4,'A'))
  assert.equal(d.saved,-1)
  assert.equal(d.dirty,true)
  assert.equal(d.history.length,2)
  goTo(d,0)
  assert.deepEqual(d.model,d.original.model)
  assert.equal(d.reference,null)
  goTo(d,2)
  assert.equal(d.model.residues.map(r=>r.letter).join(''),'GYKLADW')
  assert.deepEqual(d.reference,first)
  goTo(d,3)
  assert.equal(d.cursor,2)
})

test('duplicate projects can branch without changing the source tab or its redo history',()=>{
  const d = peptide()
  change(d,mutation(1,'Y'))
  d.camera = {target:[0,1,2],yaw:0,pitch:0,distance:26}
  const copy = restore(serialize(d))
  copy.camera.target[0] = 42
  assert.equal(d.camera.target[0],0)
  goTo(copy,0)
  change(copy,mutation(1,'F'))
  assert.equal(copy.model.residues[1].letter,'F')
  assert.equal(d.history[0].letter,'Y')
  assert.equal(restore(json(serialize(d))).model.residues[1].letter,'Y')
})

test('uncached undo and redo restore the correct geometry and previous comparison state',()=>{
  const d = peptide()
  change(d,mutation(1,'Y'))
  const first = d.model
  for (let i=0;i<33;i++) change(d,{...torsion,degrees:-70+i})
  const last = d.model, previous = d.reference
  d.cache.clear()
  goTo(d,1)
  assert.deepEqual(d.model,first)
  goTo(d,d.history.length)
  assert.deepEqual(d.model,last)
  assert.deepEqual(d.reference,previous)
})

test('failed edits preserve geometry, pending redo, saved state, cursor and selection',()=>{
  const d = peptide()
  change(d,mutation(1,'Y'))
  change(d,torsion)
  d.saved = d.cursor
  const edited = d.model
  goTo(d,1)
  d.options.atom = 0
  d.options.distance = [0,1]
  const before = structuredClone(d)
  for (const bad of [mutation(-1,'K'),mutation(1,'?'),{...torsion,ri:0},
    {...annotation,chain:'A'},{action:'unknown',ri:1}]) {
    assert.throws(()=>change(d,bad))
    assert.deepEqual(d,before)
  }
  goTo(d,2)
  assert.deepEqual(d.model,edited)
  assert.equal(d.dirty,false)
  assert.equal(d.options.atom,-1)
  assert.deepEqual(d.options.distance,[])
})

test('CDR ranges include insertion codes and both endpoints, independently of interface mode',()=>{
  const d = insertionProject()
  assert.equal(d.model.residues[1].icode,'A')
  change(d,annotation)
  assert.deepEqual(highlights(d),[1,2])
  assert.deepEqual(d.roles.H.cdrs,annotation.cdrs)
  assert.equal(d.reference,null)
  const contacts = pairs(d.model)
  assert.deepEqual(contacts.map(p=>[p.ri,p.rj]),[[0,5],[3,4]])
  d.interfaceView = true
  assert.deepEqual(highlights(d).sort((a,b)=>a-b),[0,3,4,5])
  const reopened = restore(json(serialize(d)))
  assert.equal(reopened.interfaceView,true)
  reopened.interfaceView = false
  assert.deepEqual(highlights(reopened),[1,2])
  goTo(reopened,0)
  assert.deepEqual(highlights(reopened),[])
  goTo(reopened,1)
  assert.deepEqual(highlights(reopened),[1,2])
  change(reopened,{...annotation,cdrs:[region('CDR1',26,26),region('CDR3',28,28)]})
  assert.deepEqual(highlights(reopened),[0,3])
})

test('annotation rejects overlapping, reversed, absent and ambiguous residue boundaries',()=>{
  const {model} = insertionProject()
  const valid = region('CDR1','26','26A')
  for (const cdrs of [
    [valid,region('CDR2','26A','28')],[region('CDR1','27','26A')],
    [valid,region('CDR1','27','28')],[region('CDR3','26','26A'),region('CDR2','27','28')],
    [region('CDR1','26B','27')],[region('invalid','26','27')],[valid,valid,valid,valid],
  ]) assert.throws(()=>annotate(model,{...annotation,cdrs}))
  assert.throws(()=>annotate(model,{...annotation,role:'invalid'}))
  assert.throws(()=>annotate(model,{...annotation,chain:'Z'}))
  model.residues.push({...model.residues[1],segment:2})
  assert.throws(()=>annotate(model,annotation))
})

test('save and recovery replay mutations and torsions, preserve comparison and distinguish unsaved changes',()=>{
  const d = peptide()
  change(d,mutation(1,'F'))
  d.saved = d.cursor
  change(d,torsion)
  const old = d.reference
  change(d,{...annotation,chain:'A',cdrs:[region('CDR2','2','4')]})
  assert.equal(d.reference,old)
  d.compare = d.measuring = true
  d.camera = {target:[1,2,3],yaw:.1,pitch:-.2,distance:45}
  Object.assign(d.options,{mode:'fly',style:'spheres',color:'element',speed:2,selected:0,atom:1,
    water:true,ligands:false,hidden:['A'],distance:[0,1,2,3]})
  for (const recovery of [false,true]) {
    const data = json(serialize(d,recovery))
    assert.equal('model' in data,false)
    assert.equal('cache' in data,false)
    const restored = restore(data,recovery)
    for (const key of ['model','reference','roles','history','cursor','compare','measuring','camera','options'])
      assert.deepEqual(restored[key],d[key],key)
    assert.equal(restored.dirty,recovery)
    assert.equal(restored.saved,recovery?1:3)
    goTo(restored,1)
    assert.equal(restored.dirty,!recovery)
    goTo(restored,0)
    assert.equal(restored.compare,false)
  }
})

test('restore rejects corrupted project headers and edits, and drops unsafe display indices',()=>{
  const data = json(serialize(peptide()))
  for (const patch of [
    {format:'wrong'},{version:2},{cursor:1},{cursor:-1},{history:null},
    {history:[mutation(99,'A')],cursor:1},{history:Array(5001).fill(torsion)},
  ]) assert.throws(()=>restore({...data,...patch}))
  const d = restore({...data,compare:true,options:{style:'bogus',speed:90,hidden:[2,'A'],
    selected:0,atom:8,distance:[1,-1,2,1.5,3]}})
  assert.equal(d.compare,false)
  assert.equal(d.options.style,'cartoon')
  assert.equal(d.options.speed,4)
  assert.deepEqual(d.options.hidden,['A'])
  assert.equal(d.options.atom,-1)
  assert.deepEqual(d.options.distance,[1,2])
})
