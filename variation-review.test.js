import test from 'node:test'
import assert from 'node:assert/strict'
import {modes,readCatalog,variationParams,reviewVariations,queueParams,selectedGraph} from './variation-review-model.js'

const catalog=readCatalog({modes:Object.keys(modes),examples:{},rules:['Built-in'],templates:['Curated'],rdkit:'test'})
const params={mode:'Reaction template',text:'CCO\nCCO\nC',limit:3,rule:'Curated'}
const sample={
  rdkit:'test',total:null,limited:true,sha256:'f'.repeat(64),count:3,warnings:['Only a sample'],
  rows:[
    {id:'V00001',parts:{line:1},smiles:'CC=O',error:'',status:'accepted'},
    {id:'V00002',parts:{line:2},smiles:'CC=O',error:'',status:'duplicate',duplicate_of:1},
    {id:'V00003',parts:{line:3},smiles:'',error:'No matching site.',status:'invalid'}
  ]
}

test('Variation controls accept only installed modes and the correct named rule list',()=>{
  assert.deepEqual(variationParams(catalog,params),params)
  assert.throws(()=>readCatalog({...catalog,rules:[]}))
  assert.throws(()=>readCatalog({...catalog,modes:['Unregistered']}))
  for(const patch of [{mode:'Unsupported'},{rule:''},{rule:'Built-in'},{rule:'A>>B'},{mode:'Deprotection'}])
    assert.throws(()=>variationParams(catalog,{...params,...patch}))
  for(const mode of catalog.modes.slice(0,4)){
    const text='MOL\r\n  sample\r\n'
    assert.equal(variationParams(catalog,{mode,text,limit:1}).text,text)
    assert.throws(()=>variationParams(catalog,{mode,text,limit:1,rule:'Built-in'}))
  }
})
test('Input checks enforce the byte budget, connected template inputs, line limit and attempt cap',()=>{
  for(const text of ['','\0','CCO.C','CCO sample','CCO>>CO','CCO\n'.repeat(1001),'é'.repeat(524289)])
    assert.throws(()=>variationParams(catalog,{...params,text}))
  for(const limit of [0,NaN,2.5,'100',1001])assert.throws(()=>variationParams(catalog,{...params,limit}))
  const text='CC\n'.repeat(1000)
  assert.equal(variationParams(catalog,{...params,text,limit:1000}).text,text)
})
test('Unknown totals stay unknown and accepted rows alone can open in the editor',()=>{
  const review=reviewVariations(params,sample)
  assert.equal(review.data.total,null)
  assert.deepEqual(review.totals,{accepted:1,duplicate:1,invalid:1})
  assert.equal(selectedGraph(review,params,0),'CC=O')
  for(const i of [-1,1,2,3])assert.throws(()=>selectedGraph(review,params,i))
  assert.deepEqual(queueParams(review,params,true),{...params,sha256:sample.sha256})
  assert.throws(()=>queueParams(review,params,false))
  const empty=reviewVariations(params,{...sample,total:0,rows:[],count:0})
  assert.throws(()=>queueParams(empty,params,true))
})
test('Every reviewed field is bound to the handoff and changed input invalidates the preview',()=>{
  const review=reviewVariations(params,sample)
  for(const change of [{text:'CCO'},{mode:'Deprotection'},{rule:'Other'},{limit:2}]){
    const changed={...params,...change}
    assert.throws(()=>selectedGraph(review,changed,0))
    assert.throws(()=>queueParams(review,changed,true))
  }
})
test('Mismatched receipts, row provenance, duplicates and inconsistent counts fail before review',()=>{
  for(const patch of [{count:2},{total:2},{limit:1},{mode:'Other'},{rule:'Arbitrary'},{sha256:'x'.repeat(64)},{warnings:null}])
    assert.throws(()=>reviewVariations(params,{...sample,...patch}))
  for(const patch of [{status:'unchecked'},{parts:null},{smiles:''},{error:'Invalid'},{status:'duplicate',duplicate_of:1}])
    assert.throws(()=>reviewVariations(params,{...sample,rows:[{...sample.rows[0],...patch},...sample.rows.slice(1)]}))
})
