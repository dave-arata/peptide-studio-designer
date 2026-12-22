import test from 'node:test'
import assert from 'node:assert/strict'
import {editModel} from './editing.js'
import {makeProject,change,serialize,restore,goTo} from './project.js'
import {buildPeptide,parsePDB,toPDB,backboneAngles,measure} from './model.js'
import {analyzeStructure} from './quality.js'
import {chiAngles} from './packing.js'

const base={action:'workbench',mode:'sequence',chain:'A',start:1,count:2,letters:'YT',shape:'helix'}
const seq=m=>m.residues.map(r=>r.letter).join('')
const peptide=()=>buildPeptide('ALEKG')
test('repair skips only individually protected residues and linked author positions',()=>{
  const raw=toPDB(buildPeptide('LLL')).split('\n').filter(s=>s.slice(12,16).trim()!=='CD1').join('\n')
  const m=parsePDB(raw)
  m.header.push('MODRES TEST LEU A    2  LEU')
  const e={mode:'repair',sites:[0,1,2],flags:['side'],locked:[0]}
  const out=editModel(m,e)
  assert.deepEqual(out.changed,[2])
  assert.deepEqual(out.model.atoms.filter(a=>a.name==='CD1').map(a=>a.ri),[2])
})
test('trans repair requires explicit scope and leaves cis and protected sites alone',()=>{
  const make=degrees=>editModel(peptide(),{mode:'angle',site:1,axis:'omega',degrees}).model
  const e={mode:'repair',sites:[0,1,2,3,4],flags:['plane']}
  const m=make(138)
  assert.throws(()=>editModel(m,{...e,locked:[4]}),/protected/)
  assert.throws(()=>editModel(m,{...e,sites:[1,2]}),/outside/)
  assert.throws(()=>editModel(make(8),e),/No supported/)
  const out=editModel(m,e).model
  assert.ok(Math.abs(Math.abs(backboneAngles(out,1).omega)-180)<.01)
  assert.equal(analyzeStructure(out).byCode.peptidePlane,undefined)
})
test('keep all surviving members of the selection on length changes',()=>{
  const doc=makeProject({kind:'sequence',sequence:'ALEKG',shape:'strand'})
  Object.assign(doc.options,{marked:[0,1,2,4],selected:4})
  change(doc,{...base,letters:''})
  assert.deepEqual(doc.options.marked,[0,2])
  assert.equal(doc.options.selected,2)
  goTo(doc,0)
  assert.deepEqual(doc.options.marked,[0,4])
  assert.equal(doc.options.selected,4)
})
test('terminal edits keep existing atoms, backbone geometry and protected remote residues',()=>{
  const m=peptide()
  for(const start of [0,5]) {
    const locked=[2],e={...base,keepEnds:true,letters:'RS',start,count:0,locked}
    const next=editModel(m,e).model
    assert.equal(seq(next),start?'ALEKGRS':'RSALEKG')
    for(const a of m.atoms) {
      if(start&&a.name==='OXT')continue
      const b=next.atoms.find(x=>x.serial===a.serial)
      assert.deepEqual([b.name,b.x,b.y,b.z],[a.name,a.x,a.y,a.z])
    }
    const p=start?4:1
    const junction=backboneAngles(next,p)
    assert.ok(Math.abs(Math.abs(junction.omega)-180)<.01)
    assert.equal(analyzeStructure(next).byCode.chainBreak,undefined)
    assert.equal(next.atoms.filter(a=>a.name==='OXT').length,1)
    const trim=editModel(next,{...e,start:start?5:0,count:2,letters:'',locked:[3]}).model
    assert.equal(seq(trim),seq(m))
    assert.throws(()=>editModel(m,{...e,locked:[start?4:0]}),/protected/)
  }
})

