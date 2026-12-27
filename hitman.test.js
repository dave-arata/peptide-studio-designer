import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pluginCommands,messagesForModel,toolList,anchor,matches} from './hitman.js'

const ctx={
  selection:'H · TYR 100',kind:'antibody',revision:4,
  tools:[{id:'focus',label:'Focus'},{id:'shell5',label:'Inspect nearby'}]
}
test('commands require an enabled plugin, matching selection and every underlying tool',()=>{
  const plugins=['first','second'].map(id=>({id,name:id,enabled:true,commands:[
    {id:'pick',label:'Explore',when:'selection',tools:['focus','shell5']},
    {id:'focus',label:'Center',when:'antibody',tools:['focus']},
    {id:'any',label:'Fit',when:'any',tools:['focus']},
    {id:'other',label:'Other',when:'ligand',tools:['focus']},
    {id:'unknown',label:'Unsupported',when:'selection',tools:['focus','unavailable']}
  ]}))
  assert.equal(new Set(pluginCommands(plugins,ctx).map(c=>c.id)).size,6)
  plugins[1].enabled=false
  const options=pluginCommands(plugins,ctx)
  assert.deepEqual(options.map(c=>c.label),['Explore','Center','Fit'])
  assert.deepEqual(options[0].tools,['focus','shell5'])
  assert.deepEqual(pluginCommands(plugins,{...ctx,selection:'',kind:'any'}).map(c=>c.label),['Fit'])
  assert.equal(pluginCommands(plugins,{...ctx,tools:[]}).length,0)
})
test('provider receives a bounded, user-first transcript without project objects or errors',()=>{
  const history=Array.from({length:27},(_,i)=>({role:i%2?'assistant':'user',text:String(i),stamp:{},actions:['focus']}))
  history.push({role:'user',text:'discard',failed:true},{role:'assistant',text:'Error',failed:true})
  history[26].text='X'.repeat(4100)
  const clean=messagesForModel(history)
  assert.equal(clean.length,19)
  assert.deepEqual(clean[0],{role:'user',text:'8'})
  assert.deepEqual(clean.at(-1),{role:'user',text:'X'.repeat(4000)})
  assert.deepEqual(messagesForModel([]),[])
})
test('chat cannot run suggestions, agent actions use current tools once each',()=>{
  const list=['focus','unknown','shell5','focus']
  assert.deepEqual(toolList('chat',list,ctx),[])
  assert.deepEqual(toolList('agent',list,ctx),ctx.tools)
  assert.deepEqual(toolList('agent','focus',ctx),[])
})
test('tool approvals expire on stale model, preview, selection or revision',()=>{
  const doc={model:{},options:{selected:2,marked:[1,2]}}
  const stamp=anchor(doc,ctx)
  assert.equal(matches(stamp,doc,ctx),true)
  assert.equal(matches(stamp,null,ctx),false)
  assert.equal(matches(stamp,{...doc,model:{}},ctx),false)
  assert.equal(matches(stamp,{...doc,preview:{}},ctx),false)
  assert.equal(matches(stamp,doc,{...ctx,selection:'H · TYR 101'}),false)
  assert.equal(matches(stamp,doc,{...ctx,revision:5}),false)
  doc.options.marked.push(3)
  assert.equal(matches(stamp,doc,ctx),false)
})
