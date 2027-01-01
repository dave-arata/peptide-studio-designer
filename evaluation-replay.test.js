import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {auditCSV} from './evaluation-plan.js'
import {openAudit} from './evaluation-replay.js'
import {synthetic,job,sha} from './evaluation-example.mjs'
import {readFileSync} from 'node:fs'

test('shipped audit example is reproducible',async()=>{
  const file=readFileSync(new URL('./examples/paired-review.psaudit',import.meta.url),'utf8')
  assert.equal(file,(await synthetic()).text)
})

function totals(result){
  assert.equal(result.gained,2)
  assert.equal(result.lost,1)
  assert.equal(result.pending,1)
  for(const [arm,hits,lo,hi] of [['plain',1,.030053369748,.563502822186],['potentials',2,.096771411106,.700006684862]]){
    const s=result.stats[arm]
    assert.equal(s.hits,hits)
    assert.equal(s.n,6)
    assert.ok(Math.abs(s.interval[0]-lo)<1e-10&&Math.abs(s.interval[1]-hi)<1e-10)
  }
}

test('portable replay retains all planned outcomes without copying local errors or raw inputs',async()=>{
  const {plan,report,text}=await synthetic()
  assert.doesNotMatch(JSON.parse(text).payload,/private-fixture|input-42|worker exception|PRIVATESEQUENCE|"CCO"/)
  const opened=await openAudit(text)
  assert.equal(opened.sha256,JSON.parse(text).sha256)
  assert.deepEqual(opened.plan,plan)
  assert.equal(opened.report.sha256,plan.sha256)
  totals(report)
  totals(opened.report)
  assert.deepEqual(opened.report.rows.map(r=>r.code),['border','absentArm','badArm','missing','changed','retry'])
  const [border,absent,bad,missing,changed,retry]=opened.report.rows
  assert.equal(border.plain.rmsd,2.00001)
  assert.equal(border.plain.hit,false)
  assert.equal(border.potentials.hit,true)
  assert.equal(border.potentials.rmsd,2)
  assert.equal(absent.potentials.hit,false)
  assert.equal(absent.potentials.seconds,15.25)
  assert.equal(absent.potentials.peakRSSBytes,1024)
  assert.equal(bad.plain.status,'Invalid model or measurement')
  assert.equal(missing.state,'Not submitted')
  assert.equal(changed.state,'Unverified')
  assert.equal(retry.state,'Failed')
  assert.equal(retry.id,job(6))
  assert.deepEqual(retry.attempts.map(a=>a.id),[job(6),job(7)])
  const csv=auditCSV(opened.plan,opened.report)
  assert.match(csv,/Invalid ligand/)
  assert.ok(csv.includes(job(7)+' Complete'))
  assert.doesNotMatch(csv,/private-fixture|worker exception/)
})

// Even a freshly checksummed envelope must satisfy the original plan,
// per-attempt order, measurement invariants and recomputed summary.
function edits(text){
  const envelope=JSON.parse(text)
  function rehash(edit){
    const copy=JSON.parse(envelope.payload)
    edit(copy)
    const payload=JSON.stringify(copy)
    return JSON.stringify({...envelope,sha256:sha(payload),payload})
  }
  return {
    checksum:JSON.stringify({...envelope,payload:envelope.payload+' '}),
    cutoff:rehash(x=>{x.plan.protocol.rules.cutoff=3}),
    omitted:rehash(x=>x.rows.splice(3,1)),
    duplicate:rehash(x=>{x.rows[1]=x.rows[0]}),
    promotion:rehash(x=>{x.rows[5].id=job(7)}),
    reorder:rehash(x=>x.rows[5].attempts.reverse()),
    measurement:rehash(x=>{x.rows[0].plain.rmsd=1.99}),
    contacts:rehash(x=>{x.rows[0].plain.retained=20}),
    hit:rehash(x=>{x.rows[0].potentials.hit=false}),
    count:rehash(x=>{x.summary.stats.plain.hits++}),
    interval:rehash(x=>{x.summary.stats.potentials.interval[0]=0}),
    pending:rehash(x=>{x.summary.pending=0})
  }
}

test('replay rejects changed plan, case order, measurements, attempts, flags and rates',async()=>{
  const {text}=await synthetic()
  for(const [name,raw] of Object.entries(edits(text)))await assert.rejects(openAudit(raw),name)
})

test('independent Python verifier reproduces the paired summary and rejects edited files',async t=>{
  const {plan,text}=await synthetic()
  const dir=mkdtempSync(join(tmpdir(),'ps evaluation test '))
  const file=join(dir,'synthetic study.psaudit')
  t.after(()=>{unlinkSync(file);rmdirSync(dir)})
  const verify=raw=>{
    writeFileSync(file,raw,'utf8')
    const script=fileURLToPath(new URL('./verify_evaluation.py',import.meta.url))
    return spawnSync('python',['-B',script,file,'--json'],{encoding:'utf8',windowsHide:true,timeout:15000})
  }
  const result=verify(text)
  if(result.error?.code==='ENOENT')return t.skip('Python unavailable')
  assert.ifError(result.error)
  assert.equal(result.status,0,result.stderr||result.stdout)
  const cli=JSON.parse(result.stdout)
  assert.equal(cli.verified,true)
  assert.equal(cli.sha256,plan.sha256)
  assert.equal(cli.auditSha256,JSON.parse(text).sha256)
  assert.deepEqual(cli.excluded,['excluded'])
  assert.deepEqual(cli.missing,['missing'])
  assert.deepEqual(cli.unverified,['changed'])
  assert.equal(cli.retries,1)
  totals(cli)
  for(const [name,raw] of Object.entries(edits(text))){
    const checked=verify(raw)
    assert.ifError(checked.error)
    assert.equal(checked.status,1,name+' was not rejected cleanly')
  }
})
