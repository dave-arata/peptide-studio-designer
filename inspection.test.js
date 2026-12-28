import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3,Euler,Matrix3} from 'three'
import {makeProject,change,goTo,restore,serialize} from './project.js'
import {toPDB,parsePDB} from './model.js'
import {principalCamera,sourceMetadata,neighborCopies,hydrogenContacts,preparationPreview,applyPreparation} from './inspection-model.js'

const example=id=>makeProject({kind:'pdb',text:readFileSync(new URL('examples/'+id+'.pdb',import.meta.url),'utf8')})
const cif='data_test\n_cell.length_a 10\n_cell.length_b 11\n_cell.length_c 12\n_cell.angle_alpha 90\n_cell.angle_beta 90\n_cell.angle_gamma 90\n'+
  "_space_group_symop.operation_xyz 'x,y,z'\nloop_\n"+
  ['group_PDB','id','type_symbol','label_atom_id','label_comp_id','label_asym_id','auth_seq_id','pdbx_PDB_ins_code','Cartn_x','Cartn_y','Cartn_z','occupancy','B_iso_or_equiv'].map(c=>'_atom_site.'+c).join('\n')+'\n'+
  'ATOM 1 C CA HIS X 14 B 0.12345 0 0 1 0\nATOM 2 C CA GLY X 15 . 7.12345 0 0 1 .\nHETATM 3 O O HOH X 101 . 9 0 0 . 10'
const makeCif=()=>makeProject({kind:'cif',text:cif})

test('CIF explicit operations use fractional cell translations and preserve missing metadata separately from zero',()=>{
  const doc=makeCif(),metadata=sourceMetadata(doc)
  assert.deepEqual(metadata.factors,[0,null,10])
  assert.deepEqual(metadata.occupancies,[1,1,null])
  assert.equal(metadata.tube.missing,1)
  const hits=neighborCopies(doc.model,metadata,0,'crystal',3.1)
  const gly=hits.rows.find(r=>r.ri===1)
  assert.ok(Math.abs(gly.distance-3)<1e-8)
  assert.equal(gly.label,'Crystal 1 [-1,0,0]')
  const bad=neighborCopies(doc.model,{...metadata,symmetry:[{xyz:'x,1/0,y',id:'bad'}]},0)
  assert.ok(bad.warnings.length)
  assert.equal(bad.rows.length,0)
})

test('crystal neighborhood excludes identity, assembly filters for chain membership, NMR has no lattice',()=>{
  const doc=example('1UBQ'),meta=sourceMetadata(doc),source=structuredClone(doc.model)
  const mates=neighborCopies(doc.model,meta,47,'crystal',6)
  assert.ok(mates.rows.length>0&&mates.rows.every(m=>!m.original&&m.label.startsWith('Crystal ')))
  assert.deepEqual(doc.model,source)
  assert.deepEqual(neighborCopies(doc.model,meta,47,'assembly',6).rows,[])
  const peptide=example('1L2Y')
  assert.match(neighborCopies(peptide.model,sourceMetadata(peptide),0).warnings.join(' '),/cell/)
  const assembly=makeCif()
  assembly.model.residues[1].chain='Y'
  const op={matrix:new Matrix3(),t:new Vector3(),id:1,chains:['X','Y'],unit:1}
  const contact=neighborCopies(assembly.model,{...sourceMetadata(assembly),assembly:[op]},0,'assembly',9)
  assert.equal(contact.rows.length,1)
  assert.match(contact.rows[0].label,/Assembly 1/)
})

test('principal-axis camera diagonalizes covariance, does not move atoms and rejects collinear points',()=>{
  const m=example('1UBQ').model
  const before=structuredClone(m.atoms),{target,pitch,yaw,roll}=principalCamera(m.atoms,1.5)
  const frame=new Euler(pitch,yaw,roll,'YXZ')
  const axes=[[1,0,0],[0,1,0],[0,0,1]].map(a=>new Vector3(...a).applyEuler(frame))
  const points=m.atoms.filter(a=>a.occupancy>0).map(a=>new Vector3().copy(a).sub(new Vector3(...target)))
  const dot=(i,j)=>points.reduce((s,p)=>s+p.dot(axes[i])*p.dot(axes[j]),0)
  assert.ok(dot(0,0)>dot(1,1)&&dot(1,1)>dot(2,2))
  for(const [i,j] of [[0,1],[0,2],[1,2]])assert.ok(Math.abs(dot(i,j))<1e-6)
  assert.deepEqual(m.atoms,before)
  assert.throws(()=>principalCamera(makeCif().model.atoms,1),/line/)
})

