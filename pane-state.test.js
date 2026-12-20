import test from 'node:test'
import assert from 'node:assert/strict'
import {destinations,deviceLabel,fastOption,jobActions,percentage,queueGroups,sourceNote} from './pane-state.js'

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
