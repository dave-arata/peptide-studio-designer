import test from 'node:test'
import assert from 'node:assert/strict'
import {compose,roleText,examples,fileFormat,requestFor,reviewReport,reviewCSV} from './reaction-review-model.js'

const params=requestFor(examples)
const response={
  rdkit:'test',sourceDigest:'sample',svg:'<svg/>',query:false,format:'smiles',record:0,recordCount:1,
  validation:{complete:true,errors:0,warnings:0,duplicates:[],leftOnly:[],rightOnly:[],missing:0},
  components:[
    {role:'Reactant',index:0,format:'smiles',text:'[CH3:1][CH2:2][OH:3]'},
    {role:'Product',index:0,format:'smiles',text:'[CH3:1][CH:2]=[O:3]'}
  ],exports:{smiles:examples.text},changes:[{kind:'Bond',site:'2–3',before:'Single',after:'Double'}],
  warnings:['=verify'],comparison:{structural:.3,difference:0,record:0,recordCount:1}
}
test('Reaction review uses selected one-based records and keeps source text intact',()=>{
  const r=requestFor({text:'$RDFILE 1\n$RFMT\n',format:'rdf',record:16,compare:'test',compareRecord:2})
  assert.equal(r.text,'$RDFILE 1\n$RFMT\n')
  assert.equal(r.record,15);assert.equal(r.compareRecord,1)
  assert.equal(fileFormat('pattern.SMARTS'),'smarts')
  assert.equal(fileFormat('.rd'),'rdf')
  assert.equal(fileFormat('file.rxn'),'rxn')
  assert.equal(fileFormat('not-smiles.txt'),'auto')
  for(const p of [{text:' '},{record:0},{record:2.5},{record:17},{format:'sdf'},{compare:'ñ'.repeat(524289)}])
    assert.throws(()=>requestFor({...examples,...p}))
})
test('Editing a reaction copy preserves mapped components and their roles',()=>{
  const roles=roleText(response)
  assert.equal(compose(roles),examples.text)
  const multiple={...response,components:[...response.components,{role:'Agent',index:0,text:'O'},{role:'Reactant',index:1,text:'C'}]}
  assert.equal(compose(roleText(multiple)),examples.text.replace('>>','.C>O>'))
  for(const key of ['Reactants','Products'])assert.throws(()=>compose({...roles,[key]:''}))
  for(const agents of ['C.C.','C..C','C>>C','C > C'])assert.throws(()=>compose({...roles,Agents:agents}))
  assert.throws(()=>roleText({...response,query:true}))
  assert.throws(()=>roleText({...response,exports:{}}))
  assert.throws(()=>roleText({...response,components:[{role:'Product',index:0,text:'C.C'}]}))
})
test('A report drops markup and retains zero comparisons, missing scores and warnings',()=>{
  const report=reviewReport(params,response)
  assert.equal(report.analysis.svg,undefined)
  assert.equal(report.analysis.comparison.difference,0)
  assert.equal(report.input.compare,examples.compare)
  const csv=reviewCSV(report)
  assert.ok(csv.includes('"Bond","2–3","Single","Double"'))
  assert.ok(csv.includes("'=verify"))
  const incomplete=reviewReport(params,{...response,changes:[],comparison:{...response.comparison,structural:null}})
  assert.equal(incomplete.analysis.comparison.structural,null)
  assert.ok(reviewCSV(incomplete).includes('verify'))
})
test('A stale or missing selected record cannot be exported',()=>{
  for(const bad of [{record:1},{recordCount:0},{comparison:null},{comparison:{record:2,recordCount:3}}])
    assert.throws(()=>reviewReport(params,{...response,...bad}))
  assert.throws(()=>reviewReport(requestFor({text:examples.text}),response))
})
