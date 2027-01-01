import test from 'node:test'
import assert from 'node:assert/strict'
import {interfaceSubset,takePocket} from './priority-tools.js'
import {helpForTool} from './tool-help.js'

test('Interface filters preserve the original orientation for CSV and include blank chain IDs',()=>{
  const model={residues:['','L','H'].map(chain=>({chain}))}
  const rows=[{ri:0,rj:2},{ri:1,rj:2},{ri:0,rj:1}]
  assert.deepEqual(interfaceSubset(model,rows,'H','L'),[rows[1]])
  assert.deepEqual(interfaceSubset(model,rows,'','H'),[rows[0]])
  assert.deepEqual(interfaceSubset(model,rows,undefined,'L'),rows.slice(1))
  assert.deepEqual(interfaceSubset(model,rows,null,null),rows)
  assert.deepEqual(interfaceSubset(model,rows,'H','H'),[])
  assert.equal(takePocket({model,cursor:0}),undefined)
})

test('All ten priority tools have task-specific, local usage notes and option guides',()=>{
  for(const key of ['layers','neighbors','conformation','pockets','prepareCopy','hydrogenBonds','crystalContacts','inspectStructure','interfaces','repair']){
    const guide=helpForTool(key)
    assert.ok(guide.title&&guide.when.length>=24,key)
    assert.ok(guide.options.length>=2,key)
    for(const [label,text] of guide.options)assert.ok(label&&text.length>12,key)
  }
})
