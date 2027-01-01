import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {parseSDF} from './ligand.js'
import {importRecords,readDocking,recipe,recordBox,scoreCSV} from './dock-model.js'
import {sanitizePreparation,preparationFromMol,validateStates} from './ligand-states.js'
import fixture from './ligand-states-fixture.js'

const {mol,report}=fixture,source=parseSDF(mol)[0]
const proton=report.rows.find(row=>row.charge===1)
const record=parseSDF(proton.mol)[0]
const prep=preparationFromMol(record.mol)
const settings={record,chains:['A'],grid:recordBox(record),seeds:'7,9',modes:4,exhaustiveness:8,
  energy_range:3,geometry:'keep',reference:false}

test('verified states survive a multi-record import and library round trip',()=>{
  assert.equal(createHash('sha256').update(source.mol).digest('hex'),report.source)
  assert.equal(preparationFromMol(source.mol),undefined)
  const rows=validateStates(report,source)
  const sdf=rows.map(r=>r.mol+'$$$$\n').join('')
  const {data,added}=importRecords(readDocking(),sdf)
  assert.equal(added,5)
  assert.equal(importRecords(data,sdf).added,0)
  const saved=readDocking(JSON.parse(JSON.stringify(data)))
  assert.deepEqual(saved.library.map(r=>preparationFromMol(r.mol).charge),[0,0,1,1,1])
  assert.deepEqual(prep.atomMap,[1,2,3,4,5,6,7,8])
})

test('an altered map, charge, record, source or metadata cannot be reused as a reported state',()=>{
  for(const fields of [{atomMap:[1,1]},{sourceSha256:'bad'},{comments:'private'},{charge:'1'},
    {delta:NaN},{state:1},{rdkit:'v1'},{ringRms:-1},{seed:0},{conformer:100},{kind:'unknown'}]){
    assert.throws(()=>sanitizePreparation({...prep,...fields}))
  }
  assert.throws(()=>preparationFromMol(record.mol.replace('"charge":1','"charge":0')))
  assert.throws(()=>readDocking({library:[{mol:record.mol.replace('"kind":"protonation"','"kind":"lost"'),fields:''}],boxes:[]}))
  for(const fields of [{source:'0'.repeat(64)},{rows:[proton,proton]},{rows:[{...proton,charge:0}]},
    {rows:[{...proton,mol:proton.mol.replace(' C   ',' S   ')}]},{seed:11},{conformers:0}]){
    assert.throws(()=>validateStates({...report,...fields},source))
  }
})

test('docking preserves the selected geometry and exports the source, charge and atom correspondence',()=>{
  const result=recipe(settings)
  assert.equal(result.ligand,proton.mol)
  assert.equal(result.geometry,'keep')
  assert.deepEqual(result.preparation,prep)
  assert.throws(()=>recipe({...settings,reference:true}),/experimental reference/)
  const csv=scoreCSV({id:'synthetic',settings:result,poses:[{seed:7,rank:1,score:-3,clashPairs:0}]})
  assert.match(csv,/atom_map_1_based/)
  assert.ok(csv.includes(report.source))
  assert.ok(csv.includes('1 2 3 4 5 6 7 8'))
})
