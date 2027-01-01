import test from 'node:test'
import assert from 'node:assert/strict'
import {checkMarks,readNotes} from './ligand-notes.js'
const source={digest:'source',ligand:'graph',site:10,atoms:[{x:0,y:0,z:0},{x:3,y:0,z:4},{x:0,y:0,z:0}],bonds:[[0,1],[0,2]]}
const marks=[{atom:0,role:'core'},{atom:1,role:'exit',toward:0},{atom:2,role:'attachment'}]
test('Exit vectors use the original bond and frame and remain independent of the drawing',()=>{
  const valid=checkMarks(source,marks)
  assert.deepEqual(valid.get(1).direction,[-.6,0,-.8])
  assert.equal(valid.get(0).direction,null)
  const saved={format:'peptide-studio-ligand-notes/1',structure:'source',site:10,ligand:'graph',marks}
  assert.deepEqual(readNotes(JSON.stringify(saved),source),valid)
  for(const replacement of [{site:9},{structure:'changed'},{ligand:'other'}])
    assert.throws(()=>readNotes(JSON.stringify({...saved,...replacement}),source))
})
test('Reject conflicting roles, missing bonds and degenerate coordinates',()=>{
  for(const change of [[marks[0],marks[0]],[{atom:0,role:'bad'}],[{atom:0,role:'exit',toward:2}],[{atom:1,role:'exit',toward:2}]])
    assert.throws(()=>checkMarks(source,change))
})
