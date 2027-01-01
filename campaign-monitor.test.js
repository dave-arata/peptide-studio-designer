import assert from 'node:assert/strict'
import {test} from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {monitorRows} from './campaign-monitor.js'
import safe from './campaign-monitor.cjs'

const NOW=1800000000
function dashboard(){
  const stages=Object.fromEntries(['pose','assay','ranking','bound','rbfe'].map(key=>[key,{state:'passed',done:3,total:3}]))
  stages.ranking.state='complete'
  stages.bound.state='running'
  stages.rbfe.state='waiting'
  return {title:'Lab test',updated:NOW,workers:{alpha:{job:'sample',state:'Running',updated:NOW,ps:75,target:100}},
    archive:{sample:50},progress:{sample:75},analyzed:{sample:25},notes:['Record for review'],
    controls:{state:'Testing',done:1,total:2},advancement:{updated:NOW,status:'active',ranking:'complete',stages}}
}
const queue={connected:true,items:[{id:'sample',state:'Running',name:'Sample',checkpoint:'07:30',pct:40},
    {id:'tracked:other',tracked:true,state:'Offline',message:'Disconnected',steps:[{label:'Check reference',state:'Pending'}]}],
  campaign:[{key:'old',id:'campaign-old',state:'Paused',checkpoint:'06:30'}],
  history:[{sourceId:'job:sample',title:'Test',detail:'Started'},{event:true,detail:'User stopped a task'}],
  backups:[{sourceId:'job:sample',title:'Output',state:'Complete'}]}
test('read-only dashboard separates worker progress, archived and analyzed data, and exact ID matches',()=>{
  const feed=safe.dashboard(dashboard())
  const rows=monitorRows(queue,feed,NOW)
  assert.equal(rows.jobs.length,4)
  assert.deepEqual(rows.jobs.at(-1).slice(0,6),['Snapshot','sample','alpha','Running','75%','Not reported'])
  assert.match(rows.jobs.at(-1)[6],/50 ps archived/)
  feed.workers.alpha.saved_at=NOW-20
  assert.match(monitorRows(queue,feed,NOW).jobs.at(-1)[5],/Reported save/)
  assert.equal(rows.records.find(r=>r[0]==='Analysis')[3],'25 ps analyzed')
  assert.deepEqual(rows.matches[0],['sample','ID match only','2 local records','50 ps archived','No verified hash comparison'])
  assert.equal(rows.gates[0][0],'— · Check reference')
  assert.equal(rows.gates.at(-3)[1],'complete')
  assert.ok(rows.notes.some(row=>row.includes('Record for review')))
  assert.ok(rows.notes.some(row=>row.includes('User stopped a task')))
  assert.deepEqual(monitorRows(queue,null,NOW).matches,[])
})
test('stale, inconsistent or missing report data never releases a displayed ranking',()=>{
  const snap=dashboard()
  let review=monitorRows({},snap,NOW+241)
  assert.equal(review.jobs[0][3],'Stale snapshot')
  assert.equal(review.gates[0][1],'Unverified')
  assert.match(review.gates.at(-3)[1],/Held/)
  snap.advancement.stages.assay.state='failed'
  review=monitorRows({},snap,NOW)
  assert.match(review.gates.at(-3)[1],/Held/)
  delete snap.advancement.stages.assay
  review=monitorRows({},snap,NOW)
  assert.equal(review.gates[0][1],'Unverified')
  delete snap.advancement
  assert.deepEqual(monitorRows({},snap,NOW).gates,[])
  assert.throws(()=>safe.dashboard({token:'example'}),/coordinator/)
})
test('no foreign file paths, instructions, credentials or task controls are passed through the snapshot',async t=>{
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'offline-monitor-'))
  t.after(()=>fs.rm(home,{recursive:true,force:true}))
  const file=path.join(home,'dashboard.json')
  const choose=name=>safe.chooseDashboard({showOpenDialog:async()=>({filePaths:[name]})},null)
  const snap=dashboard()
  snap.workers.alpha.token='private'
  snap.advancement.stages.ranking.path='/private/'
  snap.actions=['pause']
  snap.secret='private'
  await fs.writeFile(file,JSON.stringify(snap))
  const imported=await choose(file)
  assert.doesNotMatch(JSON.stringify(imported),/private|actions|token/)
  await assert.rejects(choose(path.join(home,'test.json')),/local copy/)
  await fs.writeFile(file,'{')
  await assert.rejects(choose(file),/incomplete/)
  assert.equal(await fs.readFile(file,'utf8'),'{')
})
