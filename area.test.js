import test from 'node:test'
import assert from 'node:assert/strict'
import {checkedAreas,areaCSV} from './area.js'

function sample(){
  const settings={probe:1.4,points:960},digest='a'.repeat(64)
  const site={name:'ALA',number:4,icode:'B',chain:'A',hetero:false}
  const totals={atoms:2,area_A2:50.123456,isolated_A2:56.123456,buried_A2:6}
  const model={residues:[{...site,atoms:[0,1,2]}]}
  const payload={method:'heavy-atom-sr-v1',units:'angstrom^2',settings:{...settings},digest,...totals,
    rows:[{...site,ri:0,altloc:'A',...totals}]}
  return {model,job:{settings,digest,payload}}
}

test('area CSV identifies the residue, conformer, settings and frozen PDB',()=>{
  const {job,model}=sample()
  const csv=areaCSV(checkedAreas(job,model))
  assert.match(csv,/buried_A2/)
  assert.match(csv,/50\.123456/)
  assert.ok(csv.includes(job.digest))
  assert.match(csv,/960/)
  assert.match(csv,/ALA/)
})

test('surface reports must match the revision, measurement and totals',()=>{
  for(const corrupt of [
    p=>p.digest='wrong',p=>p.settings.points=3840,p=>p.settings.probe=0,p=>p.units='nm^2',
    p=>p.rows[0].chain='B',p=>p.rows[0].icode='',p=>p.rows[0].atoms=10,p=>p.rows[0].buried_A2=-1,
    p=>p.rows[0].isolated_A2=NaN,p=>p.rows.push({...p.rows[0]}),p=>p.area_A2+=1,p=>p.rows=[]
  ]){
    const {job,model}=sample()
    corrupt(job.payload)
    assert.throws(()=>checkedAreas(job,model))
  }
})
