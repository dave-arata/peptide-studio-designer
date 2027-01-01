import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB,toPDB} from './model.js'
import {parseCIF} from './cif.js'
import {depositedChains} from './deposited-chains.js'

test('1FDL source names follow the antibody and antigen chains without editing source records',()=>{
  const model=parsePDB(readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8'))
  const before=toPDB(model)
  assert.deepEqual(depositedChains(model),{
    L:'IGG1-KAPPA D1.3 FAB (LIGHT CHAIN)',
    H:'IGG1-KAPPA D1.3 FAB (HEAVY CHAIN)',
    Y:'HEN EGG WHITE LYSOZYME'
  })
  assert.equal(toPDB(model),before)
})

test('PDB continuation records, blank chain NULL, wrapped chain lists and case-sensitive IDs',()=>{
  const header=[
    'COMPND    MOL_ID: 1; MOLECULE: Immunoglobulin',
    'COMPND   2 light chain; CHAIN: L,',
    'COMPND   3 l, H, X;',
    'COMPND   4 MOL_ID: 2; MOLECULE: Unlettered chain; CHAIN: NULL;',
    'COMPND   5 MOL_ID: 3; MOLECULE: Conflicting name; CHAIN: H;'
  ]
  const residues=['L','l','H',''].map(chain=>({chain}))
  assert.deepEqual(depositedChains({header,residues}),{
    L:'Immunoglobulin light chain',l:'Immunoglobulin light chain','':'Unlettered chain'
  })
  assert.deepEqual(depositedChains({header:[],residues}),{})
  assert.deepEqual(depositedChains({header:['COMPND    MOLECULE: Unknown mapping;'],residues}),{})
})

const columns='group_PDB id type_symbol label_atom_id label_comp_id label_asym_id auth_asym_id label_entity_id auth_seq_id Cartn_x Cartn_y Cartn_z pdbx_PDB_model_num'
const data=(atoms,metadata='')=>'data_chains\nloop_\n'+columns.split(' ').map(c=>'_atom_site.'+c).join('\n')+
  '\n'+atoms.join('\n')+'\n'+metadata+'\n'
const names="loop_\n_entity.id\n_entity.type\n_entity.pdbx_description\n9 water Water\n3 non-polymer Ligand\n2 polymer Antigen\n1 polymer 'Heavy chain'\n"

test('mmCIF joins selected coordinates by entity ID and maps descriptions onto short working chain IDs',()=>{
  const text=data([
    'ATOM 1 C CA ALA B HC 1 1 0 0 0 1',
    'HETATM 2 C C1 LIG C HC 3 2 1 0 0 1',
    'HETATM 3 O O HOH W HC 9 3 2 0 0 1',
    'ATOM 4 C CA ALA D A 2 1 3 0 0 1',
    'ATOM 5 C CA ALA B HC 2 1 0 0 0 2'
  ],names)
  const first=parseCIF(text,{mapChains:true})
  assert.deepEqual(first.cif.aliases,[['HC','B']])
  assert.deepEqual(depositedChains(first),{B:'Heavy chain',A:'Antigen'})
  const next=parseCIF(text,{mapChains:true,modelId:'2'})
  assert.deepEqual(depositedChains(next),{A:'Antigen'})
  assert.equal(first.residues[0].cif.author,'HC')
})

test('mmCIF uses struct_asym and entity_poly when the atom label_entity_id is absent',()=>{
  const text=data([
    'ATOM 1 C CA ALA X A ? 1 0 0 0 1',
    'ATOM 2 C CA ALA Y H . 1 3 0 0 1',
    'ATOM 3 C CA ALA Z L . 1 6 0 0 1'
  ],names+'_struct_asym.id X\n_struct_asym.entity_id 2\n_entity_poly.entity_id 1\n_entity_poly.pdbx_strand_id "H, L"')
  assert.deepEqual(depositedChains(parseCIF(text)),{A:'Antigen',H:'Heavy chain',L:'Heavy chain'})
})

test('missing and ambiguous mmCIF mappings never borrow the ligand or the first description',()=>{
  const atoms=[
    'ATOM 1 C CA ALA A H 1 1 0 0 0 1',
    'ATOM 2 C CA ALA B H 2 2 3 0 0 1',
    'ATOM 3 C CA ALA C Q . 1 6 0 0 1',
    'HETATM 4 C C1 LIG D Q 3 2 9 0 0 1',
    'HETATM 5 O O HOH W W 9 3 12 0 0 1'
  ]
  assert.deepEqual(depositedChains(parseCIF(data(atoms,names))),{})
  assert.deepEqual(depositedChains(parseCIF(data(atoms))),{})
  const conflict=names+'_struct_asym.id A\n_struct_asym.entity_id 2'
  assert.deepEqual(depositedChains(parseCIF(data([atoms[0]],conflict))),{})
})

test('single mmCIF entity names are bounded and safe to display across one line',()=>{
  const metadata='_entity.id 1\n_entity.pdbx_description\n;Enzyme\n\u202e   '+'A'.repeat(400)+'\n;'
  const m=parseCIF(data(['ATOM 1 C CA ALA X H 1 1 0 0 0 1'],metadata))
  assert.equal(depositedChains(m).H,'Enzyme '+'A'.repeat(173))
})
