// Offline acceptance exercise for K46/K49/K50. The receiver starts a new Node
// process with only the portable JSON on stdin. No chart, app profile or queue.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import * as assay from './assay-series-model.js'
import {linkSearch,searchHistory,addSearch,removeSearch,SEARCH_LIMIT} from './assay-series-search.js'

const python=process.env.PS_ASSAY_PYTHON||fileURLToPath(new URL(
  process.platform==='win32'?'../.dockenv/Scripts/python.exe':'../.dockenv/bin/python',import.meta.url))
const local={skip:!process.env.PS_ASSAY_PYTHON&&!existsSync(python)&&'Set PS_ASSAY_PYTHON to a local RDKit interpreter.'}
const engine=fileURLToPath(new URL('./compute-engine/',import.meta.url))
const worker=String.raw`
import contextlib, io, json, sys, tempfile
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import studio_series as series
request=json.load(sys.stdin)
if 'queryOnly' in request:
    with tempfile.TemporaryDirectory() as folder:
        root=Path(folder)
        src=root/'chemistry.csv'
        src.write_text('id,smiles\nPRIVATE-SOURCE-1,Cc1ccccc1\nPRIVATE-SOURCE-2,CCO\n',encoding='utf8')
        with contextlib.redirect_stdout(io.StringIO()):
            series.run(series.KIND,dict(file=str(src),mode='substructure',query=request['queryOnly'],
                descriptors=['MolWt','TPSA'],filters=[dict(name='MolWt',min=50,max=200)]),root/'out')
        result=[(root/'out'/name).read_bytes().decode('utf8') for name in ('summary.json','results.csv')]
else:
    result=series.handle(request)
print(json.dumps(result))
`
const commandOptions={windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024}
const request=params=>JSON.parse(execFileSync(python,['-I','-B','-X','utf8','-c',worker,engine],
  {...commandOptions,input:JSON.stringify(params)}))
const digest=text=>createHash('sha256').update(text).digest('hex')

// Compare observable data, independent of how display aliases are assigned.
function evidence(api,data,group,options){
  const points=api.summarize(data,group).map(({mol,nM,rows})=>[
    mol.id,mol.smiles,mol.properties[options.property],Math.log10(nM),rows.map(r=>r.row)
  ])
  return {
    observations:api.joined(data).map(r=>[r.row,r.qualifier,r.nM,r.excluded,r.mol?.id??null]),
    points,matrix:data.matrix,descriptorVersions:data.descriptors,invalid:data.failures,
    metrics:api.evaluate(data,group,options).metrics,
    split:data.rows.map(r=>r.split),results:api.resultsOnlyCSV(data,group,options)
  }
}
function receive(text){
  const receiver=`
    import fs from 'node:fs'
    const api=await import(process.argv[1])
    const {data,group,options}=await api.restoreAssay(fs.readFileSync(0,'utf8'))
    const result=(${evidence.toString()})(api,data,group,options)
    process.stdout.write(JSON.stringify(result))
  `
  return JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',receiver,
    new URL('./assay-series-model.js',import.meta.url).href],{...commandOptions,input:text}))
}

