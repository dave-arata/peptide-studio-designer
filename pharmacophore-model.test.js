import test from 'node:test'
import assert from 'node:assert/strict'
import {
  types,siteName,emptyPattern,distance,patternCopy,derivePattern,withoutSite,withRange,addSite,
  patternFile,readPattern,generationSummary,testRows,matchCsv
} from './pharmacophore-model.js'

// Synthetic coordinates keep file, map and table tests independent of project data and RDKit.
function ligand(){
  const positions=[[0,0,0],[1.5,0,0],[2.1,1.3,0],[3.4,1.5,.8]]
  const atoms=positions.map((xyz,i)=>xyz.map(k=>k.toFixed(4).padStart(10)).join('')+
    (i===3?' O  ':' C  ')+' 0  0  0  0  0  0  0  0  0  0  0  0')
  const mol=['Test ligand','     Example        3D','','  4  3  0  0  0  0  0  0  0  0999 V2000',
    ...atoms,'  1  2  1  0','  2  3  1  0','  3  4  1  0','M  END',''].join('\n')
  return {name:'Test ligand',mol}
}
function sites(){
  return [{id:7,type:'Acceptor',position:[1,-1,3],direction:[0,1,0],atoms:[1]},
    {id:3,type:'Aromatic',position:[4,3,3],atoms:[2,3,4]},
    {id:5,type:'Positive',position:[4,3,-1],atoms:[6]}]
}
function example(){
  const p=derivePattern(sites())
  p.features[2].required=false
  p.distances.push({a:7,b:3,min:4,max:6},{a:3,b:5,min:3,max:4})
  p.excluded.push({position:[-1,4,5],radius:.8},{position:[-1,0,0],radius:2})
  return p
}
function matched(){
  return {status:'match',matches:[{reference:3,probe:40,distance:.25},{reference:7,probe:2,distance:0}],
    probeFeatures:[{id:2,type:'Acceptor',atoms:[4]},{id:40,type:'Aromatic',atoms:[1,2,3]}],
    missing:[5],reasons:[],clashes:[],violations:[],
    checks:[{a:7,b:3,min:4,max:6,distance:5,passed:true},{a:3,b:5,min:3,max:4,distance:null,passed:null}]}
}
function edited(base,edit){
  const copy=structuredClone(base)
  edit(copy)
  return copy
}
const fields=text=>text.trimEnd().split('\r\n').map(line=>line.slice(1,-1).split('","'))
const digest='0123456789abcdef'.repeat(4)

test('Pattern derivation copies the chosen centers, retaining stable IDs but no ligand-only fields',()=>{
  const original=sites()
  const p=derivePattern(original,.7)
  assert.deepEqual(p.features.map(siteName),['A7','Ar3','+5'])
  assert.deepEqual(p.features[0],{id:7,type:'Acceptor',required:true,tolerance:.7,position:[1,-1,3]})
  assert.equal(distance(...p.features),5)
  original[0].position[0]=99
  assert.equal(p.features[0].position[0],1)
  assert.deepEqual(types.map((type,i)=>siteName({type,id:i+1})),['D1','A2','Ar3','H4','+5','−6'])
  assert.throws(()=>derivePattern([]))
  assert.throws(()=>derivePattern(original,0))
})

test('Editing snapshots keeps independent feature coordinates, distance limits and exclusion geometry',()=>{
  const p=example(),original=structuredClone(p),q=patternCopy(p)
  q.features[0].position[1]=12
  q.features[2].required=true
  q.distances[1].max=9
  q.excluded[0].position[2]=8
  q.excluded[1].radius=1
  assert.deepEqual(p,original)
  const pos=[0,1,2],next=addSite(p,pos,'Donor')
  pos[0]=5
  assert.deepEqual(next.features.at(-1),{id:1,type:'Donor',position:[0,1,2],required:true,tolerance:1.5})
  const newEdge={a:3,b:7,min:0,max:2}
  const changed=withRange(next,newEdge)
  assert.deepEqual(changed.distances,[p.distances[1],newEdge])
  newEdge.max=8
  assert.equal(changed.distances[1].max,2)
  const reduced=withoutSite(changed,3)
  assert.deepEqual(reduced.features.map(f=>f.id),[7,5,1])
  assert.deepEqual(reduced.distances,[])
  assert.deepEqual(reduced.excluded,p.excluded)
  assert.deepEqual(p,original)
  assert.deepEqual(emptyPattern(),{features:[],distances:[],excluded:[]})
})

test('Site identity, coordinates, type, required status and tolerance are bounded and strictly typed',()=>{
  for(const [field,values] of Object.entries({
    id:[0,1.5,-1,1000001,3,'7'],type:['aromatic','__proto__',''],required:[1,'false',null],
    tolerance:[0,-1,30.1,NaN,Infinity,'0.2'],position:[null,[1,2],[1,2,3,4],[null,1,2],[0,NaN,2],[-1000,0,0],[0,1,999.01]]
  }))for(const v of values)assert.throws(()=>patternCopy(edited(example(),p=>{p.features[0][field]=v})))
  const p=example()
  Object.assign(p.features[0],{id:1000000,tolerance:30,position:[-999,0,999]})
  p.features[1].tolerance=.01
  p.distances=[]
  assert.deepEqual(patternCopy(p),p)
  assert.throws(()=>patternCopy({...p,foo:1}))
  assert.throws(()=>patternCopy(edited(p,s=>{s.features[1].direction=[0,1,0]})))
})

