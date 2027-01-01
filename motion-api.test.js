import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject} from './project.js'
import {importMotion,exportMotion,validateReport,reportCSV,queueModes,queueHelicity} from './motion-api.js'
const modes=JSON.parse(readFileSync(new URL('./test-fixtures/modes.json',import.meta.url)))
const helicity={
  version:1,kind:'helicity',name:'Test',digest:'c'.repeat(64),parent:'e'.repeat(32),token:'d'.repeat(64),
  sites:modes.sites.slice(0,5),startPs:3,endPs:16,every:3,stride:2,warnings:[],
  runs:[
    {replica:1,times:[4,16],states:['-111-','-000-'],fraction:.5,perSite:[null,.5,.5,.5,null],missing:[{startPs:10,endPs:10}]},
    {replica:4,times:[4,10,16],states:['-111-','-111-','-111-'],fraction:1,perSite:[null,1,1,1,null],missing:[]}
  ],
  mean:.75,sd:Math.SQRT1_2/2,
  perSite:[0,1,1,1,0].map(x=>x?{mean:.75,sd:Math.SQRT1_2/2,n:2}:{mean:null,sd:null,n:0})
}
test('all CSV rows identify their source and preserve missing positions as text',()=>{
  const rows=reportCSV(helicity).trim().split('\r\n').map(line=>line.split(','))
  assert.ok(rows.every(row=>row.length===12))
  assert.ok(rows.slice(1).every(row=>row[11]==='"'+helicity.token+'"'))
  assert.equal(rows.find(row=>row[0]==='"frame"')[10],'".111."')
})
test('report replay restores the selected mode, replica and frame in a separate reader',async()=>{
  for(const [report,selection] of [[modes,{mode:2,index:0,replica:1}],[helicity,{mode:0,index:1,replica:4}]]){
    let bytes
    await exportMotion({motionFile:(op,data)=>{assert.equal(op,'save');bytes=data}},report,selection)
    const reader={motionFile:async()=>bytes}
    const restored=await importMotion(reader)
    assert.deepEqual(restored,{report,selection})
    assert.equal(reportCSV(restored.report),reportCSV(report))
    const altered=JSON.parse(bytes)
    altered.data.selection.index++
    bytes=JSON.stringify(altered)
    await assert.rejects(importMotion(reader),/changed/)
  }
})
test('frame count, gap boundaries, fraction and SD are checked against raw states',()=>{
  for(const breakData of [
    r=>r.runs[0].times.pop(),r=>r.runs[0].missing[0].endPs++,r=>r.runs[1].states[0]='-000-',
    r=>r.sd=0,r=>r.mean=0,r=>r.perSite[1].n=3,r=>r.runs[1].perSite[0]=0,
    r=>r.runs[1].replica=1,r=>r.stride=0
  ]){
    const r=structuredClone(helicity)
    breakData(r)
    assert.throws(()=>validateReport(r))
  }
})
test('mode coordinates are finite and the animation scale cannot overwrite amplitudes',async()=>{
  const r=structuredClone(modes)
  r.modes[0].vector[1][0]=Infinity
  assert.throws(()=>validateReport(r))
  r.modes[0].vector[1][0]=100
  assert.throws(()=>validateReport(r))
  await assert.rejects(exportMotion({},modes,{mode:20}),/mode/)
  await assert.rejects(exportMotion({},helicity,{index:999}),/frame/)
})
test('a queue submission includes no private title, chart identifiers or patient notes',async()=>{
  const doc=makeProject({kind:'sequence',sequence:'AAAAAAA',shape:'helix'},{name:'privateName'})
  doc.model.title='privateName'
  const io={compute:async(action,data)=>{assert.equal(action,'request');return data}}
  const a=await queueModes(io,doc,{count:5,cutoff:12})
  assert.equal(a.op,'modes')
  assert.match(a.pdb,/ATOM  /)
  assert.doesNotMatch(a.pdb,/privateName/)
  const b=await queueHelicity(io,{id:'c'.repeat(32),token:helicity.token,runs:[1],startPs:5,endPs:10,every:1,chart:'privateName'})
  assert.doesNotMatch(JSON.stringify(b),/privateName/)
  assert.equal(b.op,'helicity')
})