test('A separate offline reviewer reproduces the inclusions, plots, scores and search mapping from redacted JSON',local,async()=>{
  const query='[#6]1:[#6]:[#6]:[#6]:[#6]:[#6]:1'
  const source=assay.exampleCSV.replaceAll('buffer X','PRIVATE-CONDITION')
    .replaceAll('plate 4','PRIVATE-PLATE').replaceAll('T1','PRIVATE-TARGET').replaceAll('F1','PRIVATE-FAMILY')
    .replaceAll('\nF,','\nPRIVATE-AMBIGUOUS,')
  let bits
  const data=await assay.prepareAssay(source,params=>{
    assert.doesNotMatch(JSON.stringify(params),/PRIVATE-/)
    const result=request(params)
    bits=result.rows.map(r=>new Set(r.bits))
    return result
  })
  data.synthetic=true
  const group=assay.joined(data)[0].group
  const settings={...assay.defaults,threshold:100,alpha:12,fraction:.25}
  // Verify the fingerprint matrix independently from the worker's set bits.
  for(const [i,a] of bits.entries())for(const [j,b] of bits.entries()){
    const shared=[...a].filter(bit=>b.has(bit)).length
    assert.ok(Math.abs(data.matrix[i][j]-shared/(a.size+b.size-shared))<1e-12)
  }
  const [summary,results]=request({queryOnly:query})
  await assert.rejects(linkSearch(data.molecules,summary,results+' '),/checksum/)
  data.search=await linkSearch(data.molecules,summary,results)
  assert.equal(data.search.matches.length,1)
  assert.deepEqual([...data.search.matches[0].atoms].sort(),[1,2,3,4,5,6])
  const text=await assay.packageAssay(data,group,settings,false)
  assert.doesNotMatch(text,/PRIVATE-|V2000|<svg/)
  assert.equal(text.includes(query),false)
  const expected=evidence(assay,data,group,settings)
  assert.deepEqual(receive(text),expected)
  assert.equal(expected.points.length,6)
  assert.equal(expected.invalid.length,1)
  assert.equal(expected.metrics.n,6)
  assert.equal(expected.metrics.p,3)
  assert.equal(expected.metrics.auc,17/18)
  assert.deepEqual(expected.observations.filter(obs=>obs[3]).map(obs=>[obs[0],obs[2],obs[3]]),[
    [5,null,'Qualified value'],[9,null,'Ambiguous ID'],[11,null,'Invalid structure']
  ])
  assert.doesNotMatch(expected.results,/PRIVATE-|[cC]1ccccc1/)
  const replay=await assay.restoreAssay(text)
  assert.equal(replay.data.offline,true)
  assert.deepEqual(replay.data.molecules.map(m=>m.bits),bits.map(set=>[...set]))
  const record=replay.data.review
  assert.deepEqual(record.metrics,expected.metrics)
  assert.deepEqual(record.rows.filter(r=>r.exclusion).map(r=>[r.row,r.exclusion]),[
    [5,'Qualified value'],[9,'Ambiguous ID'],[10,'Different assay'],[11,'Invalid structure']
  ])
  assert.ok(record.rows.every(r=>r.included===!r.exclusion))
  assert.equal(record.history.length,1)
  assert.equal(record.history[0].results,digest(results))
  assert.equal(record.history[0].matched,1)
  const figures=new Map(record.figures.map(f=>[f.title,f]))
  assert.deepEqual(figures.get('Measured activity by property').points,expected.points.map(([id,,x,y])=>[id,x,y]))
  assert.deepEqual(figures.get('Similarity matrix').keys,expected.points.map(p=>p[0]))
  assert.deepEqual(figures.get('ROC curve').points,expected.metrics.roc)
  const status=(record,key)=>record.availability.find(r=>r.operation===key).status
  assert.equal(status(record,'Source atom numbering'),'Unavailable')
  assert.equal(status(record,'Search patterns'),'Unavailable')
  assert.equal(status(record,'Fingerprint check'),'Included')
  assert.equal(status(record,'Scheduler history'),'Included')
  assert.deepEqual(replay.data.search.settings.filters,[{name:'MolWt',min:50,max:200}])
  assert.deepEqual(replay.data.search.settings.descriptors,['MolWt','TPSA'])
  assert.equal(replay.data.search.settings.queryHash,digest(query))
  assert.equal(replay.data.search.resultsHash,digest(results))
  assert.equal(replay.data.search.summaryHash,digest(summary))
  assert.deepEqual(replay.data.search.matches,data.search.matches)
  assert.ok(replay.data.molecules.every(m=>!m.sdf&&!m.svg))
  assert.ok(assay.joined(replay.data).every(row=>!row.link))
  await assert.rejects(assay.packageAssay(replay.data,replay.group,replay.options,false,false,true),/omitted|unavailable/i)
  const complete=await assay.packageAssay(data,group,settings,true,true,true)
  assert.doesNotMatch(complete,/PRIVATE-/)
  const withAtoms=await assay.restoreAssay(complete)
  assert.equal(status(withAtoms.data.review,'Source atom numbering'),'Included')
  assert.equal(status(withAtoms.data.review,'Search patterns'),'Included')
  assert.equal(withAtoms.data.search.settings.query,query)
  assert.ok(withAtoms.data.molecules.every(m=>m.sdf.includes('V2000')&&m.svg.includes('<svg')))
  const atomsAndBonds=mol=>mol.sdf.replace(/\r/g,'').split('M  END')[0].split('\n').slice(3)
  assert.deepEqual(withAtoms.data.molecules.map(atomsAndBonds),data.molecules.map(atomsAndBonds))
  const recalculated=await assay.compareChemistry(withAtoms.data,request)
  assert.equal(recalculated.versionsMatch,true)
  assert.deepEqual(recalculated.changed,[])
  const changed=JSON.parse(complete)
  changed.payload.rows[0].score=12345
  await assert.rejects(assay.restoreAssay(JSON.stringify(changed)),/checksum/i)
  // A buggy exporter may serialize stale results and then compute an accurate
  // file digest of the inconsistent record. The reviewer must recount it.
  const stale=JSON.parse(complete)
  stale.payload.review.metrics.auc=0
  stale.sha256=digest(JSON.stringify(stale.payload))
  await assert.rejects(assay.restoreAssay(JSON.stringify(stale)),/analysis|replay/i)
  const unrelated=JSON.parse(complete)
  unrelated.payload.search.settings.query='O'
  unrelated.sha256=digest(JSON.stringify(unrelated.payload))
  await assert.rejects(assay.restoreAssay(JSON.stringify(unrelated)),/pattern|query/i)
})

