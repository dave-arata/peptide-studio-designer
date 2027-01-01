import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {interfaceContacts} from './interface.js'
import {makeProject,restore,serialize} from './project.js'
import {gridSizes,identity,region} from './scaffold-model.js'
import {aminoBlocks} from './scaffold-amino.js'
import {replayGrid,reviewGrid} from './grid-review-model.js'

const roundtrip=v=>JSON.parse(JSON.stringify(v))
const source=(model,params={})=>({model,entryId:crypto.randomUUID(),revision:3,
  params:{partner:{chain:'P'},cutoff:4,mode:'observed',...params}})
function fixture(){
  const model={atoms:[],residues:[]}
  function residue(chain,number,positions,fields={}){
    const ri=model.residues.length
    const atoms=positions.map((p,i)=>{
      const index=model.atoms.length
      model.atoms.push({ri,name:'C'+i,serial:100+index,element:'C',occupancy:1,altloc:'',
        x:0.5,y:0.5,z:0.5,...(typeof p==='number'?{x:p}:p)})
      return index
    })
    model.residues.push({name:'ALA',chain,number,icode:'',segment:1,atoms,...fields})
  }
  return {model,residue}
}
function sketch(regions,seed=39){return {grid:1,seed,regions:regions.map(region)}}
const box=(x,fields={})=>({kind:'flexible',min:[x,0,0],size:[1,1,1],...fields})

test('distinguishes a shared face, a missed contact, a false match and an unplaced target',async()=>{
  const {model,residue}=fixture()
  residue('R',10,[0.5],{icode:'C'})
  residue('P',10,[2.5],{icode:'B'})
  residue('P',11,[4.5])
  residue('P',12,[10.5])
  residue('P',13,[-22.5])
  const prior=structuredClone(model)
  const report=await reviewGrid(source(model))
  assert.deepEqual(model,prior)
  assert.equal(report.contacts,2)
  assert.deepEqual(report.grids.map(g=>g.grid),gridSizes)
  const [fine,five,ten,thirty]=report.grids
  assert.deepEqual(fine.totals,{hit:1,miss:1,falseMatch:0,unplaced:0})
  const pair=fine.results[0].pairs[0]
  assert.deepEqual(pair.face,{cell:[2,0,0],neighbor:[1,0,0],owner:pair.reference})
  assert.equal(pair.partner.icode,'B')
  assert.equal(pair.reference.icode,'C')
  assert.equal(pair.distance,2)
  assert.equal(fine.results[1].pairs[0].outcome,'miss')
  assert.equal(fine.results[1].pairs[0].distance,4)
  assert.equal(fine.results[2].pairs[0].outcome,'clear')
  assert.ok(five.results[0].reason)
  assert.equal(five.results[0].pairs[0].outcome,'miss')
  assert.equal(ten.results[2].pairs[0].outcome,'falseMatch')
  assert.equal(thirty.results[3].pairs[0].outcome,'falseMatch')
  for(const grid of report.grids)assert.equal(grid.totals.hit+grid.totals.miss,2)
})

test('tracks the exact voxel owner separately from the nearest measured atom',async()=>{
  const {model,residue}=fixture()
  residue('R',20,[{x:2.5,y:2.5,z:2.5},{x:4.5,y:2.5,z:2.5}])
  residue('P',20,[{x:6.5,y:2.5,z:2.5}])
  const report=await reviewGrid(source(model))
  const pair=report.grids[1].results[0].pairs[0]
  assert.equal(pair.outcome,'hit')
  assert.equal(pair.face.owner.index,0)
  assert.equal(pair.reference.index,1)
  assert.equal(pair.distance,2)
})

test('renumbering, chain order, omitted water and a distant chain preserve per-region contact classifications',async()=>{
  function system(modified){
    const {model,residue}=fixture()
    if(modified){
      residue('P',102,[2.5],{icode:'D'})
      residue('P',103,[4.5])
      residue('U',10,[150])
      residue('R',51,[.5])
    }else{
      residue('R',10,[.5])
      residue('W',10,[.25],{name:'HOH'})
      residue('P',2,[2.5])
      residue('P',3,[4.5])
    }
    return source(model)
  }
  const a=await reviewGrid(system(false)),b=system(true)
  const reopened=await replayGrid(roundtrip(b),roundtrip(await reviewGrid(b)))
  const outcomes=r=>r.grids.map(g=>g.results.map(row=>row.pairs.map(({outcome,distance})=>[outcome,distance])))
  assert.deepEqual(outcomes(reopened),outcomes(a))
  const linked=reopened.grids[0].results[0].pairs[0]
  assert.equal(linked.partner.number,102)
  assert.equal(linked.partner.icode,'D')
  assert.equal(linked.reference.number,51)
})

