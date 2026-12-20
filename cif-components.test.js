import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCIF} from './cif.js'
import {mutate,parsePDB,toPDB} from './model.js'
import {change,makeProject,restore,serialize} from './project.js'
import {preflight} from './preflight.js'

const loop=(category,fields,rows)=>[
  'loop_',...fields.split(' ').map(f=>'_'+category+'.'+f),...rows
].join('\n')+'\n'
const atoms=rows=>loop('atom_site','group_PDB id type_symbol label_atom_id auth_atom_id label_alt_id '+
  'label_comp_id auth_comp_id label_asym_id label_seq_id auth_asym_id auth_seq_id pdbx_PDB_ins_code '+
  'Cartn_x Cartn_y Cartn_z occupancy B_iso_or_equiv',rows)
const bonds=rows=>loop('chem_comp_bond','comp_id atom_id_1 atom_id_2 value_order',rows)
const mods=rows=>loop('pdbx_struct_mod_residue','id auth_asym_id auth_seq_id auth_comp_id PDB_ins_code '+
  'label_asym_id label_seq_id label_comp_id parent_comp_id details',rows)
const link=(a,b)=>loop('struct_conn','conn_type_id '+['ptnr1','ptnr2'].map(t=>
  t+'_auth_asym_id '+t+'_auth_seq_id '+t+'_label_atom_id pdbx_'+t+'_label_alt_id').join(' '),
  ['covale '+a+' '+b])
const header='data_fixture\n_entry.id TEST\n'
const protein=[
  'ATOM 1 N N N . ALA ALA P 1 H 7 . -1.4 0 0 1 10',
  'ATOM 2 C CA CA . ALA ALA P 1 H 7 . 0 0 0 1 10',
  'ATOM 3 C C C . ALA ALA P 1 H 7 . 0.5 1.4 0 1 10',
  'ATOM 4 O O O . ALA ALA P 1 H 7 . 1.2 1.5 0 1 10'
]
// Same chemical component with two copies and intentionally different
// author and dictionary names. One oxygen is shared between conformers.
const ligand=[
  'HETATM 10 C C1 CX A LIG DRG X . H 90 . 4 1 2 0.6 10',
  'HETATM 11 C C1 CX B LIG DRG X . H 90 . 4.1 1 2 0.4 10',
  'HETATM 12 O O1 OX . LIG DRG X . H 90 . 4 2.2 2 1 10',
  'HETATM 13 C C2 CY A LIG DRG X . H 90 . 5.5 1 2 0.6 10',
  'HETATM 14 C C2 CY B LIG DRG X . H 90 . 5.6 1 2 0.4 10',
  'HETATM 15 N N1 NX A LIG DRG X . H 90 . 6.7 1 2 0.6 10',
  'HETATM 16 N N1 NX B LIG DRG X . H 90 . 6.8 1 2 0.4 10',
  'HETATM 17 C C1 CX . LIG DRG Y . H 91 . 10 9 1 1 10',
  'HETATM 18 O O1 OX . LIG DRG Y . H 91 . 10 9 2.2 1 10'
]
const modified=[
  'HETATM 20 SE SE SE . MSE MSE P 2 H -2 B 8 1 1 1 10',
  'HETATM 21 C CG CG . MSE MSE P 2 H -2 B 8 2.9 1 1 10'
]
const modification='1 H -2 MSE B P 2 MSE MET SELENOMETHIONINE'
const template=['LIG C1 O1 DOUB','LIG O1 C1 doub','LIG C1 C2 sing','LIG C2 N1 trip',
  'LIG C1 H1 sing','MSE CG SE sing','ALA CA C sing']
const complete=header+bonds(template)+atoms([...protein,...modified,...ligand])+mods([modification])
const targets=(m,n)=>m.conect.filter(([from])=>from===n).map(([,to])=>to).sort((a,b)=>a-b)

test('mmCIF component bonds resolve within a single copy, across shared and matching conformers',()=>{
  const m=parseCIF(complete)
  assert.deepEqual(targets(m,10),[12,12,13])
  assert.deepEqual(targets(m,11),[12,12,14])
  assert.deepEqual(targets(m,12),[10,10,11,11])
  assert.deepEqual(targets(m,13),[10,15,15,15])
  assert.deepEqual(targets(m,16),[14,14,14])
  assert.deepEqual(targets(m,17),[18,18])
  assert.deepEqual(targets(m,20),[21])
  assert.deepEqual(targets(m,2),[]) // editable protein templates remain independent
  assert.equal(m.bonds.filter(([a,b])=>[a,b].some(i=>m.atoms[i].serial===15)).length,1)
  assert.ok(m.warnings.some(w=>w.includes('missing atoms')))
  assert.equal(m.atoms.length,15)
})

