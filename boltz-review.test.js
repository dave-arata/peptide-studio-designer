import test from 'node:test'
import assert from 'node:assert/strict'
import {parameters,exportRows,checkedParameters,recoveryText} from './boltz-review.js'
import {defaultDirectTask,workspaceInputs,proteinSequence} from './complex-inputs.js'
import {buildPeptide} from './model.js'
import {parseAssays,split} from './assays.js'
import {evaluate,freeze,header as predictionHeader,predictions,resultCSV} from './evidence-model.js'

test('a workflow needs a sequence and ligand or a completed docking search',()=>{
  for(const platform of ['CPU','CUDA','Linux CPU via SSH','Linux GPU via SSH','Export Colab notebook',
      'Import Colab results','Import Chai-1 model','Import Boltz-2 model','other'])
    assert.throws(()=>parameters({platform}))
})
test('saved docking jobs require a valid ID, sample count and file for imports',()=>{
  const input={job:'a'.repeat(32),chain:'B',platform:'CPU'}
  assert.equal(parameters(input).physics,'With potentials')
  assert.equal(parameters({...input,platform:'Linux CPU via SSH'}).physics,'With potentials')
  assert.equal(parameters({...input,platform:'CUDA'}).physics,'With potentials')
  assert.equal(parameters({...input,physics:'With potentials'}).physics,'With potentials')
  for(const p of [{job:'no'},{chain:'chain abc'},{samples:0},{samples:6},{seed:0},{platform:'Import Chai-1 model'}])
    assert.throws(()=>parameters({...input,...p}))
  assert.equal(parameters({...input,platform:'Import Chai-1 model',prediction:'test.cif'}).chain,'B')
})
test('export keeps failures and the original Vina score',()=>{
  const validation={rows:[{code:'test',group:'new',arms:{plain:{status:'ok',hit:true},potentials:{status:'failed',hit:false}}}]}
  assert.match(exportRows({validation}).replaceAll('"',''),/potentials,failed/)
  const rankings={plain:{id:'job',chain:'A',poses:[{rank:3,seed:149,score:-6,overallRank:1,agreement:.5}]}}
  assert.match(exportRows({rankings}).replaceAll('"',''),/job,A,plain,1,149,3,-6,0.5/)
})


