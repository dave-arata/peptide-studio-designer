import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runAgent,resolveActions,lastSidebar} from './agent-loop.js'
import {agentContext,resolveSite,commandBridge} from './agent-bridge.js'
import {makeProject} from './project.js'
import {selectionContext} from './cad-model.js'
import {readFileSync} from 'node:fs'

const tools=[{id:'focus',auto:true,label:'Focus'},{id:'save',auto:false,label:'Save'}]
function setup(replies){
  let turn=0
  const actions=[],messages=[],requests=[]
  return {actions,messages,requests,options:{auto:true,snapshot:()=>({tools,scope:'Workspace',controls:[
    {id:'ctl'+(++turn),kind:'set',label:'Display',options:['Alpha','Beta']},
    {id:'ctl34',kind:'click',label:'Submit',blocked:'Review'}
  ]}),ask:async ctx=>{requests.push(ctx);return {text:'Plan',...replies.shift()}},log:msg=>messages.push(msg),
    unchanged:()=>true,active:()=>true,cancelled:()=>false,progress:()=>{},perform:async item=>{actions.push(item.id)}}}
}
test('agent sees each result and gets a new UI snapshot for the next step',async()=>{
  const {actions,requests,options}=setup([{actions:['focus'],continue:true},{actions:[{id:'ctl2',value:'Beta'}],continue:true},{actions:[]}])
  await runAgent(options)
  assert.deepEqual(actions,['focus','ctl2'])
  assert.deepEqual(requests.map(x=>x.results.length),[0,1,2])
  assert.equal(requests[2].results[1].detail,'Display · Beta')
  assert.deepEqual(resolveActions(['ctl34'],requests[0]),[])
  assert.deepEqual(resolveActions(['focus','bad'],requests[0]),[])
  assert.deepEqual(resolveActions([{id:'ctl1',value:'Alpha'}],requests[1]),[])
})
test('manual mode, user review and repeated commands stop automatic execution',async()=>{
  for(const [auto,replies,expected] of [[false,[{actions:['focus']}],[]],[true,[{actions:['focus','save']}],['focus']],
    [true,[{actions:['focus'],continue:true},{actions:['focus']}],['focus']]]){
    const {actions,options}=setup(replies)
    await runAgent({...options,auto})
    assert.deepEqual(actions,expected)
  }
})
test('changed workspace and Stop prevent delayed actions',async()=>{
  for(const flag of [{unchanged:()=>false},{active:()=>false},{cancelled:()=>true}]){
    const {actions,options}=setup([{actions:['focus']}])
    await assert.rejects(runAgent({...options,...flag}),/changed|Stopped/)
    assert.deepEqual(actions,[])
  }
})
test('only completed typed navigation supplies a sidebar handoff, with the last key winning',async()=>{
  const sidebar={id:'sidebar',label:'Open sidebar tool',argument:'tool key',auto:true}
  const replies=[
    {actions:[{id:'sidebar',value:'inspect'}],continue:true},
    {actions:[{id:'sidebar',value:'measure'}],continue:true},
    {actions:[{id:'sidebar',value:'repair'}]}
  ]
  const {options,messages}=setup(replies)
  const snapshot=()=>({tools:[sidebar]})
  await runAgent({...options,snapshot,perform:async action=>{
    if(action.value==='repair')throw Error('Unavailable')
  }})
  assert.equal(messages[0].receipts[0].sidebar,'inspect')
  assert.equal(messages[2].receipts[0].status,'Stopped')
  assert.equal(messages[2].receipts[0].sidebar,undefined)
  assert.equal(lastSidebar(messages).sidebar,'measure')
  const review=setup([{actions:[{id:'sidebar',value:'inspect'}]}])
  await runAgent({...review.options,snapshot,auto:false})
  assert.equal(lastSidebar(review.messages),undefined)
  const click=setup([{actions:['ctl12']}])
  await runAgent({...click.options,snapshot:()=>({tools:[],controls:[{id:'ctl12',kind:'click',label:'Open sidebar tool · inspect'}]})})
  assert.equal(lastSidebar(click.messages),undefined)
})
test('catalog includes the complete File and Tools menu and direct commands stay typed',async()=>{
  const d=makeProject({kind:'sequence',sequence:'ACAA',shape:'extended'},{name:'unrelated_private_label'})
  const ctx=selectionContext(d),c=agentContext(ctx,d,[d])
  const bridge=commandBridge({document:{querySelector:()=>null},current:()=>d,docs:[d],act:(...args)=>args,cad:{context:()=>ctx}})
  const ui=readFileSync(new URL('./ui.js',import.meta.url),'utf8').split('const createItems = [')[1].split('...exportsList]')[0]
  const ids=[...ui.matchAll(/\['([A-Za-z-]+)','/g)].map(m=>m[1])
  assert.ok(ids.length>24)
  for(const id of ids)assert.ok(c.tools.some(t=>t.id===id),id+' catalog entry missing')
  assert.ok(!JSON.stringify(c).includes('unrelated_private_label'))
  assert.equal(resolveSite(d.model,'find-site','CYS'),1)
  assert.throws(()=>resolveSite(d.model,'find-site','ALA'),/Ambiguous/)
  assert.deepEqual(await bridge('representation','sticks'),['options',{style:'sticks'}])
  await assert.rejects(bridge('representation','invalid'))
  await assert.rejects(bridge('eval','forbidden'))
})
