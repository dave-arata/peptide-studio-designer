import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {prepareTemplate,exportTemplate,inspectTemplate,bindTemplate} from './campaign-portable.js'
import shared from './campaign-portable.cjs'
import {comparisonExample} from './campaign-drafts.js'

const {createPortable,encode,decode,materialize}=shared
const types=[{id:'inspect',title:'Inspect structure',fields:[
  {key:'peptide',kind:'peptide',label:'Structure',allowPdb:true},
  {key:'positions',kind:'text',label:'Positions'},
  {key:'radius',kind:'float',label:'Radius',min:1,max:40}
]}]
async function setup(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'peptide-portable-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const source=path.join(root,'test.pdb')
  await fs.writeFile(source,'HEADER    SYNTHETIC\nEND\n')
  const plan=comparisonExample(root)
  plan.name='Do not share this title'
  for(const s of plan.stages){
    s.name='Do not share'
    s.params.peptide=source
    s.params.positions='Do not share'
    s.target='externalAccount'
  }
  plan.targets=['externalAccount']
  plan.reuseRun='private'
  return {root,source,plan}
}
test('named copies remove original paths, aliases, run identities and free text, then remap controls',async t=>{
  const {plan}=await setup(t)
  const model=prepareTemplate(plan,types)
  const file=model.fields.find(item=>item.field.kind==='peptide')
  assert.equal(file.uses.length,2)
  const radius=model.fields.find(item=>item.field.key==='radius')
  radius.ask=true
  radius.name='Distance'
  const data=exportTemplate(model)
  assert.doesNotMatch(await encode(data),/Do not share|externalAccount|test\.pdb|reuseRun/)
  const copy=inspectTemplate(decode(JSON.parse(await encode(data))).manifest,types)
  const values=new Map(copy.fields.map(f=>[f.id,f.id===file.id?'new.pdb':f.id===radius.id?'7':'1']))
  const devices=new Map([['device1','local']])
  assert.throws(()=>bindTemplate(copy,types,new Map(),devices),/Provide an input/)
  const result=bindTemplate(copy,types,values,devices)
  assert.equal(result.stages[0].params.radius,7)
  assert.equal(result.stages[1].params.radius,4)
  assert.ok(result.stages.every(s=>s.target==='local'&&s.params.peptide==='new.pdb'))
  values.set(radius.id,800)
  assert.throws(()=>bindTemplate(copy,types,values,devices),/numeric limits/)
  assert.equal(plan.stages[0].target,'externalAccount')
})
test('bundles reject corrupt bytes, forged fields, external paths and traversal before extraction',async t=>{
  const {plan,root}=await setup(t)
  const model=prepareTemplate(plan,types)
  model.fields[0].attach=true
  const packed=await encode(exportTemplate(model))
  const bad=JSON.parse(packed)
  bad.payload.i1='QQ=='
  assert.throws(()=>decode(bad),/SHA-256/)
  const edited=JSON.parse(packed)
  edited.manifest.plan.name='Changed'
  assert.throws(()=>decode(edited),/manifest/)
  edited.manifest.files[0].ext='../sample.pdb'
  edited.sha256=createHash('sha256').update(JSON.stringify(edited.manifest)).digest('hex')
  assert.throws(()=>decode(edited),/Invalid bundled file/)
  const imported=decode(JSON.parse(packed))
  imported.manifest.plan.stages[0].params.peptide='/somewhere/else.pdb'
  assert.throws(()=>inspectTemplate(imported.manifest,types),/relative output/)
  assert.deepEqual(await fs.readdir(root),['test.pdb'])
  const dst=await materialize(root,imported,['i1'])
  assert.equal(await fs.readFile(dst.i1,'utf8'),'HEADER    SYNTHETIC\nEND\n')
})
test('legacy import never probes original paths and repairs dependencies in reusable templates',async t=>{
  const {plan,source}=await setup(t)
  await fs.unlink(source)
  plan.stages[0].id='legacy'
  plan.stages[1].depends=['legacy']
  plan.stages[1].params.peptide='@legacy/output.pdb'
  const legacy=inspectTemplate({legacy:true,plan},types)
  assert.equal(legacy.fields.length,1)
  assert.ok(!legacy.plan.reuseRun)
  const model=prepareTemplate(plan,types)
  assert.equal(model.plan.stages[1].params.peptide,'@s1/output.pdb')
  assert.deepEqual(model.plan.stages[1].depends,['s1'])
  assert.doesNotMatch(await encode(exportTemplate(model)),/test\.pdb/)
  model.fields[0].attach=true
  await assert.rejects(encode(exportTemplate(model)),/ENOENT/)
  model.fields[0].source=path.join(path.dirname(source),'private-key.pdb')
  await assert.rejects(encode(exportTemplate(model)),/private data/)
  plan.stages[1].params.peptide='@legacy/../../hijack'
  assert.throws(()=>prepareTemplate(plan,types),/relative output/)
})
test('open only verifies data, cancel invalidates token, restore copies attachments exactly once',async t=>{
  const {plan,root}=await setup(t)
  const model=prepareTemplate(plan,types)
  model.fields[0].attach=true
  const file=path.join(root,'sample.psbundle')
  const dialog={showOpenDialog:async()=>({filePaths:[file]}),showSaveDialog:async()=>({filePath:file}),showMessageBox:async()=>({response:1})}
  const go=createPortable({window:()=>null,dialog,userData:root,writeSafe:fs.writeFile})
  assert.ok(await go('save',exportTemplate(model)))
  const review=await go('open')
  assert.equal(review.payload,undefined)
  await go('release',{token:review.token})
  await assert.rejects(go('restore',{token:review.token,ids:['i1']}),/expired/)
  assert.equal((await fs.readdir(root)).length,2)
  const {token}=await go('open')
  const restore=go('restore',{token,ids:['i1']})
  await assert.rejects(go('restore',{token,ids:['i1']}),/expired/)
  const copy=await restore
  assert.equal(path.extname(copy.i1),'.pdb')
  await assert.rejects(go('restore',{token,ids:['i1']}),/expired/)
})
test('campaign limits and branch rules survive export while old run references never do',async t=>{
  const {plan}=await setup(t)
  plan.maxParallel=2
  plan.retryLimit=1
  plan.stages[1].condition='join'
  const encoded=await encode(exportTemplate(prepareTemplate(plan,types)))
  const model=inspectTemplate(decode(JSON.parse(encoded)).manifest,types)
  assert.equal(model.plan.maxParallel,2)
  assert.equal(model.plan.retryLimit,1)
  assert.equal(model.plan.stages[1].condition,'join')
  assert.equal(model.plan.reuseRun,undefined)
})