test('Multi-search replay preserves per-task evidence and redacts every search by default',async()=>{
  // Start with the original single-search package. This test works without Python.
  const file=new URL('./examples/assay-review/assay-review.json',import.meta.url)
  const {data,group,options}=await assay.restoreAssay(readFileSync(file,'utf8'))
  const first=data.search
  assert.deepEqual(searchHistory(data),[first])
  const results='source_record,source_id,smiles,score,match_atoms_zero_based\r\n2,PRIVATE-SOURCE,Cc1ccccc1,,"[0,1]"\r\n'
  const settings={...first.settings,query:'[#6]-[#6]',core:'[#6]',exclude:'[#7]',id_column:'PRIVATE-ID'}
  const summary=JSON.stringify({schema:'series-1',rdkit:first.rdkit,inputHash:digest('second collection'),
    outputs:{'results.csv':digest(results)},returned:1,total:3,invalid:1,limited:false,settings,file:'PRIVATE-PATH'})
  const second=await linkSearch(data.molecules,summary,results)
  assert.deepEqual(second.matches[0].keys,first.matches[0].keys)
  assert.notDeepEqual(second.matches[0].atoms,first.matches[0].atoms)
  addSearch(data,second)
  assert.throws(()=>addSearch(data,structuredClone(second)),/already linked/i)
  assert.deepEqual(searchHistory(data),[first,second])
  const text=await assay.packageAssay(data,group,options,false)
  assert.doesNotMatch(text,/PRIVATE-|\[#6\]|\[#7\]/)
  const {data:replay}=await assay.restoreAssay(text)
  assert.deepEqual(replay.review.metrics,data.review.metrics)
  assert.deepEqual(replay.review.history.map(h=>[h.input,h.summary,h.results,h.failed,h.matched]),[
    [first.inputHash,first.summaryHash,first.resultsHash,0,1],
    [second.inputHash,digest(summary),digest(results),1,1]
  ])
  const statuses=d=>d.review.availability.filter(a=>a.operation.endsWith('patterns')).map(a=>a.status)
  assert.deepEqual(statuses(replay),['Unavailable','Unavailable'])
  for(const [i,record] of searchHistory(replay).entries()){
    const source=[first,second][i]
    assert.deepEqual(record.matches,source.matches)
    for(const key of ['query','core','exclude']){
      assert.equal(Object.hasOwn(record.settings,key),false)
      assert.equal(record.settings[key+'Hash'],digest(source.settings[key]))
    }
  }
  const complete=await assay.packageAssay(data,group,options,false,true)
  assert.doesNotMatch(complete,/PRIVATE-/)
  const {data:included}=await assay.restoreAssay(complete)
  assert.deepEqual(statuses(included),['Included','Included'])
  assert.deepEqual(searchHistory(included),[first,second])
  // A faulty exporter may recompute the outer checksum after damaging a task.
  async function rejectChange(change,reason){
    const {payload}=JSON.parse(complete)
    change(payload.additionalSearches[0],payload)
    const changed=JSON.stringify({sha256:digest(JSON.stringify(payload)),payload})
    await assert.rejects(assay.restoreAssay(changed),reason)
  }
  await rejectChange(r=>{r.settings.query='[#9]'},/pattern/i)
  await rejectChange(r=>{r.matches[0].keys=['absent']},/Scheduler/i)
  await rejectChange(r=>{r.summaryHash=first.summaryHash},/already linked/i)
  await rejectChange((r,p)=>{p.review.history[1].results=first.resultsHash},/analysis/i)
  await rejectChange((r,p)=>{delete p.search},/first Scheduler/i)
  await rejectChange((r,p)=>{p.additionalSearches=Array(SEARCH_LIMIT).fill(r)},/seven/i)

  assert.equal(SEARCH_LIMIT,8)
  const extra=i=>({...second,summaryHash:digest('synthetic task '+i)})
  for(let i=2;i<SEARCH_LIMIT;i++)addSearch(data,extra(i))
  assert.throws(()=>addSearch(data,extra(SEARCH_LIMIT)),/eight/i)
  const full=await assay.restoreAssay(await assay.packageAssay(data,group,options,false))
  assert.equal(full.data.review.history.length,SEARCH_LIMIT)
  for(const record of searchHistory(data).slice(2))removeSearch(data,record)
  assert.throws(()=>removeSearch(data,structuredClone(first)),/no longer contains/i)
  removeSearch(data,first)
  assert.equal(data.search,second)
  const single=JSON.parse(await assay.packageAssay(data,group,options,false)).payload
  assert.equal(Object.hasOwn(single,'additionalSearches'),false)
  assert.deepEqual(single.review.history.map(h=>h.summary),[digest(summary)])
  removeSearch(data,second)
  assert.deepEqual(searchHistory(data),[])
  const empty=JSON.parse(await assay.packageAssay(data,group,options,false)).payload
  assert.equal(Object.hasOwn(empty,'search'),false)
  assert.deepEqual(empty.review.history,[])
})

test('Grouped allocation survives redaction, a new receiving process and restoration of original assignments',local,async()=>{
  const source=await assay.prepareAssay(assay.splitExampleCSV,request)
  source.synthetic=true
  const original=source.rows.map(r=>r.split)
  const params={fraction:.25,seed:1}
  const plan=assay.previewSplit(source,params)
  assert.ok(plan.ok,plan.reason)
  assert.ok(plan.train>0&&plan.test>0)
  const assigned=assay.applySplit(source,params)
  assert.deepEqual(source.rows.map(r=>r.split),original)
  const audit=assay.splitAudit(assigned)
  assert.ok(audit.ok,audit.reason)
  const rows=assay.joined(assigned)
  for(const key of [r=>r.target,r=>r.family,r=>r.mol.smiles,r=>r.mol.scaffold]){
    const train=new Set(rows.filter(r=>r.split==='train').map(key))
    for(const row of rows.filter(r=>r.split==='test'))assert.ok(!train.has(key(row)))
  }
  const group=rows.find(r=>r.split==='test').group
  assert.deepEqual([audit.train,audit.test,audit.omitted],[12,4,0])
  const metrics=assay.evaluate(assigned,group).metrics
  assert.deepEqual([metrics.n,metrics.p,metrics.auc],[4,2,.875])
  const portable=await assay.packageAssay(assigned,group,assay.defaults,false)
  assert.deepEqual(receive(portable),evidence(assay,assigned,group,assay.defaults))
  const {data}=await assay.restoreAssay(portable)
  assert.ok(assay.splitAudit(data).ok)
  assert.deepEqual(data.review.assignment.assignments,plan.assignments)
  assert.equal(data.splitPlan.seed,params.seed)
  assert.equal(data.splitPlan.fraction,params.fraction)
  assert.equal(assay.splitCSV(data),assay.splitCSV(assigned))
  const restored=assay.undoSplit(data)
  assert.deepEqual(restored.rows.map(r=>r.split),original)
  assert.deepEqual(assay.applySplit(restored,params).rows.map(r=>r.split),assigned.rows.map(r=>r.split))

  // Names can differ in source display yet refer to one target. Redaction
  // must preserve that conflict without merging the two measurement groups.
  const conflict=structuredClone(assigned)
  delete conflict.splitPlan
  const trainTarget=conflict.rows.find(r=>r.split==='train').target
  for(const r of conflict.rows){
    if(r.target===trainTarget)r.target='PRIVATE-TARGET'
    if(r.split==='test')r.target='private-target'
  }
  const testGroup=assay.joined(conflict).find(r=>r.split==='test').group
  const blocked=await assay.packageAssay(conflict,testGroup,assay.defaults,false)
  assert.doesNotMatch(blocked,/private-target/i)
  const checked=await assay.restoreAssay(blocked)
  assert.equal(assay.summarize(checked.data,checked.group).length,4)
  const result=assay.evaluate(checked.data,checked.group)
  assert.ok(result.overlap.includes('Shared target'))
  assert.equal(result.metrics.auc,undefined)
})
