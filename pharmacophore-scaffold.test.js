import test from 'node:test'
import assert from 'node:assert/strict'
import {appendConstraints,fromScaffold,toScaffold} from './pharmacophore-scaffold.js'
import {history,region,serializeScaffold,parseScaffold} from './scaffold-model.js'

const box=(kind,extra={})=>region({kind,min:[-2,3,4],size:[1,3,2],...extra})
const base={id:1,type:'Donor',position:[-1.9,2.1,3.5],tolerance:.2,required:true}
const pattern=(features=[],excluded=[],distances=[])=>({features,excluded,distances})

test('Empty sketches are usable. Mixed regions preserve reference positions and skip unsupported constraints visibly',()=>{
  assert.deepEqual(fromScaffold([]),{pattern:pattern(),warnings:[]})
  assert.deepEqual(toScaffold(pattern()),{regions:[],warnings:[]})
  const source=[box('donor',{priority:'optional',direction:'+Z',tolerance:.5}),box('flexible'),
    box('acceptor'),box('anchor'),box('nonpolar'),box('nonpolar',{amino:'LEU'})]
  const original=structuredClone(source)
  const {pattern:p,warnings}=fromScaffold(source)
  assert.deepEqual(p.features.map(f=>[f.id,f.type,f.required,f.tolerance]),
    [[1,'Donor',false,1],[3,'Acceptor',true,.5],[5,'Hydrophobic',true,.5]])
  assert.deepEqual(p.features[0].position,[-1.5,4.5,5])
  for(const s of ['anchor','flexible','LEU','+Z','corners'])assert.ok(warnings.some(v=>v.includes(s)))
  p.features[0].position[0]=80
  assert.deepEqual(source,original)
})

test('Keep-clear and priority exclusions conservatively include box corners and tolerance',()=>{
  const source=[box('avoid'),box('donor',{priority:'excluded',tolerance:.5})]
  const {pattern:p,warnings}=fromScaffold(source)
  assert.equal(p.features.length,0)
  assert.deepEqual(p.excluded,[{position:[-1.5,4.5,5],radius:Math.hypot(.5,1.5,1)},
    {position:[-1.5,4.5,5],radius:Math.hypot(1,2,1.5)}])
  assert.ok(warnings.some(v=>v.includes('additional atom centers')))
  const result=toScaffold(p,source)
  assert.deepEqual(result.regions,[])
  assert.ok(result.warnings.some(v=>v.includes('duplicate')))
})

test('Spherical limits round outwards on both sides of the origin, skipping unsupported features and distance constraints',()=>{
  const data=pattern([{...base,required:false},{...base,id:2,type:'Hydrophobic'},
    {...base,id:3,type:'Acceptor'},...['Aromatic','Positive','Negative'].map((type,i)=>({...base,id:i+4,type}))],
    [{position:[.25,0,-.25],radius:.75}],[{a:1,b:2,min:0,max:3}])
  const start=structuredClone(data)
  const {regions,warnings}=toScaffold(data)
  assert.deepEqual(regions.map(r=>r.kind),['donor','nonpolar','acceptor','avoid'])
  assert.deepEqual(regions[0],{kind:'donor',priority:'optional',min:[-2.5,1.5,3],size:[1,1,1]})
  assert.deepEqual(regions[3],{kind:'avoid',min:[-.5,-1,-1],size:[1.5,2,1.5]})
  assert.deepEqual(data,start)
  for(const s of ['Aromatic','Positive','Negative','pair distances','0.5 Å'])
    assert.ok(warnings.some(v=>v.includes(s)))
  assert.deepEqual(toScaffold(data,regions).regions,[])
})

test('Unchanged round trip skips original asymmetric targets and does not expand exclusions',()=>{
  const original=[box('donor',{direction:'-Y',tolerance:.5}),box('avoid'),box('nonpolar',{priority:'optional'})]
  const p=fromScaffold(original).pattern
  assert.equal(toScaffold(p,original).regions.length,0)
  p.features[0].position[1]+=7
  const additions=toScaffold(p,original)
  assert.equal(additions.regions.length,1)
  assert.deepEqual(additions.regions[0],{kind:'donor',min:[-2.5,10.5,4],size:[2,2,2]})
})

test('Additions append in one history step, deduplicate and survive coordinate-bound project serialization',()=>{
  const s=history({regions:[box('flexible'),box('avoid')],seed:5,grid:.5})
  const original=structuredClone(s.current)
  const proposed=[box('acceptor'),box('avoid'),box('donor'),box('donor')]
  const {regions,added,skipped}=appendConstraints(s.current.regions,proposed)
  assert.equal(added,2)
  assert.equal(skipped,2)
  s.set({...s.current,regions})
  const digest='f'.repeat(64)
  const saved=serializeScaffold(s.current,digest)
  assert.deepEqual(parseScaffold(saved,digest).regions,regions)
  assert.throws(()=>parseScaffold(saved,'0'.repeat(64)),/coordinates differ/)
  s.undo()
  assert.deepEqual(s.current,original)
  s.redo()
  assert.deepEqual(s.current.regions,regions)
})

test('Out-of-bounds features never shrink exclusions or produce a partial append on overflow',()=>{
  const outside=fromScaffold([box('avoid',{size:[50,50,50]}),box('acceptor',{min:[998.5,999,990]})])
  assert.deepEqual(outside.pattern,pattern())
  assert.equal(outside.warnings.length,2)
  assert.throws(()=>fromScaffold(Array(33).fill(box('donor'))),/32/)
  assert.throws(()=>toScaffold(pattern([{...base,tolerance:Infinity}])),/tolerance/)
  assert.throws(()=>toScaffold(pattern([base,base])),/unique/)
  assert.throws(()=>toScaffold(pattern([],[{position:[0,0,0],radius:-1}])),/radius/)
  const source=Array.from({length:63},(_,i)=>box('flexible',{min:[i,0,0]}))
  assert.throws(()=>appendConstraints(source,[box('donor'),box('acceptor')]),/64/)
  assert.equal(source.length,63)
})
