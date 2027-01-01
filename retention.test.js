import test from 'node:test'
import assert from 'node:assert/strict'
import {buildPeptide,mutate,parsePDB,toPDB} from './model.js'
import {parseCIF} from './cif.js'

// Synthetic records only. The ligand deliberately shares ALA's author position.
const protein=toPDB(buildPeptide('AC')).split('\n').filter(l=>l.startsWith('ATOM'))
const n=protein[0], sg=protein.find(l=>l.slice(12,16).trim()==='SG')
const ligandA='HETATM   21  C1 ALIG A   1       1.000   4.000  -3.000  0.60  9.00      LIGA C  '
const ligandB='HETATM   22  C1 BLIG A   1       1.100   4.000  -3.000  0.40 12.00      LIGA C  '
const oxygen='HETATM   23  O1  LIG A   1       1.000   5.200  -3.000  1.00  9.00      LIGA O1-'
const modified='HETATM99999 SE   MSE A  18B      8.000   8.000   1.000  1.00 17.00          SE  '
const modres='MODRES TEST MSE A   18B MET  SELENOMETHIONINE'
const anisou='ANISOU'+modified.slice(6,27)+'    1000   1020   1140     31     16     12          SE  '
const link=(left,right)=>'LINK'.padEnd(12)+left.slice(12,27)+' '.repeat(15)+right.slice(12,27)
const fixture=(record=link(sg,ligandB))=>[
  'SEQRES   1 A    2  ALA CYS',modres,record,...protein,'TER',
  ligandA,ligandB,oxygen,modified,anisou,
  'CONECT   21   23   23','CONECT   22   23   23','CONECT   23   21   21   22   22','END'
].join('\n')
const edges=(m,serial)=>m.bonds.map(pair=>pair.map(i=>m.atoms[i].serial))
  .filter(pair=>pair.includes(serial)).flat().filter(n=>n!==serial).sort((a,b)=>a-b)

test('mutant PDB preserves alternate ligand, atom metadata, bond multiplicity, MODRES and anisotropic terms',()=>{
  const m=parsePDB(fixture()), before=JSON.stringify(m)
  assert.deepEqual(edges(m,11),[10,22])
  assert.throws(()=>mutate(m,1,'A'),/external link/)
  assert.throws(()=>mutate(m,3,'A'),/standard protein/)
  const mutant=mutate(m,0,'Y')
  const output=toPDB(mutant), copy=parsePDB(output)
  assert.equal(JSON.stringify(m),before)
  assert.equal(copy.residues[0].name,'TYR')
  assert.equal(copy.residues[3].icode,'B')
  assert.equal(new Set(copy.atoms.map(a=>a.serial)).size,copy.atoms.length)
  assert.deepEqual(copy.atoms.filter(a=>a.ri!==0),m.atoms.filter(a=>a.ri!==0))
  assert.equal(copy.atoms.at(-2).charge,'1-')
  assert.equal(copy.atoms.at(-1).element,'SE')
  assert.equal(copy.atoms.at(-1).anisou,anisou.slice(28))
  assert.deepEqual(copy.conect,m.conect)
  assert.deepEqual(edges(copy,11),[10,22])
  assert.ok(copy.header.includes(modres))
  assert.ok(copy.header.includes(link(sg,ligandB)))
  assert.doesNotMatch(output,/^SEQRES/m)
  assert.ok(mutant.warnings.some(w=>w.includes('sequence')))
})

test('a retained backbone LINK follows the edited residue name without losing the ligand altloc',()=>{
  const source=parsePDB(fixture(link(n,ligandA)))
  const copy=parsePDB(toPDB(mutate(source,0,'G')))
  assert.deepEqual(edges(copy,1),[2,21])
  assert.ok(copy.header.includes(link(n.replace('ALA','GLY'),ligandA)))
  assert.ok(source.header.includes(link(n,ligandA)))
})

