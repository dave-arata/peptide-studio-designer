import test from 'node:test'
import assert from 'node:assert/strict'
import {groupOf,visibleValues,valuesFor,eligibleOutputs,structureOptions,repairModel,routes,destinationFor,supportsFastest,submission} from './task-fields.js'

const project='Project models or imported PDB'
const prepared='Use a Studio preparation'
const dynamics={id:'md_dynamics',resource:'gpu',title:'Dynamics',fields:[
  {key:'chain',default:'',when:{peptide:'__pdb__'}},
  {key:'peptide',kind:'peptide',default:'',models:true,allowPdb:true,options:[]},
  {key:'source',default:project},
  {key:'previous',default:'',when:{source:[prepared,'Extend a Studio dynamics job']}},
  {key:'platform',default:'CUDA'},
  {key:'threads',default:1,when:{platform:'CPU'}},
  {key:'replicas',default:1},{key:'production_ns',default:5},{key:'interval',default:20},
  {key:'portable',default:true}
]}
const host=(id,types,auto=true)=>({id,name:id,types,gpu:'Example GPU',auto})
const data={models:['Example model'],structures:{'first.pdb':'First structure'},recent:['second.PDB','Example model','other'],canColab:true,
  devices:[host('local',['md_dynamics','inspect','design_numbering']),host('ssh',['md_dynamics','inspect'])]}
const ids=route=>route.choices.map(d=>d.id)
const settings={target:'auto',name:'Trial',hold:true,fastest:true}

test('generic families match the Scheduler categories',()=>{
  const categories=['inspect','md_dynamics','design_numbering','dock_vina','analysis_pocket','visual_viewer']
  assert.deepEqual(categories.map(groupOf),['Preparation','Simulation','Design','Docking','Analysis','Visualization'])
  assert.equal(groupOf('dock_prep_receptor'),'Preparation')
  assert.equal(groupOf('library_build'),'Design')
})

test('field visibility handles forward references, booleans and inactive parents',()=>{
  const spec={fields:[
    {key:'reference',when:{single:true},default:'previous'},
    {key:'single',when:{type:['one','two']},default:true},
    {key:'type',default:'all'}
  ]}
  assert.deepEqual(visibleValues(spec,valuesFor(spec)),{type:'all'})
  assert.deepEqual(visibleValues(spec,valuesFor(spec,{type:'two',single:false})),{type:'two',single:false})
  assert.deepEqual(visibleValues(spec,valuesFor(spec,{type:'one'})),{type:'one',single:true,reference:'previous'})
  const p=visibleValues(dynamics,valuesFor(dynamics,{peptide:'SITE.PDB',chain:'*',source:prepared,unknown:1}))
  assert.equal(p.chain,'*')
  assert.equal('unknown' in p,false)
  assert.equal('threads' in p,false)
  assert.equal('previous' in p,true)
})

test('protein picker accepts compatible recent entries, generic saved models and catalog aliases',()=>{
  const f=dynamics.fields[1]
  assert.deepEqual(structureOptions(data,dynamics,f,'').map(o=>o.value),['','second.PDB','Example model'])
  const options=structureOptions(data,{id:'analysis_contacts'},{...f,models:false},'third.pdb')
  assert.deepEqual(options.map(o=>o.value),['second.PDB','first.pdb','third.pdb'])
  assert.equal(options[1].label,'First structure')
  const saved={repairedModels:{'123456789abc':'Example model'}}
  assert.equal(repairModel(saved,dynamics,'sample-123456789abc.PDB'),'Example model')
  assert.equal(repairModel(saved,{id:'inspect'},'sample-123456789abc.PDB'),null)
})

test('previous folders offer compatible systems, trajectories and ready libraries',()=>{
  const outputs=[{folder:'prep',kind:'md_prepare'},{folder:'run',kind:'md_dynamics'},{folder:'ligands',kind:'dock_prep_ligand',library:'ligands/ready'}]
  const paths=field=>eligibleOutputs(outputs,field).map(o=>o.value)
  assert.deepEqual(paths('previous'),['prep','run'])
  assert.deepEqual(paths('second_folder'),['run'])
  assert.deepEqual(paths('library'),['ligands/ready'])
  assert.deepEqual(paths('unrelated'),[])
})

