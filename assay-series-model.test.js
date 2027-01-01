import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {assayCSV,assaySDF,cliffs,compareChemistry,defaults,evaluate,exampleCSV,joined,observations,packageAssay,prepareAssay,preset,ranking,restoreAssay,resultsOnlyCSV,summarize} from './assay-series-model.js'
import {linkSearch} from './assay-series-search.js'

const known=async input=>{
  const ok=input.records.filter(r=>r.text!=='C1C')
  const rows=ok.map(r=>({id:r.id,smiles:r.text==='OCC'?'CCO':r.text,scaffold:r.text.includes('1')?'c1ccccc1':'',svg:'<svg/>',
    properties:Object.fromEntries(preset.descriptors.map(k=>[k,4])),sdf:'Private heading\n\n\n  1  0  0 V2000\n    0.0 0.0 0.0 C\nM  END\n>  <Secret>\nPatient XYZ\n\n$$$$\n'}))
  return {rows,issues:input.records.filter(r=>r.text==='C1C').map(r=>({id:r.id})),total:input.records.length,
    matrix:rows.map((a,i)=>rows.map((b,j)=>i===j?1:.8)),rdkit:'test',descriptors:preset.descriptors.map(name=>({name,unit:'unit',version:'1'}))}
}
const head='id,smiles,target,endpoint,value,unit,condition,score,split,family\n'
const fixture=async()=>{
  const data=await prepareAssay(exampleCSV,known)
  return {data,group:joined(data)[0].group}
}
test('Assay parser preserves provenance, quoted fields, bounds, missing values and strict dimensions',()=>{
  const r=observations(head+'A,CCC,T,Ki,<=1.3e-2,uM,"matrix, cell",0,train,F')[0]
  assert.equal(r.condition,'matrix, cell')
  assert.equal(r.value,.013)
  assert.equal(r.qualifier,'<=')
  assert.equal(r.score,0)
  assert.equal(observations(head+'A,CCC,T,Ki,,uM,cell,,,F')[0].value,null)
  assert.throws(()=>observations('id,value\n1,2'),/CSV/)
  assert.throws(()=>observations(head+'A,CCC,T,Ki,4,uM,cell,0,unknown,F'),/split/)
  assert.throws(()=>observations(head+'a,b,c'),/row 1/)
  assert.throws(()=>observations(head+'A,CCC X,T,Ki,3,uM,cell,,,F'),/SMILES/)
})
test('Exact joins preserve states and ambiguity. Missing values and censored rows cannot become exact values.',async()=>{
  const {data,group}=await fixture()
  const rows=joined(data),series=summarize(data,group)
  assert.deepEqual(rows.map(r=>r.excluded).filter(Boolean),['Qualified value','Ambiguous ID','Invalid structure'])
  assert.equal(rows[1].nM,12)
  assert.equal(rows[4].nM,null)
  assert.equal(series.length,6)
  assert.equal(series[0].nM,11)
  assert.notEqual(series[4].mol.smiles,series[5].mol.smiles)
  assert.notEqual(series[4].id,series[5].id)
  assert.ok(cliffs(data,series,.7,10).length)
  assert.equal(cliffs(data,series,.9,2).length,0)
  assert.equal(evaluate(data,group).metrics.n,6)
  assert.equal(evaluate(data,group).metrics.p,3)
})
test('Catalog linkage uses exact canonical graph and ID. Unknown and duplicated IDs never silently attach.',async()=>{
  const csv=head+['AX,CCO','BX,CCO','XX,CCO','AX,','CX,OCC'].map(x=>x+',T,Kd,15,µM,buffer,0.4,,F').join('\n')
  const records=[{id:'1',sourceId:'AX',text:'CCO'},{id:'2',sourceId:'AX',text:'CCO'},{id:'3',sourceId:'BX',text:'CC[O-].[Na+]'},
    {id:'4',sourceId:'CX',text:'CCO'}]
  const rows=joined(await prepareAssay(csv,known,records))
  assert.deepEqual(rows.map(r=>r.excluded),['Ambiguous ID','No exact structure','Unknown ID','Ambiguous ID',''])
  assert.equal(rows[4].link,'4')
  assert.equal(rows[4].nM,15000)
})
test('Assay identifiers, metadata and source notes stay out of chemistry calls and portable reports',async()=>{
  const text=head+'Private,,secretT,privateEndpoint,32,nM,secretCondition,0.4,test,secretFamily'
  const catalog=[{id:'T1-R3',sourceId:'Private',text:'Secret title\nSecret\nnotes\n  1  0 V2000\n    0.0 C\nM  END\n> <Secret>\nprivate\n'}]
  const data=await prepareAssay(text,async request=>{
    assert.doesNotMatch(JSON.stringify(request),/secret|private|notes|T1-R3/i)
    return known({...request,records:request.records.map(r=>({...r,text:'CCC'}))})
  },catalog)
  const group=joined(data)[0].group
  const json=await packageAssay(data,group)
  assert.doesNotMatch(json,/secret|private|notes|T1-R3/i)
  assert.doesNotMatch(assaySDF(data,group),/secret|private|notes|T1-R3/i)
  assert.match(assayCSV(data),/secretCondition/)
  assert.equal(joined((await restoreAssay(json)).data)[0].link,undefined)
})
test('Portable review reproduces exclusions, plot data and screening without coordinates. Tampering is rejected.',async()=>{
  const {data,group}=await fixture()
  const options={...defaults,threshold:30,lower:true}
  const text=await packageAssay(data,group,options,false)
  assert.doesNotMatch(text,/buffer X|plate 4|V2000|Private|XYZ|svg/)
  const replay=await restoreAssay(text)
  assert.deepEqual(replay.options,options)
  const compare=(d,g)=>({
    measured:joined(d).map(r=>[r.nM,r.excluded]),
    points:summarize(d,g).map(r=>[r.mol.smiles,r.nM,r.mol.properties]),
    metrics:evaluate(d,g,options).metrics
  })
  assert.deepEqual(compare(data,group),compare(replay.data,replay.group))
  await assert.rejects(restoreAssay(text.replace('"threshold":30','"threshold":90')),/checksum/)
})
test('Rank metrics match RDKit ML.Scoring for a strict ranking and withhold single-class results',()=>{
  const metrics=ranking([1,0,1,1,0,0].map((x,i)=>({active:!!x,score:-i})),20,.4)
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-12)
  near(metrics.auc,.7777777777777778)
  near(metrics.rie,1.9311940456950778)
  near(metrics.bedroc,.9656393009112298)
  near(metrics.ef,4/3)
  assert.equal(ranking([{active:true,score:1}]).auc,undefined)
  assert.throws(()=>ranking([],0),/alpha/)
})
test('Tied scores are permutation invariant even across the enrichment cutoff',()=>{
  const rows=[true,false,true,false].map(active=>({active,score:.5}))
  const m=ranking(rows,20,.25)
  assert.equal(m.auc,.5)
  assert.equal(m.ef,1)
  assert.equal(m.rie,1)
  assert.equal(m.top,.5)
  assert.deepEqual(m,ranking(rows.reverse(),20,.25))
})
test('Results-only output drops chemical structures and free text, and preserves excluded rows',async()=>{
  const {data,group}=await fixture()
  const csv=resultsOnlyCSV(data,group)
  assert.doesNotMatch(csv,/buffer X|plate 4|c1ccccc1|T1|XYZ|F1/)
  assert.match(csv,/Ambiguous ID/)
  assert.match(csv,/Qualified value/)
  assert.match(csv,/BEDROC/)
})
test('Optional atom-order records are stripped of names and properties. Recalculation detects changed chemistry.',async()=>{
  const {data,group}=await fixture()
  const portable=await packageAssay(data,group,defaults,false,false,true)
  assert.match(portable,/V2000/)
  assert.doesNotMatch(portable,/Private|Secret|XYZ/)
  assert.ok((await restoreAssay(portable)).data.molecules[0].sdf)
  const replay=await restoreAssay(await packageAssay(data,group))
  assert.deepEqual((await compareChemistry(replay.data,known)).changed,[])
  replay.data.molecules[0].properties.MolWt+=.01
  assert.deepEqual((await compareChemistry(replay.data,known)).changed,['m1 MolWt'])
})
test('Shared scaffold and target family block split metrics even when graph IDs differ',async()=>{
  const data=await prepareAssay(exampleCSV.replace('0.3,test,F1','0.3,train,F1'),known)
  const result=evaluate(data,joined(data)[0].group)
  assert.deepEqual(new Set(result.overlap),new Set(['Unknown scaffold','Shared scaffold','Shared family','Shared target','Unresolved split membership']))
  assert.equal(result.metrics.auc,undefined)
})
test('Scheduler history requires exact file bytes plus matching structures and replays without names or query strings',async()=>{
  const {data,group}=await fixture()
  const text='id,source_record,source_id,smiles,score,match_atoms_zero_based\r\nR1,1,Private,Cc1ccccc1,0.53,"[1,2]"\r\n'
  const summary=JSON.stringify({
    schema:'series-1',inputHash:'a'.repeat(64),outputs:{'results.csv':createHash('sha256').update(text).digest('hex')},
    rdkit:'2025.03.1',returned:1,total:2,invalid:1,limited:false,
    settings:{...preset,mode:'substructure',query:'[#6]-[#6]',exclude:'',core:'',indexed:true,tautomer:false,generic:false,
      alpha:.5,beta:.5,seed:42,limit:500,timeout:120,threshold:.2,cutoff:.5,size:5,id_column:'Private'}
  })
  await assert.rejects(linkSearch(data.molecules,summary,text.trim()),/checksum/)
  await assert.rejects(linkSearch([],summary,text),/common/)
  data.search=await linkSearch(data.molecules,summary,text)
  assert.deepEqual(data.search.matches[0].atoms,[1,2])
  const review=await packageAssay(data,group)
  assert.doesNotMatch(review,/Private|#6/)
  assert.equal((await restoreAssay(review)).data.search.matches[0].score,.53)
  assert.match(await packageAssay(data,group,defaults,false,true),/#6/)
})

const repack=({payload})=>JSON.stringify({sha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex'),payload})

test('V1 reviews without assignment records still open and an updated review cannot lose its evidence',async()=>{
  const {data,group}=await fixture()
  const json=JSON.parse(await packageAssay(data,group))
  assert.equal(json.payload.format,'Peptide Studio assay series v2')
  delete json.payload.review
  await assert.rejects(restoreAssay(repack(json)),/invalid/i)
  json.payload.format='Peptide Studio assay series v1'
  for(const row of json.payload.rows){
    delete row.targetClass
    delete row.familyClass
  }
  const restored=await restoreAssay(repack(json))
  assert.equal(restored.data.review,undefined)
  assert.deepEqual(evaluate(restored.data,restored.group).metrics,evaluate(data,group).metrics)
  const converted=await restoreAssay(await packageAssay(restored.data,restored.group))
  assert.equal(converted.data.review.metrics.auc,17/18)
})

test('Offline checks reject changed bit lists, inconsistent tables and modified group metadata even with a fresh file digest',async()=>{
  const data=await prepareAssay(head+'A,C,T,Ki,5,nM,buffer,1,,F\nB,O,T,Ki,850,nM,buffer,0,,F',known)
  const group=joined(data)[0].group
  data.molecules[0].bits=[1,5]
  data.molecules[1].bits=[5,10]
  data.matrix=[[1,1/3],[1/3,1]]
  const record=JSON.parse(await packageAssay(data,group))
  const alter=async(change,reason)=>{
    const copy=structuredClone(record)
    change(copy.payload)
    await assert.rejects(restoreAssay(repack(copy)),reason)
  }
  await alter(p=>{p.molecules[0].bits=[4,6]},/similarity matrix/i)
  await alter(p=>{p.molecules[1].bits=[5,5]},/fingerprint/i)
  await alter(p=>{p.rows[0].familyClass='f-2'},/group mapping/i)
  await alter(p=>{p.review.rows[0].key='m2'},/analysis/i)
  await alter(p=>{p.review.figures[0].points[0][1]=200},/analysis/i)
})

test('An applied split is checked against its algorithm and original label register before replay',async()=>{
  const {applySplit}=await import('./assay-series-model.js')
  const data=await prepareAssay(head+'A,C1CC1,T1,Ki,20,nM,buffer,0.9,,F1\nB,C1CCC1,T2,Ki,30,nM,buffer,0.8,,F2',known)
  data.molecules[1].scaffold='C1CCC1'
  const assigned=applySplit(data,{seed:4,fraction:.5})
  const text=await packageAssay(assigned,joined(assigned)[0].group)
  const record=JSON.parse(text)
  record.payload.rows.reverse()
  await assert.rejects(restoreAssay(repack(record)),/invalid/i)
  record.payload.rows.reverse()
  record.payload.rows.forEach(r=>{r.split=r.split==='train'?'test':'train'})
  await assert.rejects(restoreAssay(repack(record)),/assignments/i)
  const altered=JSON.parse(text)
  altered.payload.splitPlan.original.pop()
  await assert.rejects(restoreAssay(repack(altered)),/assignments/i)
})