test('Distance bounds reject dangling, self, duplicate, reversed, unordered and nonfinite constraints',()=>{
  const p=example()
  for(const edge of [{a:7,b:7},{a:7,b:9},{a:3,b:7},{a:7,b:3},{a:7,b:'5'},
    {min:3,max:2},{min:-.1},{min:'0'},{max:4001},{max:Infinity},{units:'nm'}]){
    const d={a:7,b:5,min:0,max:4,...edge}
    assert.throws(()=>patternCopy({...p,distances:[...p.distances,d]}))
  }
  for(const d of [{a:7,b:5,min:0,max:0},{a:7,b:5,min:0,max:4000}]){
    const next=withRange(p,d)
    assert.deepEqual(next.distances.at(-1),d)
  }
})

test('Excluded volumes, feature counts and distance limits stop at the supported boundaries',()=>{
  for(const bad of [{radius:0},{radius:30.01},{radius:NaN},{radius:'1'},{priority:'required'},
    {position:[0,0,-1000]},{position:[1,2]},{position:[true,1,2]}]){
    assert.throws(()=>patternCopy(edited(example(),p=>Object.assign(p.excluded[0],bad))))
  }
  const p=emptyPattern()
  for(let i=1;i<=32;i++){
    p.features.push({id:i,type:'Donor',required:true,tolerance:1,position:[i,0,0]})
    p.excluded.push({position:[-i,0,0],radius:i===1 ? .01 : 30})
    for(let j=1;j<i&&p.distances.length<96;j++)p.distances.push({a:j,b:i,min:0,max:500})
  }
  assert.deepEqual(patternCopy(p),p)
  assert.throws(()=>addSite(p,[3,5,2],'Positive'))
  assert.throws(()=>withRange(p,{a:31,b:32,min:0,max:1}))
  assert.throws(()=>patternCopy({...p,excluded:[...p.excluded,p.excluded[1]]}))
})

test('Pattern files round trip a standalone exclusion, a complete pattern and an independent 3D reference',()=>{
  const only={...emptyPattern(),excluded:example().excluded}
  assert.deepEqual(readPattern(patternFile(only)),{pattern:only,reference:null,digest:''})
  const pattern=example(),reference=ligand()
  const text=patternFile(pattern,{...reference,source:'private path',fields:'ignore'},digest)
  const doc=JSON.parse(text)
  assert.equal(doc.version,'ps-pharmacophore/1')
  assert.equal(doc.units,'angstrom')
  assert.deepEqual(doc.reference,reference)
  pattern.features[0].position[0]++
  const read=readPattern(text)
  assert.deepEqual(read.pattern,example())
  assert.equal(read.digest,digest)
  assert.equal(read.reference.mol,reference.mol)
  assert.equal(read.reference.atoms.length,4)
  assert.equal(read.reference.is3D,true)
  read.pattern.excluded.pop()
  assert.deepEqual(readPattern(text).pattern,example())
})

test('Malformed, oversized, partial and cross-format saves are rejected as a unit',()=>{
  const text=patternFile(example(),ligand(),digest),doc=JSON.parse(text)
  for(const input of [undefined,null,{},'',text.slice(0,-1),'[]','null',text+' '.repeat(524288),
    JSON.stringify({...doc,reference:{...doc.reference,name:'Å'.repeat(262144)}})])assert.throws(()=>readPattern(input))
  for(const k of Object.keys(doc))assert.throws(()=>readPattern(JSON.stringify(edited(doc,d=>{delete d[k]}))))
  for(const change of [
    d=>{d.version='ps-pose-review/1'},d=>{d.units='nm'},d=>{d.report={}},d=>{d.pattern=emptyPattern()},
    d=>{d.scaffold='g'.repeat(64)},d=>{d.scaffold=digest.slice(1)},d=>{d.scaffold=1},
    d=>{d.pattern.distances[1].b=200},d=>{delete d.pattern.excluded},d=>{delete d.pattern.features[0].required},
    d=>{d.pattern.excluded.push({})},d=>{d.reference.mol='broken'},d=>{d.reference.name=1},
    d=>{d.reference.mol=d.reference.mol.replace('3D','2D')},
    d=>{d.reference.mol+='$$$$\n'+ligand().mol},d=>{d.reference.mol='x'.repeat(64001)}
  ])assert.throws(()=>readPattern(JSON.stringify(edited(doc,change))))
  assert.throws(()=>patternFile(emptyPattern()))
  assert.throws(()=>patternFile(edited(example(),d=>{d.distances[1].min=6})))
})

