import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,rm,unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import storage from './antibody-store.cjs'
import {openVault,referenceProject} from './antibody-vault.js'
import {makeProject,restore,serialize} from './project.js'

const example=id=>readFile(new URL('./examples/'+id+(/^[0-9][A-Z0-9]{3}$/.test(id)?'.pdb':'.json'),import.meta.url),'utf8')
const defaults={version:'v1',parent:'1FDL',donor:'3HFM',scheme:'kabat'}
async function local(t){
  const dir=await mkdtemp(path.join(tmpdir(),'ps-antibody-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const io={example,antibodyVault:storage.createVaultStore(dir,writeFile)}
  return {io,api:await openVault(io),file:(kind,id)=>path.join(dir,'antibody-library',kind,id+'.json')}
}
test('a saved pair reopens at the original version, donor and CDRs after a later removal',async t=>{
  const {io,api}=await local(t)
  const v=await api.revise('v1',{label:'Curated',update:{id:'1FDL',name:'D1.3',annotation:'Fab control'}})
  const {heavy,light}=v.records[0]
  const letters=d=>d.positions.map(p=>p.letter).join('')
  const pair={heavy:letters(heavy),light:letters(light),library:'do-not-copy',specimen:'do-not-copy'}
  const first=await api.compare({...defaults,version:v.id,pair})
  const selected={heavy:first.chains.heavy.choices.slice(1,5).map(r=>r.key),light:first.references.light.slice(0,2)}
  const report=await api.compare({...defaults,version:v.id,pair,references:selected})
  const saved=await api.save('Replay test',report)
  assert.doesNotMatch(JSON.stringify(await io.antibodyVault('read','review',saved.id)),/do-not-copy/)
  const next=await api.revise(v.id,{label:'Without donor',remove:'3HFM'})
  await assert.rejects(api.compare({...defaults,version:next.id}),/unavailable/)
  const reopened=await openVault({...io})
  const result=await reopened.restore(saved.id)
  assert.equal(result.library.label,'Curated')
  assert.deepEqual(result.report,report)
  assert.equal(result.report.donor,'3HFM')
  assert.deepEqual(result.report.references,selected)
  const h=result.report.chains.heavy
  assert.equal(h.sites.find(s=>s.label==='82A').author,'83')
  assert.deepEqual(h.regions.filter(r=>r.name==='CDR3').map(r=>[r.start,r.end]),[['95','102']])
  assert.equal((await reopened.get('v1')).records[0].name,'D1.3 Fab')
  await reopened.deleteSaved(saved.id)
  assert.deepEqual(await reopened.saved(),[])
  await assert.rejects(reopened.restore(saved.id),/unavailable/)
})

test('author insertion, chain mapping and custom snapshot survive a workspace round trip',async t=>{
  const {api,io,file}=await local(t)
  const text=(await example('1FDL')).split('\n').map(line=>{
    if(line.startsWith('ATOM  ')&&line.slice(21,27)==='H  83 ')return line.slice(0,22)+'  82A'+line.slice(27)
    return line
  }).join('\n')
  const doc=makeProject({kind:'pdb',text})
  doc.observation={id:'private-chart-tag'}
  const v=await api.revise('v1',{label:'Test',add:{doc,heavy:'H',light:'L',name:'Local reference',annotation:'insertions'}})
  const r=v.records.at(-1)
  const copy=restore(serialize(referenceProject(r,'kabat')))
  assert.equal(copy.properties.template_id,r.id)
  assert.equal(copy.properties.library_version,v.id)
  assert.equal(copy.roles.H.display,'kabat')
  assert.equal(copy.roles.H.positions.find(p=>p.kabat==='82A').author,'82A')
  const stored=await readFile(file('source',r.hash),'utf8')
  assert.doesNotMatch(stored,/private-chart-tag/)
  const report=await api.compare({...defaults,version:v.id,parent:r.id})
  const saved=await api.save('Author code',report)
  assert.deepEqual((await (await openVault({...io})).restore(saved.id)).report,report)
  await unlink(file('source',r.hash))
  assert.ok((await api.versions()).find(e=>e.id===v.id).unavailable)
  await assert.rejects(api.restore(saved.id),/unavailable/)
  assert.equal((await api.get('v1')).records.length,5)
})

test('changed data, unavailable panel or missing model cannot impersonate an earlier comparison',async t=>{
  const {api,io,file}=await local(t)
  const report=await api.compare(defaults)
  const saved=await api.save('Original',report)
  const modified=structuredClone(report)
  modified.chains.heavy.regions[0].rmsd=100
  await assert.rejects(api.save('Altered',modified),/differ/)
  const damaged=await openVault({...io,example:async key=>{
    if(key!=='germline-panel')return example(key)
    const panel=JSON.parse(await example(key))
    panel.sets[0].release+='-updated'
    return JSON.stringify(panel)
  }})
  await assert.rejects(damaged.restore(saved.id),/original human/)
  await assert.rejects(openVault({...io,example:id=>id==='1FDL'?example('3HFM'):example(id)}),/1FDL.*changed/)
  const review=file('review',saved.id)
  await writeFile(review,(await readFile(review,'utf8')).replace('Original','Unknown'))
  assert.ok((await api.saved()).find(s=>s.id===saved.id).unavailable)
  await assert.rejects(api.restore(saved.id),/unavailable/)
})

test('storage rejects non-vault paths, overwrites and invalid library changes',async t=>{
  const {api,io}=await local(t)
  const v=await api.revise('v1',{label:'Local copy',remove:'1FDL'})
  const original=await io.antibodyVault('read','version',v.id)
  await assert.rejects(io.antibodyVault('create','version',v.id,original),/immutable/)
  await assert.rejects(io.antibodyVault('delete','version',v.id),/Unknown/)
  await assert.rejects(io.antibodyVault('read','version','../unsafe'),/Invalid/)
  await assert.rejects(api.revise('v1',{label:'Invalid',add:{doc:api.model((await api.get('v1')).records[0]),name:'Invalid',heavy:'L',light:'H'}}),/heavy and light/)
  await assert.rejects(api.revise(v.id,{label:'Bad',remove:'1FDL'}),/unavailable/)
})
