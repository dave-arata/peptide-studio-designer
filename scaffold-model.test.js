import test from 'node:test'
import assert from 'node:assert/strict'
import {addToFace,amino,exampleRegions,gridSizes,history,identity,parseScaffold,region,resizeBox,serializeScaffold,voxels} from './scaffold-model.js'
import {layouts} from './layout-core.js'
import {buildPeptide} from './model.js'
const model=buildPeptide('GAKLSDW','helix')
const state={grid:5,seed:17,regions:[{kind:'flexible',min:[-1,2,3],size:[10,5,2]}]}
test('Voxelization uses signed Cartesian floors, closest residue and non-water heavy atoms',()=>{
  const sample={residues:[{name:'ALA'},{name:'MET'},{name:'HOH'}],atoms:[
    {ri:0,x:-.01,y:0,z:0,element:'C'},{ri:1,x:-2,y:2,z:2,element:'C'},
    {ri:1,x:50,y:2,z:2,element:'H'},{ri:2,x:100,y:1,z:4,element:'O'}]}
  const {min,max,sites}=voxels(sample,5)
  assert.deepEqual(min,[-5,0,0])
  assert.deepEqual(max,[0,5,5])
  assert.equal(sites.get('-1,0,0').ri,1)
  assert.equal(sites.size,1)
  assert.equal(new Set(Object.values(amino)).size,20)
  assert.ok(voxels(sample,1).sites.size>1)
  assert.throws(()=>voxels(sample,2))
})
test('Sketch validates model identity, dimensions, kinds, counts and revision-independent coordinate hash',async()=>{
  const sha=await identity(model)
  assert.equal(sha,await identity(structuredClone(model)))
  const edited=structuredClone(model)
  edited.atoms[0].x+=.001
  const src=serializeScaffold(state,sha)
  assert.deepEqual(parseScaffold(src,sha),state)
  const other=await identity(edited)
  assert.throws(()=>parseScaffold(src,other),/coordinates differ/)
  for(const change of [{grid:2},{regions:Array(65).fill(state.regions[0])},{seed:-1},{version:0}]){
    assert.throws(()=>parseScaffold(JSON.stringify({...JSON.parse(src),...change}),sha))
  }
  for(const change of [{kind:'unknown'},{min:[0,0,Infinity]},{size:[1,0,1]},{size:[.5,1,1]}])
    assert.throws(()=>region({...state.regions[0],...change}))
})
test('Placement snaps flush to negative faces, resize holds opposite face, undo branches',()=>{
  const a=addToFace([-2,-1,10],[-1,0,0],5,'anchor')
  assert.deepEqual(a.min,[-7,-5,10])
  const b=resizeBox(a,0,-1,2,5)
  assert.deepEqual(b.min,[-17,-5,10])
  assert.deepEqual(b.size,[15,5,5])
  const h=history(a)
  h.set(b)
  h.undo()
  assert.deepEqual(h.current,a)
  h.redo()
  assert.deepEqual(h.current,b)
  h.undo()
  h.set(region({...a,kind:'donor'}))
  assert.equal(h.canRedo,false)
  assert.equal(a.kind,'anchor')
})
test('Demo regions sit above occupied grid and produce covered candidate geometry at each resolution',()=>{
  for(const grid of gridSizes){
    const ref=voxels(model,grid)
    const occupied=Array.from(ref.sites.values(),v=>v.cell)
    const regions=exampleRegions(ref)
    const [first]=layouts({regions,occupied,grid,seed:17})
    assert.equal(first.hits,4)
    assert.ok(first.cells.every(p=>!ref.sites.has(p.join(','))))
  }
})