test('A failed write is reported before producing a pattern that the reader cannot open',()=>{
  assert.throws(()=>patternFile(example(),ligand(),'partial-id'))
  assert.throws(()=>patternFile(example(),{name:'Bad',mol:'not a molecule'}))
  assert.throws(()=>patternFile(example(),{name:'Drawing',mol:ligand().mol.replace('3D','2D')}))
})

test('Generation failures, pruning, optimizer failures and internal retries remain separate from the match result',()=>{
  assert.equal(generationSummary(null),null)
  const source={plan:digest,records:[
    {index:1,error:'Unreadable record',states:[]},
    {index:2,states:[
      {id:'2.1',rows:[{},{}],attempts:6,failures:{Embedding:1,Pruned:2,Minimization:1},embedFailures:{internal:45}},
      {id:'2.2',rows:[],attempts:4,failures:{Embedding:4},embedFailures:{internal:80},error:'No shapes'}]},
    {index:3,states:[{id:'3.1',attempts:0,error:'Parameters unavailable'}]}
  ]}
  const summary=generationSummary(source)
  assert.equal(summary.plan,digest)
  assert.deepEqual([summary.embedding,summary.pruned,summary.other,summary.kept],[5,2,1,2])
  assert.equal(summary.rows.length,4)
  assert.equal(summary.rows[0].reason,'Unreadable record')
  assert.equal(summary.rows[2].reason,'No shapes')
  assert.equal(summary.rows[3].kept,0)
  const rows=fields(matchCsv(example(),matched(),summary))
  assert.equal(rows.filter(r=>r[0]==='test').length,1)
  assert.equal(rows.find(r=>r[0]==='test')[4],'match')
  assert.deepEqual(rows.filter(r=>r[0]==='generation').map(r=>[r[2],r[4],r[10]]),
    [['kept','Separate from matching','2'],['embedding','Separate from matching','5'],
      ['pruned','Separate from matching','2'],['other','Separate from matching','1']])
  source.records[1].states[0].embedFailures.internal=5000
  assert.equal(summary.rows[1].internal.internal,45)
})

test('Result snapshots use feature IDs rather than positions and do not alias the pattern or atom map',()=>{
  const p=example(),result=matched(),rows=testRows(p,result)
  assert.deepEqual(rows.map(r=>[r.site,r.description,r.probeId,r.atomIds,r.distance]),
    [['A7','Matched',2,[4],0],['Ar3','Matched',40,[1,2,3],.25],['+5','Optional, absent',undefined,[],undefined]])
  result.probeFeatures[0].atoms[0]=333
  p.features[0].position[0]=444
  assert.deepEqual(rows[0].atomIds,[4])
  assert.deepEqual(rows[0].position,[1,-1,3])
})

test('Missing or unresolved sites cannot be mistaken for hits when assignment failed',()=>{
  const p=example()
  const failed={...matched(),matches:[],status:'inconclusive',checks:[],violations:['Search cap reached.']}
  assert.ok(testRows(p,failed).every(r=>r.description==='Unresolved'))
  const report=fields(matchCsv(p,failed))
  assert.equal(report[1][4],'inconclusive')
  assert.ok(!report.some(r=>['Matched','Pass','match'].includes(r[4])))
  const mismatch={...failed,status:'mismatch',reasons:[{id:3,reason:'Outside tolerance.'}]}
  assert.deepEqual(testRows(p,mismatch).map(r=>r.description),['Missing','Outside tolerance.','Optional, absent'])
  const dangling=edited(matched(),r=>{r.probeFeatures.splice(0,1)})
  assert.throws(()=>testRows(p,dangling),/corresponding probe atoms/)
  assert.throws(()=>matchCsv(p,dangling),/corresponding probe atoms/)
  const unmapped=edited(matched(),r=>{r.probeFeatures[1].atoms=[]})
  assert.throws(()=>testRows(p,unmapped),/corresponding probe atoms/)
})

test('CSV preserves failed limits, unassigned pairs, distinct exclusion hits, zero gaps and final mismatch',()=>{
  const result=matched()
  result.status='mismatch'
  result.checks[0].distance=7
  result.checks[0].passed=false
  result.clashes=[{atom:2,excluded:2,distance:0},{atom:8,excluded:2,distance:1.5}]
  result.violations=['=formula','outside,\nlimit']
  const csv=matchCsv(example(),result),rows=fields(csv)
  assert.ok(rows.every(r=>r.length===11))
  assert.equal(rows[1][4],'mismatch')
  assert.equal(rows.find(r=>r[1]==='A7')[6],'0')
  assert.deepEqual(rows.filter(r=>r[0]==='distance').map(r=>[r[4],r[6],r[8],r[9]]),
    [['Fail','7','4','6'],['Unassigned','','3','4']])
  assert.deepEqual(rows.filter(r=>r[0]==='excluded').map(r=>[r[1],r[4],r[5],r[6],r[7],r[10]]),
    [['1','Clear','','','0.8','0'],['2','Occupied','2','0','2','1'],['2','Occupied','8','1.5','2','1']])
  assert.deepEqual(rows.filter(r=>r[0]==='violation').map(r=>r[4]),["'=formula",'outside, limit'])
  assert.equal(rows.filter(r=>r[0]==='generation').length,0)
})
