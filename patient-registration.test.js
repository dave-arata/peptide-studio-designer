import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {patientStore} from './patient-store.cjs'
import {blank} from './patient-model.js'
import {parsePatientScan,sitePoint} from './patient-map-volume.js'
import {registeredView,reviewRegistration,trainingScans} from './patient-registration.js'

const eye=[1,0,0,0,0,1,0,0,0,0,1,0]
function nii({little=true,s=1,q=0,mm=eye,units=2,x=1,y=1,z=1,fac=1,offset=[0,0,0],rotation=[0,0,0]}={}){
  const bytes=new ArrayBuffer(352+125),v=new DataView(bytes)
  v.setInt32(0,348,little)
  v.setUint32(344,0x6e2b3100)
  for(const [i,n] of [[40,3],[42,5],[44,5],[46,5],[70,2],[72,8],[252,q],[254,s]])v.setInt16(i,n,little)
  v.setUint8(123,units)
  for(const [i,n] of [[76,fac],[80,x],[84,y],[88,z],[108,352],[112,1]])v.setFloat32(i,n,little)
  ;[...rotation,...offset,...mm].forEach((t,i)=>v.setFloat32(256+i*4,t,little))
  for(let i=0;i<125;i++)v.setUint8(352+i,i)
  return parsePatientScan(bytes)
}
const legacy=nii({s:0})
const a=nii(),b=nii({mm:[-1,0,0,4,0,1,0,0,0,0,1,0]})
const pin={id:'pin',x:.25,y:.5,z:.75}
test('NIfTI transform units, byte order, qfac, rotation, offsets and duplicate frame agreement',()=>{
  for(const little of [true,false]){
    const s=nii({little,mm:eye.map(v=>v*1000),units:3})
    assert.deepEqual(s.frame.mm,eye)
    const q=nii({s:0,q:2,little,fac:-1,rotation:[0,0,1],offset:[0,0,4],x:2,y:3,z:1})
    assert.deepEqual(q.frame.mm.map(v=>v||0),[-2,0,0,0,0,-3,0,0,0,0,-1,4])
    assert.equal(q.frame.form,'qform')
    assert.equal(nii({little,q:1}).frame.form,'sform + qform')
    const source=nii({s:0,q:1,little,rotation:[0,0,Math.SQRT1_2],offset:[4,0,0]})
    const result=reviewRegistration(source,a,[pin])
    assert.deepEqual(sitePoint(result.inside[0].site,a.dims),[2,1,3])
  }
})
test('unknown units, conflicting frames, invalid and singular transformations never enable sharing',()=>{
  for(const target of [legacy,nii({units:0}),nii({s:5,q:2}),nii({q:1,offset:[5,1,2]}),
    nii({s:6}),nii({s:0,q:1,fac:4}),nii({s:0,q:1,rotation:[2,0,0]}),nii({mm:eye.map(()=>0)}),
    nii({mm:[NaN,...eye.slice(1)]}),nii({s:3})]){
    const result=reviewRegistration(a,target,[pin])
    assert.equal(result.ok,false)
    assert.match(registeredView({sites:[pin]},a,target,'target').warning,/Incompatible/)
    assert.equal(reviewRegistration(target,a,[pin]).inside.length,0)
    assert.equal(target.data[2],4)
  }
})
test('reference native voxel centres project to the correct location on the reindexed anatomy',()=>{
  const {primary,flipped,unregistered}=trainingScans(legacy)
  const result=reviewRegistration(primary,flipped,[pin])
  assert.deepEqual(result.inside[0].from,[1,2,3])
  assert.deepEqual(result.inside[0].to,[3,2,3])
  assert.equal(flipped.data[3+2*5+3*25],primary.data[1+2*5+3*25])
  assert.equal(result.inside[0].site.id,pin.id)
  assert.equal(result.inside[0].site.x,.75)
  assert.equal(pin.x,.25)
  assert.equal(reviewRegistration(primary,unregistered,[pin]).ok,false)
})
test('transform checks reject disjoint grids and retain the unclamped outside location separately',()=>{
  const shift=n=>nii({mm:[1,0,0,n,...eye.slice(4)]})
  const outside=reviewRegistration(a,shift(2),[pin,{...pin,id:'inside',x:1},{id:'missing'}])
  assert.equal(outside.outside.length,1)
  assert.equal(outside.outside[0].site,pin)
  assert.deepEqual(outside.outside[0].to,[-1,2,3])
  assert.deepEqual(outside.inside[0].to,[2,2,3])
  assert.equal(reviewRegistration(a,shift(1.1),[pin]).outside.length,1)
  assert.match(reviewRegistration(a,shift(5),[pin]).message,/overlap/)
  const rotated=nii({mm:[1,-1,0,7,1,1,0,3,0,0,1,0]})
  assert.match(reviewRegistration(a,rotated,[pin]).message,/overlap/)
})
test('sharing requires per-series approval and changed transforms invalidate confirmation',()=>{
  const p={sites:[pin]},key='demo'
  const native=registeredView(p,a,b,'')
  assert.equal(native.sites,p.sites)
  const withheld=registeredView(p,a,b,key)
  assert.equal(withheld.sites.length,0)
  assert.equal(withheld.approved,false)
  p.frameChecks={[key]:{fingerprint:withheld.review.fingerprint}}
  const shown=registeredView(p,a,b,key)
  assert.equal(shown.approved,true)
  assert.equal(shown.sites[0].x,.75)
  assert.equal(registeredView(p,a,a,key).sites.length,0)
  assert.equal(registeredView(p,a,b,'other').sites.length,0)
  assert.equal(registeredView(p,a,legacy,key).sites.length,0)
})
test('series persist without replacing the reference image or exposing a different chart',()=>{
  const folder=mkdtempSync(join(tmpdir(),'series-proof-'))
  let store=patientStore(folder,folder,folder)
  try{
    const record=blank('Study'),id=record.id
    record.sites=[pin]
    assert.equal(store.request('save',{id,record,rev:0,scan:a}),1)
    assert.throws(()=>store.request('save',{id,record,rev:1,scan:b}),/preserved/)
    const comparison={id,scan:b,rev:1,label:'Reversed'}
    const {series,rev}=store.request('addSeries',comparison)
    assert.throws(()=>store.request('addSeries',comparison),/changed/)
    assert.throws(()=>store.request('addSeries',{...comparison,rev}),/unique/)
    assert.throws(()=>store.request('series',{id:'other',series}),/unavailable/)
    record.frameChecks={[series]:{fingerprint:reviewRegistration(a,b,[pin]).fingerprint}}
    assert.equal(store.request('save',{id,record,rev}),3)
    store.close();store=patientStore(folder,folder,folder)
    const read=store.request('read',{id})
    assert.equal(read.images[0].label,'Reversed')
    assert.deepEqual(read.scan.frame,a.frame)
    const loaded=store.request('series',{id,series})
    assert.deepEqual(loaded.frame,b.frame)
    const restored=registeredView(read.record,read.scan,loaded,series)
    assert.equal(restored.approved,true)
    assert.equal(restored.sites[0].x,.75)
    assert.equal(read.record.sites[0].x,.25)
  }finally{store.close();rmSync(folder,{recursive:true,force:true})}
})
