import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs/promises'
import path from 'node:path'
import suite from './investigator.cjs'
import {makeProject,serialize,restore} from './project.js'

test('single-use Investigator drafts accept a canonical sequence in a fresh project only',async t=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'designer-transfer-'))
  const dir=path.join(base,'Peptide Studio Investigator','outbox')
  await fs.mkdir(dir,{recursive:true})
  const id='1'.repeat(32)
  const args=['--investigator-draft='+id]
  const file=path.join(dir,id+'.json')
  const now=Date.now()
  const send=(sequence,created=now)=>fs.writeFile(file,JSON.stringify({sequence,created,version:1}))
  assert.equal(await suite.readDraft(base,['--investigator-draft=../../invalid']),null)
  await send('AACUU')
  await assert.rejects(suite.readDraft(base,args))
  await send('ARND',now-300001)
  await assert.rejects(suite.readDraft(base,args,now))
  await send('ARND')
  const sequence=await suite.readDraft(base,args,now)
  assert.equal(sequence,'ARND')
  await assert.rejects(suite.readDraft(base,args,now))
  const p=makeProject({kind:'sequence',sequence,shape:'extended'},{name:'Investigator draft'})
  assert.equal(restore(serialize(p)).model.residues.map(r=>r.letter).join(''),sequence)
  t.after(async()=>{await fs.rmdir(dir);await fs.rmdir(path.dirname(dir));await fs.rmdir(base)})
})
