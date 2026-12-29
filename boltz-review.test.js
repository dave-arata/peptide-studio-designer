import test from 'node:test'
import assert from 'node:assert/strict'
import {parameters,exportRows} from './boltz-review.js'

test('panel parameters keep the same seed and sample budget across devices',()=>{
  for(const platform of ['CPU','CUDA','Linux CPU via SSH','Linux GPU via SSH','Export Colab notebook'])
    assert.deepEqual(parameters({platform,seed:99,samples:4}),{platform,study:'Five-protein comparison'})
  for(const platform of ['Import Colab results','Import Chai-1 model','Import Boltz-2 model','other'])
    assert.throws(()=>parameters({platform}))
})
test('saved docking jobs require a valid ID, sample count and file for imports',()=>{
  const input={job:'a'.repeat(32),chain:'B',platform:'CPU'}
  assert.equal(parameters(input).physics,'With and without potentials')
  for(const p of [{job:'no'},{samples:0},{samples:6},{seed:0},{platform:'Import Chai-1 model'}])
    assert.throws(()=>parameters({...input,...p}))
  assert.equal(parameters({...input,platform:'Import Chai-1 model',prediction:'test.cif'}).chain,'B')
})
test('export keeps failures and the original Vina score',()=>{
  const validation={rows:[{code:'test',group:'new',arms:{plain:{status:'ok',hit:true},potentials:{status:'failed',hit:false}}}]}
  assert.match(exportRows({validation}).replaceAll('"',''),/potentials,failed/)
  const rankings={plain:{id:'job',chain:'A',poses:[{rank:3,seed:149,score:-6,overallRank:1,agreement:.5}]}}
  assert.match(exportRows({rankings}).replaceAll('"',''),/job,A,plain,1,149,3,-6,0.5/)
})
