import test from 'node:test'
import assert from 'node:assert/strict'
import {parseTrackAtoms,pocketGridCount,validateTrackDefinition,validateTrack,trackCSV,trackValue,trackSummary} from './feature-track-model.js'

function report(){
  const definition={distance:[2,1],torsion:[1,3,2,4],groupA:[1],groupB:[3,4],cutoff:4,fit:[1,2,3],shape:[2,3],
    features:[{id:8,type:'Donor',atoms:[1,2],tolerance:1},{id:4,type:'Ring',atoms:[3],tolerance:0.5}]}
  const atoms=['N','CA','C','O'].map((name,i)=>({id:i+1,prepared:i?i+2:1,chain:'A',position:'12B',residue:'ALA',name,element:name[0]}))
  const first={index:5,timePs:2,status:'ok',distance:0,torsion:179,closest:4,contact:true,shape:1,rmsd:0,matched:1,
    features:[{id:8,distance:1,match:true},{id:4,distance:1,match:false}],issues:[]}
  const second={index:7,timePs:6,status:'partial',distance:2,torsion:-179,closest:4.1,contact:false,shape:null,rmsd:1,matched:null,
    features:[{id:8,distance:null,match:null},{id:4,distance:0,match:true}],issues:['Feature unavailable','Shape unavailable']}
  const missing={index:9,timePs:10,status:'missing',distance:null,torsion:null,closest:null,contact:null,
    shape:null,rmsd:null,matched:null,features:[],issues:['Missing block']}
  const frames=[first,second,missing]
  return {version:'ps-track/1',id:'a'.repeat(32),name:'Track',parent:'b'.repeat(32),token:'c'.repeat(64),
    digest:'d'.repeat(64),revision:2,startPs:1,endPs:11,every:2,stride:2,eq:4,eqStride:1,step:4,production:12,definition,atoms,
    warnings:['@Untrusted'],runs:[
      {replica:1,frames,blocks:[{endPs:8,sha256:'e'.repeat(64)},{endPs:12,sha256:'f'.repeat(64)}]},
      {replica:4,frames:frames.map(({index,timePs})=>({...missing,index,timePs})),blocks:[]}
    ]}
}

test('linked preparation has an independent task ID and remains optional for saved reports',()=>{
  const earlier=report()
  assert.doesNotMatch(trackCSV(earlier),/preparation_job/)
  const r={...earlier,preparation:'e'.repeat(32)}
  const text=trackCSV(r)
  assert.match(text,/preparation_job/)
  assert.ok(text.split('\n')[1].includes(r.preparation))
  for(const preparation of [r.parent,r.id,'not an id',null])assert.throws(()=>validateTrack({...r,preparation}),/preparation/)
})

test('one-based playback ranges preserve atom order and reject duplicates, malformed or unbounded ranges',()=>{
  assert.deepEqual(parseTrackAtoms(' 4,  1 - 2  3 ',4),[4,1,2,3])
  assert.deepEqual(parseTrackAtoms('   '),[])
  for(const s of ['0','1-1000000000','1 1','9-2','1.5','1,,2','1-2,2','-1','x','2e3','3,'])assert.throws(()=>parseTrackAtoms(s))
  assert.throws(()=>parseTrackAtoms('1-4',3))
})

test('definition enforces group separation, feature limits and fit requirements',()=>{
  const d=report().definition
  assert.equal(validateTrackDefinition(d,4),d)
  for(const fields of [{groupA:[3]},{groupB:[]},{distance:[1,1]},{torsion:[1,2,3]},{shape:[5]},{fit:[]},
    {features:[d.features[0],d.features[0]]},{features:[{...d.features[0],type:'A\nB'}]},
    {features:[{...d.features[0],tolerance:0}]},{cutoff:Infinity},{extra:'unrecognized'}]){
    assert.throws(()=>validateTrackDefinition({...d,...fields},4))
  }
  const minimal={distance:[],torsion:[],groupA:[],groupB:[],fit:[],shape:[],features:[],cutoff:4}
  assert.throws(()=>validateTrackDefinition(minimal))
  assert.doesNotThrow(()=>validateTrackDefinition({...minimal,distance:[1,2]}))
})

