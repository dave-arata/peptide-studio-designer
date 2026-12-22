import test from 'node:test'
import assert from 'node:assert/strict'
import {toPDB,buildPeptide} from './model.js'
import {timeAt,createSession,decodePage} from './trajectory.js'

const encode=xyz=>Buffer.from(new Float32Array(xyz).buffer).toString('base64')
const model=buildPeptide('AEKL')
const coordinates=model.atoms.flatMap(({x,y,z})=>[x,y,z])
const meta={units:'angstrom',chunk:2,eq:4,production:8,eqStride:1,stride:2,
  frames:9,replicas:[1,3],sites:model.atoms.length,token:'7'.repeat(64),digest:'1'.repeat(64),
  source:encode(coordinates),pdb:toPDB(model)}
const request={token:meta.token,align:true,start:4,replica:3}
const response={...request,rmsd:[0,1],xyz:encode([...coordinates,...coordinates.map(x=>x+1)])}

test('frame times include minimization, equilibration and saved production samples',()=>{
  assert.deepEqual(Array.from({length:meta.frames},(_,i)=>timeAt(meta,i)),[0,1,2,3,4,6,8,10,12])
})

test('stepping and scrubbing leave submitted coordinates and the project unchanged',()=>{
  const before=JSON.stringify(model)
  const s=createSession(meta)
  const input=JSON.stringify(s.source)
  const page=decodePage(meta,request,response)
  assert.equal(page.apply(s.model,5),1)
  assert.ok(Math.abs(s.model.atoms[0].x-s.source.atoms[0].x-1)<1e-5)
  assert.throws(()=>page.apply(s.model,6))
  assert.equal(page.apply(s.model,4),0)
  assert.deepEqual(s.model.atoms,s.source.atoms)
  assert.equal(JSON.stringify(s.source),input)
  assert.equal(JSON.stringify(model),before)
})

test('reject unknown atom maps, units, malformed data, stale pages and wrong replicas',()=>{
  for(const patch of [{sites:meta.sites+1},{units:'nanometer'},{token:''},{frames:8},{chunk:200},{source:'abcd'}])
    assert.throws(()=>createSession({...meta,...patch}))
  const bad=coordinates.slice()
  bad[0]=Infinity
  for(const patch of [{token:'f'.repeat(64)},{replica:1},{align:false},{start:1},
       {xyz:meta.source},{rmsd:[0]},{rmsd:[0,NaN]},{xyz:encode([...coordinates,...bad])}])
    assert.throws(()=>decodePage(meta,request,{...response,...patch}))
})

test('reject unaligned timeline boundaries and ambiguous replica identities',()=>{
  // A final timestamp of 12 ps alone cannot tell whether the 4 ps
  // equilibration boundary is representable using a 3 ps stride.
  for(const change of [{eqStride:3,stride:3,frames:5},{replicas:[1,1]},{replicas:[0]},
    {replicas:[-1]},{replicas:Array.from({length:33},(_,i)=>i+1)}])
    assert.throws(()=>createSession({...meta,...change}),/metadata/)
  assert.ok(createSession({...meta,eq:0,eqStride:3,frames:5}))
})

test('reject a stale or unrelated page even if its response echoes request fields',()=>{
  for(const change of [{replica:2},{align:1},{start:-2},{start:0.5},{start:9}])
    assert.throws(()=>decodePage(meta,{...request,...change},{...response,...change}),/page request/)
  assert.throws(()=>decodePage(meta,{...request,token:'a'.repeat(64)},response),/page request/)
})

test('a final partial page has the exact remaining size',()=>{
  const last={...request,start:8}
  const page=decodePage(meta,last,{...last,rmsd:[0],xyz:meta.source})
  assert.equal(page.apply(createSession(meta).model,8),0)
  assert.throws(()=>decodePage(meta,last,{...response,start:8}))
})
