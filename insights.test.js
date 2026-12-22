import test from 'node:test'
import assert from 'node:assert/strict'
import {contrast,contrastCSV,replicaInterval} from './insights.js'

test('Welch intervals use independent replicas and omit insufficient or repeated sources',()=>{
  const value=replicaInterval(2,1,1,2,2)
  assert.equal(value.se,1)
  assert.equal(value.df,2)
  assert.ok(Math.abs(value.low+2.30265273)<1e-7)
  assert.ok(Math.abs(value.high-6.30265273)<1e-7)
  for(const args of [[0,0,4,4],[1,1,1,2],[1,null,2,2]])assert.equal(replicaInterval(1,...args),null)
  const a=sample('left'),b=sample('right')
  for(const r of [a,b]){r.rmsf.sd=[1,1];r.replicas.push({...r.replicas[0],replica:4})}
  assert.equal(contrast(a,b)[0].rmsf.interval.df,2)
  assert.equal(contrast(a,a)[0].rmsf.interval,null)
  assert.match(contrastCSV(a,b),/delta_95_high/)
})

function sample(which) {
  const first=which==='left'
  const sites=first?[{site:'A:3B',residue:'PHE'},{site:'B:3',residue:'LEU'}]:
    [{site:'B:3',residue:'LEU'},{site:'A:3B',residue:'ALA'}]
  const values=first?[1.5,2]:[2.5,1]
  return {params:{parent:which},sites,rmsf:{mean:values,sd:null},occupancy:{mean:first?[25,0]:[25,75]},
    trajectory:which+'Hash',stepPs:2,replicas:[{replica:3,first:2,last:8,hits:first?[1,0]:[1,3],count:4,rmsf:values}]}
}
test('match author labels including insertion codes and export per-run values',()=>{
  const a=sample('left'),b=sample('right'),rows=contrast(a,b)
  assert.equal(rows[0].to,'ALA')
  assert.equal(rows[0].rmsf.delta,-.5)
  assert.equal(rows[0].contact.delta,50)
  assert.equal(rows[1].contact.delta,25)
  const csv=contrastCSV(a,b)
  assert.match(csv,/R3=75/)
  assert.match(csv,/leftHash/)
  assert.match(csv,/rightHash/)
  assert.equal(csv.trim().split('\n').length,5)
})
test('reject missing, duplicate and unmatched partner analyses',()=>{
  const a=sample('left'),b=sample('right')
  assert.throws(()=>contrast(a,{...b,occupancy:null}))
  assert.throws(()=>contrast({...a,sites:[a.sites[0],a.sites[0]]},b))
  b.sites[0].site='A:3'
  assert.throws(()=>contrast(a,b))
})
