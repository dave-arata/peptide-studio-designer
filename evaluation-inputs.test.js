import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import reader from './evaluation-inputs.cjs'

const {readPanel}=reader
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
// Synthetic text tests import and cache integrity only. Scheduler validates chemistry.
function fixture(){
  const model={code:'demo',role:'Development',family:'control',series:'test1',training:'Unknown',
    reason:'',chain:'A',sequence:'GAAA',smiles:'CCO'}
  const held={...model,code:'case.2',role:'Held out',family:'new',series:'test2',
    sequence:'AAAA',smiles:'C/C=C\\C',proteinPdb:'ATOM      1  CA  ALA A   1       1.000   0.000   0.000\r\nEND\r\n',
    ligandSdf:'example\n  synthetic\n\nM  END\n$$$$\n'}
  return {format:'peptide-studio-reference-panel/1',scope:'Public synthetic example',
    rows:[model,held,{code:'skip',role:'Excluded',reason:'Missing reference'}]}
}
async function setup(t){
  const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'ps-panel-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const user=path.join(root,'profile'),file=path.join(root,'sample.pspanel')
  const cache=path.join(user,'evaluation-inputs'),read=()=>readPanel(file,user)
  const write=panel=>fs.writeFile(file,JSON.stringify(panel))
  return {root,user,file,cache,read,write}
}

test('reference panel maps fields to two local fixed names, preserves bytes and reuses content',async t=>{
  const {write,read,file,cache}=await setup(t)
  const p=fixture()
  await write(p)
  const [a,b]=await Promise.all([read(),read()])
  assert.deepEqual(a,b)
  assert.equal(a.name,'sample.pspanel')
  assert.equal(a.sha256,sha(await fs.readFile(file)))
  assert.equal(a.scope,p.scope)
  assert.deepEqual(a.rows[2],p.rows[2])
  assert.deepEqual(a.rows[0].checked,{chain:'A',sequence:'GAAA',smiles:'CCO',referenceProtein:'',referenceLigand:''})
  const h=a.rows[1],r=h.checked
  assert.equal(h.proteinPdb,undefined)
  assert.equal(h.ligandSdf,undefined)
  assert.equal(r.smiles,p.rows[1].smiles)
  assert.equal(path.dirname(r.referenceProtein),path.dirname(r.referenceLigand))
  assert.equal(path.dirname(path.dirname(r.referenceProtein)),cache)
  assert.match(path.basename(path.dirname(r.referenceProtein)),/^[a-f0-9]{64}$/)
  assert.equal(path.basename(r.referenceProtein),'reference.pdb')
  assert.equal(path.basename(r.referenceLigand),'reference.sdf')
  assert.equal(await fs.readFile(r.referenceProtein,'utf8'),p.rows[1].proteinPdb)
  assert.equal(await fs.readFile(r.referenceLigand,'utf8'),p.rows[1].ligandSdf)
  assert.equal((await fs.stat(r.referenceLigand)).mode&0o222,0)
  const original=await fs.stat(r.referenceProtein)
  p.rows[1].code='other'
  await write(p)
  const renamed=await read()
  assert.notEqual(renamed.sha256,a.sha256)
  assert.deepEqual(renamed.rows[1].checked,r)
  assert.equal((await fs.stat(r.referenceProtein)).mtimeMs,original.mtimeMs)
  p.rows[1].ligandSdf+=' \n'
  await write(p)
  assert.notEqual((await read()).rows[1].checked.referenceProtein,r.referenceProtein)
  assert.equal((await fs.readdir(cache)).length,2)
})

test('changed cache bytes are detected and never overwritten',async t=>{
  const {write,read}=await setup(t)
  const p=fixture()
  await write(p)
  const {referenceLigand}= (await read()).rows[1].checked
  await fs.chmod(referenceLigand,0o600)
  const altered=p.rows[1].ligandSdf.replace('example','changed')
  await fs.writeFile(referenceLigand,altered)
  await assert.rejects(read(),/changed/)
  assert.equal(await fs.readFile(referenceLigand,'utf8'),altered)
})

test('format, identifiers, declarations, sizes and untrusted path fields are checked before caching',async t=>{
  const {write,read,cache}=await setup(t)
  for(const change of [
    p=>p.format='untrusted',p=>p.scope='tiny',p=>p.path='relative',p=>p.rows=[],
    p=>p.rows=Array(33).fill(p.rows[0]),p=>p.rows[2].code='DEMO',p=>p.rows[2].reason='',
    p=>p.rows[2].checked={},p=>p.rows[2].proteinPdb='private',p=>p.rows[2].code='../case',
    p=>p.rows[0].chain='../A',p=>p.rows[0].sequence='bad input',p=>p.rows[0].smiles='../../x.sdf',
    p=>p.rows[0].smiles='CCO\nfilename',p=>p.rows[0].role='Test',p=>p.rows[0].series='/tmp',
    p=>p.rows[0].reason='x'.repeat(181),p=>p.rows[0].training='No overlap identified',
    p=>p.rows[1].training='Known overlap',p=>p.rows[1].training='unexpected',
    p=>p.rows[1].referenceProtein='C:\\data.pdb',p=>p.rows[1].family='..',
    p=>delete p.rows[1].proteinPdb,p=>delete p.rows[1].ligandSdf,
    p=>p.rows[1].proteinPdb='\\\\server\\data.pdb',p=>p.rows[1].ligandSdf='file:///data.sdf',
    p=>p.rows[1].proteinPdb+='\0',p=>p.rows[1].ligandSdf+='a'.repeat(1000000),
    p=>p.rows[1].proteinPdb+='x'.repeat(12000000),
    p=>Object.defineProperty(p.rows[1],'__proto__',{enumerable:true,value:{security:'unchecked'}})
  ]){
    const p=fixture()
    change(p)
    await write(p)
    await assert.rejects(read(),Error,String(change))
  }
  await assert.rejects(fs.stat(cache),{code:'ENOENT'})
})

test('requires explicit ordinary local UTF-8 input and bounded size',async t=>{
  const {user,file,read}=await setup(t)
  for(const name of ['relative.pspanel','\\\\server\\share\\a.pspanel',file+':data.pspanel',file+'.txt',file+path.sep+'..'+path.sep+'a.pspanel']){
    await assert.rejects(readPanel(name,user),/local/)
  }
  await fs.writeFile(file,Buffer.concat([Buffer.from(JSON.stringify(fixture())),Buffer.from([255])]))
  await assert.rejects(read(),/UTF-8/)
  await fs.truncate(file,32*1024*1024+1)
  await assert.rejects(read(),/oversized/)
})

test('rejects linked input directories, cache junctions and aliased files',async t=>{
  const {root,cache,file,read,user,write}=await setup(t)
  await write(fixture())
  const linked=path.join(root,'linked')
  const actual=path.join(root,'actual')
  await fs.mkdir(actual)
  await fs.copyFile(file,path.join(actual,'example.pspanel'))
  await fs.symlink(actual,linked,'junction')
  await assert.rejects(readPanel(path.join(linked,'example.pspanel'),user),/redirected/)
  await fs.mkdir(user)
  await fs.symlink(actual,cache,'junction')
  await assert.rejects(read(),/redirected/)
  assert.deepEqual(await fs.readdir(actual),['example.pspanel'])
  await fs.unlink(cache)
  const {referenceProtein}= (await read()).rows[1].checked
  const alias=path.join(root,'unexpected.pdb')
  await fs.link(referenceProtein,alias)
  await assert.rejects(read(),/links/)
})