test('summaries preserve false and zero and separate replicas, incomplete metrics and absent frames',()=>{
  const r=report(),[first,second,gap]=r.runs[0].frames
  assert.equal(validateTrack(r),r)
  assert.equal(trackValue(first,'rmsd'),0)
  assert.equal(trackValue(second,'contact'),0)
  assert.equal(trackValue(first,'hit:4'),0)
  assert.equal(trackValue(second,'feature:4'),0)
  assert.equal(trackValue(second,'hit:8'),null)
  assert.equal(trackValue(second,'matched'),null)
  assert.equal(trackValue(gap,'distance'),null)
  assert.equal(trackValue(first,'toString'),null)
  assert.deepEqual(trackSummary(r,'distance'),[
    {replica:1,n:2,total:3,mean:1,sd:Math.SQRT2},{replica:4,n:0,total:3,mean:null,sd:null}
  ])
  assert.deepEqual(trackSummary(r,'shape')[0],{replica:1,n:1,total:3,mean:1,sd:null})
  for(const metric of ['feature:4','contact','hit:4'])assert.equal(trackSummary(r,metric)[0].mean,0.5)
})

test('torsions wrap at ±180° and a balanced pair of opposite angles has no mean direction',()=>{
  const r=report()
  const [s]=trackSummary(r,'torsion')
  assert.equal(Math.abs(s.mean),180)
  assert.ok(Math.abs(s.sd-1)<0.0001)
  r.runs[0].frames[1].torsion=-1
  assert.deepEqual(trackSummary(r,'torsion')[0],{replica:1,n:2,total:3,mean:null,sd:null})
})

test('validation rejects inconsistent source, timing, atom mapping and measurements',()=>{
  for(const edit of [
    r=>r.token='bad',r=>r.atoms[2].id=1,r=>r.atoms[1].prepared=1,r=>r.atoms.pop(),
    r=>r.runs[1].replica=1,r=>r.runs[0].blocks.pop(),r=>r.runs[0].blocks[0].sha256='bad',
    r=>r.runs[0].frames.pop(),r=>r.eqStride=3,r=>r.production=9,r=>r.step=3,
    r=>r.runs[0].blocks[0].endPs=16,r=>r.runs[0].blocks.push({endPs:16,sha256:'a'.repeat(64)}),
    (r,f)=>f.timePs=3,(r,f)=>f.index=1,(r,f)=>f.distance=Infinity,(r,f)=>f.torsion=181,(r,f)=>f.shape=-0.1,
    (r,f)=>f.rmsd=null,(r,f)=>f.contact=false,(r,f)=>f.matched=2,(r,f)=>f.features[0].match=false,
    (r,f)=>f.features[1].id=1,r=>r.runs[0].frames[2].contact=false,r=>r.runs[0].frames[1].issues=[]
  ]){
    const r=report()
    edit(r,r.runs[0].frames[0])
    assert.throws(()=>validateTrack(r),String(edit))
  }
})

test('a failed frame can come from either a failed block or invalid measurements within a verified block',()=>{
  const r=report(),run=r.runs[0]
  run.frames[2].status='failed'
  assert.equal(validateTrack(r),r)
  run.blocks.push({endPs:16,sha256:'1'.repeat(64)})
  assert.equal(validateTrack(r),r)
  assert.equal(trackSummary(r,'distance')[0].n,2)
})

test('CSV includes both time axes, missing rows, atom assignments, feature IDs, hashes and safe labels',()=>{
  const r=report(),text=trackCSV(r)
  assert.ok(text.includes("'@Untrusted"))
  const [head,...rows]=text.trim().split('\r\n').map(line=>line.slice(1,-1).split('","'))
  assert.ok(rows.every(row=>row.length===head.length))
  const by=record=>rows.filter(row=>row[0]===record).map(row=>Object.fromEntries(head.map((h,i)=>[h,row[i]])))
  assert.equal(by('source')[0].source_token,r.token)
  assert.equal(by('block')[1].block_sha256,'f'.repeat(64))
  assert.equal(by('atom')[1].prepared_atom_1based,'3')
  assert.equal(by('group').find(a=>a.group==='torsion').ordered_atom_ids,'1 3 2 4')
  assert.equal(by('feature')[0].feature_id,'8')
  const frames=by('frame')
  assert.equal(frames.length,6)
  assert.equal(frames[1].production_ps,'6')
  assert.equal(frames[1].elapsed_ps,'10')
  assert.equal(frames[1].playback_index_0based,'7')
  assert.equal(frames[1].feature_4_A,'0')
  assert.equal(frames[0].hit_4,'0')
  assert.equal(frames[2].status,'missing')
  assert.equal(frames[2].hit_4,'')
  assert.ok(!head.some(k=>k.startsWith('pocket_')))
})

