import test from 'node:test'
import assert from 'node:assert/strict'
import {selectionChoices,samplePlan,resultsFor,mapResults,replicaIds} from './ensemble.js'
import {makeProject} from './project.js'
import {saveBookmark} from './bookmarks.js'
import {parsePDB} from './model.js'

const meta={production:60,stride:2}
test('job preview rejects alternate numeric spellings disallowed by the worker',()=>{
  const meta={replicas:[1,3,10]}
  assert.deepEqual(replicaIds(meta,'all'),[1,3,10])
  assert.deepEqual(replicaIds(meta,'10,3'),[3,10])
  for(const value of ['01','1.0','+1','1e0','0x1','2','3,3','1,',''])
    assert.throws(()=>replicaIds(meta,value))
})

test('preview samples the same production window as the worker',()=>{
  const opts={skip:4,end:21,every:2,blocks:2}
  assert.deepEqual(samplePlan(meta,opts),{count:4,first:6,last:18,short:true})
  assert.equal(samplePlan(meta,{...opts,end:0}).last,58)
  for(const edit of [{end:61},{skip:10},{blocks:3},{every:0},{skip:-1},{end:4}])
    assert.throws(()=>samplePlan(meta,{...opts,...edit}))
  assert.throws(()=>samplePlan({production:2000000,stride:2},{...opts,end:1000001}))
})

test('saved selections match author sites across projects without partial or ambiguous transfer',()=>{
  const sites=['ATOM      1  CA  SER A  12      11.112  20.555  10.111  1.00  0.00           C',
               'ATOM      2  CA  TYR B  13A     13.122  12.345  10.111  1.00  0.00           C']
  const doc=makeProject({kind:'pdb',text:sites.join('\n')})
  doc.options.marked=[0,1]
  doc.options.selected=1
  saveBookmark(doc,'selections','Core')
  const source=parsePDB([sites[1],sites[0].replace('SER','CYS')].join('\n'))
  const [picked,choice]=selectionChoices(source,[doc],[0,0])
  assert.equal(picked.value,'B:13A')
  assert.equal(choice.value,'A:12,B:13A')
  assert.equal(choice.disabled,false)
  const bad=selectionChoices(parsePDB(sites[0]),[doc])[0]
  assert.equal(bad.disabled,true)
  assert.equal(bad.value,'')
  source.residues.push({...source.residues[0]})
  assert.equal(selectionChoices(source,[doc])[0].disabled,true)
})

test('table shows separate mean, replica and block denominators',()=>{
  const data={sites:[{site:'A:8',residue:'SER'}],rmsf:{mean:[2],sd:[0.3]},occupancy:{mean:[15],sd:[1.2]},
    replicas:[{replica:3,rmsf:[1.4],hits:[2],count:8,blocks:[{rmsf:[1.3],hits:[2],count:4}]}]}
  const [mean]=resultsFor(data)
  assert.equal(mean.rmsf,2)
  assert.equal(mean.contactSD,1.2)
  const [run]=resultsFor(data,'3')
  assert.equal(run.contact,25)
  assert.equal(run.hits,'2 / 8')
  assert.equal(run.rmsfSD,null)
  const [block]=resultsFor(data,'3.1')
  assert.equal(block.contact,50)
  assert.equal(block.rmsf,1.3)
  assert.throws(()=>resultsFor(data,'3.2'))
  assert.equal(resultsFor({...data,occupancy:null})[0].contact,null)
})

test('playback uses the same color scale across scopes and distinguishes excluded sites from zero',()=>{
  const model={residues:[{chain:'A',number:1},{chain:'A',number:2},{chain:'B',number:1}]}
  const data={sites:[{site:'A:1'},{site:'A:2'}],rmsf:{mean:[1,0]},occupancy:{mean:[0,100]},
    replicas:[{replica:1,count:4,rmsf:[1,0],hits:[0,4],blocks:[{count:2,rmsf:[2,0],hits:[0,2]}]}]}
  const mean=mapResults(model,data,'mean','rmsf')
  assert.equal(mean.max,2)
  assert.equal(mean.colors[1],0xffe792)
  assert.equal(mean.colors[2],0xb5c0c7)
  const block=mapResults(model,data,'1.1','rmsf')
  assert.equal(block.max,mean.max)
  assert.equal(block.colors[0],0x682a7e)
  assert.equal(block.source,'R1 · block 1')
  const contacts=mapResults(model,data,'1','contact')
  assert.equal(contacts.max,100)
  assert.deepEqual(contacts.samples,[0,100,null])
  assert.throws(()=>mapResults(model,{...data,occupancy:null},'mean','contact'))
})
