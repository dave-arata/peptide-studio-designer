import test from 'node:test'
import assert from 'node:assert/strict'
import {methods,verifyGeometry,readGeometry,queueGeometry,geometryCSV} from './geometry-api.js'

test('Five unseen complexes retain all paired results and both error measures',async()=>{
  const r=await readGeometry()
  const attempts=r.rows.flatMap(c=>c.attempts)
  assert.equal(attempts.length,15)
  assert.equal(new Set(r.rows.map(c=>c.group)).size,5)
  assert.equal(r.rows.find(c=>c.code==='1BRP').siteCheck.clashes,23)
  assert.deepEqual(r.rows.find(c=>c.code==='1BRP').siteCheck.residues,['PHE 36'])
  for(const key of ['named','symmetry']){
    assert.deepEqual(methods.map(m=>attempts.filter(t=>t.arms[m].poses[0][key]<=2).length),[0,0,2,4,5,5])
    assert.deepEqual(methods.map(m=>attempts.filter(t=>t.arms[m].poses.slice(0,5).some(p=>p[key]<=2)).length),[2,1,3,6,6,6])
  }
  assert.deepEqual(methods.slice(0,3).map(m=>attempts.reduce((n,t)=>n+t.arms[m].attempted-t.arms[m].converged,0)),[172,0,5])
  assert.equal(geometryCSV(r).trim().split(/\r?\n/).length,91)
})
test('Failures stay visible without inventing optimizer results',async()=>{
  const r=structuredClone(await readGeometry()),v=r.rows[0].attempts[1].arms.vina
  assert.equal(v.converged,null)
  v.poses=[]
  v.failure='Unavailable engine'
  assert.match(geometryCSV(r),/Unavailable engine/)
  v.failure=''
  assert.throws(()=>verifyGeometry(r))
})
test('Incomplete, reordered and inconsistent records are blocked',async()=>{
  for(const edit of [r=>r.rows.pop(),r=>r.rows[2].attempts.reverse(),r=>r.rows[0].attempts[0].stats.selected=0,
    r=>r.rows[2].attempts[1].arms.smooth.converged++,r=>r.rows[1].attempts[0].arms.vinardo.attempted=0,
    r=>r.rows[0].attempts[0].arms.ensemble.poses[0].symmetry=99]){
    const r=structuredClone(await readGeometry())
    edit(r)
    assert.throws(()=>verifyGeometry(r))
    assert.throws(()=>geometryCSV(r))
  }
})
test('Replay asks Scheduler for public cases only',async()=>{
  const calls=[]
  await queueGeometry({compute:(...a)=>calls.push(a),patient:'private'})
  assert.deepEqual(calls,[['request',{kind:'analysis_geometry_study',action:'submit',params:{protocol:'Five independent ligand complexes'},target:'local',receipt:true}]])
})
