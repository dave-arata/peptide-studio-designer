// Run with --write to regenerate the sample kit. Default mode verifies the
// checked-in handoff offline using the installed JS reader and a local worker.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {applySplit,compareChemistry,defaults,exampleCSV,joined,packageAssay,prepareAssay,
  restoreAssay,splitAudit,splitCSV,splitExampleCSV,undoSplit} from './assay-series-model.js'
import {linkSearch} from './assay-series-search.js'

const write=process.argv.slice(2).includes('--write')
const folder=new URL('./examples/assay-review/',import.meta.url)
const python=process.env.PS_ASSAY_PYTHON||fileURLToPath(new URL(
  process.platform==='win32'?'../.dockenv/Scripts/python.exe':'../.dockenv/bin/python',import.meta.url))
const engine=fileURLToPath(new URL('./compute-engine/',import.meta.url))
const digest=text=>createHash('sha256').update(text).digest('hex')
const code=String.raw`
import contextlib,io,json,sys,tempfile
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import studio_series as series
request=json.load(sys.stdin)
if 'inputCSV' in request:
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'input.csv'
        path.write_bytes(request['inputCSV'].encode('utf8'))
        with contextlib.redirect_stdout(io.StringIO()):
            series.run(series.KIND,dict(file=str(path),mode='substructure',query=request['pattern'],
                descriptors=['MolWt','TPSA'],filters=[dict(name='MolWt',min=50,max=200)],cache=False),Path(tmp)/'out')
        output=[(Path(tmp)/'out'/name).read_bytes().decode('utf8') for name in ['summary.json','results.csv']]
else:
    output=series.handle(request)
print(json.dumps(output))
`
const worker=request=>JSON.parse(execFileSync(python,['-I','-B','-X','utf8','-c',code,engine],{
  input:JSON.stringify(request),windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024,timeout:60000
}))
const search={inputCSV:'id,smiles\ntrial-src-A,Cc1ccccc1\ntrial-src-B,CCO\n',pattern:'[#6]1:[#6]:[#6]:[#6]:[#6]:[#6]:1'}
const options={fraction:.25,seed:9}
async function build(){
  const baseline=await prepareAssay(exampleCSV,worker)
  baseline.synthetic=true
  const [summary,results]=worker(search)
  baseline.search=await linkSearch(baseline.molecules,summary,results)
  const sample=await packageAssay(baseline,joined(baseline)[0].group,defaults,true,true,true)
  const assigned=applySplit(await prepareAssay(splitExampleCSV,worker),options)
  assigned.synthetic=true
  const selected=joined(assigned).find(r=>r.split==='test').group
  // Leave atom records out of the second example to exercise limited replay.
  const grouped=await packageAssay(assigned,selected,defaults,true,false,false)
  return {'assay-review.json':sample,'grouped-review.json':grouped,'assay-split.csv':splitCSV(assigned)}
}

async function verify(files){
  const reports=[]
  for(const name of ['assay-review.json','grouped-review.json']){
    const text=files[name]
    const privateText=/plate [14]|buffer [XY]|example buffer|trial-src-|file:\/\/|\b[A-Za-z]:[\\/]|\/(?:Users|home|tmp|var)\/|patientId|chartId|entryId|projectId|recordId|specimenId|\bssh\b/i
    assert.equal(text.match(privateText)?.[0],undefined)
    const {data,sha256}=await restoreAssay(text)
    assert.equal(data.synthetic,true)
    assert.ok(data.molecules.length&&data.molecules.every(m=>m.svg?.includes('<svg')&&m.bits.length))
    assert.ok(data.refs.every(r=>!Object.hasOwn(r,'link')))
    const check=await compareChemistry(data,worker)
    assert.deepEqual(check.changed,[])
    if(!check.versionsMatch)console.warn('Local worker versions differ from the saved record.')
    const dirty=JSON.parse(text)
    dirty.payload.rows[0].value+=1
    await assert.rejects(restoreAssay(JSON.stringify(dirty)),/checksum/i)
    reports.push({data,sha256})
  }
  const [first,second]=reports.map(r=>r.data)
  assert.ok(first.molecules.every(m=>m.sdf?.includes('V2000')))
  assert.deepEqual(first.review.rows.filter(r=>!r.included).map(r=>[r.row,r.exclusion]),
    [[5,'Qualified value'],[9,'Ambiguous ID'],[10,'Different assay'],[11,'Invalid structure']])
  assert.deepEqual(first.review.rows.filter(r=>r.ranked).map(r=>r.row),[1,2,3,4,6,7,8])
  assert.equal(first.review.rows[0].median,11)
  assert.equal(first.review.metrics.auc,17/18)
  assert.equal(first.search.inputHash,digest(search.inputCSV))
  assert.equal(first.search.settings.query,search.pattern)
  assert.equal(first.search.resultsHash,first.review.history[0].results)
  assert.equal(first.search.matches.length,1)
  const hit=first.search.matches[0]
  assert.deepEqual([hit.rank,hit.source,hit.keys],[1,1,['m1']])
  assert.deepEqual([...hit.atoms].sort(),[1,2,3,4,5,6])
  assert.equal(second.review.metrics.auc,.875)
  assert.deepEqual([second.splitPlan.seed,second.splitPlan.fraction],[options.seed,options.fraction])
  const audit=splitAudit(second)
  assert.ok(audit.ok)
  assert.deepEqual([audit.train,audit.test,audit.omitted],[12,4,0])
  assert.ok(second.molecules.every(m=>!m.sdf))
  assert.equal(splitCSV(second),files['assay-split.csv'])
  assert.equal(splitCSV(applySplit(undoSplit(second),options)),files['assay-split.csv'])
  return reports
}