const polar=()=>parsePDB([
  'ATOM      1  N   GLY A   7B      0.000   0.000   0.000  1.00 11.00           N',
  'ATOM      2  H   GLY A   7B      1.000   0.000   0.000  1.00 12.00           H',
  'ATOM      3  O   ALA B   7       3.000   0.000   0.000  1.00 14.00           O',
  'HETATM    4  O   HOH A   8       2.500   0.000   0.000  1.00 16.00           O',
  'HETATM    5  C1  LIG A   9       5.000   0.000   0.000  1.00 12.00           C',
  'HETATM    6  O1  LIG A   9       6.300   0.000   0.000  1.00 12.00           O',
  'CONECT    5    6','CONECT    6    5','END'].join('\n'))
test('hydrogen bond candidates require occupied pairs and preserve unresolved angle status',()=>{
  const m=polar()
  assert.equal(hydrogenContacts(m,0,{group:'backbone',explicit:true})[0].angle,180)
  assert.equal(hydrogenContacts(m,0,{group:'water'}).length,1)
  assert.equal(hydrogenContacts(m,0,{crossChain:true}).length,1)
  assert.equal(hydrogenContacts(m,0,{cutoff:2.9,crossChain:true}).length,0)
  m.atoms[1].x=0;m.atoms[1].y=1
  assert.equal(hydrogenContacts(m,0,{minAngle:110}).length,0)
  m.atoms[1].occupancy=0
  assert.equal(hydrogenContacts(m,0,{explicit:true}).length,0)
  assert.equal(hydrogenContacts(m,0)[0].angle,null)
  m.atoms[2].occupancy=0
  assert.equal(hydrogenContacts(m,0,{crossChain:true}).length,0)
})
test('selection-scoped removals and explicit ligand bond changes preserve unrelated coordinates, orders and ambiguity',()=>{
  const m=polar(),before=structuredClone(m)
  const subset=applyPreparation(m,{scope:[0],stripH:true,removeWaters:true})
  assert.equal(subset.atoms.length,5)
  assert.ok(subset.atoms.some(a=>a.serial===4))
  const changed=applyPreparation(m,{removeWaters:true,bond:{from:5,to:6,order:2}})
  assert.equal(changed.conect.length,4)
  assert.ok(!changed.atoms.some(a=>a.serial===4))
  assert.deepEqual(parsePDB(toPDB(changed)).conect,[[5,6],[5,6],[6,5],[6,5]])
  assert.throws(()=>applyPreparation(m,{bond:{from:1,to:2,order:2}}),/ligand/)
  assert.throws(()=>applyPreparation(m,{stripH:true,scope:[-1]}),/select/i)
  assert.deepEqual(m,before)
})
test('preparation report retains exact coordinates, insertion codes, unresolved chemistry and deterministic undo/redo',()=>{
  const doc=makeCif(),before=structuredClone(doc.model)
  const first=preparationPreview(doc,{removeWaters:true})
  assert.equal(first.report.sideChainProposals[0].state,null)
  assert.ok(first.report.issues.length)
  assert.equal(first.report.sideChainProposals[0].icode,'B')
  const edit={action:'preparation',removeWaters:true,choices:[{ri:0,state:'Neutral · δ'}]}
  const {report,next}=preparationPreview(doc,edit)
  assert.deepEqual(report.sideChainProposals[0].proposedProtonSites,['ND1'])
  assert.equal(next.atoms[0].x,.12345)
  assert.equal(next.atoms[0].charge,'')
  assert.equal(report.watersRemoved,1)
  assert.ok(report.unresolved.length)
  assert.deepEqual(doc.model,before)
  change(doc,edit)
  const reopened=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.deepEqual(reopened.model,next)
  goTo(reopened,0)
  assert.deepEqual(reopened.model,before)
  assert.throws(()=>applyPreparation(before,{choices:[{ri:1,state:'Positive'}]}),/proposal/)
})
