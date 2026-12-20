import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCIF} from './cif.js'
import {mutate,parsePDB,toPDB} from './model.js'

const columns=['group_PDB','id','type_symbol','label_atom_id','label_alt_id','label_comp_id','label_asym_id',
  'label_seq_id','pdbx_PDB_ins_code','Cartn_x','Cartn_y','Cartn_z','occupancy','B_iso_or_equiv',
  'pdbx_formal_charge','auth_seq_id','auth_asym_id','pdbx_PDB_model_num']
const atomLoop='loop_\n'+columns.map(c=>'_atom_site.'+c).join('\n')+'\n'
const atomRows=[
  'ATOM 1 N N   . CYS A 1 B -1.45800 0 0 1 10 ? -2 H 1',
  'ATOM 2 C "CA" . CYS A 1 B 0 0 0 1 10 ? -2 H 1',
  'ATOM 3 C C   . CYS A 1 B 0.551 1.422 0 1 10 ? -2 H 1',
  'ATOM 4 S SG  . CYS A 1 B 1.23456 1 -2.3E+0 1 10 ? -2 H 1',
  'ATOM 5 S SG  . CYS B 3 ? 2 1 -4 1 10 ? 42 L 1',
  'HETATM 6 O O1 A LIG C . . 1 2 3 0.601 . -1 900 H 1',
  'HETATM 7 O O1 B LIG C . . 1 2 3 0.399 . -1 900 H 1',
  'HETATM 8 O O . HOH D . . 10 11 12 1 13 ? 901 H 1',
  'ATOM 9 N N . CYS A 1 B 7.5 1 2 1 11 ? -2 H 2'
]
function ref(category,side,chain,num,ins) {
  return ['_'+category+'.'+side+'_auth_comp_id CYS',
    '_'+category+'.'+side+'_auth_asym_id '+chain,
    '_'+category+'.'+side+'_auth_seq_id '+num,
    '_'+category+'.pdbx_'+side+'_PDB_ins_code '+ins].join('\n')+'\n'
}
const sample="data_demo\n_struct.title\n;Example's title\nacross two lines\n;\n"+
  "loop_\n_demo.x\n_demo.y\n'data_next' \"_looks.like_a_tag\"\n'loop_' 'stop_'\n"+
  atomLoop+atomRows.join('\n')+'\n_struct_conn.conn_type_id disulf\n'+
  ref('struct_conn','ptnr1','H',-2,'B')+ref('struct_conn','ptnr2','L',42,'?')+
  '_struct_conn.ptnr1_label_atom_id SG\n_struct_conn.ptnr1_symmetry 1_555\n'+
  '_struct_conn.ptnr2_label_atom_id SG\n_struct_conn.ptnr2_symmetry 1_555\n'

test('mmCIF first model, author IDs, insertion codes, alternate locations and precision',()=>{
  const m=parseCIF(sample)
  assert.equal(m.title,"Example's title across two lines")
  assert.equal(m.atoms.length,8)
  assert.ok(m.warnings.some(w=>w.includes('first of 2')))
  assert.equal(m.residues[0].chain,'H')
  assert.equal(m.residues[0].number,-2)
  assert.equal(m.residues[0].icode,'B')
  assert.equal(m.atoms[1].name,'CA')
  assert.equal(m.atoms[3].x,1.23456)
  assert.equal(m.atoms[3].z,-2.3)
  assert.equal(m.atoms[5].occupancy,0.601)
  assert.equal(m.atoms[5].altloc,'A')
  assert.equal(m.atoms[6].charge,'1-')
  assert.equal(m.residues[2].hetero,true)
  assert.equal(m.residues[3].name,'HOH')
  assert.deepEqual(m.conect,[[4,5],[5,4]])
  assert.throws(()=>mutate(m,0,'A'),/disulfide/)
  const copy=parsePDB(toPDB(m))
  assert.equal(copy.atoms[5].charge,'1-')
  assert.deepEqual(copy.conect,m.conect)
})

test('crystal mates are not connected and unresolved links fail explicitly',()=>{
  const m=parseCIF(sample.replace('1_555','2_555'))
  assert.deepEqual(m.conect,[])
  assert.ok(m.warnings.some(w=>w.includes('symmetry')))
  assert.throws(()=>parseCIF(sample.replace('auth_seq_id 42','auth_seq_id 43')),/Unresolved/)
})

test('helix and sheet intervals use author positions with insertion codes',()=>{
  const extra='_struct_conf.conf_type_id HELX_P\n'+['beg','end'].map(side=>
    ref('struct_conf',side,'H',-2,'B')+ref('struct_sheet_range',side,'L',42,'?')).join('')
  assert.deepEqual(parseCIF(sample+extra).residues.map(r=>r.ss),['helix','sheet','coil','coil'])
})

test('non-loop atom, comments, quoted names and numeric defaults',()=>{
  const cif='data_t\n'+['group_PDB ATOM','id 1','type_symbol C','label_atom_id "C5\'"',
    'label_asym_id X','label_comp_id GLY','label_seq_id 1','Cartn_z 2 # reordered',
    'Cartn_y 1','Cartn_x 0'].map(field=>'_atom_site.'+field).join('\n')
  const m=parseCIF(cif)
  assert.equal(m.atoms[0].name,"C5'")
  assert.equal(m.atoms[0].occupancy,1)
  assert.equal(m.atoms[0].bfactor,0)
  assert.equal(m.residues[0].chain,'X')
  assert.ok(m.warnings.some(w=>w.includes('label IDs')))
})

test('reject malformed loops, duplicate identities and PDB field overflows',()=>{
  const one='data_t\n'+atomLoop+atomRows[0]
  for (const bad of [
    one.slice(0,-1),one+'\ndata_2',one.replace(' H ',' LONG '),one.replace('-2','10000'),
    one.replace('-1.45800','?'),one.replace('-1.45800','99999'),one.replace('CYS','LONG'),
    one.replace('1 N N','1 N ABCDE'),one.replace('1 N N','1 N "NA'),one+'\n'+atomRows[0],
    one.replace('1 N N','2 N N')+'\n'+atomRows[1],'data_noatoms\n_struct.title x',
    'data_d\n_struct.title\n;unterminated'
  ]) assert.throws(()=>parseCIF(bad))
})