function answerKey(files,[first,second]){
  const a=first.data,b=second.data
  const test=b.rows.filter(r=>r.split==='test').map(r=>r.row)
  const trial=b.review.assignment.blocks.find(item=>item.split==='test')
  const stats=m=>[m.n,m.p,m.negative,m.ties,m.auc,m.ef,m.rie,m.bedroc].map(n=>+n.toPrecision(7)).join(' | ')
  const hit=a.search.matches[0]
  return [
    '# Reviewer key · Peptide Studio 0.41',
    '',
    'Use after recording the replay. All scores and concentrations are invented. This exercise checks software behavior and cannot establish predictive accuracy.',
    '',
    '## Measurements and search',
    '',
    '- The first review has 11 input rows. Ten belong to the selected IC50 assay. Rows 1, 2, 3, 4, 6, 7 and 8 contribute to the ranking. Rows 1 and 2 measure the same graph at 10 and 12 nM, giving a median of 11 nM. The property plot has six points.',
    '- Row 5 is a lower bound (>5000 nM). Row 9 lacks a structure and its identifier matches both stereoisomers in rows 7 and 8. It remains ambiguous. Row 10 belongs to another assay (Ki). Row 11 has an invalid structure.',
    '- The search returned one of two input records. Search rank 1 is source row 1, structure m1. The six ring atoms are '+hit.atoms.map(i=>i+1).join(', ')+' as displayed, or '+hit.atoms.join(', ')+' in the zero-based JSON. Atom 1 in the displayed input is the methyl carbon. Search atom IDs refer to the search input. The saved V2000 records retain their own order and 2D coordinates.',
    '- The query was '+search.pattern+' with a molecular weight filter from 50 to 200. This search did not assign the assay scores. Only test labels were supplied. The comparison is exploratory.',
    '',
    '## Grouped screening',
    '',
    '- A '+(100*b.splitPlan.fraction)+'% holdout with seed '+b.splitPlan.seed+' keeps four groups intact. Twelve rows are assigned to training and four to testing. No rows are omitted. Block '+trial.id+' holds out rows '+test.join(', ')+'. Restoring the imported assignments returns every row to explore. Reapplying the same settings reproduces the CSV.',
    '- The second review has drawings and fingerprint bits. It contains no source coordinates or linked Scheduler search. The saved figures and metrics can be recounted. The original atom order cannot be inferred from the graphs alone. Separation applies only to the supplied table.',
    '',
    '## Rank checks',
    '',
    'Both use activity ≤100 nM, higher scores first, top 10% rounded up to one structure, and α = 20. The Ties column counts structures sharing a score. Values below are rounded.',
    '',
    '| Review | Scored | Active | Inactive | Ties | ROC AUC | Enrichment | RIE | BEDROC |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    '| First | '+stats(a.review.metrics)+' |',
    '| Grouped | '+stats(b.review.metrics)+' |',
    '',
    '## Provenance and integrity',
    '',
    'RDKit '+a.rdkit+' · chiral Morgan fingerprints, radius 2, 2,048 bits · Tanimoto similarity. Labels use aliases. Neither package contains a chart identifier, chart notes, local path, active project link or original source label. The structures, numerical data and explicitly included search pattern are still visible. Changing a saved number without updating the package should produce a checksum error.',
    '',
    'Compare the top-level sha256 in each JSON with its payload digest below. Whole-file digests cover the original bytes and differ from those embedded payload digests. The CSV uses CRLF. Reformatting a file can change its byte digest. These checks establish consistency. Authorship requires separate verification.',
    '',
    '| SHA-256 input | Digest |',
    '| --- | --- |',
    ...Object.entries(files).map(([file,text])=>'| '+file+' bytes | '+digest(text)+' |'),
    '| First payload | '+first.sha256+' |',
    '| Grouped payload | '+second.sha256+' |',
    '| Scheduler input | '+a.search.inputHash+' |',
    '| Scheduler summary | '+a.search.summaryHash+' |',
    '| Scheduler results | '+a.search.resultsHash+' |',
    '| Query pattern | '+a.search.settings.queryHash+' |',
    '',
    'The review carries the Scheduler digests, settings and matches. The raw Scheduler files stay outside the handoff.',
    ''
  ].join('\n')
}
const names=['assay-review.json','grouped-review.json','assay-split.csv']
const read=async name=>readFile(new URL(name,folder),'utf8')
const files=write?await build():Object.fromEntries(await Promise.all(names.map(async name=>[name,await read(name)])))
const key=answerKey(files,await verify(files))
if(write){
  await mkdir(folder,{recursive:true})
  for(const [name,text] of Object.entries({...files,'ANSWER-KEY.md':key}))await writeFile(new URL(name,folder),text,'utf8')
}else assert.equal((await read('ANSWER-KEY.md')).replaceAll('\r\n','\n'),key)
console.log('Assay handoff verified. Both reviews match local chemistry, saved checksums, rank counts and split assignments.')
