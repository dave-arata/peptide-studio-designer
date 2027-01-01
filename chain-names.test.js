import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject,serialize,restore} from './project.js'
import {toPDB} from './model.js'
import {showDepositedNames,chainInfo,renameChains,parseChainRename,stepNames,hasNameStep} from './chain-names.js'
import {agentContext,commandBridge} from './agent-bridge.js'
import {structureFacts} from './agent-structure.js'
import {unavailable} from './workspace-tools.js'
import {conversation,offline,decode} from './assistant.cjs'

const input={kind:'pdb',text:readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')}
const fixture=()=>makeProject(input,{example:'antibody'})
const context=d=>agentContext({tools:[],kind:'antibody',selection:'',revision:0,recommended:[]},d,[d])

test('Display names preserve molecular coordinates, revision, IDs, assignments and selection',()=>{
  const d=fixture(),before=toPDB(d.model),roles=d.roles,saved=serialize(d)
  const selection=d.options.selected
  assert.match(chainInfo(d,'H').name,/HEAVY CHAIN/)
  assert.ok(renameChains(d,parseChainRename('H=Heavy · 1; L=Light · 1')))
  assert.ok(d.dirty)
  assert.equal(d.cursor,0)
  assert.equal(d.roles,roles)
  assert.equal(toPDB(d.model),before)
  assert.equal(d.options.selected,selection)
  assert.deepEqual(saved.chainNames,{})
  assert.deepEqual(restore(JSON.parse(JSON.stringify(serialize(d)))).chainNames,d.chainNames)
  assert.deepEqual(restore(serialize(d,true),true).chainNames,d.chainNames)
  delete saved.chainNames
  assert.deepEqual(restore(saved).chainNames,{})
  assert.equal(unavailable('undo',d),'')
  assert.ok(stepNames(d,'undo'))
  assert.equal(unavailable('redo',d),'')
  assert.match(chainInfo(d,'L').name,/LIGHT CHAIN/)
  assert.ok(stepNames(d,'redo'))
  assert.equal(chainInfo(d,'L').name,'Light · 1')
  assert.ok(renameChains(d,parseChainRename('L=')))
  assert.ok(!hasNameStep(d,'redo'))
  try{
    showDepositedNames(false)
    assert.equal(chainInfo(d,'L').name,chainInfo(d,'L').role)
    assert.equal(chainInfo(d,'H').name,'Heavy · 1')
  }finally{showDepositedNames(true)}
})
test('Batch names reject ambiguous, stale or invalid requests atomically, including previews',()=>{
  const doc=fixture(),names=doc.chainNames
  for(const invalid of ['H=OK; z=No','H=OK; H=No','H=OK; L='+('z'.repeat(101)),'No separator','H=abc\u202e']){
    assert.throws(()=>renameChains(doc,parseChainRename(invalid)))
    assert.equal(names,doc.chainNames)
  }
  assert.throws(()=>restore({...serialize(doc),chainNames:{H:1}}))
  doc.preview={}
  assert.throws(()=>renameChains(doc,parseChainRename('L=Light')),/preview/)
  assert.equal(names,doc.chainNames)
})
test('Agent sees live labels and uses explicit IDs. Changes are undoable without a molecular edit.',async()=>{
  const d=fixture(),ctx=context(d)
  const tool=ctx.tools.find(t=>t.id==='rename-chains')
  assert.equal(tool.auto,false)
  const act=async(id,{changes})=>{assert.equal(id,'renameChains');renameChains(d,changes)}
  const execute=commandBridge({docs:[d],current:()=>d,act,cad:{context:()=>({tools:[]})},document:{querySelector(){return null}}})
  assert.match(await execute(tool.id,'H=Receptor; Y=Target'),/Y = Target/)
  assert.match(structureFacts(d).join(' '),/Chain ID Y · display name "Target" · deposited name/)
  assert.ok(context(d).tools.some(t=>t.id==='undo'))
  await execute(tool.id,'Y=')
  assert.doesNotMatch(structureFacts(d).join(' '),/display name "Target"/)
})
test('Offline agent distinguishes explicit commands from requests for information and prohibited actions',()=>{
  const d=fixture(),c=context(d)
  const ask=(text,mode='agent')=>offline({mode,context:c,messages:[{role:'user',text}]})
  assert.deepEqual(ask('Rename chain H to Heavy chain').actions,[{id:'rename-chains',value:'H=Heavy chain'}])
  assert.deepEqual(ask('Rename chains H=Heavy; L=Light').actions,[{id:'rename-chains',value:'H=Heavy; L=Light'}])
  assert.deepEqual(ask('Rename chain H to Heavy and chain L to Light').actions,[{id:'rename-chains',value:'H=Heavy; L=Light'}])
  assert.deepEqual(ask('Rename chain H to Heavy then save the file').actions,[])
  assert.deepEqual(ask('Reset chain H name').actions,[{id:'rename-chains',value:'H='}])
  for(const text of ['How can I rename chain H to Target?', 'Do not rename chain H to Sample','Rename chain H to Target?','Rename chains H=One; open settings'])
    assert.deepEqual(ask(text).actions,[],text)
  assert.deepEqual(ask('Rename chain H to Heavy chain','chat').actions,[])
  const req=conversation({mode:'agent',context:c,messages:[{role:'user',text:'Rename chains'}]})
  const action=(id,value)=>decode(JSON.stringify({text:'Test',actions:[{id,value}]}),req).actions
  assert.deepEqual(action('sidebar','preferences'),[])
  assert.deepEqual(action('rename-chains','H=bad;open'),[])
  assert.deepEqual(action('rename-chains','H='+'x'.repeat(101)),[])
  const grid=readFileSync(new URL('./index.html',import.meta.url),'utf8')
  const keys=[...grid.matchAll(/data-panel-tool="(\w+)"/g)].map(x=>x[1])
  assert.equal(keys.length,25)
  for(const key of keys)assert.deepEqual(action('sidebar',key),[{id:'sidebar',value:key}])
})
