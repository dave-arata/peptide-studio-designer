import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {blank,sample,parseRows,matchingSites,classify,verifyPoint} from './patient-model.js'
import {patientStore} from './patient-store.cjs'
import {makeProject} from './project.js'
import {residuePin} from './residue-plots-model.js'
test('RNA units, missing fields, mapped samples, VCF annotations and lab values remain distinct',()=>{
  assert.throws(()=>parseRows('gene,x,y,z\nBRAF,0,0,0',false),/image/)
  assert.throws(()=>parseRows('gene,x,y,z\nBRAF,0,,0',true),/three/)
  assert.throws(()=>parseRows('gene,x,y,z\nBRAF,0,0,2',true),/three/)
  const a=parseRows('gene,mutation,x,y,z,log2fc\nBRAF,p.Val600Glu,0,0.5,1,0\nEGFR,,,,,',true)
  assert.equal(a.sites[0].expression,0)
  assert.equal(a.sites[0].mutation,'V600E')
  assert.equal(a.sites[1].x,undefined)
  assert.equal(a.sites[1].expression,undefined)
  assert.equal(parseRows('test,value,unit,date\n"Red, total",12,unit,day1').labs[0].test,'Red, total')
  const v=parseRows('##fileformat=VCFv4.3\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n7\t42\t.\tA\tG\t.\tPASS\tGENE=GENE1;HGVSp=p.Gly4Ala')
  assert.equal(v.sites[0].mutation,'G4A')
  assert.equal(sample({sample:'Example',expression:{unit:'TPM',rows:[{gene:'EGFR',value:0}]}}).sites[0].value,0)
})
test('unreported mutation counts are uncertain and endpoint conflicts block site previews',()=>{
  const entity={genes:['NTRK3'],chains:'A',changes:'',count:null}
  const match=()=>classify({constructs:[entity]},'NTRK3','G696A')
  assert.equal(match().reference,false)
  entity.count=0
  assert.equal(match().reference,true)
  const doc={model:{residues:[{number:696,letter:'G',chain:'A'}]}}
  const dbref='DBREF  6KZD A  528   839  UNP    Q16288   NTRK3_HUMAN    528    839'
  assert.equal(matchingSites(dbref,doc,match(),'G696A').length,1)
  assert.equal(matchingSites(dbref.replace('528    839','529    840'),doc,match(),'G696A').length,0)
  entity.changes='G696A, P700L'
  assert.equal(match().exact,true)
  assert.equal(match().reference,false)
  assert.equal(classify({constructs:[entity]},'EGFR','G696A').exact,false)
})
test('chart persistence preserves scans, source pins, missing measurements and optimistic revisions across restart',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'chart-test-'))
  let store=patientStore(folder,folder,folder)
  try{
    const d=makeProject({kind:'sequence',sequence:'AGVV',shape:'extended'},{name:'Demo'})
    d.options.selected=0
    const p=await residuePin(d,'rama')
    const record=blank('Research'),id=record.id
    const scan={dims:[2,2,2],spacing:[1,1,1],data:Uint8Array.of(0,1,2,3,4,5,6,7)}
    assert.throws(()=>store.request('save',{id,record,rev:0,scan:{...scan,dims:[2,2,1]}}))
    assert.equal(store.request('save',{id,record,rev:0,scan}),1)
    record.pins.push(p)
    assert.equal(store.request('save',{id,record,rev:1}),2)
    assert.throws(()=>store.request('save',{id,record,rev:1}),/changed/)
    store.close()
    store=patientStore(folder,folder,folder)
    const read=store.request('read',{id})
    assert.equal(read.scan.data[7],7)
    const restored=read.record.pins[0]
    assert.equal(restored.values.phi,null)
    assert.ok(await verifyPoint(d,restored))
    assert.ok(!await verifyPoint(d,{...restored,lineage:'stale'}))
    assert.ok(!await verifyPoint(d,{...restored,revision:2}))
    assert.equal(store.request('read',{id:blank('Other').id}),null)
  }finally{store.close();rmSync(folder,{recursive:true,force:true})}
})

test('Investigator pins retain exact atom/model targets and accept older residue-only pins',async()=>{
  const d=makeProject({kind:'sequence',shape:'extended',sequence:'AGV'})
  d.options.selected=1
  d.options.atom=d.model.residues[1].atoms[1]
  const p=JSON.parse(JSON.stringify(await residuePin(d,'rama')))
  assert.equal(p.target.atom.serial,d.model.atoms[d.options.atom].serial)
  assert.ok(await verifyPoint(d,p))
  assert.equal(await verifyPoint(d,{...p,modelId:'different'}),false)
  p.target.atom.serial+=100
  assert.equal(await verifyPoint(d,p),false)
  delete p.target
  delete p.modelId
  assert.ok(await verifyPoint(d,p))
})
