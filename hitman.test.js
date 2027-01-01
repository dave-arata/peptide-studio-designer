import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pluginCommands,messagesForModel,toolList,anchor,matches,actionState,watchSidebar,followSidebar} from './hitman.js'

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
test('completed manual actions stay Done or Applied as their own changes invalidate pending approvals',()=>{
  const doc={model:{},options:{selected:2}},stamp=anchor(doc,ctx)
  const action={id:'focus'},rename={id:'rename-chains',auto:false}
  const list={...ctx,tools:[...ctx.tools,rename]}
  assert.equal(actionState(action,stamp,doc,list),'Run')
  assert.equal(actionState(rename,stamp,doc,list),'Review')
  doc.chainNames={H:'Heavy chain'}
  assert.equal(actionState(rename,stamp,doc,list),'Stale')
  assert.equal(actionState({...rename,done:true},stamp,doc,list),'Applied')
  assert.equal(actionState({...action,done:true},stamp,doc,list),'Done')
  assert.equal(actionState(action,stamp,doc,list),'Stale')
})

test('background sidebar watcher only observes user activity and releases listeners',()=>{
  const listeners=new Map(),active={dataset:{panelTool:'inspect'}}
  const doc={
    querySelector:s=>s.startsWith('#inspectorGrid')?active:null,
    addEventListener:(type,fn)=>listeners.set(type,fn),
    removeEventListener:(type,fn)=>{if(listeners.get(type)===fn)listeners.delete(type)}
  }
  const watch=watchSidebar(doc)
  assert.ok(watch.quiet())
  listeners.get('change')({isTrusted:false,target:{}})
  listeners.get('input')({isTrusted:true,target:{closest:()=>true}})
  assert.ok(watch.quiet())
  active.dataset.panelTool='review'
  assert.equal(watch.quiet(),false)
  active.dataset.panelTool='inspect'
  listeners.get('pointerdown')({isTrusted:true,target:{closest:()=>false}})
  assert.equal(watch.quiet(),false)
  watch.end()
  assert.equal(listeners.size,0)
})

test('background sidebar navigation defers in busy tabs and never replays on cancellation or invalid keys',async()=>{
  const runs=[]
  const callbacks={cancelled:()=>false,available:key=>key==='measure',quiet:()=>true,open:async key=>runs.push(key)}
  const handoff=(options={},sidebar='measure')=>followSidebar([{receipts:[{sidebar,status:'Done'}]}],{...callbacks,...options})
  assert.equal(await handoff(),undefined)
  assert.equal((await handoff({quiet:()=>false})).sidebar,'measure')
  assert.equal((await handoff({open:async()=>{throw Error('No longer available')}})).sidebar,'measure')
  assert.equal(await handoff({cancelled:()=>true}),undefined)
  assert.equal(await handoff({},'plugin'),undefined)
  assert.deepEqual(runs,['measure'])
})