function pocketReport(mask=true){
  const r=report(),blank=r.runs[0].frames[2]
  r.definition={distance:[],torsion:[],groupA:[],groupB:[],cutoff:4,fit:[1,2,3],shape:[],features:[],
    pocket:{atoms:[4],xyz:[],mask:mask?[5]:[],radius:1,grid:0.5,probe:1.4}}
  if(mask)r.atoms.push({...r.atoms[1],id:5,prepared:6,name:'CB'})
  r.pocket={center:[-1,2.5,0],voxels:33,voxelA3:0.125,sites:5,radii:{C:1.7,O:1.52,N:1.55,S:1.8,P:1.8,SE:1.9}}
  for(const run of r.runs)run.frames=run.frames.map(({index,timePs})=>
    ({...blank,index,timePs,freeA3:null,maskedA3:null,obstructionA3:null}))
  for(const [i,f] of r.runs[0].frames.slice(0,2).entries()){
    Object.assign(f,{status:'ok',issues:[],freeA3:i,maskedA3:mask?1:null,obstructionA3:mask?1-i:null})
  }
  return r
}

test('pocket voxel counts include the origin and exact sphere boundary at the Scheduler grid spacing',()=>{
  for(const [radius,grid,count] of [[0.5,2,1],[1,1,7],[0.9477,0.9477,7],[1,0.5,33],[2.3,0.4,799],[5,0.5,4169],[12,0.25,462781]]){
    assert.equal(pocketGridCount({radius,grid}),count)
  }
  for(const [radius,grid] of [[0,1],[13,1],[NaN,1],[1,0],[1,2.1],[1,Infinity]])assert.throws(()=>pocketGridCount({radius,grid}))
})

test('a pocket can be the only measure with alignment and one bounded input center',()=>{
  const d=pocketReport().definition
  assert.equal(validateTrackDefinition(d,5),d)
  const check=fields=>validateTrackDefinition({...d,pocket:{...d.pocket,...fields}},300)
  const ids=n=>Array.from({length:n},(_,i)=>i+1)
  check({atoms:ids(32),mask:ids(256),radius:0.5,grid:2,probe:0})
  check({atoms:[],xyz:[-1e6,0,1e6],mask:[],radius:12,grid:0.25,probe:5})
  for(const fields of [{xyz:[0,0,0]},{atoms:[]},{atoms:[],xyz:[1,2]},{atoms:[],xyz:[1,2,NaN]},
    {atoms:[],xyz:[0,0,-1000001]},{atoms:[4,4]},{atoms:ids(33)},{atoms:[0]},{mask:ids(257)},{mask:[1,1]},
    {mask:[301]},{mask:[1.5]},{mask:null},{probe:-1},{probe:5.01},{probe:'1'},{grid:0.24},{radius:0.4},{unknown:1}]){
    assert.throws(()=>check(fields))
  }
  assert.throws(()=>validateTrackDefinition({...d,fit:[]}))
  assert.throws(()=>validateTrackDefinition(d,4))
})

test('masked volumes retain real zeros and leave gaps and unrequested comparisons empty',()=>{
  const r=pocketReport(),[first,second,gap]=r.runs[0].frames
  assert.equal(validateTrack(r),r)
  assert.equal(trackValue(first,'freeA3'),0)
  assert.equal(trackValue(second,'obstructionA3'),0)
  assert.equal(trackValue(gap,'maskedA3'),null)
  assert.equal(trackSummary(r,'maskedA3')[0].mean,1)
  assert.deepEqual(trackSummary(r,'obstructionA3'),[
    {replica:1,n:2,total:3,mean:0.5,sd:Math.SQRT1_2},{replica:4,n:0,total:3,mean:null,sd:null}
  ])
  Object.assign(first,{status:'partial',issues:['Fit unavailable'],freeA3:null,maskedA3:null,obstructionA3:null})
  assert.equal(trackSummary(validateTrack(r),'freeA3')[0].n,1)
  gap.status='failed'
  assert.equal(validateTrack(r),r)
  const noMask=pocketReport(false)
  assert.equal(trackSummary(validateTrack(noMask),'maskedA3')[0].n,0)
  noMask.runs[0].frames[0].obstructionA3=0
  assert.throws(()=>validateTrack(noMask))
})

