import test from 'node:test'
import assert from 'node:assert/strict'
import {conformerState,metricAtoms,measureRows,shapeSDF,conformerCSV} from './conformer-view.js'
import {parseSDF} from './ligand.js'

const mol=(z=1)=>'\n     RDKit          3D\n\n  4  3  0  0  0  0  0  0  0  0999 V2000\n'+
  [[0,1,0],[0,0,0],[1,0,0],[1,0,z]].map(a=>a.map(x=>x.toFixed(4).padStart(10)).join('')+' C   0  0  0  0  0  0  0  0  0  0  0  0\n').join('')+
  '  1  2  1  0\n  2  3  1  0\n  3  4  1  0\nM  END\n'
const row={index:1,seed:45,cluster:1,mol:mol(),beforeMol:mol(-2),converged:true,steps:12,energy:3,before:5}
const state={id:'1.3',kind:'input',smiles:'CCCC',atomMap:[1,2,3,4],charge:0,attempts:7,
  failures:{pruned:2},embedFailures:{test:1},warnings:['Sample'],
  rows:[row,{...row,index:3,energy:-200,converged:false},{...row,index:4,energy:2},
    {...row,index:5,energy:null},{...row,index:7,force:'UFF',energy:-10}]}
const report={records:[{name:'=demo',source:mol(),states:[state,{...state,id:'1.7',rows:[{...row,energy:-300}]}]}],
  settings:{force:'MMFF94',seed:44},rdkit:'test',plan:'a'.repeat(64)}
test('separate position restraint references exclude between-shape energy comparisons',()=>{
  const data=conformerState({...report,settings:{force:'MMFF94',restraints:'position 1 0.25 100'}},0,0)
  assert.equal(data.comparable,0)
  assert.ok(data.rows.every(r=>r.delta===null))
  assert.ok(data.warnings.join(' ').includes('starting reference'))
})
const viewFor=rows=>conformerState({...report,records:[{name:'Checks',states:[{...state,rows}]}]},0,0)

test('Relative energies only compare compatible, converged conformers in the selected state',()=>{
  const a=conformerState(report,0,0),b=conformerState(report,0,1)
  assert.deepEqual(a.rows.map(r=>r.delta),[1,null,0,null,null])
  assert.equal(a.comparable,2)
  assert.equal(a.minimum,2)
  assert.equal(b.minimum,-300)
  assert.equal(b.rows[0].delta,0)
  assert.equal(a.rows[1].status,'Not converged')
  assert.equal(a.rows[4].status,'Different force field')
  assert.equal(state.rows[0].delta,undefined)
  for(const force of ['None','Other']){
    const view=conformerState({...report,settings:{force}},0,0)
    assert.equal(view.minimum,null)
    assert.ok(view.rows.every(r=>r.delta===null))
  }
})
test('One-based geometry preserves atom order and signed torsions before and after minimization',()=>{
  assert.deepEqual(metricAtoms('4, 3  2,1','torsion',4),[4,3,2,1])
  for(const text of ['0 1','3 3','1,5','1.1 2','1 2 3','1,,2','1,'])
    assert.throws(()=>metricAtoms(text,'distance',4))
  const rows=viewFor([row]).rows
  assert.deepEqual(measureRows(rows,[1,2]),[1])
  assert.deepEqual(measureRows(rows,[1,2,3]),[90])
  assert.deepEqual(measureRows(rows,[1,2,3,4]),[90])
  assert.deepEqual(measureRows(rows,[1,2,3,4],true),[-90])
  assert.deepEqual(measureRows(rows,[3,4],true),[2])
  assert.deepEqual(measureRows(viewFor([{...row,mol:mol(0)}]).rows,[1,2,3,4]),[null])
})
test('Malformed, duplicated or incompatible rows stay out of the linked energy plot and SDF',()=>{
  const view=viewFor([row,row,{...row,index:2,mol:'bad'},{...row,index:3,mol:mol().replace('  3  4  1','  3  4  2')},
    {...row,index:4,mol:mol().replace('3D','2D')},{...row,index:5,beforeMol:'invalid'}])
  assert.equal(view.comparable,2)
  assert.deepEqual(view.rows.map(r=>r.delta),[0,null,null,null,null,0])
  assert.ok(view.rows[5].shape&&!view.rows[5].prior)
  assert.throws(()=>shapeSDF(view,[0,5],true))
  assert.throws(()=>shapeSDF(view,[1]))
  assert.throws(()=>shapeSDF(view,[]))
  assert.throws(()=>conformerState({records:[{states:[],error:'No states'}]},0,0),/No states/)
  assert.equal(viewFor([]).rows.length,0)
})
test('Element and atom map mismatches are surfaced separately from failed embeddings',()=>{
  const altered={...state,atomMap:[1,2,2,4]}
  const view=conformerState({...report,records:[{states:[altered]}]},0,0)
  assert.ok(!view.rows[0].shape&&view.rows[0].issue.includes('map'))
  const mismatch=conformerState({...report,records:[{source:mol().replace(' C   ',' O   '),states:[state]}]},0,0)
  assert.equal(mismatch.comparable,0)
  assert.match(mismatch.rows[0].issue,/elements/)
})
test('Selected SDF coordinates and full CSV keep sparse IDs, settings, source mapping and convergence audit',()=>{
  const view=conformerState(report,0,0)
  const saved=parseSDF(shapeSDF(view,[2,0],true))
  assert.equal(saved.length,2)
  assert.match(saved[0].name,/state 1\.3 · shape 4 · start/)
  assert.equal(saved[0].atoms[3].z,-2)
  assert.match(saved[0].fields,/PS_SOURCE_ATOM_NUMBERS>\n1 2 3 4/)
  assert.match(saved[0].fields,/PS_PLAN_SHA256>\na{64}/)
  assert.match(saved[0].fields,/PS_OUTPUT_DELTA_KCAL_MOL>\n0/)
  const csv=conformerCSV(view,[3,4],new Set([2]))
  assert.match(csv,/'=demo/)
  assert.match(csv,/"4","45","1","Converged","12","5","2","0","true","distance_A","3 4","2","1"/)
  assert.match(csv,/"3","45","1","Not converged","12","5","-200",""/)
  assert.match(csv,/embedding_failures/)
  assert.equal(csv.trim().split('\r\n').length,6)
})
