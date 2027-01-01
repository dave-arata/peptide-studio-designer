import test from 'node:test'
import assert from 'node:assert/strict'
import {alertReport,alertCSV} from './chem-alerts.js'

const row={id:'test-1',name:'Hydroxyl',catalog:'Custom',source:'Manual query',version:'test',atoms:[0,2],matches:[[0],[2]],override:'=for review'}
const data={rdkit:'test',smiles:'OCO',atoms:3,selected:row.id,limited:false,catalogs:[{name:'Custom'}],rows:[row],warnings:['test only'],svg:'<svg/>'}
const input={name:'Local molecule',catalogs:[],smarts:'[O]'}
test('Alert exports keep catalog provenance, warnings and reviewed overrides with explicit atom numbering',()=>{
  const result=alertReport(data,input)
  assert.equal(result.analysis.svg,undefined)
  assert.deepEqual(result.analysis.rows[0].atoms,[0,2])
  const output=alertCSV(result)
  assert.ok(output.includes('"1, 3","1 | 3"'))
  assert.ok(output.includes('"Manual query","test"'))
  assert.ok(output.includes("'=for review"))
  assert.ok(output.includes('test only'))
  assert.match(output,/cannot establish toxicity/)
})
test('A bounded or inconclusive empty review retains its input and limit warning',()=>{
  const result=alertReport({...data,rows:[],selected:'',limited:true,warnings:['Catalog unavailable']},input)
  const output=alertCSV(result)
  assert.match(output,/"true","Catalog unavailable"/)
  assert.ok(output.includes('[O]'))
})
test('Out-of-range atom maps, duplicate rules and stale selections fail closed',()=>{
  const reject=obj=>assert.throws(()=>alertReport({...data,...obj},input))
  reject({rows:[{...row,atoms:[3]}]})
  reject({rows:[{...row,matches:[[-1]]}]})
  reject({rows:[row,row]})
  reject({selected:'old-molecule'})
})
