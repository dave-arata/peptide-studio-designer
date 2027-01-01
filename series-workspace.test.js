import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeProject,change} from './project.js'
import {seriesSources,originalTarget} from './series-workspace.js'
import {parseSDF} from './ligand.js'

const record=()=>parseSDF('Probe\n  Studio\n\n'+
  '  2  1  0  0  0  0  0  0  0  0999 V2000\n'+
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '    1.3600    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '  1  2  1  0\nM  END\n')[0]
const project=()=>makeProject({kind:'sequence',sequence:'PEPTIDE',shape:'extended'},{name:'Probe'})
test('Search keeps the bound query first and follows objects through tab reordering',()=>{
  const target=project(),other=project()
  const {mol,fields}=record()
  change(target,{action:'ligand',mol,fields,name:'Probe'})
  target.options.selected=target.model.residues.length-1
  other.docking.library.push(record())
  const {records,query,targets}=seriesSources([other,target],target)
  assert.equal(query,records[0].text)
  assert.match(query,/V2000/)
  assert.equal(records.length,2)
  assert.equal(originalTarget(targets,records[0].id,[target,other]).site,target.options.selected)
  assert.equal(originalTarget(targets,records[1].id,[target,other]).doc,other)
  assert.throws(()=>originalTarget(targets,records[0].id,[other]),/changed/)
  other.docking.library[0]=record()
  assert.throws(()=>originalTarget(targets,records[1].id,[other]),/changed/)
  change(target,{action:'mutate',ri:1,letter:'A',rotamer:0})
  assert.throws(()=>originalTarget(targets,records[0].id,[target]),/changed/)
})
test('A capped collection reports omitted records without repeating IDs',()=>{
  const d=project()
  d.docking.library=Array.from({length:70},record)
  const {records,omitted}=seriesSources([d],d)
  assert.equal(new Set(records.map(r=>r.id)).size,64)
  assert.equal(omitted,6)
})
