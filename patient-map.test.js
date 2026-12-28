import test from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {loadPatientScan} from './patient-map.js'
import {parsePatientScan,validScan,sitePoint,sliceFrame,previewGrid,cameraFrame,renderSurface} from './patient-map-volume.js'
import {renderSites} from './patient-map-spheres.js'

function nii(little=true,slope=1) {
  const data=new ArrayBuffer(352+24)
  const v=new DataView(data)
  v.setInt32(0,348,little)
  v.setUint32(344,0x6e2b3100)
  for(const [i,n] of [[40,3],[42,3],[44,2],[46,2],[70,4],[72,16]])v.setInt16(i,n,little)
  for(const [i,n] of [[80,1],[84,2],[88,3],[108,352],[112,slope],[116,900]])v.setFloat32(i,n,little)
  for(let i=0;i<12;i++)v.setInt16(352+i*2,i*10-80,little)
  return data
}

test('NIfTI preview reads both byte orders, gzip and scaled signed intensities without storing header fields',async()=>{
  const scan=await loadPatientScan(new File([nii()],'local.nii'))
  assert.equal(validScan(scan),true)
  assert.deepEqual(Object.keys(scan).sort(),['data','dims','spacing'])
  assert.deepEqual(scan.dims,[3,2,2])
  assert.deepEqual(scan.spacing,[1,2,3])
  assert.equal(scan.data[0],0)
  assert.equal(scan.data[11],255)
  const gz=new File([gzipSync(new Uint8Array(nii(false)))],'local.nii.gz')
  assert.deepEqual(await loadPatientScan(gz),scan)
  assert.deepEqual(parsePatientScan(nii(false,-2)).data,scan.data.map(i=>255-i))
  await assert.rejects(loadPatientScan(new File(['bad'],'bad.nii.gz')),/decompress/)
  await assert.rejects(loadPatientScan({size:193*1024*1024}),/192 MiB/)
})

test('malformed, unsupported and incomplete volumes are refused',()=>{
  for(const [i,n] of [[0,0],[40,8],[42,0],[46,4096],[70,128],[72,32],[344,0]]){
    const data=nii()
    new DataView(data).setInt16(i,n,true)
    assert.throws(()=>parsePatientScan(data))
  }
  const series=nii(),v=new DataView(series)
  v.setInt16(40,4,true)
  v.setInt16(48,2,true)
  assert.throws(()=>parsePatientScan(series),/single/)
  for(const [i,n] of [[80,0],[84,-1],[88,NaN],[108,0],[108,355],[112,Infinity]]){
    const data=nii()
    new DataView(data).setFloat32(i,n,true)
    assert.throws(()=>parsePatientScan(data))
  }
  assert.throws(()=>parsePatientScan(nii().slice(0,375)),/Incomplete/)
  assert.throws(()=>parsePatientScan(nii().slice(0,32)),/NIfTI/)
  const flat=nii()
  new Uint8Array(flat).fill(0,352)
  assert.throws(()=>parsePatientScan(flat),/contrast/)
  assert.equal(validScan({...parsePatientScan(nii()),data:new Uint8Array(8)}),false)
  assert.equal(validScan(null),false)
})

test('site fractions resolve to native voxel centres and never manufacture missing coordinates',()=>{
  const dims=[3,2,2]
  for(const p of [{},{x:0,y:0},{x:0,y:1,z:null},{x:1.01,y:0,z:0},{x:-1,y:0,z:0},{x:0,y:NaN,z:0}])
    assert.equal(sitePoint(p,dims),null)
  assert.deepEqual(sitePoint({x:0,y:0,z:0},dims),[0,0,0])
  assert.deepEqual(sitePoint({x:1,y:1,z:1},dims),[2,1,1])
  assert.deepEqual(sitePoint({x:.5,y:1,z:0},dims),[1,1,0])
})

test('all three slice orientations align registered points with the original signal on an anisotropic grid',()=>{
  const scan=parsePatientScan(nii())
  const point=[1,1,0],sample=scan.data[4]
  for(const axis of [2,1,0]){
    const frame=sliceFrame(scan,axis,point[axis])
    const [u,v]=frame.project(point)
    const offset=(Math.floor(v*frame.height)*frame.width+Math.floor(u*frame.width))*4
    assert.deepEqual([...frame.pixels.slice(offset,offset+4)],[sample,sample,sample,255])
    assert.equal(frame.ratio,[4/6,3/6,3/4][axis])
  }
})

