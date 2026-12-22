import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB} from './model.js'
import {detectPockets,boxFor,contactsFor,analyzeBox} from './pockets.js'

function model(rows) {
  const atoms=[],residues=rows.map(({sites,...other},ri)=>({
    name:'GLY',chain:'A',number:ri+1,...other,
    atoms:sites.map(a=>atoms.push({ri,name:'CA',element:'C',x:0,y:0,z:0,...a})-1)
  }))
  return {atoms,residues}
}

test('bound a selection of occupied heavy atoms across chains and choose one residue alternate',()=>{
  const m=model([
    {hetero:true,sites:[{x:-4},{x:23,occupancy:0},{x:30,element:'D'}]},
    {chain:'B',sites:[{x:5,altloc:'A',occupancy:0.7},{x:28,altloc:'B',occupancy:0.3},
                     {name:'O',x:6,y:2,z:-3},{x:30,element:'T'},{x:32,element:'H'}]}
  ])
  assert.deepEqual(boxFor(m,[0,1,0]),{center:[1,1,-1.5],size:[20,12,13]})
  assert.deepEqual(boxFor(m,[0],0).size,[4,4,4])
  assert.equal(boxFor(m,[1],1).center[0],5.5)
  assert.throws(()=>boxFor(m,[2]))
  assert.throws(()=>boxFor(m,[],3))
  assert.throws(()=>boxFor(m,[1],-1))
})

test('contacts resolve the actual atom pair and honor chain masks, alternate positions and zero occupancies',()=>{
  const m=model([
    {name:'LIG',hetero:true,chain:'L',sites:[{element:'O',x:-1},{x:20}]},
    {sites:[{x:-4,element:'N',altloc:'B',occupancy:0.9},{x:-3,element:'N',altloc:'A',occupancy:0.1}]},
    {chain:'B',sites:[{x:24},{x:21,occupancy:0},{x:22,element:'H'}]},
    {chain:'A',name:'HOH',hetero:true,sites:[{element:'O',x:0}]},
    {chain:'A',sites:[{x:24.001}]}
  ])
  assert.deepEqual(contactsFor(m,[0]),[
    {ri:3,a:0,b:7,distance:1,polar:false},
    {ri:1,a:0,b:2,distance:3,polar:true},
    {ri:2,a:1,b:4,distance:4,polar:false}
  ])
  assert.deepEqual(contactsFor(m,[0],4,{chains:['A']}),[{ri:1,a:0,b:2,distance:3,polar:true}])
  assert.deepEqual(contactsFor(m,[0,1],3.999,{chains:['A','B']}),[])
  assert.throws(()=>contactsFor(m,[0],NaN))
})

test('spatially indexed contacts agree with all pairs on signed coordinates',()=>{
  let state=17
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)
  const atom=()=>({x:random()*60-30,y:random()*60-30,z:random()*60-30})
  const m=model(Array.from({length:170},(_,i)=>({sites:Array.from({length:i===10?50:6},atom)})))
  const indices=[0,10,12]
  for(const cutoff of [0.4,3.5,6,15]) {
    const expected=[]
    m.residues.forEach((r,ri)=>{
      if(indices.includes(ri))return
      let pair=null
      for(const j of indices)for(const a of m.residues[j].atoms)for(const b of r.atoms) {
        const s=m.atoms[a],t=m.atoms[b],d=Math.hypot(s.x-t.x,s.y-t.y,s.z-t.z)
        if(d<=cutoff&&(!pair||d<pair.distance))pair={ri,a,b,distance:d}
      }
      if(pair)expected.push(pair)
    })
    expected.sort((a,b)=>a.distance-b.distance)
    const found=contactsFor(m,indices,cutoff)
    assert.equal(found.length,expected.length)
    found.forEach(({a,b,ri,distance},i)=>{
      assert.deepEqual([a,b,ri],[expected[i].a,expected[i].b,expected[i].ri])
      assert.ok(Math.abs(expected[i].distance-distance)<1e-10)
    })
  }
})

