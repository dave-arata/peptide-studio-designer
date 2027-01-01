import test from 'node:test'
import assert from 'node:assert/strict'
import {compatibleOutputs,splitPlan,sourceTrail,changedStages} from './campaign-flow.js'
import {safeImport} from './campaign-drafts.js'
const spec={id:'test',fields:[{kind:'int',key:'seed',label:'Seed',default:1,min:1,max:99}]}
const stage=(id,deps=[])=>({id,name:'Stage '+id,kind:'test',gate:'verified',depends:deps,params:{seed:1},target:'local',storageMB:2,computeHours:.5})
const plan={version:1,name:'Small test',computeHours:5,storageMB:50,targets:['local'],stages:[stage('s1'),stage('s2',['s1']),stage('s3',['s2']),stage('s4')]}

test('branch expands before submission, preserves file owner and optionally joins the new steps',()=>{
  const branched=splitPlan(plan,'s1',spec,'seed','1\n5\n8',true)
  assert.deepEqual(branched.ids,['s1','s5','s6'])
  assert.deepEqual(branched.plan.stages[3].depends,branched.ids)
  assert.deepEqual(branched.plan.stages.slice(0,3).map(s=>s.params.seed),[1,5,8])
  assert.deepEqual(branched.totals,[3,12])
  assert.equal(plan.stages.length,4)
  assert.deepEqual(sourceTrail(branched.plan.stages,'s3').map(s=>s.id),['s1','s5','s6','s2'])
  assert.equal(splitPlan(plan,'s1',spec,'$repeat',2).plan.stages[2].depends.length,1)
  assert.deepEqual(safeImport(branched.plan,[spec]),branched.plan)
})
test('bad split values, out of range limits and invalid rules stay out of the draft',()=>{
  for(const value of ['1\n1','1\n100','1.1\n2','2'])assert.throws(()=>splitPlan(plan,'s1',spec,'seed',value))
  assert.throws(()=>splitPlan(plan,'s1',spec,'$repeat','98'))
  for(const opts of [{maxParallel:0},{retryLimit:4},{reuseRun:'a/b'},{stages:[{...stage('s1'),condition:'never'}]}])
    assert.throws(()=>safeImport({...plan,...opts},[spec]))
})
test('revision highlights changed settings and downstream stages, unrelated tasks remain eligible',()=>{
  const revised=structuredClone(plan)
  revised.stages[0].name='New presentation label'
  revised.stages[1].params.seed=20
  assert.deepEqual([...changedStages(revised,plan)],['s2','s3'])
})
test('route filtering uses the task input mode and avoids inappropriate output types',()=>{
  const schema={tasks:{test:{outputs:{'compounds.csv':'descriptors','query.sma':'query','ligands.sdf':'ligands'}},
      consume:{rules:{input:{field:'mode','SDF':['ligands'],'*':['descriptors']}},inputs:{file:['molecule']}}},
      types:{ligands:'Ligands',descriptors:'Properties'}}
  const values=(key,mode)=>compatibleOutputs(schema,[stage('s1')],'consume',key,{mode}).map(x=>x[0])
  assert.deepEqual(values('input','SDF'),['@s1/ligands.sdf'])
  assert.deepEqual(values('input','Table'),['@s1/compounds.csv'])
  assert.deepEqual(values('file','SDF'),[])
})
