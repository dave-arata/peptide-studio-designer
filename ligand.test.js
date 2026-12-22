import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSDF,applyLigand,ligandAt,toSDF} from './ligand.js'
import {buildPeptide,toPDB,parsePDB,mutate} from './model.js'
import {editModel} from './editing.js'
import {makeProject,change,goTo,serialize,restore} from './project.js'

const acetate=`Acetate
     RDKit          2D

  4  3  0  0  0  0  0  0  0  0999 V2000
   -1.2990   -0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    1.5000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990   -0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  2  0
  2  4  1  0
M  CHG  1   4  -1
M  END
`
const stereo=`Example
     RDKit          2D

  4  3  0  0  0  0  0  0  0  0999 V2000
   -1.2990   -0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990   -0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    1.5000    0.0000 Cl  0  0  0  0  0  0  0  0  0  0  0  0
  2  1  1  6
  2  3  1  0
  2  4  1  0
M  ISO  1   1  13
M  END
`
const sd='>  <test>  (1)\nline one\nline two\n\n'
const protein=()=>buildPeptide('ASG')
const add={action:'ligand',mol:acetate,fields:sd,center:[20,11,3]}
const stripCoords=text=>text.split('\n').slice(4,8).map(l=>l.slice(30))
test('V2000 libraries preserve fields, blank titles, bond order, isotopes, charges and wedge bonds',()=>{
  const file='\ufeff'+(acetate+sd+'$$$$\n'+stereo.replace('Example','')+'$$$$\n').replaceAll('\n','\r\n')
  const records=parseSDF(file)
  assert.equal(records.length,2)
  assert.equal(records[0].mol,acetate)
  assert.equal(records[0].fields,sd)
  assert.deepEqual(records[0].bonds,[[0,1,1],[1,2,2],[1,3,1]])
  assert.equal(records[0].charge,-1)
  assert.equal(records[1].atoms[3].element,'CL')
  assert.equal(records[1].atoms[0].isotope,13)
  assert.equal(records[1].name,'Ligand 2')
  assert.equal(records[1].is3D,false)
  const [a,b]=parseSDF(toSDF(records))
  assert.deepEqual(a,records[0])
  assert.equal(b.mol,stereo.replace('Example','Ligand 2'))
  assert.equal(parseSDF(stereo.replace('2D','3D'))[0].is3D,true)
  assert.equal(parseSDF(stereo.replace('Cl  0  0','Cl  0  5'))[0].charge,-1)
})

test('ambiguous, malformed and query graphs fail before placement',()=>{
  for(const bad of ['',acetate.replace('V2000','V3000'),acetate.replace('M  END',''),
    acetate.replace('  2  4  1','  2  2  1'),acetate.replace('  2  4  1','  3  2  1'),
    acetate.replace('  2  4  1','  2  9  1'),acetate.replace('  2  4  1','  2  4  8'),
    acetate.replace(' O   0',' *   0'),acetate.replace('  4  -1','  6  -1'),
    acetate.replace('1.2990','    NaN'),acetate.replace('M  CHG','M  RAD'),acetate+acetate])
    assert.throws(()=>parseSDF(bad))
  for(const edit of [{mol:acetate+'$$$$\n'+stereo},{center:[0,NaN,1]},{center:[0,1,100000]},
    {replace:1},{name:'Invalid\nname'},{fields:sd+'$$$$\n'}])
    assert.throws(()=>applyLigand(protein(),{...add,...edit}))
})

