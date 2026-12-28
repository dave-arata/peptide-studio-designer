import test from 'node:test'
import assert from 'node:assert/strict'
import {makeProject,change,goTo} from './project.js'
import {selectionContext,anglesFor,rotateSite} from './cad-model.js'
const example=()=>makeProject({kind:'sequence',sequence:'GAKLSDW',shape:'helix'},{name:'private project'})
const ids=d=>selectionContext(d).tools.map(t=>t.id)
test('Site context is minimal and only offers supported geometry',()=>{
  const d=example()
  assert.equal(ids(d).includes('phiHelix'),false)
  assert.equal(ids(d).includes('chiMinus60'),false)
  d.options.selected=2
  const ctx=selectionContext(d)
  assert.equal(ctx.kind,'protein')
  assert.equal(ctx.recommended[0],'conformation')
  assert.ok(ids(d).includes('chiMinus60'))
  assert.doesNotMatch(JSON.stringify(ctx),/private project|GAKLSDW/)
  for(const key of ['mutate','deleteView','export','preview','torsion','chi1','save','close','undo'])assert.ok(!ids(d).includes(key))
  d.options.marked=[1,2]
  assert.equal(selectionContext(d).kind,'multiple')
  assert.ok(!ids(d).includes('conformation'))
  d.preview={model:d.model}
  assert.deepEqual(ids(d),[])
})
test('Antibody ranges, hetero sites and no selection have distinct recommendations',()=>{
  const d=example()
  d.roles.A={role:'Heavy',cdrs:[{name:'CDR3',start:'2',end:'4'}]}
  d.options.selected=2
  assert.equal(selectionContext(d).recommended[0],'loops')
  assert.ok(selectionContext(d).recommended.includes('antibodyLibrary'))
  d.options.selected=0
  assert.notEqual(selectionContext(d).recommended[0],'loops')
  d.model.residues[0]={...d.model.residues[0],hetero:true,name:'LIG'}
  assert.equal(selectionContext(d).kind,'ligand')
  assert.equal(selectionContext(d).recommended[0],'pockets')
  assert.ok(!ids(d).includes('edit'))
  d.options.selected=-1
  assert.equal(selectionContext(d).kind,'any')
  assert.equal(selectionContext(d).selection,'')
  assert.ok(!ids(d).includes('focus'))
})
test('Temporary angle changes match persistent edits and leave undo history untouched',()=>{
  for(const kind of ['phi','psi','omega','chi1']){
    const d=example(),ri=2,degrees=37.5,base=d.model,original=structuredClone(base.atoms)
    assert.ok(Number.isFinite(anglesFor(base,ri)[kind]))
    const rotated=rotateSite(base,ri,kind,degrees)
    assert.deepEqual(d.model.atoms,original)
    assert.notDeepEqual(rotated.atoms,original)
    assert.equal(d.cursor,0)
    assert.ok(Math.abs(anglesFor(rotated,ri)[kind]-degrees)<1e-5)
    change(d,{action:kind==='chi1'?'chi1':'torsion',ri,kind,degrees})
    assert.deepEqual(d.model.atoms,rotated.atoms)
    goTo(d,0)
    assert.deepEqual(d.model.atoms,original)
  }
})
