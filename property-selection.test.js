import test from 'node:test'
import assert from 'node:assert/strict'
import {propertyMatches,propertyResult} from './property-selection.js'
import {offline} from './assistant.cjs'
import tools from './agent-catalog.json' with {type:'json'}

const doc={model:{residues:[
  {chain:'A',name:'GLU',letter:'E',ss:'helix'},
  {chain:'A',name:'TRP',letter:'W',ss:'helix'},
  {chain:'B',name:'LYS',letter:'K',ss:'sheet'},
  {chain:'B',name:'HIS',letter:'H'},
  {chain:'',name:'CYS',letter:'C'},
  {chain:'A',name:'ZN',letter:'K',hetero:true},
  {chain:'A',name:'HOH',hetero:true},
  {chain:'B',name:'DOD',hetero:true}
]},options:{selected:2,marked:[1,2,5]}}
test('Property selection uses explicit overlapping groups and keeps waters distinct from other heterogens',()=>{
  const results={hydrophobic:[1,4],aromatic:[1,3],polar:[4],charged:[0,2],positive:[2],negative:[0],
    ligands:[5],water:[6,7],helix:[0,1],sheet:[2],protein:[0,1,2,3,4]}
  for(const [key,want] of Object.entries(results))assert.deepEqual(propertyMatches(doc,key),want,key)
  assert.throws(()=>propertyMatches(doc,'invalid'))
})
test('Filters scope to current selection, a single chain or a blank ID. Combination never mutates the old selection.',()=>{
  assert.deepEqual(propertyMatches(doc,'hydrophobic',{chain:''}),[4])
  assert.deepEqual(propertyMatches(doc,'charged',{selectionOnly:true}),[2])
  assert.deepEqual(propertyMatches(doc,'charged',{chain:'A'}),[0])
  assert.deepEqual(propertyResult(doc,[0,2],'add'),[1,2,5,0])
  assert.deepEqual(propertyResult(doc,[0,2],'remove'),[1,5])
  assert.deepEqual(propertyResult(doc,[0,2],'replace'),[0,2])
  assert.deepEqual(doc.options.marked,[1,2,5])
  assert.deepEqual(propertyMatches({...doc,options:{selected:2}},'charged',{selectionOnly:true}),[2])
})
test('Direct property request preserves case-sensitive target IDs, stays read-only in chat',()=>{
  const ask=(text,mode='agent')=>offline({mode,context:{tools,recommended:[],state:{}},messages:[{role:'user',text}]}).actions
  assert.deepEqual(ask('Select charged residues in chain b'),[{id:'select-property',value:'charged b'}])
  assert.deepEqual(ask('Highlight all ligands'),[{id:'select-property',value:'ligands'}])
  assert.deepEqual(ask('Select water','chat'),[])
  assert.deepEqual(ask('How do I select charged residues?'),[])
})