test('attach and move a ligand without changing the input, atom identity, charge or stereo',()=>{
  const original=protein(),before=toPDB(original)
  const {model,focus}=applyLigand(original,add)
  assert.equal(focus,3)
  assert.equal(toPDB(original),before)
  assert.deepEqual(model.atoms.slice(0,original.atoms.length),original.atoms)
  assert.equal(new Set(model.atoms.map(a=>a.serial)).size,model.atoms.length)
  const a=ligandAt(model,focus)
  assert.equal(a.approximate,false)
  assert.equal(a.is3D,false)
  assert.equal(a.fields,sd)
  assert.deepEqual(stripCoords(a.mol),stripCoords(acetate))
  assert.equal(model.atoms.at(-1).charge,'1-')
  assert.deepEqual(['x','y','z'].map(k=>a.atoms.reduce((v,b)=>v+b[k],0)/4),add.center)
  const second=applyLigand(model,{...add,replace:focus,mol:stereo,fields:''}).model
  const moved=editModel(second,{mode:'move',sites:[focus],values:[4,-1,2,0,0,0]}).model
  const b=ligandAt(mutate(moved,1,'K'),focus)
  assert.equal(b.atoms[1].x,24)
  assert.equal(b.atoms[1].z,5)
  assert.deepEqual(stripCoords(b.mol),stripCoords(stereo))
  assert.match(b.mol,/  2  1  1  6/)
  assert.equal(b.atoms[0].isotope,13)
  assert.equal(parseSDF(toSDF(b))[0].mol,b.mol)
  const tilted=editModel(second,{mode:'move',sites:[focus],values:[0,0,0,45,0,0]}).model
  assert.equal(ligandAt(tilted,focus).is3D,false)
})

test('PDB extraction tracks directed multiplicity and always flags estimated bond orders',()=>{
  const {model,focus}=applyLigand(protein(),add)
  const pdb=toPDB(model)
  const a=ligandAt(parsePDB(pdb),focus)
  assert.equal(a.approximate,true)
  assert.equal(a.charge,-1)
  assert.equal(a.bonds.find(([i,j])=>i===1&&j===2)[2],2)
  assert.equal(parseSDF(toSDF(a))[0].approximate,true)
  const inferred=ligandAt(parsePDB(pdb.replace(/^CONECT.*$/gm,'')),focus)
  assert.ok(inferred.warnings.some(m=>m.includes('display geometry')))
  const aromatic=applyLigand(protein(),{mol:stereo.replace('  2  1  1  6','  2  1  4  0')}).model
  assert.equal(ligandAt(aromatic,focus).bonds[0][2],4)
  assert.equal(ligandAt(parsePDB(toPDB(aromatic)),focus).bonds[0][2],1)
})

test('replacement and deletion leave unrelated author addresses and connections intact',()=>{
  const first=applyLigand(protein(),add)
  const {model,focus}=applyLigand(first.model,{mol:stereo})
  const a=first.focus
  const ids=r=>[r.chain,r.number,r.icode,r.segment]
  const keep=ids(model.residues[focus])
  const retained=ligandAt(model,focus)
  const replacement=applyLigand(model,{mol:stereo,replace:a})
  assert.deepEqual(ids(replacement.model.residues[a]),ids(model.residues[a]))
  const reduced=applyLigand(replacement.model,{remove:a}).model
  assert.deepEqual(ids(reduced.residues[focus-1]),keep)
  assert.deepEqual(ligandAt(reduced,focus-1),retained)
  assert.equal(reduced.conect.length,6)
  const from=model.atoms[model.residues[a].atoms[0]].serial
  const to=model.atoms[0].serial
  const linked=parsePDB(toPDB(model).replace(/END\n$/,'CONECT'+String(from).padStart(5)+String(to).padStart(5)+'\nEND\n'))
  assert.throws(()=>applyLigand(linked,{remove:a}),/external links/)
  assert.throws(()=>applyLigand(linked,{replace:a,mol:stereo}),/external links/)
  const partial=parsePDB(toPDB(model).replace(' LIG L','ALIG L'))
  assert.throws(()=>ligandAt(partial,a),/alternate/)
})

test('ligand history survives undo, redo and project replay with the complete SD fields',()=>{
  const doc=makeProject({kind:'sequence',sequence:'ASG',shape:'strand'})
  const before=toPDB(doc.model)
  change(doc,{...add})
  const after=toPDB(doc.model)
  change(doc,{action:'ligand',remove:3})
  goTo(doc,0)
  assert.equal(toPDB(doc.model),before)
  const restored=restore(JSON.parse(JSON.stringify(serialize(doc))))
  goTo(restored,1)
  assert.equal(toPDB(restored.model),after)
  assert.equal(ligandAt(restored.model,3).fields,sd)
  goTo(restored,2)
  assert.equal(restored.model.residues.length,3)
})
