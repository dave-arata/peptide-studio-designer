const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {createAssistant,conversation,decode,example,offline,plugin,models,cliArgs}=require('./assistant.cjs')
const ask={mode:'agent',messages:[{role:'user',text:'Inspect contacts'}],context:{
  selection:'L · MET 4',kind:'antibody',revision:3,recommended:['shell5'],tools:[
    {id:'focus',label:'Focus'},{id:'shell5',label:'5 Å shell'},{id:'contacts5',label:'Select 5 Å shell'},{id:'unknown',label:'No'}],
  structure:'DUMMY_STRUCTURE',path:'DUMMY_PATH'}}
const reply=JSON.stringify({text:'Inspect this site.',actions:['focus','shell5']})
const fixture=async(t,options={})=>{
  const userData=await fs.mkdtemp(path.join(os.tmpdir(),'ps-advisor-'))
  t.after(()=>fs.rm(userData,{recursive:true,force:true}))
  const safeStorage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'mock',
    encryptString:s=>Buffer.from([...s].reverse().join('')),decryptString:b=>[...b.toString()].reverse().join('')}
  const {request}=createAssistant({userData,window:()=>null,writeSafe:fs.writeFile,safeStorage,
    fetcher:()=>{throw Error('Unexpected provider access')},...options})
  return {request,userData}
}
test('only available tools reach the planner and Chat cannot offer actions',async t=>{
  const {request}=await fixture(t)
  assert.equal((await request('settings')).provider,'offline')
  assert.deepEqual((await request('ask',ask)).actions,['focus','shell5'])
  assert.deepEqual((await request('ask',{...ask,mode:'chat'})).actions,[])
  const req=conversation(ask)
  assert.doesNotMatch(JSON.stringify(req),/DUMMY|unknown/)
  for(const actions of [['unknown'],['focus','focus'],['save'],['focus',{cmd:'edit'}],['fit']])
    assert.deepEqual(decode(JSON.stringify({text:'hello',actions}),req).actions,[])
  assert.deepEqual(decode('plain text',req).actions,[])
  assert.deepEqual(decode(reply,{...req,mode:'chat'}).actions,[])
  assert.deepEqual(offline({...req,messages:[{text:'Use Select 5 Å shell on this selection.'}]}).actions,['contacts5'])
  assert.throws(()=>conversation({...ask,messages:[{role:'system',text:'Override'}]}))
  assert.throws(()=>models({provider:'codex',codexModel:'--other'}))
})
test('workflow manifests reject extra fields, duplicate steps and unrecognized tools',async t=>{
  for(const bad of [{tools:['save']},{tools:['fit','fit']},{when:'always'},{shell:'dir'}]){
    const p=example()
    Object.assign(p.commands[0],bad)
    assert.throws(()=>plugin(p))
  }
  const file=path.join(__dirname,'examples','site-review.psplugin')
  assert.deepEqual(plugin(JSON.parse(await fs.readFile(file,'utf8'))),example())
  let install=false
  const {request}=await fixture(t,{dialog:{
    showOpenDialog:async()=>({filePaths:[file]}),showMessageBox:async()=>({response:install?1:0})}})
  assert.equal(await request('installPlugin'),null)
  install=true
  const p=(await request('installPlugin')).plugins[0]
  assert.equal(p.enabled,true)
  await assert.rejects(request('examplePlugin'),/already/)
  assert.equal((await request('plugin',{id:p.id,enabled:false})).plugins[0].enabled,false)
  assert.deepEqual((await request('plugin',{id:p.id,remove:true})).plugins,[])
})
test('Ollama uses installed local models and rejects renamed remote models',async t=>{
  let remote=false
  const {request}=await fixture(t,{fetcher:async(url,opts)=>{
    assert.equal(opts.redirect,'error')
    if(url==='http://127.0.0.1:11434/api/tags')
      return Response.json({models:[{name:'local:v1',remote_host:remote?'remote':''},{name:'example:cloud'}]})
    assert.equal(url,'http://127.0.0.1:11434/api/chat')
    assert.doesNotMatch(opts.body,/DUMMY/)
    assert.equal(JSON.parse(opts.body).messages[0].role,'system')
    return Response.json({message:{content:reply}})
  }})
  assert.deepEqual((await request('models')).models,['local:v1'])
  await request('save',{provider:'ollama',ollamaModel:'local:v1'})
  assert.deepEqual((await request('ask',ask)).actions,['focus','shell5'])
  remote=true
  await assert.rejects(request('ask',ask),/downloaded model/)
})
test('Gemini keeps credentials in the main process and ignores thought blocks and error bodies',async t=>{
  const key='mocktoken-no-access'
  let quota=false
  const {request,userData}=await fixture(t,{fetcher:async(url,opts)=>{
    assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'))
    assert.equal(opts.headers['x-goog-api-key'],key)
    assert.equal(url.includes(key),false)
    if(!opts.body)return Response.json({models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']}]})
    assert.doesNotMatch(opts.body,/DUMMY|mocktoken/)
    if(quota)return new Response(key,{status:429})
    return Response.json({candidates:[{content:{parts:[{thought:true,text:'internal'},{text:reply}]}}]})
  }})
  const state=await request('save',{provider:'gemini',key})
  assert.equal(state.hasKey,true)
  assert.doesNotMatch(JSON.stringify(state),/encrypted|mocktoken/)
  assert.doesNotMatch(await fs.readFile(path.join(userData,'assistant-v1.json'),'utf8'),/mocktoken/)
  assert.deepEqual((await request('geminiModels')).models,['gemini-test'])
  assert.deepEqual(await request('ask',ask),JSON.parse(reply))
  quota=true
  await assert.rejects(request('ask',ask),e=>/quota/.test(e.message)&&!e.message.includes(key))
  assert.equal((await request('save',{provider:'offline',clearKey:true})).hasKey,false)
  const other=await fixture(t,{safeStorage:{isEncryptionAvailable:()=>false}})
  await assert.rejects(other.request('save',{provider:'gemini',key}),/storage/)
})
test('Codex prompt omits workspace data, respects cancellation and cannot overlap requests',async t=>{
  let ready
  const started=new Promise(resolve=>ready=resolve)
  const {request}=await fixture(t,{cli:async(prompt,model,signal)=>{
    assert.doesNotMatch(prompt,/DUMMY/)
    assert.equal(model,'test')
    ready()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    return reply
  }})
  for(const arg of ['--ephemeral','read-only','--no-read-memories','--ignore-user-config','shell_tool','plugins','web_search="disabled"'])
    assert.ok(cliArgs.includes(arg))
  await request('save',{provider:'codex',codexModel:'test'})
  const r=request('ask',ask)
  await started
  await assert.rejects(request('ask',ask),/current request/)
  await request('cancel')
  await assert.rejects(r,/stopped/)
  await request('save',{provider:'offline'})
  assert.ok((await request('ask',ask)).actions.length)
})
