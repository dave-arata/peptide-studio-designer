import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildPeptide,mutate} from './model.js'
import {makeProject,serialize,restore} from './project.js'
import {addresses,resolveAtoms,expandAtoms,combineAtoms,sceneOptions,readLayers} from './scene-layers.js'

test('named atom addresses survive unrelated side-chain edits and reject ambiguous mappings',()=>{
  const m=buildPeptide('ACDEFG')
  const keys=addresses(m,m.residues[3].atoms)
  const edited=mutate(m,1,'W',0)
  assert.deepEqual(resolveAtoms(edited,keys),edited.residues[3].atoms)
  const changed=mutate(m,3,'W',0)
  assert.deepEqual(resolveAtoms(changed,keys),[])
  const bad=structuredClone(m)
  bad.atoms.push({...m.atoms[m.residues[3].atoms[0]]})
  assert.throws(()=>addresses(bad,m.residues[3].atoms),/duplicate/)
})
test('set math and bond steps respect the visibility boundary',()=>{
  const graph={atoms:[{},{},{},{},{}],bonds:[[1,2],[0,1],[2,3],[2,4]]}
  assert.deepEqual(expandAtoms(graph,[0],2),[0,1,2])
  assert.deepEqual(expandAtoms(graph,[0],4,new Set([0,1,3,4])),[0,1])
  assert.deepEqual(combineAtoms([2,3],[1,3],'union'),[2,3,1])
  assert.deepEqual(combineAtoms([2,3],[1,3],'subtract'),[2])
  assert.deepEqual(combineAtoms([2,3],[1,3],'intersect'),[3])
  assert.deepEqual(combineAtoms([2,3],[1,3],'replace',new Set([1])),[1])
})
test('foreign entry overlays survive reordering with overlapping atom and residue numbers',()=>{
  const a=makeProject({kind:'sequence',sequence:'AFG'}), b=makeProject({kind:'sequence',sequence:'MWQ'})
  a.layers=readLayers({version:1,entries:[{entryId:b.entryId,style:'backbone'}],
    sets:[{id:'alpha',name:'First atom',atoms:addresses(a.model,[0])}],near:22,far:26})
  const restored=restore(JSON.parse(JSON.stringify(serialize(a))))
  const options=()=>sceneOptions(restored,restored.model,[b,restored])
  assert.equal(options().items[0].model,b.model)
  assert.deepEqual(options().items[1].indices,[0])
  restored.layers.entries[0].visible=false
  assert.equal(options().items.length,1)
  restored.layers.sets[0].included=false
  assert.equal(options().items.length,0)
  assert.equal(options().near,22)
  assert.equal(options().far,26)
  assert.throws(()=>readLayers({version:1,entries:[],sets:[{}]}),/atom set/)
})