test('pocket validation checks grid metadata, mapped atoms, discrete volumes and mask differences',()=>{
  for(const edit of [
    r=>delete r.pocket,r=>r.pocket.center=[0,0,NaN],r=>r.pocket.voxels++,r=>r.pocket.voxelA3=0.1,
    r=>r.pocket.sites=4,r=>r.pocket.radii.C=1,r=>r.atoms.pop(),r=>r.atoms.splice(3,1),r=>r.atoms[0].element='X',
    (r,f)=>f.freeA3=-0.125,(r,f)=>f.freeA3=Infinity,(r,f)=>f.maskedA3=0.1,(r,f)=>f.obstructionA3=0.5,
    (r,f)=>f.maskedA3=f.obstructionA3=4.25,(r,f)=>f.maskedA3=f.obstructionA3=0.1,(r,f)=>f.maskedA3=null,
    (r,f)=>f.obstructionA3=null,(r,f)=>delete f.freeA3,r=>r.runs[0].frames[2].freeA3=0
  ]){
    const r=pocketReport()
    edit(r,r.runs[0].frames[0])
    assert.throws(()=>validateTrack(r),String(edit))
  }
  const legacy=report()
  legacy.runs[0].frames[0].freeA3=1
  assert.throws(()=>validateTrack(legacy))
  assert.throws(()=>validateTrack({...report(),pocket:pocketReport().pocket}))
})

test('pocket sample budget is shared across all replicas, including missing frames',()=>{
  const r=pocketReport()
  r.every=1
  r.startPs=0
  r.production=r.endPs=2000
  for(const run of r.runs){
    run.blocks=[]
    run.frames=Array.from({length:1000},(_,i)=>({...run.frames[2],index:5+i,timePs:2*(i+1)}))
  }
  assert.equal(validateTrack(r),r)
  r.production=r.endPs=2004
  for(const run of r.runs)run.frames.push({...run.frames[0],index:1005,timePs:2002},{...run.frames[0],index:1006,timePs:2004})
  assert.throws(()=>validateTrack(r),/schedule/)
})

test('pocket CSV preserves center source, mask, site and radius mapping, grid and measured volumes',()=>{
  const r=pocketReport()
  const [head,...rows]=trackCSV(r).trim().split('\r\n').map(line=>line.slice(1,-1).split('","'))
  assert.ok(rows.every(row=>row.length===head.length))
  const by=record=>rows.filter(row=>row[0]===record).map(row=>Object.fromEntries(head.map((h,i)=>[h,row[i]])))
  const [p]=by('pocket')
  assert.deepEqual([p.center_source,p.ordered_atom_ids,p.center_x_A,p.center_y_A,p.center_z_A],['input_centroid','4','-1','2.5','0'])
  assert.deepEqual([p.sphere_radius_A,p.grid_A,p.probe_radius_A,p.voxel_count,p.voxel_A3,p.playback_sites],
    ['1','0.5','1.4','33','0.125','5'])
  assert.equal(by('group').find(g=>g.group==='pocket_mask').ordered_atom_ids,'5')
  assert.equal(by('atom').find(a=>a.playback_atom_1based==='5').prepared_atom_1based,'6')
  assert.deepEqual(Object.fromEntries(by('radius').map(e=>[e.element,Number(e.element_radius_A)])),r.pocket.radii)
  const [a,b,c]=by('frame')
  assert.deepEqual([a.pocket_free_A3,a.pocket_masked_A3,b.pocket_obstruction_A3,c.pocket_free_A3],['0','1','0',''])
  Object.assign(r.definition.pocket,{atoms:[],xyz:[...r.pocket.center]})
  r.atoms.splice(3,1)
  assert.ok(trackCSV(r).includes('input_xyz'))
  r.pocket.center[0]+=1
  assert.throws(()=>trackCSV(r))
})
