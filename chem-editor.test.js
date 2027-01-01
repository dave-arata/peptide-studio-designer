import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,edit,boxFor,history,remap,fromResult,differences,projection} from './chem-editor-model.js'
import {openChemEditor} from './chem-editor.js'

const source={
  atoms:[{symbol:'C',x:0,y:0,charge:-1,isotope:13,radicals:1,h:2,map:8,label:'α'},
    {symbol:'O',x:1.5,y:0,charge:1},{symbol:'N',x:3,y:0,h:2}],
  bonds:[{begin:0,end:1,order:1},{begin:1,end:2,order:1}]
}

test('Chemistry editor imports in Node without a GUI or a worker',()=>{
  assert.equal(typeof openChemEditor,'function')
})
test('Original ligand rotates at fixed scale, keeping depth and atom IDs independent of screen order',()=>{
  const project=projection([{x:1,y:0,z:1},{x:1,y:0,z:-1}])
  const [a,b]=project(0,0)
  assert.equal(a.depth,86)
  assert.equal(b.depth,-86)
  const [c,d]=project(Math.PI/2,0)
  assert.equal(c.x,86)
  assert.equal(d.x,-86)
  assert.deepEqual([c.i,d.i],[0,1])
  assert.equal(projection([{x:1,y:2}]),null)
})
test('Drawing keeps atom properties and maps a deletion back to the original entry',()=>{
  const g=fromResult(source)
  assert.deepEqual(g.atoms[0],{...source.atoms[0],sourceIndex:0})
  const erased=edit(g,{type:'remove',i:0}).g
  assert.deepEqual(erased.bonds,[{begin:0,end:1,order:1}])
  const extended=edit(erased,{type:'atom',i:1,x:4.5,y:0,symbol:'*'}).g
  assert.deepEqual(remap(extended.atoms,[7,9,12]),[9,12,null])
  assert.deepEqual(remap(extended.atoms,[0,1]),[1,null,null])
  assert.equal(extended.atoms.at(-1).symbol,'*')
  assert.equal(g.atoms[0].label,'α')
  assert.equal(g.bonds.length,2)
  assert.equal(source.atoms[0].sourceIndex,undefined)
})
test('Aryls can be attached or inserted separately and grow without mutating the source',()=>{
  const g=fromResult(source)
  const ring=edit(g,{type:'ring',size:6,alternating:true,i:2}).g
  assert.equal(ring.atoms.length,9)
  assert.equal(ring.bonds.filter(b=>b.order===2).length,3)
  assert.equal(ring.bonds.length,9)
  assert.equal(ring.bonds.at(-1).begin,2)
  assert.equal(ring.atoms[3].x,4.5)
  const isolated=edit(empty(),{type:'ring',size:5,x:1,y:1}).g
  assert.ok(boxFor(isolated).every(Number.isFinite))
  assert.equal(isolated.bonds.length,5)
  assert.deepEqual(boxFor(empty()),[-6,-4,12,8])
  assert.throws(()=>edit(g,{type:'ring',size:9,x:1,y:1}))
})
test('Bond edits can change order, preserve dative direction, or erase one connection',()=>{
  const g=fromResult(source)
  const changed=edit(g,{type:'bond',i:1,j:0,order:2}).g
  assert.equal(changed.bonds.length,2)
  assert.equal(changed.bonds[0].order,2)
  const dative=edit(changed,{type:'bond',i:1,j:0,order:'dative'}).g
  assert.deepEqual(dative.bonds[0],{begin:1,end:0,order:'dative'})
  const cut=edit(dative,{type:'cut',i:0,j:1}).g
  assert.equal(cut.bonds.length,1)
  assert.throws(()=>edit(g,{type:'bond',i:0,j:0}))
  assert.throws(()=>edit(cut,{type:'cut',i:1,j:0}))
})
test('Draft undo and redo are bounded and discard stale successors',()=>{
  const h=history(empty(),3)
  h.push(fromResult(source))
  h.push(edit(h.value,{type:'set',i:0,values:{symbol:'B',charge:0}}).g)
  h.undo()
  assert.equal(h.value.atoms[0].symbol,'C')
  h.redo()
  assert.equal(h.value.atoms[0].symbol,'B')
  h.undo()
  h.push(edit(h.value,{type:'remove',i:0}).g)
  assert.equal(h.canRedo,false)
  h.push(empty())
  h.undo();h.undo()
  assert.equal(h.canUndo,false)
  assert.equal(h.value.atoms[0].symbol,'C')
})
test('The interactive drawing limit rejects the entire extra edit',()=>{
  const g={atoms:Array.from({length:512},()=>({symbol:'H',x:0,y:0})),bonds:[]}
  assert.throws(()=>edit(g,{type:'atom',x:1,y:0}),/512 atoms/)
  assert.equal(g.atoms.length,512)
})

test('Preview compares charges and bond order by mapped atom, including reordered records',()=>{
  const g=fromResult(source)
  const reversed={atoms:g.atoms.slice().reverse(),bonds:[{begin:2,end:1,order:1},{begin:1,end:0,order:1}]}
  assert.deepEqual(differences(g,reversed),[])
  const changed=edit(reversed,{type:'set',i:1,values:{charge:0}}).g
  changed.bonds[1].order=2
  assert.deepEqual(differences(g,changed),['Atom 2 · charge 1 → 0','Bond 2–3 · 1 → 2'])
})
