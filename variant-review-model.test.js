import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject,change} from './project.js'
import {reviewVariants,reviewCSV,compileRules,defaultRules} from './variant-review-model.js'

const peptide=sequence=>makeProject({kind:'sequence',sequence,shape:'helix'})
const pdb=id=>makeProject({kind:'pdb',text:readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8')})
const ref=doc=>({doc,chain:'A'})

test('motifs need connected residues and preserve the editable rule and its offset',async()=>{
  const d=peptide('NATNPSNG')
  const rules=[...defaultRules,{id:'local',name:'Test',pattern:'NX[ST]',enabled:true,offset:2}]
  const {sites}=await reviewVariants(d,null,{rules})
  assert.equal(sites[0].motifs[0].match,'NAT')
  assert.equal(sites[2].motifs[0].id,'local')
  assert.deepEqual(sites[3].motifs,[])
  assert.equal(sites[5].motifs[0].match,'NPS')
  assert.ok(sites.every(s=>s.bfactor==null))
  d.model.residues[1].segment=99
  assert.deepEqual((await reviewVariants(d)).sites[0].motifs,[])
  assert.throws(()=>compileRules([rules[0],rules[0]]),/distinct/)
  assert.throws(()=>compileRules([{...rules[0],pattern:'N.*?'}]),/letters/)
  assert.throws(()=>compileRules([{...rules[0],offset:3}]),/marker/)
})

test('homolog support excludes ambiguous repeats, the parent and duplicate references',async()=>{
  const p=peptide('MAAAK'),q=peptide('MAAK'),r=peptide('MAAAR')
  const a=await reviewVariants(p,null,{homologs:[ref(q),ref(r)]})
  assert.equal(a.alignments[0].eligible,2)
  assert.equal(a.alignments[0].coverage,2/5)
  assert.equal(a.sites[2].support,1)
  assert.equal(a.sites[4].conservation,0.5)
  assert.equal(a.sites[0].conservation,1)
  for(const homologs of [[ref(p)],[ref(q),ref(q)]]){
    await assert.rejects(reviewVariants(p,null,{homologs}),/independent/)
  }
})

test('a changed 1UBQ patch retains its member list and side-chain area in the exported table',async()=>{
  const p=pdb('1UBQ'),c=pdb('1UBQ')
  change(c,{action:'mutate',ri:43,letter:'S',rotamer:1})
  const report=await reviewVariants(p,c)
  const first=report.patches.find(g=>g.id==='P1'),site=report.sites.find(s=>s.ri===43)
  assert.ok(site.changed&&site.bfactor>0)
  assert.equal(site.patch,'P1')
  assert.equal(site.copyPatch,null)
  assert.ok(first.changed&&first.lost>=1)
  assert.equal(first.sites.length,9)
  assert.equal(first.area,first.sites.reduce((a,b)=>a+b.sideArea,0))
  assert.deepEqual(report.variants.map(v=>[v.ri,v.from,v.to]),[[43,'ILE','SER']])
  const [head,...rows]=reviewCSV(report).trim().replaceAll('"','').split(/\r?\n/).map(r=>r.split(','))
  const members=rows.filter(r=>r[0]==='patch_member'&&r[head.indexOf('patch')]==='P1')
  assert.deepEqual(members.map(r=>+r[head.indexOf('parent_index')]),first.sites.map(s=>s.ri))
  assert.equal(p.model.residues[43].name,'ILE')
})

test('bonded cysteines are excluded from candidate additions and no coordinates are edited',async()=>{
  const d=pdb('1FDL'),before=d.model.bonds.length
  const {pairs}=await reviewVariants(d,null,{chain:'H'})
  const existing=pairs.filter(p=>p.kind==='Removal')
  assert.equal(existing.length,2)
  const used=new Set(existing.flatMap(p=>[p.a,p.b]))
  const suggestions=pairs.filter(p=>p.kind==='Addition')
  assert.ok(suggestions.length)
  assert.ok(suggestions.every(p=>!used.has(p.a)&&!used.has(p.b)&&p.cb>=3&&p.cb<=4.6))
  assert.equal(d.model.bonds.length,before)
})

test('failed and held jobs preserve status without invented scores. Bad bounds and stale jobs fail',async()=>{
  const p=peptide('MKDT'),job={kind:'variants',revision:0,id:'scan',settings:{variants:[{ri:0,to:'VAL'}]}}
  for(const state of ['Failed','Held']){
    const a=await reviewVariants(p,null,{job:{...job,state,message:'test status'}})
    assert.equal(a.variants[0].state,state)
    assert.equal(a.variants[0].clashes,null)
    assert.match(reviewCSV(a),/test status/)
  }
  await assert.rejects(reviewVariants(p,null,{job:{...job,revision:1}}),/revision/)
  await assert.rejects(reviewVariants(p,null,{radius:1}),/distance/)
  await assert.rejects(reviewVariants(p,null,{signal:AbortSignal.abort()}),/abort/i)
})
