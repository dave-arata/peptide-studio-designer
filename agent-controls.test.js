import test from 'node:test'
import assert from 'node:assert/strict'
import agentWindow from './agent-window.cjs'
import {createAgentControls} from './agent-controls.js'

// Lightweight control doubles keep the policy tests runnable in Node without a
// display. The Designer desktop proof exercises the actual browser controls.
function element(tag,props={}){
  return {
    id:'',dataset:{},textContent:'',isConnected:true,events:[],
    closest(selector){
      return selector.includes('[id^="hm"]')&&this.id.startsWith('hm')?this:null
    },
    getAttribute(name){return this.attrs?.[name]??null},
    matches(selector){
      return selector.split(',').some(s=>s===':disabled'?this.disabled:s===tag||s===tag+'[type='+this.type+']')
    },
    checkVisibility(){return !this.hidden},
    click(){this.events.push('click');if(this.type==='checkbox')this.checked=!this.checked},
    dispatchEvent(event){this.events.push(event.type)},
    ...props
  }
}
function fixture(...nodes){
  const root={querySelectorAll:()=>nodes,contains:n=>nodes.includes(n),closest:()=>null}
  const doc={body:root,modals:[],defaultView:{Event},querySelectorAll:()=>doc.modals}
  return {doc,nodes,...createAgentControls(doc)}
}
function click(action){return element('button',{textContent:action,dataset:{action}})}

