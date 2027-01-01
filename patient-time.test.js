import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,demo,parseRows} from './patient-model.js'
import {seriesKey,calendar,observations,dateRange,fingerprint,frameRange,verifyRun,destination,timeRecord} from './patient-time-model.js'

const source={id:'a'.repeat(32),token:'b'.repeat(64),replicas:[1,2],production:100,stride:5,name:'local filename'}
const input='specimen,date,test,value,unit\nA,2024-02-29,Analyte,0,U\nB,2024-03-04,Analyte,8,U\nC,2024-03-04,Analyte,,U\nD,2024-03-07,Analyte,4,mU'
const sample=()=>({...blank('Secret code'),...parseRows(input,false)})
const allFor=chart=>{
  const {all,collections}=observations(chart)
  return dateRange(all[0],collections,all[0].first,all[0].last)
}

test('inclusive dates, leap days and separate assays or units',()=>{
  assert.ok(calendar('2024-02-29'))
  for(const t of ['2025-02-29','Day 1','2024-02','2025-31-12','0000-01-01'])assert.ok(!calendar(t))
  const {all,collections}=observations(sample())
  assert.equal(all.length,2)
  const range=dateRange(all[0],collections,'2024-02-29','2024-03-07')
  assert.deepEqual(range.points.map(p=>p.y),[0,8,null])
  assert.deepEqual([range.dates,range.measuredDates,range.missing,range.absent],[2,2,1,1])
  assert.match(range.warnings.join(' '),/Sparse.*no matching result.*without a plottable.*Same-day/)
  assert.equal(dateRange(all[0],collections,'2024-03-04','2024-03-04').points.length,2)
  assert.throws(()=>dateRange(all[0],collections,'2024-04-03','2024-04-02'),/order/)
  const s={gene:'UBB',mutation:'K48R',unit:'%',assay:'Panel A'}
  for(const field of ['mutation','unit','assay','gene','accession'])assert.notEqual(seriesKey(s),seriesKey({...s,[field]:'other'}))
})

test('retain undated, zero depth and qualitative results without inferring numeric values',()=>{
  const range=allFor({...blank('Sample'),labs:[
    {test:'Panel',value:'2',unit:'U',depth:0},
    {test:'Panel',value:'negative',unit:'U',date:'Day 1'},
    {test:'Panel',value:'4',unit:'U'}
  ]})
  assert.equal(range.dates,0)
  assert.equal(range.missing,2)
  assert.equal(range.points.length,3)
  assert.match(range.warnings[0],/unknown/)
  assert.deepEqual(range.points.map(p=>p.y),[null,4,null])
  const chart=sample()
  chart.labs.push({test:'Analyte',value:'8',unit:'U'})
  assert.equal(allFor(chart).undated,1)
  assert.match(allFor(chart).warnings.join(' '),/undated/)
})

test('open-ended and empty calendar windows cannot produce an implicit observation',async()=>{
  const {all,collections}=observations(sample())
  assert.throws(()=>dateRange(all[0],collections,'','2024-03-01'),/valid/)
  const range=dateRange(all[0],collections,'2024-01-01','2024-02-28')
  assert.equal(range.points.length,0)
  await assert.rejects(timeRecord(range,null,[]),/at least one/)
  assert.ok(allFor(demo()).points.length>=3)
})

test('production starts at stride and frame links omit chart, sample and assay fields',()=>{
  const all=frameRange(source,1,0,100)
  assert.deepEqual([all.first,all.last,all.count],[5,100,20])
  const p=frameRange(source,2,24,74)
  assert.deepEqual([p.first,p.last,p.count],[25,70,10])
  assert.deepEqual(verifyRun(p.link,[source]),p)
  const {id,token}=source
  assert.deepEqual(destination(p),{id,token,replica:2,tab:'helicity',startPs:24,endPs:74})
  assert.deepEqual(destination(p,40),{id,token,replica:2,timePs:40})
  assert.equal(frameRange(source,2,5,5).count,1)
  for(const n of [24,26,75,0,5.1,Infinity])assert.throws(()=>destination(p,n),/saved/)
  for(const t of [[0,4],[101,104],[4,1],[0,100.5],[-1,10],[NaN,100]])assert.throws(()=>frameRange(source,1,...t))
})

test('moved, deleted or resampled run cannot replace an existing frame link',()=>{
  const {link}=frameRange(source,2,0,100)
  for(const change of [{id:'c'.repeat(32)},{token:'c'.repeat(64)},{production:200},{replicas:[1]},{stride:4}])
    assert.throws(()=>verifyRun(link,[{...source,...change}]))
  assert.throws(()=>verifyRun(link,[]),/unavailable/)
})

test('persist sparse coverage and exact frame counts, detect duplicates and changed results',async()=>{
  const chart=sample(),a=allFor(chart),p=frameRange(source,1,7,16)
  const saved=await timeRecord(a,p,[])
  assert.equal(saved.rows,3)
  assert.equal(saved.frameCount,2)
  assert.equal(saved.missing,1)
  assert.deepEqual(saved.warnings,a.warnings)
  assert.doesNotMatch(JSON.stringify(saved),/Secret code|local filename/)
  assert.equal(await fingerprint(allFor(JSON.parse(JSON.stringify(chart)))),saved.hash)
  await assert.rejects(timeRecord(a,p,[saved]),/already saved/)
  assert.equal((await timeRecord(a,null,[saved])).link,undefined)
  chart.labs[0].value='4'
  assert.notEqual(await fingerprint(allFor(chart)),saved.hash)
})