test('MODRES and integer component multiplicities survive unrelated edits, recovery and PDB export',()=>{
  const doc=makeProject({kind:'cif',text:complete})
  const mod='MODRES TEST MSE H   -2B MET  SELENOMETHIONINE'
  assert.deepEqual(doc.model.header,[mod])
  const expected=doc.model.conect
  change(doc,{action:'mutate',ri:0,letter:'Y',rotamer:0})
  const replay=restore(JSON.parse(JSON.stringify(serialize(doc))))
  const copy=parsePDB(toPDB(replay.model))
  assert.equal(copy.residues[0].name,'TYR')
  assert.ok(copy.header.includes(mod))
  assert.deepEqual(copy.conect,expected)
  assert.equal(copy.atoms.find(a=>a.serial===10).name,'CX')
  assert.equal(preflight(copy).rows.find(r=>r.site==='-2B').parent,'MET')
})

test('component dictionary rejects conflicting orders or ambiguous sites and skips absent alternatives',()=>{
  const input=header+atoms(ligand)
  assert.throws(()=>parseCIF(input+bonds(['LIG C1 O1 doub','LIG O1 C1 sing'])),/Conflicting/)
  assert.throws(()=>parseCIF(input+bonds(['LIG C1 C1 sing'])),/Invalid mmCIF component/)
  assert.throws(()=>parseCIF(input.replace('O1 OX . LIG','O1 OX . BAD')),/Overlapping/)
  const copy=header+atoms([ligand[0],ligand[4]])
  const alt=parseCIF(copy+bonds(['LIG C1 C2 sing']))
  assert.deepEqual(alt.conect,[])
  assert.deepEqual(alt.bonds,[])
  assert.ok(alt.warnings.some(w=>w.includes('incompatible alternate')))
  assert.throws(()=>parseCIF(copy+link('H 90 C1 A','H 90 C2 B')),/Unresolved/)
})

test('an explicit mmCIF connection and a reverse dictionary bond yield one edge per direction',()=>{
  const m=parseCIF(header+atoms(ligand.slice(-2))+link('H 91 O1 .','H 91 C1 .')+bonds(['LIG C1 O1 doub']))
  assert.deepEqual(m.conect,[[18,17],[17,18]])
  assert.ok(m.warnings.some(w=>w.includes('precedence')))
})

test('non-integer bond orders, incomplete dictionaries and distance-only display edges are disclosed',()=>{
  const input=header+atoms(ligand.slice(0,4))
  const m=parseCIF(input+bonds(['LIG C1 O1 arom']))
  assert.deepEqual(targets(m,12),[10,11])
  assert.ok(m.warnings.some(w=>w.includes('Aromatic')))
  assert.ok(m.warnings.some(w=>w.includes('lack a matching dictionary')))
  const fallback=parseCIF(input)
  assert.ok(fallback.warnings.some(w=>w.includes('Distance-based')))
  assert.ok(fallback.bonds.length>0)
  assert.doesNotMatch(toPDB(fallback),/^CONECT/m)
})

test('only resolved site-specific modifications with one parent are assigned',()=>{
  const input=header+atoms([...protein,...modified])
  for (const bad of [
    modification.replace('MSE B','MSE C'),modification.replace('P 2 MSE','P 3 MSE'),
    modification.replace('MSE MET','MSE ?'),modification.replace('MSE MET','MSE ABCD')
  ]) {
    const result=parseCIF(input+mods([bad]))
    assert.deepEqual(result.header,[])
    assert.ok(result.warnings.some(w=>w.includes('omitted from MODRES')))
  }
  const multi=parseCIF(input+mods([modification,'2 H -2 MSE B P 2 MSE SER .']))
  assert.deepEqual(multi.header,[])
  assert.ok(multi.warnings.some(w=>w.includes('single PDB-compatible parent')))
  const standard=parseCIF(input+mods(['1 . . . . P 1 ALA ALA "STANDARD RESIDUE WITH A MODIFICATION"']))
  assert.throws(()=>mutate(standard,0,'Y'),/MODRES/)
})

test('insertion ambiguity is never resolved by picking the first site',()=>{
  const input=header+atoms([...modified,'HETATM 22 SE SE SE . MSE MSE P 3 H -2 C 5 1 1 1 10'])
  const m=parseCIF(input+mods(['1 H -2 MSE . . . . MET .']))
  assert.deepEqual(m.header,[])
  const explicit=parseCIF(input+mods(['1 H -2 MSE C . . . MET .']))
  assert.deepEqual(explicit.header,['MODRES TEST MSE H   -2C MET'])
})

test('secondary ranges use label IDs even when author IDs differ, without mixing positions',()=>{
  const input=header+atoms(protein)+loop('struct_conf',
    'conf_type_id beg_label_asym_id beg_label_seq_id beg_label_comp_id end_auth_asym_id end_auth_seq_id end_label_comp_id',
    ['HELX_P P 1 ALA H 7 ALA'])
  assert.equal(parseCIF(input).residues[0].ss,'helix')
  assert.equal(parseCIF(input.replace('P 1 ALA H 7','P 7 ALA H 7')).residues[0].ss,'coil')
})
