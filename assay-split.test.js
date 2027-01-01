import test from 'node:test'
import assert from 'node:assert/strict'
import {auditSplit,normalizeGroup,proposeSplit} from './assay-split.js'

const input=(row,changes={})=>({
  row,mol:{smiles:'graph'+row,scaffold:'scaffold'+row},
  target:'T'+row,family:'F'+row,split:'explore',...changes
})
const tied=Array.from({length:8},(_,i)=>input(i+1))
const apply=(rows,plan)=>rows.map(r=>({...r,split:plan.assignments.find(a=>a.row===r.row).split}))

test('Proposed blocks respect graph, scaffold, family and target links transitively',()=>{
  const sample=[
    input(1,{mol:{smiles:'Cc1ccccc1',scaffold:'c1ccccc1'}}),
    input(2,{mol:{smiles:'Fc1ccccc1',scaffold:'c1ccccc1'},family:'  Family   A '}),
    input(3,{family:'family a',target:'alpha kinase'}),
    input(4,{target:'Alpha KINASE'}),
    input(5,{mol:input(4).mol}),
    input(6),input(7)
  ]
  const result=proposeSplit(sample,{fraction:.3})
  assert.ok(result.ok)
  assert.deepEqual(result.assignments.map(a=>a.block),['B1','B1','B1','B1','B1','B2','B3'])
  assert.equal(result.blocks[0].compounds,4)
  assert.equal(result.blocks[0].count,5)
  assert.equal(result.test,2)
  assert.equal(result.train,5)
  assert.equal(auditSplit(apply(sample,result)).ok,true)
  assert.deepEqual(result,proposeSplit(sample.slice().reverse(),{fraction:.3}))
  assert.equal(sample[0].split,'explore')
  assert.equal(sample[0].block,undefined)
})

test('A fixed seed breaks ties reproducibly without reading scores, outcomes or old assignments',()=>{
  const guarded=tied.map(r=>Object.defineProperties({...r},Object.fromEntries(
    ['score','value','nM','qualifier','split','excluded','id','endpoint'].map(k=>[k,{get(){throw Error('Read '+k)}}]))))
  const result=proposeSplit(guarded)
  assert.equal(result.test,2)
  assert.deepEqual(result,proposeSplit(tied))
  assert.notDeepEqual(result,proposeSplit(tied,{seed:42}))
  assert.deepEqual(result,proposeSplit(tied.map(r=>({...r,score:1,value:5,split:'test'}))))
  assert.deepEqual(result,proposeSplit(guarded,{seed:1}))
})

test('Target fraction counts distinct compounds and finds the nearest feasible nonempty block sum',()=>{
  // 8, 6 and 5 distinct compounds per group. The best size at 58% is 6+5.
  const rows=Array.from({length:19},(_,i)=>input(i+1,{family:i<8?'A':i<14?'B':'C'}))
  for(let i=20;i<=60;i++)rows.push(input(i,{mol:rows[0].mol}))
  const result=proposeSplit(rows,{fraction:.58})
  assert.equal(result.train,49)
  assert.equal(result.test,11)
  assert.equal(result.omitted,0)
  assert.deepEqual(result.blocks.map(b=>b.compounds),[8,6,5])
  assert.equal(proposeSplit(rows,{fraction:.001}).test,5)
  assert.equal(proposeSplit(rows,{fraction:.999}).train,5)
})

test('Bounded subset sums agree with exhaustive allocations across small tables',()=>{
  // Each bit denotes a family boundary between consecutive distinct graphs.
  for(let mask=1;mask<64;mask++){
    const sizes=[1]
    for(let i=0;i<6;i++)if(mask>>i&1)sizes.push(1)
    else sizes[sizes.length-1]++
    const rows=[]
    sizes.forEach((n,i)=>{
      for(let j=0;j<n;j++)rows.push(input(rows.length+1,{family:'Group '+i}))
    })
    const feasible=[]
    for(let pick=1;pick<(1<<sizes.length)-1;pick++)
      feasible.push(sizes.reduce((n,size,i)=>n+((pick>>i)&1)*size,0))
    for(const fraction of [.1,.25,.5,.9]){
      const result=proposeSplit(rows,{fraction,seed:mask}),goal=fraction*rows.length
      assert.equal(Math.abs(result.test-goal),Math.min(...feasible.map(n=>Math.abs(n-goal))))
      assert.deepEqual(auditSplit(apply(rows,result)).assignments,result.assignments)
    }
  }
})

