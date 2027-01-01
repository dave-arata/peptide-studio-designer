import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import register from './runtime.cjs'

test('suite resolves its managed engine, honors custom queues and never silently switches on a disconnected drive',async t=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'suite-test-'))
  const old=process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA=tmp
  t.after(async()=>{
    if(old==null)delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA=old
    await fs.rm(tmp,{recursive:true,force:true})
  })
  const userData=path.join(tmp,'Peptide Studio Designer'),managed=path.join(tmp,'Peptide Studio','Compute')
  const custom=path.join(tmp,'custom')
  await fs.mkdir(userData)
  for(const root of [managed,custom]){
    await fs.mkdir(path.join(root,'.venv','Scripts'),{recursive:true})
    for(const item of ['studio_queue.py','studio_structure.py','.venv/Scripts/python.exe'])await fs.writeFile(path.join(root,item),'')
  }
  const handlers={}
  register({userData,handle:(k,v)=>handlers[k]=v,writeSafe:fs.writeFile,
    dialog:{showOpenDialog:async()=>({filePaths:[custom]})},window:()=>null})
  const current=()=>handlers.scheduler('location')
  assert.equal(await current(),managed)
  await handlers['connect-scheduler']()
  assert.equal(await current(),custom)
  await fs.rename(custom,custom+'-absent')
  assert.equal(await current(),null)
  await assert.rejects(handlers['connect-scheduler']('managed'),/installer/)
  for(const invalid of ['updating','1.0','not installed','2.0.0']){
    await fs.writeFile(path.join(managed,'suite-engine.version'),invalid)
    await assert.rejects(handlers['connect-scheduler']('managed'),/installer/)
    assert.equal(await current(),null)
  }
  for(const version of ['0.24.0','0.42.0','1.0.0']){
    await fs.writeFile(path.join(managed,'suite-engine.version'),version+'\n')
    assert.equal(await handlers['connect-scheduler']('managed'),managed)
  }
  assert.equal(await current(),managed)
})
