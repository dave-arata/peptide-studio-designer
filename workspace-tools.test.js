import {test} from 'node:test'
import assert from 'node:assert/strict'
import {organizeTools,commandRows,scopeLabel,matchRows,unavailable} from './workspace-tools.js'
import {localPresets,presetInput,settingsOnly} from './task-presets.js'
import {preparationChecks} from './inspection-model.js'
import {makeProject} from './project.js'
import {saveRecord,editorInput,addLibraryCopy} from './workspace-chemistry.js'

const project=()=>makeProject({kind:'sequence',sequence:'MAG',shape:'extended'},{name:'Test'})
test('Command search covers categories, shortcuts, context and alternative spellings',()=>{
  const d=project()
  const menus={toolsMenu:organizeTools([['recoveryReview','Recovery'],['novel','Other'],null,['boltzReview','Predict complex']]),fileMenu:[['save','Save'],['newMolecule','Draw']]}
  const rows=commandRows(menus,{tools:[{id:'contacts5',label:'Shell',description:'5 Å'}],recommended:['contacts5']},d)
  assert.equal(rows[0].id,'contacts5')
  for(const [query,id] of [['neighbours','contacts5'],['Ctrl+S','save'],['SMILES','newMolecule'],['crystal symmetry','cifReview'],['physics','boltzReview'],['other tools','novel']])
    assert.equal(matchRows(rows,query).filter(r=>!r.why)[0].id,id)
  assert.equal(matchRows(rows,'','Examples & validation')[0].id,'recoveryReview')
  assert.ok(matchRows(rows,'','File').some(row=>row.id==='save'&&row.shortcut==='Ctrl+S'))
  assert.ok(matchRows(rows,'','File').some(row=>row.id==='newMolecule'))
  assert.equal(matchRows(rows,'','File').filter(row=>row.id==='cifReview').length,1)
  assert.equal(rows.filter(r=>r.id==='newMolecule').length,1)
  assert.match(unavailable('chemEditor',d),/ligand/)
  d.options.marked=[0,1]
  assert.match(scopeLabel(d),/r0.*Chain A.*2 selected/)
  d.preview={}
  assert.match(unavailable('cifReview',d),/preview/)
})
test('Presets keep numeric choices, never reuse paths, peptide identifiers or hidden files',()=>{
  const values={scale:'4',kind:'A',enabled:false,file:'private.csv',peptide:'sequence',note:'notes',target:'cloud'}
  const spec={id:'test',fields:[
    {key:'kind',kind:'choice',options:['A','B']},{key:'scale',kind:'int',min:1,max:9},
    {key:'enabled',kind:'bool'},{key:'peptide',kind:'peptide'},{key:'file',kind:'file'},{key:'note',kind:'text'}]}
  const store={getItem:()=>store.stored,setItem:(_,v)=>{store.stored=v}}
  localPresets(store,spec,{name:'My settings',values})
  assert.deepEqual(localPresets(store,spec)[0].settings,{kind:'A',scale:4,enabled:false})
  assert.doesNotMatch(store.stored,/private|cloud|sequence|notes/)
  assert.deepEqual(settingsOnly(spec,{kind:'invalid',enabled:'true',scale:10}),{})
  assert.equal(presetInput(spec,values,{file:'new'}).file,'private.csv')
  assert.deepEqual(localPresets(store,spec,{name:'My settings',remove:true}),[])
})
test('Preparation review labels uncertain sites and never mutates the input',()=>{
  const d=project(),m=structuredClone(d.model)
  m.residues[2].number=8
  m.atoms[0].altloc='A'
  m.atoms[0].occupancy=0
  m.residues[1].hetero=true
  m.atoms[m.residues[1].atoms[0]].element='ZN'
  const before=JSON.stringify(m),items=preparationChecks(m)
  assert.deepEqual(new Set(items.map(r=>r.ri)),new Set([0,1,2]))
  assert.match(items.map(x=>x.reason).join(' '),/Alternate.*Zero occupancy.*Metal.*Numbering gap/)
  assert.equal(before,JSON.stringify(m))
})
test('Unusable ligand input and forbidden export suffixes leave source untouched',()=>{
  const d=project()
  assert.throws(()=>editorInput(d),/ligand/)
  assert.throws(()=>addLibraryCopy(d,'bad','x'),/V2000/)
  assert.throws(()=>saveRecord({},'record.exe','bad'),/format/)
  assert.equal(d.docking.library.length,0)
  assert.equal(d.cursor,0)
  assert.deepEqual(saveRecord({write:(...args)=>args},'model.cif','data_1'),['cif','model','data_1',null])
})
