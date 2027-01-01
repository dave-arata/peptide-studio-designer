import test from 'node:test'
import assert from 'node:assert/strict'
import {groupInput,groupText,fragmentInput,copyText,reviewCSV,pairCSV,makeReport,siteCatalog} from './fragment-review-model.js'
import {organizeTools,matchRows,commandRows} from './workspace-tools.js'
import {makeProject} from './project.js'
import {saveRecord} from './workspace-chemistry.js'

test('Review requires bounded inputs, explicit core order and original rows',()=>{
  const records=groupText('id,name,smiles\nL,First,CC\nR,Second,CCC\n')
  records[0].extra='irrelevant'
  const group=groupInput(records,' CC\n C ')
  assert.deepEqual(group.cores,['CC','C'])
  assert.equal(group.records[1].text,'CCC')
  assert.equal(group.records[0].extra,undefined)
  assert.throws(()=>groupInput(records,'C\nC'))
  assert.throws(()=>groupInput(Array(33).fill(records[0]),'C'))
  assert.throws(()=>groupInput(records,''))
})
test('Attachments bind to a specific cut list and source, stale previews cannot be exported to the editor',()=>{
  const previous={method:'manual',cuts:[2,3],pieces:[{},{}],joined:{smiles:'CCC'},sourceKey:'abc'}
  const draft=['C[*:1]','[*:1]CC']
  const request=fragmentInput('CCC','manual',[2,3],previous,draft)
  assert.equal(request.sourceKey,'abc')
  assert.throws(()=>fragmentInput('CCC','manual',[3,2],previous,draft))
  assert.throws(()=>fragmentInput('CCC','manual',[1,1]))
  assert.throws(()=>fragmentInput('CCC','manual',[2,3],previous,['C[*:1]','']))
  assert.equal(copyText(previous),'')
  previous.joined.verified=true
  assert.equal(copyText(previous),'CCC')
  const report=makeReport(request,{...previous,svg:'unused',pieces:[{svg:'unused'}]},'x')
  assert.ok(!JSON.stringify(report).includes('unused'))
})
test('R-group reports include rejected rows, guard cells and number display positions from 1',()=>{
  const a={id:'x',name:'=1',coreIndex:0,status:'matched',coreMatches:[0],groups:{R1:'Cl[*:1]'},verified:true,rebuilt:'CCl'}
  const b={...a,id:'y',name:'B',groups:{R1:'F[*:1]'},rebuilt:'CF'}
  const d={rdkit:'test',labels:['R1'],rows:[a,b,{id:'z',status:'invalid',reason:'bad',rebuilt:'C'}],
    pairs:[{left:0,right:1,label:'R1',leftAtoms:[0,3],rightAtoms:[0]}]}
  assert.equal(copyText(d,2),'')
  assert.equal(copyText(d,1),'CF')
  assert.match(reviewCSV(d),/'=1/)
  assert.match(reviewCSV(d),/invalid/)
  assert.match(pairCSV(d),/"1 4"/)
})
test('Site catalogs preserve single-ended labels and row provenance while excluding other cores',()=>{
  const core='C([*:1])C[*:2]',groups={R1:'F[*:1]',R2:'Cl[*:2]'}
  const a={verified:true,core,groups}
  const rows=[a,{...a,core:'wrong'},a]
  const out=siteCatalog({rows},core)
  assert.match(out,/row3-R1/)
  assert.doesNotMatch(out,/row2/)
  assert.equal(siteCatalog({rows:[{...a,groups:{...groups,R2:'[*:2]CC[*:1]'}}]},core),null)
  assert.equal(siteCatalog({rows:[{...a,verified:false}]},core),null)
})
test('Command search and file export cover both local editors',async()=>{
  const d=makeProject({kind:'sequence',sequence:'ASG',shape:'extended'})
  const rows=commandRows({fileMenu:[],toolsMenu:organizeTools([])},{tools:[],recommended:[]},d)
  for(const [term,command] of [['Molzip','fragments'],['rsmi','reactionReview']])
    assert.ok(matchRows(rows,term).some(r=>r.id===command))
  for(const ext of ['rxn','rdf','rsmi','smarts']){
    const saved=await saveRecord({write:(...a)=>a},'selected.'+ext,'test')
    assert.deepEqual(saved,[ext,'selected','test',null])
  }
})