test('completed ranking export keeps every seed, failed models and extra metadata',()=>{
  const rows=[{code:'test',seed:72,count:1},{code:'next',seed:410,count:0,issue:'No poses',extra:'=2'}]
  const comparison={orders:'digest',rows}
  const raw=exportRows({comparison})
  assert.equal(raw,exportRows(comparison))
  assert.equal(raw.split('\r\n').length,4)
  assert.match(raw,/No poses/)
  assert.match(raw,/'=2/)
})
test('direct predictions are independent of docking and preserve explicit sampling across devices',()=>{
  const input={sequence:'>My protein\nGTAS\nQY',smiles:'CC(=O)O',chain:'A'}
  for(const platform of ['CPU','CUDA','Linux CPU via SSH','Linux GPU via SSH','Export Colab notebook']){
    const p=parameters({...input,platform})
    assert.deepEqual(p,{study:'Predict complex',platform,chain:'A',sequence:'GTASQY',smiles:'CC(=O)O',physics:'With potentials',seed:149,samples:1})
    assert.equal(parameters({...input,platform,physics:'Without potentials'}).physics,'Without potentials')
    assert.equal(parameters({...input,platform,physics:'With and without potentials'}).physics,'With and without potentials')
  }
  assert.throws(()=>parameters({...input,study:'Predict complex',job:'a'.repeat(32)}))
  assert.throws(()=>parameters({...input,ligandFile:'other.sdf'}))
  assert.throws(()=>parameters({...input,smiles:'C C'}))
  assert.throws(()=>parameters({...input,referenceProtein:'protein.pdb'}))
  assert.throws(()=>parameters({...input,platform:'Import Chai-1 model'}))
  assert.equal(parameters({...input,platform:'Import Chai-1 model',prediction:'saved.cif'}).prediction,'saved.cif')
  assert.equal(parameters({...input,referenceProtein:'a.pdb',referenceLigand:'b.mol'}).referenceLigand,'b.mol')
  for(const v of ['AA','PBTG','>one\nTGIF\n>two\nACDC','A'.repeat(5001)])assert.throws(()=>proteinSequence(v))
})
test('checked submissions carry canonical chemistry and omit the ligand path or raw block',()=>{
  const p=parameters({sequence:'ACGT',ligandFile:'a.sdf'})
  const preview={sequence:'ACGT',smiles:'CCCO'}
  const checked=checkedParameters(p,preview)
  assert.equal(checked.smiles,'CCCO')
  assert.ok(!('ligandFile'in checked))
  assert.throws(()=>checkedParameters(p,{...preview,sequence:'ACGS'}))
  assert.throws(()=>checkedParameters(p,{...preview,smiles:''}))
})
test('workspace keeps chain identity, flags gaps and never infers chemical graphs from a shape',()=>{
  const model=buildPeptide('GSWYGSWY')
  for(const r of model.residues.slice(4))r.chain='B'
  model.residues.push({hetero:true,atoms:[2,4],name:'LIG'})
  const project={model,options:{selected:5}}
  assert.equal(defaultDirectTask(project).chain,'B')
  assert.equal(defaultDirectTask(project).sequence,'GSWY')
  assert.equal(workspaceInputs(project).unverified,1)
  assert.ok(!defaultDirectTask(project).molBlock)
  model.residues[7].number=14
  assert.match(workspaceInputs(project).chains[1].warning,/gaps/)
  model.residues[7].stereo='D'
  assert.ok(!defaultDirectTask(project).sequence)
  assert.equal(workspaceInputs({preview:{},model}).chains.length,0)
  assert.equal(defaultDirectTask(null).physics,'With potentials')
})
test('reference review preserves the original decision and reports the distance above the cutoff',()=>{
  assert.match(recoveryText({rmsd:2.18,cutoff:2,recovered:false}),/missed by 0.18 Å/)
  assert.match(recoveryText({rmsd:2.0001,cutoff:2,recovered:false}),/missed by <0.005 Å/)
  assert.match(recoveryText({rmsd:2,cutoff:2,recovered:true}),/within cutoff/)
  assert.equal(recoveryText(null),'Unknown')
})
test('direct CSV keeps the submitted complex and reference test distinct',()=>{
  const report={direct:{sequence:'GTAS',smiles:'CC',chain:'A',models:{
    potentials:{tag:'complex_potentials',sha256:'abc',minDistance:2.4,clashes:0,contacts:6,reference:{rmsd:2.18,cutoff:2,recovered:false,transferClashes:2}},
    plain:{sha256:'def',warnings:['charge unknown']}}}}
  const data=exportRows(report)
  assert.match(data,/2\.18/)
  assert.match(data,/charge unknown/)
  assert.match(data,/Transferred_short_contacts/)
})
test('synthetic high confidence leaves a missed pose and an unmeasured affinity unchanged',async()=>{
  const reference={alignment:'All receptor Cα',rmsd:2.18,cutoff:2,recovered:false}
  const direct={sequence:'GTAS',smiles:'CC',chain:'A',models:{
    potentials:{confidence:0.99,reference},plain:{confidence:0.99}
  }}
  const exported=exportRows({direct})
  const [fields,miss,unknown]=exported.trim().split(/\r?\n/).map(line=>split(line,','))
  const selected=row=>['Confidence','Reference_ligand_RMSD_A','Cutoff_A','Recovered'].map(key=>row[fields.indexOf(key)])
  assert.deepEqual(selected(miss),['0.99','2.18','2','false'])
  assert.deepEqual(selected(unknown),['0.99','','',''])
  assert.match(recoveryText(reference),/missed by 0.18 Å/)
  assert.throws(()=>predictions(exported),/prediction template/)
  assert.throws(()=>parseAssays(exported),/required columns/)

  // A separate synthetic Kd prediction has no observed counterpart. Only the control was assayed.
  const panel=await freeze(predictionHeader+'\nGTAS-CC,Buffer A,Kd,Example,model,17,nM,ok,,synthetic')
  const report=await evaluate(panel,'series,condition,endpoint,replicate,value,unit,qualifier,limit,source\nControl,Buffer A,Kd,1,12,nM,,,synthetic')
  assert.equal(report.cases[0].reference,null)
  assert.equal(report.cases[0].error,null)
  assert.equal(report.summary[0].usable,0)
  assert.equal(report.summary[0].mae,null)
  assert.match(resultCSV(panel,report),/"held","No matching assay"/)
})
test('workspace ligand is taken from the verified molecular record without unrelated SD fields',()=>{
  const mol=['Acetate','     RDKit          2D','','  2  1  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.3000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0','  1  2  1  0','M  END',''].join('\n')
  const library=[{mol,fields:'arbitrary SD fields'}]
  const project={model:buildPeptide('GTAS'),docking:{library}}
  const p=defaultDirectTask(project)
  assert.equal(p.molBlock,mol)
  assert.equal(p.sequence,'GTAS')
  project.model.residues.push({name:'LIG',hetero:true,number:1,chain:'L',ligand:{name:'Selected',mol}})
  project.options={selected:4}
  const view=workspaceInputs(project)
  assert.equal(view.preferredLigand,0)
  assert.match(view.ligands[0].label,/Selected/)
  assert.equal(view.ligands.length,2)
})
