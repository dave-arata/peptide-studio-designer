import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {layouts} from './layout-core.js'
import {solve,exportCheck} from './layout-engine.js'
import {fromSketch,verify} from './check-layout.mjs'
import {makeProject,serialize} from './project.js'
import {identity,serializeScaffold,voxels,exampleRegions} from './scaffold-model.js'
import {createHash} from 'node:crypto'
const example=name=>JSON.parse(readFileSync(new URL('./examples/scaffold-'+name+'.json',import.meta.url)))
const input=example('input')
const delta=(a,b)=>a.reduce((s,x,i)=>s+Math.abs(x-b[i]),0)
const target=(x,kind='donor')=>({kind,min:[x,0,0],size:[1,1,1]})
const view={occupied:[],grid:1,seed:17,regions:[target(-2),target(2,'acceptor')]}
test('seeded block paths all have connected grid cells, satisfy anchor adjacency and respect forbidden volume',()=>{
  let pct=0
  const rows=layouts(input,n=>{assert.ok(n>pct);pct=n})
  assert.equal(pct,1)
  assert.equal(rows.length,12)
  assert.deepEqual(rows,layouts(input))
  const shapes=new Set()
  for(const r of rows){
    assert.equal(r.hits,4)
    assert.equal(r.overlap,0)
    assert.ok(r.score<=rows[0].score)
    assert.equal(r.blocks,r.cells.length)
    shapes.add(r.cells.map(String).sort().join(';'))
    const connected=new Set([r.cells[0]])
    for(const p of connected)for(const q of r.cells)if(delta(p,q)===1)connected.add(q)
    assert.equal(connected.size,r.blocks)
    for(const cell of r.cells)assert.ok(![...input.occupied,[1,0,0]].some(p=>!delta(cell,p)))
    assert.deepEqual(r.placements.find(p=>p.region===0).cell,[-1,0,0])
    assert.equal(new Set(r.placements.map(p=>String(p.cell))).size,4)
  }
  assert.equal(shapes.size,rows.length)
})
test('negative coordinates and unmapped targets are retained in coverage, empty or impossible sketches are rejected',()=>{
  const rows=layouts({...view,occupied:[[0,0,0]]})
  assert.equal(rows[0].blocks,7)
  assert.equal(rows[0].hits,2)
  const same=layouts({...view,regions:[target(0),target(0,'nonpolar')]})[0]
  assert.equal(same.hits,1)
  assert.equal(same.total,2)
  assert.equal(same.score,.5)
  const blocked=layouts({...view,occupied:[[-2,0,0]]})[0]
  assert.equal(blocked.hits,1)
  assert.equal(blocked.total,2)
  for(const patch of [{occupied:[[0,1]]},{grid:2},{seed:-1},{regions:[]},{regions:[target(0,'avoid')]},
     {regions:[target(0,'anchor')]},{regions:[target(0,'invalid')]},{regions:[target(1),target(1,'avoid')]}])
    assert.throws(()=>layouts({...view,...patch}))
})
test('reproducible Designer check, no coordinates in report and seed-sensitive input identity',async()=>{
  const check=await exportCheck(input,layouts(input),3)
  assert.equal(check.designer,JSON.parse(readFileSync(new URL('./package.json',import.meta.url))).version)
  for(const version of ['0.41.0','0.42.0']){
    const previous=await exportCheck(input,layouts(input),3,version)
    assert.equal(previous.designer,version)
    assert.deepEqual(await verify({input,revision:3},previous),previous)
  }
  await assert.rejects(exportCheck(input,layouts(input),3,'9.99.0'),/Unsupported Designer/)
  assert.deepEqual(await verify({input,revision:3},example('check')),example('check'))
  const {sha256,...body}=check
  assert.equal(sha256,createHash('sha256').update(JSON.stringify(body)).digest('hex'))
  assert.doesNotMatch(JSON.stringify(check),/cells|occupied|donor|placements|regions/)
  const changed={...input,seed:18}
  assert.notEqual((await exportCheck(changed,layouts(changed),3)).inputSha256,check.inputSha256)
  await assert.rejects(exportCheck(input,[],3))
  await assert.rejects(exportCheck(input,layouts(input),-1))
})
test('search can be stopped before starting a background worker',async()=>{
  const c=new AbortController()
  c.abort()
  await assert.rejects(solve(input,{signal:c.signal}),{name:'AbortError'})
})
test('required beats optional, tolerance frees a target and an obstructed exit is explained',()=>{
  const r=target(0),optional={...r,priority:'optional'}
  const [tie]=layouts({...view,regions:[optional,r]})
  assert.equal(tie.requiredHits,1)
  assert.equal(tie.placements[0].region,1)
  assert.match(tie.misses[0].reason,/overlap/)
  const [moved]=layouts({...view,occupied:[[0,0,0]],regions:[{...r,tolerance:1}]})
  assert.ok(moved.cells.some(p=>delta(p,[0,0,0])>0))
  const directed={...r,direction:'+X'}
  assert.deepEqual(layouts({...view,regions:[directed]})[0].cells.map(String).sort(),['0,0,0','1,0,0'])
  const excluded={...target(1),priority:'excluded'}
  assert.throws(()=>layouts({...view,regions:[directed,excluded]}),/exit is obstructed/)
  const [blocked]=layouts({...view,regions:[r,excluded,target(1)]})
  assert.match(blocked.misses[0].reason,/excluded region 2/)
})

test('a saved molecular project and sketch reproduce their report, reject a stale project and cannot pass with edited scores',async()=>{
  const doc=makeProject({kind:'pdb',text:readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8')},{example:'protein'})
  const tree=serialize(doc)
  const ref=voxels(doc.model,5)
  const digest=await identity(doc.model)
  const sketch=serializeScaffold({regions:exampleRegions(ref),grid:5,seed:17},digest)
  const original={grid:5,regions:exampleRegions(ref),seed:17,occupied:Array.from(ref.sites.values(),v=>v.cell)}
  const expected=await exportCheck(original,layouts(original),doc.cursor)
  const source=await fromSketch(tree,sketch)
  assert.deepEqual(await verify(source,expected),expected)
  expected.results[0].score=0
  await assert.rejects(verify(source,expected),/Mismatch/)
  const different=makeProject({kind:'sequence',sequence:'GAKLSDW',shape:'helix'})
  await assert.rejects(fromSketch(serialize(different),sketch),/differ/)
})
