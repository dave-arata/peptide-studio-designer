import test from 'node:test'
import assert from 'node:assert/strict'
import {destinations,deviceLabel,fastOption,jobActions,percentage,queueCounts,queueGroups,queueRows,recordRows,sourceNote,taskDevices} from './pane-state.js'

const kinds=['design_numbering','design_relax','md_prepare','md_dynamics','inspect']
const devices=[
  {id:'auto',kinds},
  {id:'local',kinds},
  {id:'ssh',name:'Workstation',gpu:'GPU',kinds:kinds.slice(1)},
  {id:'colab',name:'Free Colab T4',kinds:['md_dynamics']}
]
const setup={platform:'CUDA',replicas:1,interval:20,production_ns:25}
const ids=(type,settings)=>destinations(devices,type,settings).map(d=>d.id)

test('only eligible dynamics requests offer a free T4',()=>{
  assert.deepEqual(ids('dynamics',setup),['auto','local','ssh','colab'])
  for(const change of [{platform:'CPU'},{replicas:2},{interval:10},{production_ns:25.02}])
    assert.deepEqual(ids('dynamics',{...setup,...change}),['auto','local','ssh'])
  for(const type of ['prepare','inspect','relax'])assert.deepEqual(ids(type),['auto','local','ssh'])
  assert.deepEqual(ids('numbering'),['local'])
  assert.equal(deviceLabel(devices[2]),'Workstation · GPU')
  assert.equal(deviceLabel({...devices[2],available:false}),'Workstation · GPU · unavailable')
})

test('observed speed is restricted to automatic or fallback CUDA choices',()=>{
  const md={kind:'md_dynamics',device:'gpu'}
  for(const d of devices) {
    assert.equal(fastOption(md,d.id),['auto','colab'].includes(d.id))
    assert.equal(fastOption({...md,device:'cpu'},d.id),false)
    assert.equal(fastOption({...md,kind:'md_prepare'},d.id),false)
  }
  assert.match(sourceNote(md,'auto',true),/observed speed/)
  assert.match(sourceNote(md,'auto',true),/benchmark/)
  assert.match(sourceNote(md,'auto',true),/20%/)
  assert.equal(fastOption({...md,canFastest:false},'auto'),false)
  assert.match(sourceNote(md,'colab',false),/local checkpoint/)
  assert.match(sourceNote({...md,state:'Running'},'ssh',false),/random streams/)
})

test('queue and history preserve scheduler order and separate campaign records',()=>{
  const items=['Queued','Complete','Running','Paused','Interrupted','Failed','Cancelled'].map((state,i)=>({id:String(i),state}))
  const campaign=[{device:'GPU',name:'Progress',state:'Running'},{name:'Pilot',state:'Complete'}]
  const {queue,history}=queueGroups({items,campaign})
  assert.deepEqual(queue.map(x=>x.state),['Queued','Running','Paused','Running'])
  assert.deepEqual(history.map(x=>x.state),['Cancelled','Failed','Interrupted','Complete','Complete'])
  assert.deepEqual(jobActions(queue.at(-1)),[])
  assert.deepEqual(jobActions(history.at(-1)),[])
  assert.equal(campaign[0].id,undefined)
  assert.equal(percentage(-3),0)
  assert.equal(percentage(100.3),100)
  assert.equal(percentage('47.2'),47.2)
  assert.equal(percentage(undefined),0)
})

test('task controls follow state, pause capability and playback eligibility',()=>{
  assert.deepEqual(jobActions({state:'Complete',playable:true}),['play'])
  assert.deepEqual(jobActions({state:'Complete'}),[])
  assert.deepEqual(jobActions({state:'Running'}),['cancel'])
  assert.deepEqual(jobActions({state:'Running',pausable:true}),['pause','cancel'])
  assert.deepEqual(jobActions({state:'Pausing'}),['cancel'])
  assert.deepEqual(jobActions({state:'Cancelling'}),[])
  assert.deepEqual(jobActions({state:'Queued'}),['hold','up','down','cancel'])
  for(const state of ['Held','Paused'])assert.deepEqual(jobActions({state}),['release','up','down','cancel'])
})

