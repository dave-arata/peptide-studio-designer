import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseCIF} from './cif.js'
import {assemblyCatalog,materializeCif,toCIF,cifLosses} from './cif-io.js'
import {buildPeptide,parsePDB} from './model.js'
import {readFileSync} from 'node:fs'
import {makeProject,restore,serialize} from './project.js'

const loop=(name,keys,rows)=>'loop_\n'+keys.split(' ').map(k=>'_'+name+'.'+k+'\n').join('')+rows.join('\n')+'\n'
const atoms=loop('atom_site','group_PDB id type_symbol label_atom_id label_alt_id label_comp_id label_asym_id label_seq_id pdbx_PDB_ins_code Cartn_x Cartn_y Cartn_z occupancy B_iso_or_equiv auth_seq_id auth_asym_id pdbx_PDB_model_num',[
  'ATOM 1 C CA . GLY X 1 B 1.00003 0 0 1 10 15 AA 1',
  'ATOM 2 C CA . GLY Y 1 ? 7.4 1 0 1 10 15 A 1',
  'HETATM 3 C C1 A LIG Z . . 1 1 0 0.7 10 50 AA 1',
  'HETATM 4 C C1 B LIG Z . . 1 2 0 0.3 10 50 AA 1',
  'HETATM 5 O O1 . LIG Z . . 1 1 1 1 10 50 AA 1',
  'HETATM 6 ZN ZN . ZN W . . 1.25 2 1 1 10 52 AA 1',
  'HETATM 7 SE SE . MSE X 2 . 1.25 2 1 1 10 53 AA 1'
])
const links=loop('struct_conn','conn_type_id ptnr1_label_atom_id ptnr1_label_asym_id ptnr2_label_atom_id ptnr2_label_asym_id',['metalc ZN W O1 Z'])+
  loop('chem_comp_bond','comp_id atom_id_1 atom_id_2 value_order',['LIG C1 O1 DOUB'])+
  loop('pdbx_struct_mod_residue','label_asym_id label_seq_id label_comp_id parent_comp_id',['X 2 MSE MET'])
const ops=loop('pdbx_struct_oper_list','id matrix[1][1] matrix[1][2] matrix[1][3] vector[1] matrix[2][1] matrix[2][2] matrix[2][3] vector[2] matrix[3][1] matrix[3][2] matrix[3][3] vector[3]',[
  '1 1 0 0 0 0 1 0 0 0 0 1 0','2 1 0 0 10 0 1 0 0 0 0 1 0','3 -1 0 0 0 0 -1 0 0 0 0 1 0'
])+loop('pdbx_struct_assembly_gen','assembly_id oper_expression asym_id_list',['1 (1-2) X,Y,Z,W','2 (3)(2) X'])
const source='data_demo\n'+atoms+links+ops
const read=s=>parseCIF(s,{mapChains:true})
const normalized=m=>m.conect.map(pair=>pair.join(':')).sort()

test('deposited data remains exact, aliases avoid ordinary IDs and preserve source labels after reloading',()=>{
  const model=read(source)
  assert.equal(model.residues[0].chain,'B')
  assert.equal(model.residues[1].chain,'A')
  assert.equal(model.residues[0].cif.sequence,'1')
  assert.equal(toCIF(model,source),source)
  assert.equal(cifLosses(model,source).exact,true)
  const doc=makeProject({kind:'cif',text:source})
  doc.observation={sample:'demo',taskId:'isolated',chain:'B',serial:1}
  const back=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.equal(back.model.residues[0].cif.author,'AA')
  assert.deepEqual(back.observation,doc.observation)
  assert.equal(toCIF(back.model,back.input.text),source)
})

test('edited export retains serials, author and label IDs, alternate locations, MODRES, metal links and bond orders',()=>{
  const m=read(source)
  m.atoms[0].x=2.501344
  assert.equal(cifLosses(m,source).exact,false)
  const text=toCIF(m,source)
  const back=read(text)
  assert.equal(back.atoms[0].x,2.501344)
  assert.deepEqual(normalized(back),normalized(m))
  assert.deepEqual(back.atoms.map(a=>[a.serial,a.altloc]),m.atoms.map(a=>[a.serial,a.altloc]))
  assert.equal(back.cif.links.find(l=>l.kind==='metalc').a,5)
  assert.deepEqual(back.header,m.header)
  assert.equal(back.residues[0].icode,'B')
  assert.equal(back.residues[0].cif.author,'AA')
  assert.equal(back.residues[0].number,15)
})

test('select a second source model without replacing its original document',()=>{
  const text='data_nmr\n'+atoms+'ATOM 8 C CA . GLY X 1 B 2.2 1 1 1 10 15 AA 2\n'
  const model=read(text)
  const next=read(materializeCif({model,text,modelId:'2'}))
  assert.equal(next.atoms.length,1)
  assert.equal(next.atoms[0].x,2.2)
  assert.equal(next.cif.model,'2')
  assert.equal(toCIF(model,text),text)
})

test('assembly operators use label chain IDs, compose right to left and keep copies separate',()=>{
  const model=read(source)
  assert.equal(assemblyCatalog(source).length,2)
  const out=read(materializeCif({model,text:source,assembly:'1'}))
  assert.equal(out.atoms.length,14)
  assert.equal(out.atoms[7].x,11.00003)
  assert.equal(out.conect.length,2*model.conect.length)
  assert.equal(out.header.filter(s=>s.startsWith('MODRES ')).length,2)
  assert.ok(out.conect.every(([a,b])=>(a<=7)===(b<=7)))
  assert.equal(new Set(out.residues.map(r=>r.chain)).size,4)
  const combo=read(materializeCif({model,text:source,assembly:'2'}))
  assert.equal(combo.atoms.length,2)
  assert.equal(combo.atoms[0].x,-11.00003)
})

test('crystal contact copies are bounded to selected sites and include all partner atoms',()=>{
  const text='data_demo\n'+atoms+'_cell.length_a 10\n_cell.length_b 11\n_cell.length_c 12\n_cell.angle_alpha 90\n_cell.angle_beta 90\n_cell.angle_gamma 90\n_space_group_symop.operation_xyz x,y,z\n'
  const model=read(text)
  const next=read(materializeCif({model,text,assembly:'crystal',radius:4.2}))
  assert.ok(next.atoms.length>model.atoms.length)
  assert.ok(next.atoms.some(a=>a.x<0))
})

test('malformed assemblies, ambiguous links and broken records never create a partial copy',()=>{
  const model=read(source),before=structuredClone(model)
  for(const text of [source.replace('(1-2)','(1-3840)'),source.replace('X,Y,Z,W','X,Y,MISSING'),source.replace('2 1 0 0 10','2 2 0 0 10'),source.replace('metalc ZN W','metalc ZN Y')]){
    assert.throws(()=>materializeCif({model,text,assembly:'1'}))
  }
  assert.deepEqual(model,before)
  assert.throws(()=>read(source.slice(0,source.lastIndexOf(' X'))))
})

test('generated peptides and PDB models without an mmCIF source export acceptable coordinates',()=>{
  const pdb=parsePDB(readFileSync(new URL('examples/1UBQ.pdb',import.meta.url),'utf8'))
  for(const model of [pdb,buildPeptide('AYC','helix')]){
    const out=read(toCIF(model))
    assert.equal(out.atoms.length,model.atoms.length)
    assert.deepEqual(out.atoms.map(a=>a.x),model.atoms.map(a=>a.x))
  }
})