test('counts the nearest heavy pair once, skips water and minor alternates, and preserves unavailable observations',async()=>{
  const {model,residue}=fixture()
  residue('R',8,[0.5,{x:2.499,occupancy:0},{x:2.5,element:'D'}])
  residue('S',9,[2.5],{name:'HOH'})
  residue('P',1,[{x:2.5,name:'CA',altloc:'B',occupancy:.8},{x:.6,name:'CA',altloc:'A',occupancy:.2},3.5])
  residue('P',2,[{x:2.5,occupancy:0},{x:2.5,element:'H'}])
  const report=await reviewGrid(source(model))
  assert.equal(report.referenceAtoms,1)
  assert.equal(report.contacts,1)
  assert.equal(report.support[0].atoms,2)
  assert.equal(report.support[1].status,'missing')
  assert.equal(report.support[1].contacts,null)
  assert.equal(report.support[1].box,null)
  const [a,b]=report.grids[0].results
  assert.equal(a.pairs.length,1)
  assert.equal(a.pairs[0].partner.altloc,'B')
  assert.equal(a.pairs[0].partner.serial,104)
  assert.equal(a.pairs[0].distance,2)
  assert.deepEqual(b.pairs,[])
})

test('empty sketch regions leave atomic measurements missing even if routing succeeds',async()=>{
  const {model,residue}=fixture()
  residue('R',1,[.5])
  residue('P',1,[2.5])
  const input=source(model,{mode:'sketch'})
  input.sketches={[await identity(model)]:sketch([box(41)])}
  const report=await reviewGrid(input)
  assert.equal(report.contacts,null)
  assert.equal(report.support[0].contacts,null)
  for(const g of report.grids){
    assert.equal(g.placed,1)
    assert.deepEqual(g.results[0].pairs,[])
  }
})

test('an entirely blocked grid still links measured atoms without inventing a layout',async()=>{
  const {model,residue}=fixture()
  residue('R',1,[1.25])
  residue('P',1,[1.5])
  const report=await reviewGrid(source(model))
  for(const g of report.grids){
    assert.ok(g.unavailable)
    assert.equal(g.totals,undefined)
    const [pair]=g.results[0].pairs
    assert.equal(pair.outcome,'unscored')
    assert.equal(pair.actual,true)
    assert.equal(pair.distance,.25)
    assert.equal(pair.reference.index,0)
  }
})

test('uses the original sketch, seed, placement rules, tolerance and half-open boundaries across grids',async()=>{
  const {model,residue}=fixture()
  residue('A',1,[.5])
  residue('A',2,[2.5,4])
  const input=source(model,{mode:'sketch',partner:{sites:[1]}})
  const key=await identity(model)
  input.sketches={[key]:sketch([
    box(3,{kind:'anchor',tolerance:1}),box(3,{priority:'optional'}),box(4),box(11,{kind:'avoid'})
  ])}
  const report=await reviewGrid(input)
  assert.equal(report.seed,39)
  assert.deepEqual(report.support.map(s=>s.status),['measured','missing','measured','excluded'])
  assert.deepEqual(report.support.map(s=>s.atoms),[2,0,1,0])
  assert.equal(report.contacts,2)
  assert.equal(report.grids[0].results[0].pairs[0].distance,2)
  assert.equal(report.grids[0].results[2].pairs[0].distance,3.5)
  for(const grid of report.grids){
    assert.deepEqual(grid.results[1].pairs,[])
    assert.deepEqual(grid.results[3].pairs,[])
  }
  assert.deepEqual(await replayGrid(input,roundtrip(report)),report)
  input.sketches[key].seed++
  await assert.rejects(replayGrid(input,report),/changed/)
  await assert.rejects(reviewGrid({...input,sketches:{}}),/matching sketch/)
})