test('alternate repair chooses the major conformer and preserves a separate component',()=>{
  const lines=toPDB(peptide()).split('\n')
  const pos=lines.findIndex(s=>s.slice(12,16).trim()==='CD1'),atom=lines[pos]
  const alternate=(id,occ)=>atom.slice(0,16)+id+atom.slice(17,54)+occ+atom.slice(60)
  lines.splice(pos,1,alternate('A','  0.25'),'ATOM   9800'+alternate('B','  0.75').slice(11))
  lines.splice(lines.indexOf('END'),0,'HETATM 9801 ZN    ZN L 801      68.000  76.000  93.000  1.00 20.00          ZN2+')
  const model=parsePDB(lines.join('\n'))
  const out=editModel(model,{mode:'repair',sites:[1],flags:['alt']}).model
  const chosen=out.atoms.find(a=>a.name==='CD1')
  assert.equal(chosen.serial,9800)
  assert.equal(chosen.occupancy,.75)
  assert.equal(chosen.altloc,'')
  assert.equal(out.atoms.length,model.atoms.length-1)
  assert.equal(out.atoms.at(-1).serial,9801)
  assert.deepEqual(out.atoms.at(-1),model.atoms.at(-1))
  assert.throws(()=>editModel({...model,conect:[[9800,9801]]},{mode:'repair',sites:[1],flags:['alt']}))
})
test('block substitutions preserve backbone and branch replay exactly',()=>{
  const doc=makeProject({kind:'sequence',sequence:'ALEKG',shape:'helix'})
  const before=toPDB(doc.model)
  change(doc,base)
  assert.equal(seq(doc.model),'AYTKG')
  const ca=m=>m.atoms.filter(a=>a.name==='CA').map(({x,y,z,serial})=>[x,y,z,serial])
  assert.deepEqual(ca(doc.model),ca(doc.original.model))
  change(doc,{...base,start:2,count:0,letters:'SR'})
  assert.equal(seq(doc.model),'AYSRTKG')
  assert.deepEqual(doc.model.residues.map(r=>r.number+r.icode),['1','2','2A','2B','3','4','5'])
  assert.equal(toPDB(restore(serialize(doc)).model),toPDB(doc.model))
  goTo(doc,0)
  assert.equal(toPDB(doc.model),before)
  goTo(doc,2)
  change(doc,{...base,start:2,count:2,letters:''})
  assert.equal(seq(doc.model),'AYTKG')
  assert.throws(()=>change(doc,{...base,letters:'RQ',locked:[1]}),/protected/)
  assert.equal(doc.cursor,3)
})

test('split, move, join and extend chains with valid geometry',()=>{
  const original=peptide()
  const split=editModel(original,{...base,mode:'split',start:3,count:0,letters:'',other:'B'}).model
  assert.deepEqual(split.residues.map(r=>r.chain),[...'AAABB'])
  assert.equal(backboneAngles(split,2).psi,null)
  const move={mode:'move',sites:[3,4],values:[0,5,4,35,18,0]}
  const moved=editModel(split,move).model
  assert.deepEqual(moved.atoms[0],original.atoms[0])
  const pair=[split.residues[3].atoms[0],split.residues[4].atoms[0]]
  assert.ok(Math.abs(measure(moved,pair)-measure(split,pair))<1e-8)
  assert.throws(()=>editModel(original,move),/break/)
  const combined=editModel(moved,{...base,mode:'join',other:'B'}).model
  assert.equal(seq(combined),'ALEKG')
  assert.ok(combined.residues.every(r=>r.chain==='A'))
  assert.equal(analyzeStructure(combined).byCode.chainBreak,undefined)
  const extended=editModel(combined,{...base,start:5,count:0}).model
  assert.equal(seq(extended),'ALEKGYT')
  assert.equal(seq(parsePDB(toPDB(extended))),'ALEKGYT')
})

test('χ2 through χ4 and omega have measured, reversible targets',()=>{
  const original=peptide()
  for(const k of [2,3,4]) {
    const trial=editModel(original,{mode:'angle',site:3,axis:'chi'+k,degrees:75}).model
    assert.ok(Math.abs(chiAngles(trial,3)[k-1]-75)<1e-6)
  }
  const omega=editModel(original,{mode:'angle',site:2,axis:'omega',degrees:15}).model
  assert.ok(Math.abs(backboneAngles(omega,2).omega-15)<1e-6)
  assert.equal(analyzeStructure(omega).byCode.peptidePlane,1)
  assert.throws(()=>editModel(original,{mode:'angle',site:2,axis:'phi',degrees:45,locked:[4]}))
})

test('repair is explicit, nonmutating and restores missing atoms',()=>{
  const pdb=toPDB(peptide()).split('\n').filter(s=>!(s.startsWith('ATOM')&&
    (s.slice(12,16).trim()==='OXT'||s.slice(12,16).trim()==='CD1'||s.slice(12,16).trim()==='O'&&+s.slice(22,26)===3))).join('\n')
  const m=parsePDB(pdb)
  const before=toPDB(m)
  const {model,notes}=editModel(m,{mode:'repair',sites:[0,1,2,3,4],flags:['side','oxygen','terminal']})
  assert.equal(toPDB(m),before)
  assert.equal(notes.length,3)
  assert.ok(model.atoms.some(a=>a.name==='OXT'))
  assert.equal(analyzeStructure(model).byCode.missingSidechain,undefined)
  assert.equal(analyzeStructure(model).byCode.missingBackbone,undefined)
  assert.equal(new Set(model.atoms.map(a=>a.serial)).size,model.atoms.length)
})
