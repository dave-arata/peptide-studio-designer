import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject} from './project.js'
import {selectionContext} from './cad-model.js'
import {agentContext} from './agent-bridge.js'
import {directSelection} from './agent-structure.js'
import {runAgent} from './agent-loop.js'
import assistant from './assistant.cjs'

const pdb=readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')
function request(d,text){
  const context=agentContext(selectionContext(d),d,[d])
  return assistant.conversation({context:{...context,auto:true},mode:'agent',messages:[{role:'user',text}]})
}
test('the provider receives source identity and experimental annotations even with empty or full selection',()=>{
  const d=makeProject({kind:'pdb',text:pdb},{name:'private_fab_label'})
  for(const all of [false,true]){
    d.options.marked=all?Array.from(d.model.residues.keys()):[]
    d.options.selected=d.options.marked.at(-1)??-1
    const q=request(d,'give me an overview of this current model')
    const text=q.context.state.structure.join(' ')
    for(const fragment of ['1FDL','LYSOZYME','MUS MUSCULUS','2.50','X-RAY','Chain H','Chain L','Chain Y',
      all?'All sites selected':'Nothing selected'])assert.ok(text.includes(fragment),fragment)
    assert.doesNotMatch(JSON.stringify(q.context),/private_fab_label|ATOM\s{4}/)
  }
})
test('multi-selection resolves all sites together, with no partial application',()=>{
  const d=makeProject({kind:'pdb',text:pdb})
  const {sites}=directSelection(d,'select-sites','H:100,L:31,H:100')
  assert.equal(sites.length,2)
  const selected=d.options.selected
  assert.throws(()=>directSelection(d,'select-sites','L:31,Q:99'),/exact site/)
  assert.equal(d.options.selected,selected)
  assert.throws(()=>directSelection(d,'ligand-contacts','auto'),/No bound/)
})
test('explicit binding-site highlighting uses the contact measurement, with no guessing on a question',()=>{
  const d=makeProject({kind:'pdb',text:pdb})
  const phrase='identify residues most important for inhibitor binding and highlight them'
  assert.deepEqual(assistant.offline(request(d,phrase)).actions,[{id:'ligand-contacts',value:'auto'}])
  for(const text of ['How do I highlight ligand contacts?', 'Do not highlight ligand contacts','Find ligand contacts without highlighting them'])
    assert.deepEqual(assistant.offline(request(d,text)).actions,[])
})
test('a failed lookup permits a fresh decision but no repeated submission',async()=>{
  const calls=[],receipts=[]
  await runAgent({auto:true,replan:true,cancelled:()=>false,active:()=>true,unchanged:()=>true,progress(){},log:m=>receipts.push(m),
    snapshot:()=>({tools:['find-site','select-site','submit'].map(id=>({id,label:id,auto:true}))}),
    ask:async ctx=>({text:'Run',actions:[['find-site','select-site','submit'][ctx.results.length]],continue:true}),
    perform:async item=>{calls.push(item.id);if(item.id!=='select-site')throw Error('Unavailable')}
  })
  assert.deepEqual(calls,['find-site','select-site','submit'])
  assert.equal(receipts[0].receipts[0].status,'Retry')
})
