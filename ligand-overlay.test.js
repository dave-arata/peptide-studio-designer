import test from 'node:test'
import assert from 'node:assert/strict'
import {referenceRegions,overlayProjection,draftExits} from './ligand-overlay.js'
import {readReference} from './ligand-notes.js'
import {region,serializeScaffold} from './scaffold-model.js'
import {aminoBlocks} from './scaffold-amino.js'

const atom=([x,y,z])=>({x,y,z})
const atoms=[[-1,0,0],[0,0,0],[1,0,0],[1.5,0,0]].map(atom)
const box=region({min:[-1,-1,-1],size:[2,2,2],kind:'acceptor',direction:'+X',tolerance:1})
const avoid=region({min:[1,0,0],size:[1,1,1],kind:'avoid'})
const sketch={grid:.5,seed:11,regions:[box,avoid]}

test('Region membership uses source atom centers, including the lower face and excluding the upper face',()=>{
  const [r,s]=referenceRegions(atoms,sketch)
  assert.deepEqual([...r.hits],[0,1])
  assert.equal(r.nearest,1)
  assert.deepEqual(r.margin,{min:[-2,-2,-2],size:[4,4,4]})
  assert.deepEqual([...s.hits],[2,3])
  assert.match(s.label,/excluded/)
  assert.deepEqual(referenceRegions(atoms,null),[])
})

test('Amino templates respect holes in the rotated voxel mask and half-step origins',()=>{
  const b=region({min:[-7.5,2,.5],size:[1,1,1],amino:'GLU',kind:'acceptor',direction:'-Y'})
  const blocks=aminoBlocks('GLU',b.min,b.direction)
  const points=[]
  for(let x=0;x<b.size[0];x++)for(let y=0;y<b.size[1];y++)for(let z=0;z<b.size[2];z++)
    points.push(atom(b.min.map((n,i)=>n+[x,y,z][i]+.1)))
  const [r]=referenceRegions(points,{regions:[b],grid:.5})
  assert.equal(r.hits.size,blocks.length)
  assert.ok(r.hits.size<points.length)
  const {frames}=overlayProjection(points,[r],0)(.7,.8)
  assert.ok(frames[0].wire.split('M').length>13)
  assert.doesNotMatch(frames[0].wire,/NaN|undefined/)
})

test('Region and ligand share projection, numbering, rotation, tolerance and axis direction',()=>{
  const rows=referenceRegions(atoms,sketch),project=overlayProjection(atoms,rows,0)
  for(const angle of [0,.35,-.1,1.5,Math.PI]){
    const {coords,frames}=project(angle,.15),frame=frames[0]
    assert.deepEqual(coords.map(p=>p.i),[0,1,2,3])
    for(const key of ['x','y','depth']){
      assert.equal(frame.mid[key],coords[1][key])
      assert.ok(Math.abs((frame.tip[key]-frame.mid[key])-2*(coords[2][key]-coords[1][key]))<1e-8)
    }
    assert.ok(frame.tolerance)
  }
  assert.equal(overlayProjection(atoms,rows,null),null)
  const {frames}=overlayProjection(atoms,rows,'all')(0,0)
  assert.equal(frames.length,2)
  assert.ok(frames.every(p=>p.all&&!p.tolerance))
})

test('A mapped exit has no draft arrow after a bond cut or an ambiguous source remap',()=>{
  const marks=new Map([[1,{role:'exit',atom:1,toward:3}]])
  const state={origin:[1,3],g:{atoms:[{sourceIndex:1},{sourceIndex:null},{sourceIndex:0}],bonds:[{begin:0,end:2}]}}
  assert.deepEqual(draftExits(marks,state),[{i:2,j:0}])
  state.g.atoms[1].sourceIndex=0
  assert.deepEqual(draftExits(marks,state),[])
  state.g.atoms[1].sourceIndex=null
  state.g.bonds=[]
  assert.deepEqual(draftExits(marks,state),[])
})

test('Saved notes carry a validated sketch in the correct reference frame',()=>{
  const source={atoms,digest:'abc',ligand:'xyz',site:2}
  const record={format:'peptide-studio-ligand-notes/1',ligand:'xyz',site:2,structure:'abc',
    marks:[{atom:0,role:'core'}],sketch:JSON.parse(serializeScaffold(sketch,'abc'))}
  assert.deepEqual(readReference(JSON.stringify(record),source).sketch,record.sketch)
  record.sketch.structureSha256='other'
  assert.throws(()=>readReference(JSON.stringify(record),source),/structure or coordinates/)
  record.sketch.structureSha256='abc'
  record.sketch.regions[0].size[1]=-1
  assert.throws(()=>readReference(JSON.stringify(record),source),/sizes/)
})
