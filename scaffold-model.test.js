import test from 'node:test'
import assert from 'node:assert/strict'
import {addToFace,amino,exampleRegions,gridSizes,history,identity,parseScaffold,region,resizeBox,serializeScaffold,voxels,readSketches,priority} from './scaffold-model.js'
import {aminoBlocks,aminoCodes,requirementFor,sequenceFor} from './scaffold-amino.js'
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
test('extended regions survive sketch export and per-coordinate project recovery',async()=>{
  const sha=await identity(model)
  const item=region({...state.regions[0],amino:'TRP',direction:'-Z',tolerance:2,priority:'optional'})
  const next={...state,regions:[item]}
  const text=serializeScaffold(next,sha)
  assert.equal(JSON.parse(text).version,2)
  assert.deepEqual(parseScaffold(text,sha),next)
  assert.deepEqual(readSketches({[sha]:next})[sha],next)
  assert.throws(()=>readSketches({bad:next}))
  assert.equal(priority({...item,kind:'avoid'}),'excluded')
  for(const patch of [{priority:'low'},{direction:'up'},{tolerance:100},{tolerance:.5},{amino:'HEM'}])
    assert.throws(()=>region({...item,...patch}))
})
test('all standard residue templates have fixed dimensions and preserve identity in a draft',()=>{
  assert.equal(aminoCodes.length,20)
  for(const code of aminoCodes){
    const r=region({kind:requirementFor(code),amino:code,min:[-3,7,1],size:[1,1,1],direction:'+Y'})
    const cells=aminoBlocks(code,r.min,r.direction)
    assert.ok(cells.length>20)
    for(let j=0;j<3;j++){
      assert.equal(Math.min(...cells.map(c=>c[j])),r.min[j])
      assert.equal(Math.max(...cells.map(c=>c[j]))+1,r.min[j]+r.size[j])
    }
    const input={...state,grid:1,regions:[r],occupied:[[80,60,70]]}
    if(r.kind==='anchor'){
      const p=cells.find(c=>c[0]===r.min[0])
      input.occupied=[[p[0]-1,p[1],p[2]]]
    }
    const [best]=layouts(input)
    assert.equal(best.blocks,cells.length)
    assert.deepEqual(best.placements[0].body,cells)
    assert.equal(buildPeptide(sequenceFor(best,[r],1)).residues[0].name,code)
    assert.throws(()=>layouts({...input,occupied:[...input.occupied,cells[0]]}),/reference/)
  }
})
test('a translated residue reports only its actual assigned cells',()=>{
  const r=region({kind:'nonpolar',amino:'ALA',min:[0,0,0],size:[1,1,1],tolerance:1})
  const raw=aminoBlocks(r.amino,r.min)
  const edge=raw.find(p=>p[0]===0)
  const [best]=layouts({...state,grid:1,regions:[r],occupied:[edge]})
  const placed=best.placements[0].body
  assert.equal(placed.length,raw.length)
  assert.ok(!placed.some(c=>String(c)===String(edge)))
  assert.deepEqual(new Set(placed.map(String)),new Set(best.cells.map(String)))
})
