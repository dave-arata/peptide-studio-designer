import test from 'node:test'
import assert from 'node:assert/strict'
import {measureChains,measureLabel,mountMeasurePanel} from './measure-panel.js'

const model={
  residues:[
    {chain:'B',name:'TYR',number:45,icode:'A',atoms:[0,1]},
    {chain:'A',name:'TYR',number:45,atoms:[2]},
    {chain:'B',name:'ATP',number:106,hetero:true,atoms:[3]},
    {chain:' ',name:'HOH',number:84,hetero:true,atoms:[4]},
    {chain:'E',name:'SER',number:100,atoms:[]}
  ],
  atoms:[
    {ri:0,name:'CA'},{ri:0,name:'CB',altloc:'B'},
    {ri:1,name:'CA'},{ri:2,name:'O2A'},{ri:3,name:'O'}
  ]
}

test('the measurement browser follows visible residues and preserves model indices',()=>{
  assert.deepEqual([...measureChains(model,[true,false,true,false,true])],[['B',[0,2]]])
  assert.deepEqual([...measureChains(model,[false,false,false,false,false])],[])
  assert.deepEqual([...measureChains(model)],[['B',[0,2]],['A',[1]],[' ',[3]]])
  assert.deepEqual([...measureChains({...model,hiddenAtoms:new Set([0,2,4])})],[['B',[0,2]]])
})

test('panel references resolve to labelled controls',()=>{
  const source=mountMeasurePanel.toString()
  const ids=[...source.matchAll(/id="([^"]+)"/g)].map(([,id])=>id)
  for(const [,name] of source.matchAll(/get\('([^']+)'\)/g))assert.ok(ids.includes('mp'+name),name)
  for(const [,ref] of source.matchAll(/(?:for|aria-describedby)="([^"]+)"/g))assert.ok(ids.includes(ref),ref)
})

test('measurement labels distinguish chains, insertion codes and alternate atom locations',()=>{
  assert.equal(measureLabel(model,0),'B · TYR 45A · CA')
  assert.equal(measureLabel(model,1),'B · TYR 45A · CB (B)')
  assert.equal(measureLabel(model,2),'A · TYR 45 · CA')
  assert.equal(measureLabel(model,3),'B · ATP 106 · O2A')
  assert.equal(measureLabel(model,4),'Unassigned · HOH 84 · O')
  assert.equal(measureLabel(model,5),'Unavailable atom')
})
