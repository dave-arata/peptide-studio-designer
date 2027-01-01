import test from 'node:test'
import assert from 'node:assert/strict'
import {changedElsewhere,comparisonExample,describeLink,linkFor,recoverDraft,safeImport} from './campaign-drafts.js'
import {blank} from './campaign-plan.js'
const types=[{id:'inspect',fields:['peptide','positions','radius'].map(key=>({key}))}]
const example=()=>comparisonExample('C:/local/')
const chart={id:'a',code:'Example',sites:[{id:'0',gene:'TEST',label:'Site',specimen:'A',date:'2026-12-01'}],notes:'private'}

test('local structure comparison has separate CPU stages and no absolute path from another workspace',()=>{
  const plan=example()
  assert.deepEqual(safeImport(plan,types),plan)
  assert.deepEqual(plan.targets,['local'])
  assert.deepEqual(plan.stages.map(s=>s.params.peptide),['C:/local/molecule-examples/1CRN.pdb','C:/local/molecule-examples/1UBQ.pdb'])
  assert.ok(plan.stages.every(s=>s.target==='local'&&!s.depends.length&&s.gate==='verified'&&s.params.radius===4&&s.params.positions==='5'))
})

test('chart links are separate, explicit and do not follow the newly chosen patient',()=>{
  const scope=linkFor(chart,2,chart.sites[0])
  assert.deepEqual(scope,{chart:'a',revision:2,site:'0',specimen:'A',date:'2026-12-01'})
  assert.equal(describeLink(null,chart,2),'Unlinked research')
  assert.match(describeLink(scope,chart,2),/Example · A · 2026-12-01 · Site · TEST/)
  assert.equal(describeLink(scope,{...chart,id:'b'},2),'Linked to a different chart')
  assert.match(describeLink(scope,chart,3),/review link/)
  assert.match(describeLink(scope,{...chart,sites:[]},2),/review link/)
  assert.equal(describeLink(linkFor(chart,2,null,'A'),chart,2),'Example · A')
  assert.throws(()=>linkFor(chart,2,null,'B'))
  assert.throws(()=>linkFor(chart,2,{id:'unknown'}))
  assert.throws(()=>linkFor(undefined))
  const plan=example()
  const restored=recoverDraft({plan,link:scope},types,[])
  assert.deepEqual(restored.link,scope)
  assert.deepEqual(restored.plan,plan)
  assert.ok(!JSON.stringify(restored.plan).includes('private'))
})

test('restoring a changed or missing draft detaches it from the earlier saved version',()=>{
  const input={plan:example(),draft:'draft',updated:4,dirty:true,selected:'s2'}
  assert.equal(changedElsewhere({updated:4},4),false)
  assert.equal(changedElsewhere({updated:5},4),true)
  assert.equal(changedElsewhere(null,4),true)
  const expected=recoverDraft(input,types,[{id:'draft',updated:4}])
  assert.equal(expected.draft,'draft')
  assert.equal(expected.selected,'s2')
  for(const drafts of [[],[{id:'draft',updated:5}]]){
    const recovered=recoverDraft(input,types,drafts)
    assert.equal(recovered.draft,'')
    assert.equal(recovered.updated,null)
    assert.equal(recovered.conflict,true)
    assert.equal(recovered.dirty,true)
    assert.match(recovered.plan.name,/recovered/)
    assert.equal(recovered.selected,'s2')
    assert.equal(input.plan.name,'Compare two structures')
  }
})
test('a draft interrupted mid-entry keeps its stage edits but cannot bypass final validation',()=>{
  const plan=example()
  plan.name=''
  plan.stages[0].computeHours=0
  const recovered=recoverDraft({dirty:true,plan,selected:'removed'},types,[])
  assert.deepEqual(recovered.plan,plan)
  assert.equal(recovered.selected,'s1')
  assert.throws(()=>safeImport(recovered.plan,types))
  assert.equal(recoverDraft(null,types,[]),null)
  assert.deepEqual(recoverDraft({plan:blank()},types,[]).plan,blank())
})

test('import warns about unsupported fields or dependencies without altering source settings',()=>{
  const plan=example()
  assert.throws(()=>safeImport({...plan,scope:linkFor(chart,1,null)},types),/Unsupported campaign fields/)
  assert.throws(()=>safeImport(plan,[]),/unavailable task/)
  plan.stages[0].params.unknown='new field'
  assert.throws(()=>safeImport(plan,types),/unknown/)
  assert.equal(plan.stages[0].params.unknown,'new field')
  delete plan.stages[0].params.unknown
  plan.stages[0].depends=['s2']
  plan.stages[1].depends=['s1']
  assert.throws(()=>safeImport(plan,types),/circular/)
})