test('ambiguous, unresolved and symmetry links are retained with a warning, never guessed',()=>{
  const links=[link(sg,ligandA.replace('ALIG',' LIG')),link(sg,ligandB.replace('LIG','BAD')),
    link(sg,ligandA).padEnd(59)+'  1555   2555']
  for (const record of links) {
    const source=parsePDB(fixture(record))
    assert.deepEqual(edges(source,11),[10])
    assert.ok(source.warnings.some(w=>w.includes('header only')))
    assert.ok(parsePDB(toPDB(source)).header.includes(record))
    assert.throws(()=>mutate(source,1,'A'),/external link/)
  }
})

test('other-model and dangling CONECT records never bind to replacement atoms',()=>{
  const source=parsePDB(['MODEL        1',...protein,'ENDMDL','MODEL        2',...protein,
    'CONECT    1   11','ENDMDL','CONECT    1   13','CONECT    2    3','END'].join('\n'))
  assert.deepEqual(source.conect,[[2,3]])
  assert.ok(source.warnings.some(w=>w.includes('CONECT')))
  const copy=parsePDB(toPDB(mutate(source,0,'W')))
  assert.ok(copy.atoms.some(a=>a.serial===13))
  assert.deepEqual(edges(copy,1),[2])
})

const columns=['group_PDB','id','type_symbol','label_atom_id','auth_atom_id','label_alt_id',
  'label_comp_id','label_asym_id','label_seq_id','auth_asym_id','auth_seq_id','pdbx_PDB_ins_code',
  'Cartn_x','Cartn_y','Cartn_z','occupancy','B_iso_or_equiv','pdbx_formal_charge']
const fields=['conn_type_id','ptnr1_label_asym_id','ptnr1_label_seq_id','ptnr1_label_comp_id',
  'ptnr1_label_atom_id','ptnr2_auth_asym_id','ptnr2_auth_seq_id','ptnr2_auth_comp_id',
  'ptnr2_auth_atom_id','pdbx_ptnr2_label_alt_id','pdbx_value_order']
const connection='covale P 1 CYS SG H 90 LIG OX B doub'
const cif=['data_synthetic','loop_',...columns.map(f=>'_atom_site.'+f),
  'ATOM 1 N N N . CYS P 1 H 7 B -1.4 0 0 1 10 ?',
  'ATOM 2 C CA CA . CYS P 1 H 7 B 0 0 0 1 10 ?',
  'ATOM 3 C C C . CYS P 1 H 7 B 0.5 1.4 0 1 10 ?',
  'ATOM 4 S SG SG . CYS P 1 H 7 B 0 1 2 1 10 ?',
  'HETATM 5 O O1 OX A LIG X . H 90 . 1.23456 1 2 0.645 10 -1',
  'HETATM 6 O O1 OX B LIG X . H 90 . 1.24567 1 2 0.355 10 -1',
  'loop_',...fields.map(f=>'_struct_conn.'+f),connection,connection].join('\n')

test('mmCIF label and author endpoints resolve independently to the intended conformer',()=>{
  const m=parseCIF(cif)
  // The source repeats the same double bond. Preserve multiplicity two in
  // CONECT, and keep just one neighbor in the display graph.
  assert.deepEqual(m.conect,[[4,6],[4,6],[6,4],[6,4]])
  assert.deepEqual(edges(m,4),[6])
  assert.equal(m.atoms.at(-1).x,1.24567)
  assert.ok(m.warnings.some(w=>w.includes('rounds')))
  assert.ok(!m.warnings.some(w=>w.includes('Link bond orders are omitted')))
  const copy=parsePDB(toPDB(m))
  assert.equal(copy.atoms.at(-1).name,'OX')
  assert.equal(copy.atoms.at(-1).charge,'1-')
  assert.equal(copy.atoms.at(-1).x,1.246)
  assert.deepEqual(copy.conect,m.conect)
  assert.throws(()=>mutate(copy,0,'S'),/external link/)
  assert.throws(()=>parseCIF(cif.replace('OX B doub','OX . doub')),/Unresolved/)
  assert.throws(()=>parseCIF(cif.replace('P 1 CYS SG','P 7 CYS SG')),/Unresolved/)
})