test('visible toolbar, tab and menu actions use one-shot references',()=>{
  const tools=element('button',{dataset:{menu:'toolsMenu'},textContent:'Tools'}),tab=click('tab')
  const ui=fixture(tools,tab)
  const [a,b]=ui.snapshot().controls
  assert.match(a.id,/^ctl\d+$/)
  assert.equal(ui.run({id:a.id}).ok,true)
  assert.equal(ui.run({id:a.id}).ok,false)
  assert.equal(ui.run({id:b.id}).ok,false)
  assert.equal(ui.run({id:ui.snapshot().controls[1].id}).ok,true)
  assert.deepEqual(tools.events,['click'])
  assert.deepEqual(tab.events,['click'])
})
test('rejects changed, disabled, hidden, removed or superseded controls',()=>{
  for(const alter of [n=>n.disabled=true,n=>n.hidden=true,n=>n.textContent='Changed',
    n=>n.dataset.action='save',n=>n.isConnected=false,(_n,ui)=>ui.snapshot(),
    (n,ui)=>ui.nodes[0]=click(n.dataset.action)]){
    const node=click('fit'),ui=fixture(node),{id}=ui.snapshot().controls[0]
    alter(node,ui)
    assert.equal(ui.run({id}).ok,false)
    assert.deepEqual(node.events,[])
  }
})
test('a newly opened dialog supersedes the workspace and hides agent and secret inputs',()=>{
  const fit=click('fit'),ui=fixture(fit),{id}=ui.snapshot().controls[0]
  const nodes=[click('closeReview'),element('input',{id:'query',type:'password',value:'private'}),
    element('input',{id:'hmRunStop',value:'private'}),element('input',{id:'query',type:'search',value:'private'}),
    element('button',{textContent:'C:\\Users\\personal\\my.pdb'}),element('input',{type:'file',id:'open'})]
  ui.doc.modals=[{querySelector:()=>({textContent:'Review'}),querySelectorAll:()=>nodes,closest:()=>null,contains:n=>nodes.includes(n)}]
  assert.equal(ui.run({id}).ok,false)
  const data=ui.snapshot()
  assert.equal(data.scope,'Review')
  assert.equal(data.controls.length,2)
  assert.doesNotMatch(JSON.stringify(data),/private|personal|hmRunStop/)
  assert.equal(ui.run({id:data.controls[0].id}).ok,true)
})
test('review-only controls cannot submit, delete, export, connect or reroute',()=>{
  const nodes=['save','close','export','investigator','deleteView','revision','unknown'].map(click)
  for(const id of ['dkSubmit','dkStateSubmit','jobReview','queueApply','cpLaunch','evConnect','scRemove','taskOnline']){
    nodes.push(element('button',{id,textContent:'Fit'}))
  }
  const ui=fixture(...nodes)
  for(const i of nodes.keys()){
    const {id,blocked}=ui.snapshot().controls[i]
    assert.match(blocked,/review/)
    assert.equal(ui.run({id}).review,true)
    assert.deepEqual(nodes[i].events,[])
  }
})
test('only unique advertised choice labels map to original option identities',()=>{
  const options=['Cartoon','Sticks','Spheres'].map((label,index)=>element('option',{label,index,value:String(index)}))
  const select=element('select',{id:'style',options,selectedOptions:[options[0]]}),ui=fixture(select)
  const field=()=>ui.snapshot().controls[0]
  assert.deepEqual(field().options,['Cartoon','Sticks','Spheres'])
  assert.equal(ui.run({id:field().id,value:'1'}).ok,false)
  assert.equal(ui.run({id:field().id,value:'Sticks'}).ok,true)
  assert.equal(select.selectedIndex,1)
  assert.deepEqual(select.events,['input','change'])
  const prev=field()
  options[0].value='new'
  assert.equal(ui.run({id:prev.id,value:'Cartoon'}).ok,false)
  options[1].label='Cartoon'
  assert.match(field().blocked,/ambiguous/)
})
test('Full access is scoped to edits and submissions and can be revoked mid-request',()=>{
  const nodes=['jobSubmit','cadApply','queueApply','hmFull'].map(id=>element('button',{id,textContent:'Apply'}))
  nodes.push(click('save'))
  const {doc}=fixture(...nodes)
  let full=true
  const ui=createAgentControls(doc,()=>full)
  const {controls}=ui.snapshot()
  assert.equal(controls.length,4)
  assert.deepEqual(controls.map(x=>!!x.blocked),[false,false,true,true])
  assert.equal(ui.run(controls[0]).effect,'job')
  const prior=ui.snapshot().controls[1]
  full=false
  assert.equal(ui.run(prior).ok,false)
  assert.ok(ui.snapshot().controls.every(n=>n.blocked))
})
test('Ligand preparation requires full access in the workspace and the background renderer',()=>{
  const {doc}=fixture(element('button',{id:'dkStateSubmit',textContent:'Queue preparation'}))
  const ui=createAgentControls(doc,()=>true)
  assert.equal(ui.run(ui.snapshot().controls[0]).effect,'job')
  const permit=agentWindow.acceptsCompute
  for(const full of [false,true,undefined,'false']){
    for(const [op,action] of [['docking','submit'],['docking','states-submit'],['partner','submit'],
        ['request','submit'],['ensemble','pair'],['ensemble','submit'],['change','release']])
      assert.equal(permit(full,op,{action}),full===true)
    for(const [op,action] of [['docking','list'],['docking','states-status'],['partner','result'],
        ['request','catalog'],['ensemble','match'],['queue'],['playback']])
      assert.equal(permit(full,op,{action}),true)
    for(const [op,action] of [['docking','unknown'],['partner','states-submit'],['request','device'],
        ['ensemble','states-submit'],['queue','submit'],['change','cancel']])
      assert.equal(permit(full,op,{action}),false)
  }
  assert.equal(permit(true,'change',{action:'release',confirm:true}),false)
})
test('typed limits, search and explicit checkbox state',()=>{
  const n=element('input',{id:'speed',type:'range',value:'1',min:'0.25',max:'4',step:'0.25',cloneNode(){
    return {get validity(){return {valid:+this.value>=0.25&&+this.value<=4&&+this.value%0.25===0}}}
  }})
  const box=element('input',{type:'checkbox',id:'water',checked:false})
  const text=element('input',{type:'search',id:'query',maxLength:16})
  const ui=fixture(n,box,text),set=(index,value)=>ui.run({id:ui.snapshot().controls[index].id,value}).ok
  for(const bad of ['1e9','0.1','NaN','5','0.53'])assert.equal(set(0,bad),false)
  assert.ok(set(0,'1.25'))
  assert.equal(n.value,'1.25')
  assert.ok(set(1,'on')&&set(1,'on'))
  assert.equal(box.checked,true)
  assert.deepEqual(box.events,['click'])
  for(const bad of ['../path','https://localhost','A\nB','<markup>','x'.repeat(17)])assert.equal(set(2,bad),false)
  assert.ok(set(2,'H:100'))
  assert.equal(text.value,'H:100')
})
test('long result lists leave room for key controls',()=>{
  const data=fixture(...Array.from({length:160},()=>click('issue')),element('button',{id:'toolClose'})).snapshot()
  assert.equal(data.controls.length,100)
  assert.equal(data.more,61)
  assert.ok(data.controls.some(c=>c.label==='tool Close'))
})
test('entry aliases hide names, saved selections and pinned sources while preserving identity',()=>{
  const nodes=['tab','close','recallView','recallSelection','removeSelection','observation'].map(action=>
    element('button',{textContent:'Private record',dataset:{action,value:'0'},attrs:{'aria-label':'Private name'}}))
  const options=[0,1].map(index=>element('option',{index,value:String(index),label:'Private entry '+index}))
  const source=element('select',{id:'obsTab',options,selectedOptions:[options[0]]})
  const ui=fixture(...nodes,source),snapshot=ui.snapshot()
  assert.doesNotMatch(JSON.stringify(snapshot),/Private/)
  const pick=snapshot.controls.find(c=>c.options)
  assert.deepEqual(pick.options,['Source tab 1','Source tab 2'])
  assert.equal(ui.run({id:pick.id,value:'Source tab 2'}).ok,true)
  assert.equal(source.selectedIndex,1)
  const tab=ui.snapshot().controls.find(c=>c.label==='Project tab 1')
  nodes[0].textContent='Another record'
  assert.equal(ui.run({id:tab.id}).ok,false)
})
test('project table filters and close are usable but changing files requires review',()=>{
  const nodes=[click('project-table'),element('input',{type:'search',id:'ptbQuery'}),
    ...['ptbGroup','ptbMetric','ptbOrder'].map(id=>{
      const option=element('option',{label:'One',value:'1',index:0})
      return element('select',{id,options:[option],selectedOptions:[option]})
    }),element('button',{id:'ptbClose'}),element('button',{id:'ptbExport'})]
  const ui=fixture(...nodes)
  const controls=ui.snapshot().controls
  assert.equal(controls.filter(c=>!c.blocked).length,6)
  assert.equal(controls.find(c=>c.blocked).label,'ptb Export')
})