test('Incomplete membership is omitted with row reasons instead of guessed labels',()=>{
  const sample=[
    input(1,{mol:null}),input(2,{mol:{smiles:'CO',scaffold:''}}),
    input(3,{family:'N/A'}),input(4,{target:'  '}),input(5),input(6)
  ]
  const result=proposeSplit(sample)
  assert.equal(result.ok,true)
  assert.equal(result.omitted,4)
  assert.deepEqual(result.assignments.slice(0,4).map(a=>a.reason),
    ['Unresolved split membership','Unknown scaffold','Unknown family','Unknown target'])
  assert.ok(result.assignments.slice(0,4).every(a=>a.split==='explore'&&a.block===null))
  assert.ok(auditSplit(apply(sample,result)).ok)
  assert.equal(proposeSplit(sample.slice(0,4)).ok,false)
  assert.deepEqual(proposeSplit([]).blocks,[])
})

test('A single connected family cannot be forced apart even if it has different targets',()=>{
  const result=proposeSplit(tied.map(r=>({...r,family:'A'})))
  assert.equal(result.ok,false)
  assert.match(result.reason,/connected/)
  assert.equal(result.train,0)
  assert.equal(result.test,0)
  assert.equal(result.omitted,tied.length)
  assert.ok(result.assignments.every(a=>a.split==='explore'&&a.reason))
})

test('Audit preserves manual labels and reports row-level conflicts even across target aliases',()=>{
  const rows=[
    input(1,{split:'train',family:'  Kinase  A  '}),
    input(2,{split:'test',family:'KINASE A',target:' t3 '}),
    input(3,{split:'train'}),
    input(4,{split:'test',mol:input(3).mol}),
    input(5,{split:'explore',mol:input(3).mol}),
    input(6,{split:'test',family:'?',mol:null}),
    input(7,{split:'train',target:'N/A',mol:{smiles:'CCO',scaffold:''}})
  ]
  const result=auditSplit(rows)
  assert.deepEqual(result.assignments.map(a=>a.split),rows.map(r=>r.split))
  assert.equal(result.ok,false)
  assert.equal(result.blocks[0].split,'mixed')
  assert.equal(result.omitted,1)
  assert.deepEqual(Object.fromEntries(result.issues.map(i=>[i.kind,i.rows])),{
    'Shared identity':[3,4],'Shared scaffold':[3,4],'Shared family':[1,2],'Shared target':[2,3],
    'Unknown family':[6],'Unknown scaffold':[7],'Unknown target':[7],'Unresolved split membership':[6]
  })
  assert.equal(result.assignments[4].block,null)
  assert.deepEqual(result,auditSplit(rows.slice().reverse()))
})

test('Normalization applies to names only. A one-sided audit reports missing coverage.',()=>{
  assert.equal(normalizeGroup('  ｆamily  2 '),'FAMILY 2')
  assert.equal(normalizeGroup('Unknown'),'')
  assert.equal(normalizeGroup(null),'')
  const rows=[
    input(1,{split:'test',mol:{smiles:'Fc1ccccc1',scaffold:'c1ccccc1'}}),
    input(2,{split:'train',mol:{smiles:'FC1CCCCC1',scaffold:'C1CCCCC1'}})
  ]
  assert.ok(auditSplit(rows).ok)
  assert.ok(!auditSplit(rows.slice(0,1)).ok)
  assert.match(auditSplit(tied).reason,/training and test/)
  assert.equal(auditSplit(tied).omitted,8)
})

test('Local bounds reject duplicate row numbers, unknown labels and invalid configuration',()=>{
  for(const fraction of [1,0,-.1,Infinity,NaN,'0.25'])assert.throws(()=>proposeSplit(tied,{fraction}),/fraction/)
  for(const seed of [1.3,NaN,-1,'1',2**32])assert.throws(()=>proposeSplit(tied,{seed}),/seed/)
  assert.throws(()=>auditSplit([input(1,{split:'training'})]),/train/)
  assert.throws(()=>proposeSplit([input(1),input(1)]),/unique/)
  assert.throws(()=>proposeSplit([input(-5)]),/positive/)
  assert.throws(()=>auditSplit(Array(513).fill(input(1))),/512/)
  const many=Array.from({length:512},(_,i)=>input(i+1))
  assert.equal(proposeSplit(many,{seed:4294967295}).test,128)
})
