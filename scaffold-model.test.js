import test from 'node:test'
import assert from 'node:assert/strict'
import {addToFace,amino,exampleRegions,snapSizes,initialReference,surfaceSites,history,identity,parseScaffold,region,resizeBox,serializeScaffold,voxels,readSketches,priority} from './scaffold-model.js'
import {aminoBlocks,aminoCodes,requirementFor,sequenceFor} from './scaffold-amino.js'
import {layouts} from './layout-core.js'
import {buildPeptide} from './model.js'
import {inspectMarker,reviewLayout,toleranceBounds,draftContext} from './scaffold-model.js'
import {normalizeProperties} from './entry-properties.js'
const model=buildPeptide('GAKLSDW','helix')
const state={grid:5,seed:17,regions:[{kind:'flexible',min:[-1,2,3],size:[10,5,2]}]}
test('Marker inspection clips negative coordinates and reports overlapping sites separately from tolerance',()=>{
  const cell=[-1,0,0],ref={grid:.5,sites:new Map([[cell.join(','),{cell,ri:4}]])}
  const box={kind:'flexible',min:[-.5,0,0],size:[1,1,1],tolerance:2}
  assert.deepEqual(inspectMarker(box,ref),{cells:8,overlaps:[cell],sites:[4]})
  assert.equal(inspectMarker({...box,kind:'avoid'},ref),null)
  assert.deepEqual(toleranceBounds(box,ref.grid),{min:[-2.5,-2,-2],size:[5,5,5]})
  assert.deepEqual(inspectMarker({...box,size:[10000,10000,10000]},ref),{limited:true})
  const coarse=region({...box,amino:'ALA',tolerance:2.5})
  assert.equal(toleranceBounds(coarse,5),null)
  assert.equal(toleranceBounds(coarse,1).min[0],-2.5)
  assert.equal(toleranceBounds({...coarse,priority:'excluded'},5).min[0],-3)
})
test('Shape inspector agrees with the unchanged residue voxelizer at all snap sizes',()=>{
  for(const grid of snapSizes){
    const r=region({kind:'nonpolar',amino:'LEU',direction:'-Z',min:[-.5,2.5,-1],size:[1,1,1]})
    const [best]=layouts({grid,seed:17,regions:[r],occupied:[]})
    const ref={grid,sites:new Map(best.cells.map(cell=>[cell.join(','),{cell,ri:8}]))}
    const audit=inspectMarker(r,ref)
    assert.equal(audit.cells,best.blocks)
    assert.equal(audit.overlaps.length,audit.cells)
    assert.deepEqual(audit.sites,[8])
  }
})
test('Review separates missing targets and actual route collisions and keeps an independent draft sketch',async()=>{
  const regions=[
    {kind:'flexible',min:[0,0,0],size:[1,1,1]},
    {kind:'donor',priority:'optional',min:[2,0,0],size:[1,1,1]},
    {kind:'avoid',min:[2,0,0],size:[1,1,1]}
  ]
  const plan={grid:1,seed:5,regions}
  const [best]=layouts({...plan,occupied:[]})
  const ref={grid:1,sites:new Map()}
  const review=reviewLayout(plan,ref,best)
  assert.deepEqual(review.rows.map(x=>x.status),['met','missed','excluded'])
  assert.deepEqual(review.rows[0].position,[.5,.5,.5])
  assert.match(review.rows[1].reason,/excluded region 3/)
  assert.equal(review.clashes.length,0)
  const digest=await identity(model),ctx=draftContext(plan,digest,best,review,8)
  assert.deepEqual(normalizeProperties(ctx.review),ctx.review)
  assert.equal(ctx.review['Unmatched regions'],'2')
  assert.equal(ctx.review['Scaffold reference revision'],8)
  assert.deepEqual(readSketches(ctx.sourceSketch)[digest],plan)
  plan.regions[0].min[0]=10
  assert.equal(ctx.sourceSketch[digest].regions[0].min[0],0)
  ref.sites.set('0,0,0',{ri:2})
  assert.equal(reviewLayout(plan,ref,best).clashes.length,1)
  assert.equal(best.overlap,0)
})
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
  for(const change of [{kind:'unknown'},{min:[0,0,Infinity]},{size:[1,0,1]},{size:[.25,1,1]},{size:["0.5",1,1]}])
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
  for(const grid of snapSizes){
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
  for(const patch of [{priority:'low'},{direction:'up'},{tolerance:100},{tolerance:.25},{amino:'HEM'}])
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

test('0.5 Å snap uses true cell-center distances with signed voxels and nearest-owner ties',()=>{
  const sample={residues:[{name:'ALA'},{name:'MET'}],atoms:[
    {ri:0,x:-.45,y:.08,z:.41,element:'C'},{ri:1,x:.05,y:-.52,z:.13,element:'C'}]}
  const {grid,sites}=initialReference(sample)
  assert.equal(grid,.5)
  let total=0
  for(let x=-6;x<=5;x++)for(let y=-6;y<=5;y++)for(let z=-6;z<=5;z++){
    const cell=sites.get([x,y,z].join(','))
    const ds=sample.atoms.map(a=>Math.hypot((x+.5)*grid-a.x,(y+.5)*grid-a.y,(z+.5)*grid-a.z))
    if(Math.min(...ds)>1.4){assert.equal(cell,undefined);continue}
    assert.equal(cell.ri,ds[0]<=ds[1]?0:1)
    total++
  }
  assert.equal(sites.size,total)
})

test('half-Å edits maintain positive size, flush faces, tolerances and external/project identity',async()=>{
  const item=addToFace([-.5,2.25,-1.75],[-1,0,0],.5,'flexible')
  assert.deepEqual(item,{kind:'flexible',min:[-1,2,-2],size:[.5,.5,.5]})
  const expanded=resizeBox(item,0,-1,1,.5)
  assert.deepEqual(expanded.min,[-1.5,2,-2])
  assert.equal(expanded.size[0],1)
  assert.deepEqual(resizeBox(expanded,0,-1,-2,.5),item)
  const fine={grid:.5,seed:13,regions:[{...item,tolerance:.5}]}
  const sha=await identity(model)
  const text=serializeScaffold(fine,sha)
  assert.equal(JSON.parse(text).version,3)
  assert.deepEqual(parseScaffold(text,sha),fine)
  assert.deepEqual(readSketches({[sha]:fine})[sha],fine)
  const legacy=serializeScaffold(state,sha)
  assert.equal(JSON.parse(legacy).version,1)
  assert.deepEqual(parseScaffold(legacy,sha),state)
})

test('half-Å routing uses the complete physical volume of an amino acid at a fractional position',()=>{
  const r=region({kind:'nonpolar',amino:'ALA',min:[-3.5,2.5,3],size:[1,1,1]})
  const boxes=aminoBlocks(r.amino,r.min)
  const input={grid:.5,regions:[r],seed:17,occupied:[]}
  const [best]=layouts(input)
  assert.equal(best.blocks,boxes.length*8)
  assert.equal(best.placements[0].body.length,best.blocks)
  const corner=boxes[0].map(v=>v*2+1)
  assert.throws(()=>layouts({...input,occupied:[corner]}),/reference/)
  assert.equal(sequenceFor(best,[r],.5),'A')
})

test('rendering removes enclosed cells only, without removing collisions or sealing cavities',()=>{
  const sites=new Map()
  for(let x=-13;x<13;x++)for(let y=-13;y<13;y++)for(let z=-13;z<13;z++){
    if(!x&&!y&&!z)continue
    sites.set([x,y,z].join(','),{cell:[x,y,z]})
  }
  const exterior=surfaceSites({grid:.5,sites,min:[-6.5,-6.5,-6.5],max:[6.5,6.5,6.5]})
  assert.equal(sites.size,26**3-1)
  assert.equal(exterior.length,26**3-24**3+6)
  assert.ok(exterior.includes(sites.get('-1,0,0')))
  assert.ok(!exterior.includes(sites.get('0,0,2')))
})
