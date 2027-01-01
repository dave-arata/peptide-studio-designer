import test from 'node:test'
import assert from 'node:assert/strict'
import {capturePanelScope} from './workspace-panel.js'

const document=()=>({
  name:'Example',model:{},cursor:0,preview:null,options:{selected:1,marked:[1,2]}
})

test('docked review follows picks within the same model, never an identical-looking tab',()=>{
  const doc=document(),valid=capturePanelScope(doc)
  doc.options.selected=2
  doc.options.marked=[]
  assert.equal(valid(doc),true)
  assert.equal(valid({...doc}),false)
  assert.equal(valid(null),false)
  assert.equal(valid(undefined),false)
})

test('stale tools cannot apply changes to a new revision, model or preview',()=>{
  for(const changes of [{cursor:1},{model:{}},{preview:{}}]){
    const doc=document(),valid=capturePanelScope(doc)
    Object.assign(doc,changes)
    assert.equal(valid(doc),false)
  }
})

test('tools bound to a selection notice mutations of the original pick array',()=>{
  const doc=document(),valid=capturePanelScope(doc,false)
  doc.options.marked=[1,2]
  assert.equal(valid(doc),true)
  doc.options.marked.push(4)
  assert.equal(valid(doc),false)
  doc.options.marked.pop()
  doc.options.selected=2
  assert.equal(valid(doc),false)
})