test('free volume agrees with exhaustive sampling, excludes ligand and respects the chosen chains',()=>{
  const m=model([
    {chain:'',sites:[{}]},{chain:'B',sites:[{x:3}]},
    {chain:'',hetero:true,sites:[{x:-3}]}
  ])
  const center=[0,0,0],size=[9,9,9]
  let free=0
  for(let x=-4.125;x<4.5;x+=0.75)for(let y=-4.125;y<4.5;y+=0.75)for(let z=-4.125;z<4.5;z+=0.75)
    if(Math.hypot(x,y,z)>3.1)free++
  const box=analyzeBox(m,center,size,{chains:['']})
  assert.equal(box.spacing,0.75)
  assert.equal(box.fraction,free/12**3)
  assert.ok(Math.abs(box.volume-free*0.75**3)<1e-8)
  assert.deepEqual(box.lining,[0])
  assert.ok(analyzeBox(m,center,size).volume<box.volume)
  assert.equal(analyzeBox(m,center,[1,1,1]).volume,0)
  const empty=analyzeBox(m,[200,0,0],[10.5,6.7,7.2])
  assert.equal(empty.fraction,1)
  assert.equal(empty.volume,10.5*6.7*7.2)
  assert.deepEqual(empty.lining,[])
})

test('a closed shell yields a centered cluster with valid probe sites while one flat wall yields none',()=>{
  const points=[]
  for(let x=-6;x<=6;x+=2)for(let y=-6;y<=6;y+=2)for(let z=-6;z<=6;z+=2)
    if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))===6)points.push({x,y,z})
  const shell=model(points.map(pt=>({sites:[pt]})))
  const [g,...rest]=detectPockets(shell)
  assert.equal(rest.length,0)
  assert.ok(g.center.every(c=>Math.abs(c)<1e-9))
  assert.ok(g.occlusion>0.9&&g.occlusion<=1)
  assert.ok(g.lining.length>30)
  assert.ok(g.points.length>0&&g.points.length<=400)
  assert.ok(g.volume>0&&g.volume<12**3)
  for(const [x,y,z] of g.points)for(const a of shell.atoms) {
    assert.ok(Math.hypot(x-a.x,y-a.y,z-a.z)>3.1)
  }
  assert.deepEqual(detectPockets(model(points.filter(p=>p.z===6).map(pt=>({sites:[pt]})))),[])
})

test('supplied protein yields reproducible bounded pockets without editing the model',()=>{
  const m=parsePDB(readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8'))
  const before=JSON.stringify(m)
  const groups=detectPockets(m)
  assert.ok(groups.length>=1&&groups.length<=16)
  assert.ok(groups.every(g=>g.lining.length>=3&&g.points.length<=400))
  assert.ok(groups.flatMap(g=>g.lining).every(ri=>!m.residues[ri].hetero))
  assert.deepEqual(detectPockets(m),groups)
  const offset=[132.67,-84.88,41.52]
  const translated={...m,atoms:m.atoms.map(a=>({...a,x:a.x+offset[0],y:a.y+offset[1],z:a.z+offset[2]}))}
  const moved=detectPockets(translated)
  assert.equal(moved.length,groups.length)
  moved.forEach((g,j)=>{
    assert.deepEqual(g.lining,groups[j].lining)
    assert.ok(Math.abs(g.volume-groups[j].volume)<1e-8)
    assert.ok(g.center.every((v,i)=>Math.abs(v-offset[i]-groups[j].center[i])<1e-8))
  })
  assert.equal(JSON.stringify(m),before)
})

test('invalid grids, regions and pathological spreads fail before allocation',()=>{
  const m=model([{sites:[{}]},{sites:[{x:1e5,y:1e5,z:1e5}]}])
  assert.throws(()=>detectPockets(m),/spread/)
  assert.throws(()=>detectPockets(m,{chains:[]}),/chain/)
  assert.throws(()=>analyzeBox(m,[0,0,0],[10,0,10]))
  assert.throws(()=>analyzeBox(m,[0,0,NaN],[5,5,5]))
  assert.throws(()=>analyzeBox(m,[1,0],[5,5,5]))
  assert.throws(()=>analyzeBox(m,[0,0,0],[5,5,5],{chains:['K']}))
  assert.throws(()=>boxFor(model([{sites:[{x:NaN}]}]),[0]))
})