test('the orthographic surface shares the site projection after rotation and honors the display threshold',()=>{
  const data=new Uint8Array(5**3)
  data[1+5*2+25*3]=100
  const grid=previewGrid({data,dims:[5,5,5],spacing:[1,1,1]})
  for(const [yaw,pitch] of [[0,0],[Math.PI/2,0],[-.64,.56]]){
    const camera=cameraFrame(grid.size,yaw,pitch,1,100,100)
    const pixels=renderSurface(grid,camera,100,100,90)
    const [x,y]=camera.project([.3,.5,.7]).map(Math.floor)
    assert.equal(pixels[(y*100+x)*4+3],255)
    assert.equal(renderSurface(grid,camera,100,100,101).some(v=>v!==0),false)
  }
})

const sample=(coord,rgb=[235,90,60])=>({coord,rgb})
test('sphere centre, silhouette and pick follow physical spacing, rotation and zoom',()=>{
  const site=sample([.42,.62,.53]),size=[30,140,65]
  for(const [yaw,pitch,zoom] of [[0,0,1],[.4,-.78,1.2],[3.7,.81,2.3]]){
    const camera=cameraFrame(size,yaw,pitch,zoom,373,281)
    const {pick,points,pixels}=renderSites(camera,[site])
    const [{x,y,r,z}]=points
    assert.deepEqual([x,y],camera.project(site.coord))
    assert.ok(Math.abs(r-.035*281*zoom)<1e-10)
    for(let i=0;i<3;i++){
      const value=((x-373/2)*camera.right[i]+(281/2-y)*camera.up[i])/camera.scale+camera.front[i]*z
      assert.ok(Math.abs(value/size[i]+.5-site.coord[i])<1e-10)
    }
    assert.equal(pick(x,y),site)
    assert.equal(pick(x+r*.75,y),site)
    assert.equal(pick(x+r+2,y),undefined)
    const green=(a,b)=>pixels[4*(373*Math.floor(y+b*r)+Math.floor(x+a*r))+1]
    assert.ok(green(-.3,-.35)>green(.3,.35))
  }
})

test('frontmost sphere wins even with reversed input, a selected rear site and intersecting shells',()=>{
  const front=sample([.5,.35,.5]),rear=sample([.5,.65,.5])
  for(const yaw of [0,Math.PI]){
    const camera=cameraFrame([100,100,100],yaw,0,1,201,201)
    for(const order of [[front,rear],[rear,front]]){
      const {points,pick}=renderSites(camera,order,{active:rear})
      assert.equal(points.length,1)
      assert.equal(pick(100,100),yaw===0?front:rear)
    }
  }
  const camera=cameraFrame([100,100,100],0,0,1,201,201)
  const other=sample([.53,.36,.5])
  const {pick}=renderSites(camera,[front,other])
  assert.equal(pick(103,100),front)
  assert.equal(pick(106,100),other)
})

test('native tissue depth clips individual fragments or attenuates them in see-through mode',()=>{
  const grid=previewGrid({dims:[10,10,10],spacing:[.5,1,.5],data:new Uint8Array(1000).fill(150)})
  const camera=cameraFrame(grid.size,0,0,1,201,201)
  const depth=new Float64Array(101*101),surface={width:101,height:101,depth}
  renderSurface(grid,camera,101,101,99,depth)
  assert.ok(Math.abs(depth[50*101+50]-5)<.001)
  assert.equal(depth[0],-Infinity)
  const entry=sample([.5,.5,.5])
  assert.equal(renderSites(camera,[entry],{surface,through:false}).pick(100,100),undefined)
  const ghost=renderSites(camera,[entry],{surface})
  assert.equal(ghost.pick(100,100),entry)
  assert.equal(ghost.obscured,1)
  const alpha=(100*201+100)*4+3
  assert.ok(ghost.pixels[alpha]>0&&ghost.pixels[alpha]<255)
  const cap=sample([.5,.03,.5])
  const partial=renderSites(camera,[cap],{surface,through:false})
  assert.equal(partial.pick(100,100),cap)
  assert.equal(partial.pick(106,100),undefined)
  renderSurface(grid,camera,101,101,199,depth)
  assert.ok(depth.every(d=>d===-Infinity))
  const clear=renderSites(camera,[entry],{surface,through:false})
  assert.equal(clear.pick(100,100),entry)
  assert.equal(clear.pixels[alpha],255)
})

test('slice position only veils a site when the slice is between the sphere and camera',()=>{
  const entry=sample([.5,.5,.5])
  for(const [axis,yaw,pitch] of [[0,-Math.PI/2,0],[1,Math.PI,0],[2,0,Math.PI/2]]){
    const camera=cameraFrame([3,4,6],yaw,pitch,1,101,101)
    const alpha=position=>renderSites(camera,[entry],{plane:{axis,position}}).pixels[(50*101+50)*4+3]
    assert.equal(alpha(.5),255)
    assert.equal(alpha(.25),255)
    assert.ok(alpha(.75)<255)
  }
})