test('placement respects cloud support, computer eligibility, archived and native restrictions',()=>{
  const p=valuesFor(dynamics,{peptide:'Sample.pdb'})
  const gpu=routes(data,dynamics,p)
  assert.deepEqual(ids(gpu),['auto','local','ssh'])
  assert.equal(destinationFor(gpu,'').id,'auto')
  assert.equal(destinationFor(gpu,'disabled'),undefined)
  const cuda=routes(data,dynamics,{...p,source:prepared})
  assert.ok(ids(cuda).includes('colab'))
  const cpu=routes(data,dynamics,{...p,source:prepared,platform:'CPU'})
  assert.equal(destinationFor(cpu,'colab'),undefined)
  assert.equal(destinationFor(cpu,'').id,'local')
  assert.deepEqual(ids(routes(data,dynamics,{...p,source:'Continue archived run'})),['local'])
  assert.deepEqual(ids(routes(data,{id:'design_numbering',resource:'cpu'},{})),['local'])
  assert.equal(ids(routes({...data,canColab:false},dynamics,{...p,source:prepared})).includes('colab'),false)
  assert.equal(supportsFastest(dynamics,{...p,source:'Extend a Studio dynamics job'},'auto'),false)
  assert.equal(supportsFastest(dynamics,p,'auto'),true)
})

test('submission preserves the intended task identity while discarding hidden and stale values',()=>{
  const p=valuesFor(dynamics,{peptide:'Example model',chain:'*',previous:'old'})
  const queued=submission(dynamics,p,settings)
  assert.equal(queued.edit,'')
  assert.equal(queued.fastest,true)
  assert.equal('previous' in queued.params,false)
  assert.equal('chain' in queued.params,false)
  const edited=submission(dynamics,{...p,platform:'CPU'},{...settings,edit:'existing',target:'ssh'})
  assert.equal(edited.edit,'existing')
  assert.equal(edited.fastest,false)
  assert.equal(edited.params.threads,1)
  assert.throws(()=>submission(dynamics,p,{...settings,target:''}),/computer/)
})

test('cloud submissions are held, portable and limited to compatible T4 parameters',()=>{
  const p=valuesFor(dynamics,{peptide:'Example model',portable:false})
  const launch=patch=>submission(dynamics,{...p,...patch},{...settings,target:'colab',hold:false})
  assert.equal(launch({}).hold,true)
  assert.equal(launch({}).params.portable,true)
  for(const patch of [{replicas:2},{interval:10},{production_ns:26}])assert.throws(()=>launch(patch),/free T4/)
})

test('complex prediction takes direct inputs and retains physics when the source changes',()=>{
  const fields=['study','sequence','smiles','ligandFile','molBlock','platform','physics','referenceProtein','referenceLigand']
    .map(key=>({key,default:''}))
  fields.push({key:'job',when:{study:'Rank saved Vina poses'}})
  const spec={id:'analysis_boltz',title:'Boltz-2',fields}
  const p=valuesFor(spec,{study:'Predict complex',sequence:'PEPTIDE',smiles:'CCO',physics:'With potentials',platform:'CPU',job:'ignored'})
  const payload=patch=>submission(spec,{...p,...patch},{name:'',target:'local'}).params
  assert.equal(payload({platform:'CUDA'}).physics,'With potentials')
  assert.equal(payload({}).job,undefined)
  assert.throws(()=>payload({sequence:'A_B'}),/amino acids/)
  assert.throws(()=>payload({smiles:''}),/one ligand/)
  assert.throws(()=>payload({ligandFile:'input.sdf'}),/one ligand/)
  assert.throws(()=>payload({referenceProtein:'protein.pdb'}),/reference files/)
  assert.equal(payload({study:'Rank saved Vina poses',sequence:''}).job,'ignored')
})
