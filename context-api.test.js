import test from 'node:test'
import assert from 'node:assert/strict'
import {readContext,summarize,contextCSV,queueContext,verifyContext,canOverlay} from './context-api.js'
import {overlayProjects} from './context-overlay.js'
import {packWorkspace,unpackWorkspace} from './workspace.js'
import {sceneOptions} from './scene-layers.js'

test('Every score model ranks the same geometry without dropping poor outcomes',async()=>{
  const r=await readContext()
  const all=summarize(r)
  assert.equal(all.length,6)
  for(const a of all){
    assert.equal(a.hits,0)
    assert.equal(a.top5,a.pool==='mixed'?3:2)
    assert.equal(a.n,15)
    assert.equal(a.available,a.top5)
    assert.equal(a.valid,15)
    assert.equal(a.clashes,0)
  }
  const rows=contextCSV(r).trim().split('\r\n')
  assert.equal(rows.length,458)
  assert.match(rows[0],/mixed_consensus_rank/)
  assert.match(rows[0],/predictions_sha256/)
  assert.ok(rows.every(row=>row.split('","').length===rows[0].split('","').length))
})
test('Invalid ranks, pool membership, flags, inputs and archive are rejected',async()=>{
  for(const corrupt of [
    t=>t.orders.mixed.vina.reverse(), t=>t.orders.apo.vinardo.pop(),
    t=>t.pools.mixed.push('repeat-1'), t=>t.searches.primary.poses[0].valid=false,
    t=>t.searches.alternate.poses[0].either=-1,t=>t.searches.primary.seed++,
    t=>delete t.searches.primary
  ]){
    const r=structuredClone(await readContext())
    corrupt(r.rows[0].attempts[0])
    assert.throws(()=>verifyContext(r))
  }
  const other=structuredClone(await readContext())
  other.trialHash='f'.repeat(64)
  assert.ok(!canOverlay(other))
  assert.throws(()=>overlayProjects(other,'3TCT',149,'primary-1'))
})
test('Failed search remains in denominator and has no rank or measured RMSD',async()=>{
  const r=structuredClone(await readContext())
  const t=r.rows[0].attempts[0]
  t.searches.alternate={failure:'Unavailable',poses:[],seed:t.seed+100003}
  t.pools.mixed=[]
  t.orders.mixed={vina:[],vinardo:[],consensus:[]}
  const [apo,,,mixed]=summarize(r)
  assert.equal(apo.missing,0)
  assert.equal(mixed.n,15)
  assert.equal(mixed.valid,14)
  assert.equal(mixed.missing,1)
  assert.match(contextCSV(r),/Unavailable/)
})
test('Replay requests the public panel only and reviews completed job',async()=>{
  const calls=[]
  const report=await readContext()
  const io={compute:(a,b)=>{calls.push([a,b]);return {report}}}
  await queueContext(io)
  await readContext(io,'a'.repeat(32))
  assert.deepEqual(calls[0],['request',{kind:'analysis_context_study',action:'submit',params:{protocol:'Paired receptor structures'},target:'local',receipt:true}])
  assert.equal(calls[1][1].action,'evaluation')
})
test('Reference is an independent workspace layer and never enters the receptor',async()=>{
  const r=await readContext()
  const {reference,project}=overlayProjects(r,'3TCT',401,'alternate-2')
  assert.equal(reference.model.atoms.length,20)
  assert.equal(project.model.residues.filter(x=>x.hetero).length,1)
  assert.equal(project.model.residues[project.options.selected].name,'3MI')
  assert.deepEqual(Object.keys(project.roles),['A','B','C','D'])
  const copy=unpackWorkspace(JSON.parse(JSON.stringify(packWorkspace([reference,project],1))),[])
  const d=copy.docs[1]
  const overlay=sceneOptions(d,d.model,copy.docs)
  assert.equal(overlay.items[0].model,copy.docs[0].model)
  assert.deepEqual(overlay.items.map(x=>x.indices.length),[20,20])
  const single=overlayProjects(r,'3TCT',401,'single-1').project
  assert.deepEqual(Object.keys(single.roles),['A'])
  assert.throws(()=>overlayProjects(r,'3TCT',401,'primary-999'))
})
