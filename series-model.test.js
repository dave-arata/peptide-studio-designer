import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sample,importSeries,sortedRows,matrixRows,groupRows,sourceRows,exportSeries,queueSettings,loadRecipes,saveRecipe,
  contributionRequest,mappingPairs,exportMapping} from './series-model.js'

test('SMILES, CSV and SDF previews preserve input order, source IDs and record boundaries',()=>{
  assert.equal(sample().length,8)
  const csv=importSeries({name:'library.csv',text:'id,name,Smiles\r\n1,"A, \"\"B\"\"",C[C@H](O)F\r\n1,"line\nbreak",CCO\r\n2,broken,\r\n'})
  assert.deepEqual(csv.map(r=>r.id),['input-1','input-2','input-3'])
  assert.equal(csv[0].name,'A, "B"')
  assert.equal(csv[1].name,'line\nbreak')
  assert.equal(csv[2].text,'')
  const rows=importSeries({text:'\n  CDK\n\nM  END\n> <p>\na\n\n$$$$\nsecond\n  CDK\n\nM  END\n$$$$\n'})
  assert.equal(rows.length,2)
  assert.ok(rows[0].text.startsWith('\n'))
  assert.equal(rows[1].name,'second')
  assert.deepEqual(importSeries({text:'CO methanol\nCCO ethanol'}).map(r=>r.name),['methanol','ethanol'])
})
test('Preview refuses malformed tables and oversize files instead of silently dropping data',()=>{
  assert.throws(()=>importSeries({text:'smiles,id\nCCO,"foo'}),/Unterminated/)
  assert.throws(()=>importSeries({name:'test.csv',text:'id,code\nA,CCO\n'}),/SMILES/)
  assert.throws(()=>importSeries({text:'CO\n'.repeat(65)}),/64/)
  assert.throws(()=>importSeries({text:'a'.repeat(2097153)}),/2 MiB/)
})
const rows=sample().slice(0,3).map((r,i)=>({...r,score:[.2,.7,null][i],scaffold:['a','a',''][i],properties:{mass:[.3,null,.9][i]}}))
test('Stable record identities drive filtering, sorting, pairwise matrix and scaffold groups',()=>{
  const sorted=sortedRows(rows,{column:'mass'})
  assert.deepEqual(sorted.map(r=>r.id),['example-3','example-1','example-2'])
  assert.deepEqual(matrixRows({rows,matrix:[[1,2,3],[4,5,6],[7,8,9]]},sorted.slice(0,2)),[[9,7],[3,1]])
  assert.equal(sortedRows(rows,{find:'example Phenol'})[0],rows[0])
  assert.deepEqual(sortedRows(rows,{chosen:new Set(['example-2'])}),[rows[1]])
  assert.deepEqual(groupRows(rows,'scaffold').map(([g,list])=>[g,list.length]),[['a',2],['No ring scaffold',1]])
  assert.equal(rows[0].id,'example-1')
})
test('Campaign selection resolves original compounds and fails on a stale record',()=>{
  const selection=new Set(['example-1','example-3'])
  const drafts=sourceRows(sample(),rows,selection)
  assert.deepEqual(drafts.map(d=>d.text),['Oc1ccccc1','O=C(O)c1ccccc1'])
  assert.throws(()=>sourceRows([],rows,selection),/changed/)
})
test('Atom maps request the original hit, selected reference and exact Morgan settings',()=>{
  const record=sample()[0]
  const query='\n  RDKit\n\nM  END\n$$$$\n'
  for(const fingerprint of ['Morgan','Feature Morgan']){
    const parameters={fingerprint,bits:1024,radius:3,metric:'Tversky',counts:true,alpha:.2,beta:.8,chirality:false}
    const settings={...parameters,mode:'substructure',query:'[N,O]',filters:[{name:'MolWt',min:20}],generic:true,tautomer:true}
    assert.deepEqual(contributionRequest(settings,record,query),{op:'contributions',records:[record],query,...parameters})
  }
  assert.throws(()=>contributionRequest({fingerprint:'MACCS'},record,query),/Morgan/)
  assert.throws(()=>contributionRequest({fingerprint:'Morgan'},record,' '),/reference/)
})
test('Mapping export uses the active alignment and one-based input atoms without reordering',()=>{
  const mapping={left:[3,0,2],right:[0,2,1]}
  const fmcs={smarts:'[#6,#7]',limited:true}
  const result={rows:[{id:'A',name:'+name'},{id:'B',name:'b'}],rdkit:'v1',common:{mapping,fmcs}}
  const csv=exportMapping(result,{ringOnly:true,completeRings:false,bondOrder:true,chirality:false})
  assert.deepEqual(mappingPairs(mapping),[[4,1],[1,3],[3,2]])
  assert.equal(csv.trim().split('\r\n').length,4)
  assert.match(csv,/"A","'\+name","4","B","b","1","\[#6,#7\]","true","true","false","true","false","v1"/)
  assert.throws(()=>mappingPairs({left:[2,2],right:[1,0]}),/mapping/)
  assert.throws(()=>mappingPairs({left:[0],right:[]}),/mapping/)
  assert.throws(()=>mappingPairs({left:[-1],right:[1]}),/mapping/)
})
test('CSV exports are escaped and recipe handoff excludes runtime details and unrelated records',()=>{
  const settings={mode:'substructure',query:'[C,O]',pick:'MaxMin',seed:6,filters:[{name:'TPSA',max:90}],descriptors:['mass'],file:'personal',target:'other',timeout:1}
  const csv=exportSeries([{...rows[0],name:'=formula("unsafe")'}],new Set(['example-1']),settings,'example')
  assert.match(csv,/"'=formula\(""unsafe""\)"/)
  assert.match(csv,/"MaxMin"/)
  const request=queueSettings(settings)
  assert.deepEqual(request,{mode:'substructure',query:'[C,O]',pick:'MaxMin',seed:6,descriptors:'mass',filters:'[{"name":"TPSA","max":90}]'})
  const store={getItem:k=>store[k],setItem:(k,v)=>store[k]=v}
  saveRecipe(store,'panel','My panel',settings)
  assert.deepEqual(loadRecipes(store,'panel'),[{label:'My panel',data:{descriptors:['mass']}}])
  saveRecipe(store,'query','My query',{query:'CO',descriptors:[]})
  saveRecipe(store,'query','My query',{query:'CCC',descriptors:[]})
  assert.equal(loadRecipes(store,'query').length,1)
  assert.equal(loadRecipes(store,'query')[0].data.query,'CCC')
})
