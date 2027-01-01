import test from 'node:test'
import assert from 'node:assert/strict'
import {parseRows,blank,demo} from './patient-model.js'
import {specimens,comparePair,localCandidates} from './patient-pairs.js'
import {patientStore} from './patient-store.cjs'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {makeProject} from './project.js'

test('paired specimens keep zero measurements, missing rows, depth, incompatible units and assays separate',()=>{
  const chart=parseRows('specimen,date,gene,mutation,value,unit,depth,alt_depth,assay\n'+
    'B,2025-07-01,UBB,K48R,0,%,92,0,panel\n'+
    'A,2025-01-01,UBB,K48R,40,%,100,40,panel\n'+
    'A,2025-01-01,EGFR,,9,TPM,,,RNA\n'+
    'B,2025-07-01,EGFR,,3,FPKM,,,RNA\n'+
    'A,2025-01-01,BRAF,V600E,0,%,0,0,panel\n'+
    'B,2025-07-01,BRAF,V600E,8,%,100,8,panel\n'+
    'A,2025-01-01,TP53,,,,,,NGS\n'+
    'B,2025-07-01,TP53,,22,TPM,,,RNA')
  const [a,b]=specimens(chart),r=comparePair(a,b)
  assert.equal(a.specimen,'A')
  assert.equal(r[0].change,-40)
  assert.equal(r[0].right[0].altDepth,0)
  assert.equal(r[1].reason,'Units differ')
  assert.equal(r[2].reason,'Zero depth')
  assert.equal(r.filter(s=>s.reason==='No row').length,2)
  assert.throws(()=>comparePair(a,a))
})
test('lab replicates, unavailable values and qualified results never fabricate differences',()=>{
  const [a,b]=specimens(parseRows('specimen,test,value,unit\nA,Na,0,mmol\nB,Na,0,mmol\nA,Hb,12,g\nB,Hb,,g\nA,T,<5,U\nB,T,5,U\nA,T2,2,U\nA,T2,4,U\nB,T2,5,U'))
  assert.deepEqual(comparePair(a,b).map(s=>s.delta),['0 mmol','No value','Non-numeric','Replicates'])
})
test('import rejects invalid dates, impossible depths and retains trailing TSV empty values',()=>{
  for(const row of ['A,2025-02-29,EGFR,1,1','A,2025-01-01,EGFR,-1,0','A,2025-01-01,EGFR,1,2'])
    assert.throws(()=>parseRows('specimen,date,gene,depth,alt_depth\n'+row))
  const x=parseRows('gene\tvalue\tunit\tdepth\nUBB\t\tTPM\t',false,{date:'2025-01-01',specimen:'A'}).sites[0]
  assert.equal(x.unit,'TPM')
  assert.equal(x.value,undefined)
  assert.equal(x.specimen,'A')
})
test('single-sample VCF uses FORMAT read counts, not total INFO depth',()=>{
  const data=parseRows('#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tT\n1\t33\t.\tA\tG\t.\tPASS\tGENE=UBB;PROTEIN=K48R;DP=321\tGT:DP:AD\t0/1:50:45,5',false,{specimen:'T'})
  assert.equal(data.sites[0].depth,50)
  assert.equal(data.sites[0].altDepth,5)
})
test('navigation requires matching accession, DBREF range, residue and unedited source',()=>{
  const d=makeProject({kind:'pdb',text:readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8')})
  const row={gene:'UBB',mutation:'K48R',accession:'P62988'}
  assert.equal(localCandidates(d,row,{}).at(0).ri,47)
  for(const x of [{accession:'Q16288'},{mutation:'V48A'},{mutation:'K480R'}])assert.equal(localCandidates(d,{...row,...x},{}).length,0)
  assert.equal(localCandidates({...d,cursor:2},row,{}).length,0)
  assert.equal(specimens(demo()).length,3)
})
test('chart restart retains comparison keys and depths without mixing records',t=>{
  const folder=mkdtempSync(join(tmpdir(),'paired-'))
  const store=patientStore(folder,folder,folder)
  t.after(()=>{store.close();rmSync(folder,{recursive:true,force:true})})
  const record={...blank('pair'),...parseRows('specimen,gene,depth\nA,UBB,45\nB,UBB,0')}
  const [a,b]=specimens(record)
  record.paired={a:a.id,b:b.id,key:comparePair(a,b)[0].key}
  store.request('save',{id:record.id,rev:0,record})
  store.close()
  const reopened=store.request('read',{id:record.id}).record
  assert.deepEqual(reopened.paired,record.paired)
  assert.equal(reopened.sites[1].depth,0)
})