test('oriented residue support follows the actual amino-acid mask',async()=>{
  const {model,residue}=fixture()
  const target=region(box(3,{amino:'SER',direction:'-X'}))
  const cells=aminoBlocks('SER',target.min,target.direction)
  const blank=[]
  for(let x=0;x<target.size[0];x++)for(let y=0;y<target.size[1];y++)for(let z=0;z<target.size[2];z++){
    if(!cells.some(c=>c[0]===x+3&&c[1]===y&&c[2]===z))blank.push([x+3,y,z])
  }
  assert.ok(blank.length)
  residue('R',1,[0])
  residue('P',2,[cells[0],blank[0]].map(([x,y,z])=>({x:x+.5,y:y+.5,z:z+.5})))
  const input=source(model,{mode:'sketch'})
  input.sketches={[await identity(model)]:sketch([target])}
  const report=await reviewGrid(input)
  assert.equal(report.support[0].atoms,1)
  assert.ok(report.grids[0].results[0].placement.body.length>1)
})

test('replay rejects changed identity, revision, coordinates, alternate occupancy or report data',async()=>{
  const {model,residue}=fixture()
  residue('R',1,[.5])
  residue('P',1,[2.5])
  const input=source(model)
  const report=await reviewGrid(input)
  for(const replacement of [{entryId:crypto.randomUUID()},{revision:4}])
    await assert.rejects(replayGrid({...input,...replacement},report),/original project/)
  for(const patch of [{occupancy:.9},{x:.6},{serial:1234}]){
    const edited=structuredClone(input)
    Object.assign(edited.model.atoms[0],patch)
    await assert.rejects(replayGrid(edited,report),/changed/)
  }
  const forged=roundtrip(report)
  forged.grids[0].results[0].pairs[0].distance=0
  await assert.rejects(replayGrid(input,forged),/changed/)
  await assert.rejects(reviewGrid(source(model,{cutoff:0})),/distance/)
  await assert.rejects(reviewGrid(source(model,{partner:{sites:[0,0]}})),/distinct/)
  await assert.rejects(reviewGrid(source(model,{partner:{sites:[0,1]}})),/reference/)
  await assert.rejects(reviewGrid(source(model,{start:32})),/window/)
})

for(const [id,chain,count] of [['1FDL','Y',11],['1JHL','A',3]]){
  test(id+' agrees with interchain contacts and reproduces after project reopen',async()=>{
    const text=readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8')
    const doc=makeProject({kind:'pdb',text},{name:'PRIVATE SOURCE',description:'PRIVATE NOTES'})
    const params={mode:'observed',partner:{chain},cutoff:4}
    const input=d=>({model:d.model,entryId:d.entryId,revision:d.cursor,params})
    const report=await reviewGrid(input(doc))
    assert.equal(report.contacts,count)
    assert.doesNotMatch(JSON.stringify(report),/PRIVATE/)
    const selected=new Set(report.support.map(s=>s.ri))
    const known=interfaceContacts(doc.model,4).filter(p=>selected.has(p.ri)||selected.has(p.rj))
    assert.equal(known.length,count)
    for(const g of report.grids){
      assert.equal(g.totals.hit+g.totals.miss,count)
      const pairs=g.results.flatMap(r=>r.pairs.filter(p=>p.actual))
      assert.equal(pairs.length,count)
      for(const p of pairs){
        const match=known.find(k=>[k.atomA,k.atomB].includes(p.partner.index)&&[k.atomA,k.atomB].includes(p.reference.index))
        assert.ok(match)
        assert.equal(match.distance,p.distance)
      }
    }
    assert.ok(report.grids.some(g=>g.totals.falseMatch))
    const reopened=restore(roundtrip(serialize(doc)))
    assert.deepEqual(await replayGrid(input(reopened),roundtrip(report)),report)
  })
}

test('a half-Å project sketch includes its native resolution alongside the four historical grids',async()=>{
  const {model,residue}=fixture()
  residue('R',1,[.5])
  residue('P',5,[3.25])
  const input=source(model,{mode:'sketch'})
  input.sketches={[await identity(model)]:{...sketch([box(3,{size:[.5,1,1]})]),grid:.5}}
  const report=await reviewGrid(input)
  assert.deepEqual(report.grids.map(g=>g.grid),[.5,...gridSizes])
  assert.equal(report.support[0].atoms,1)
  assert.deepEqual(await replayGrid(input,roundtrip(report)),report)
})