test('Tasks separates available machines, actual active work, and previous rates',()=>{
  const fleet=[
    {id:'local',available:true,active:false,rate:37,lastRate:39,jobIds:['campaign-7','done']},
    {id:'ssh',available:true,active:true,rate:26.6,lastRate:30,jobIds:['late']},
    {id:'colab',active:false,available:null,lastRate:70}
  ]
  const campaign=[{name:'Past work',id:'campaign-7',host:'local',state:'Complete',actions:[]}]
  const items=[{id:'done',state:'Complete'},{id:'late',state:'Held'},{id:'running',state:'Running',assigned:'ssh'}]
  const [laptop,worker,cloud]=taskDevices({fleet,campaign,items})
  assert.equal(laptop.rate,null)
  assert.equal(laptop.lastRate,39)
  assert.deepEqual(laptop.tasks.map(t=>t.id),['campaign-7','done'])
  assert.equal(worker.rate,26.6)
  assert.deepEqual(worker.tasks.map(t=>t.id),['running','late'])
  assert.equal(cloud.rate,null)
  assert.equal(cloud.lastRate,70)
  assert.equal(cloud.available,null)
  assert.deepEqual(jobActions({campaign:true,actions:['pause','cancel','unrecognized']}),['pause','cancel'])
})

test('suspended workers are waiting and never take precedence over active work',()=>{
  const data={devices:[{id:'local',rate:21}],items:[
    {id:'sleep',state:'Running',target:'local',idle:true},
    {id:'queued',state:'Queued',target:'local',idle:true},
    {id:'held',state:'Held',target:'local'},
    {id:'done',state:'Complete',target:'local'}]}
  const [idle]=taskDevices(data)
  assert.equal(idle.active,false)
  assert.equal(idle.rate,null)
  assert.deepEqual(queueCounts(data.items),{waiting:2,held:1,active:0})
  data.items.push({id:'active',state:'Running',target:'local'})
  const [busy]=taskDevices(data)
  assert.equal(busy.active,true)
  assert.deepEqual(busy.tasks.map(t=>t.id),['active','sleep'])
  assert.deepEqual(queueCounts(data.items),{waiting:2,held:1,active:1})
})

test('only movable jobs expose reorder actions and latest results are first',()=>{
  const items=['Held','Complete','Running','Failed','Queued'].map((state,i)=>({id:i,state,updated:10-i}))
  assert.deepEqual(queueRows(items,true).map(r=>r.id),[2,0,4,1,3])
  const rows=queueRows(items,false)
  assert.deepEqual(rows.map(r=>r.id),[2,0,4])
  assert.ok(!rows[1].up&&rows[1].down)
  assert.ok(rows[2].up&&!rows[2].down)
  const only=queueRows(items.slice(0,1),false)[0]
  assert.ok(!only.up&&!only.down)
})

test('history searches across metadata and shows status events only by request',()=>{
  const entries=[{title:'Inspection',taskType:'Contacts',detail:'Example 21',state:'Complete'},
    {title:'Device',event:true,state:'Online'}]
  assert.deepEqual(recordRows(entries),[entries[0]])
  assert.deepEqual(recordRows(entries,'contact  21 COMPLETE'),[entries[0]])
  assert.deepEqual(recordRows(entries,'Online'),[])
  assert.deepEqual(recordRows(entries,'device',true),[entries[1]])
})

test('independent workers keep progress without queue controls or dispatch priority',()=>{
  const a={id:'tracked:sample',name:'Protein analysis',assigned:'linux',state:'Running',tracked:true}
  const paused={...a,id:'tracked:paused',state:'Paused'}
  const offline={...a,id:'tracked:offline',state:'Offline'}
  const items=[paused,offline,a,{id:'next',state:'Queued'}]
  assert.deepEqual(queueCounts(items),{active:1,held:1,waiting:2})
  assert.deepEqual(jobActions(a),[])
  assert.deepEqual(jobActions(paused),[])
  assert.deepEqual(jobActions({...a,state:'Complete',playable:true},true),[])
  assert.equal(queueRows(items,false).at(-1).up,false)
  const [machine]=taskDevices({devices:[{id:'linux'}],items})
  assert.equal(machine.active,true)
  assert.equal(machine.tasks[0].id,a.id)
})
