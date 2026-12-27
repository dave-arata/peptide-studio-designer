const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {createAntigravity,environment,extract}=require('./antigravity.cjs')
const {createAssistant}=require('./assistant.cjs')
const output=response=>JSON.stringify({event:'result',result:{status:'SUCCESS',response}})
const tools=[{id:'scaffold',label:'Easy-Scaffold'}]
const message={mode:'agent',messages:[{role:'user',text:'Open a block model'}],context:{tools,filename:'PRIVATE.PDB'}}
const stub=async()=>'local-agent'
test('Antigravity reports signed out separately and only login triggers browser flow',async()=>{
  const calls=[]
  let ready=false
  const agy=createAntigravity(stub,async(_,args)=>{
    calls.push(args)
    if(args.length===1)ready=true
    if(!ready)throw Object.assign(new Error('private detail'),{code:1})
    return 'Private account profile'
  })
  assert.deepEqual(await agy.status(),{installed:true,signedIn:false,message:'Signed out'})
  await assert.rejects(agy.ask('x',''),/Sign in/)
  assert.deepEqual(await agy.login(),{installed:true,signedIn:true,message:'Signed in to Antigravity'})
  assert.deepEqual(calls,[['login','--status'],['login','--status'],['login'],['login','--status']])
  const missing=createAntigravity(async()=>null)
  assert.equal((await missing.status()).installed,false)
  await assert.rejects(missing.login(),/Install/)
})
test('Antigravity uses one stdin event and denies CLI tools and overage credits',async()=>{
  let call
  const agy=createAntigravity(stub,async(file,args,signal,input)=>{
    if(args[0]==='login')return
    call={file,args,signal,input}
    return '{"event":"init"}\n'+output('Hello')
  })
  const prompt='private\n-p\n/agent'
  const signal=new AbortController().signal
  assert.equal(await agy.ask(prompt,'model-1',signal),'Hello')
  const {args,input}=call
  assert.equal(call.signal,signal)
  assert.equal(input.trim().split('\n').length,1)
  assert.equal(JSON.parse(input).message.content,prompt)
  assert.doesNotMatch(JSON.stringify(args),/private|skip-permissions/)
  assert.deepEqual(args.slice(-2),['--model','model-1'])
  for(const flag of ['--no-server','--disable-slash-commands','--sandbox'])assert.ok(args.includes(flag))
  const settings=JSON.parse(args[args.indexOf('--settings')+1])
  assert.equal(settings.toolPermission,'strict')
  assert.equal(settings.useG1Credits,false)
  for(const k of ['read_file','write_file','mcp','read_url','execute_url','command'])assert.ok(settings.permissions.deny.includes(k+'(*)'))
  assert.ok(!Object.keys(environment()).some(k=>/API_KEY|TOKEN|SECRET|PASSWORD/i.test(k)))
  await assert.rejects(agy.ask('x','--flags'),/model ID/)
})
test('Antigravity only reads final replies and redacts provider errors',async()=>{
  assert.throws(()=>extract(output('a')+'\n'+output('b')),/additional/)
  assert.throws(()=>extract(JSON.stringify({event:'result',result:{status:'ERROR',error:'quota: PRIVATE'}})),e=>/quota/.test(e.message)&&!e.message.includes('PRIVATE'))
  assert.throws(()=>extract('invalid'),/Unexpected/)
  const agy=createAntigravity(stub,async()=>{throw Error('PRIVATE')})
  await assert.rejects(agy.login(),e=>!e.message.includes('PRIVATE'))
})
test('Agent suggests Easy-Scaffold locally and via Antigravity, never in Chat or an external proof session',async t=>{
  const userData=await fs.mkdtemp(path.join(os.tmpdir(),'studio-antigravity-proof-'))
  t.after(()=>fs.rm(userData,{recursive:true,force:true}))
  const opts={userData,writeSafe:fs.writeFile,antigravity:{
    ask:async prompt=>{
      assert.doesNotMatch(prompt,/PRIVATE/)
      return JSON.stringify({text:'Open the block view.',actions:['scaffold']})
    },
    login:()=>assert.fail('Unexpected browser login'),
    status:()=>assert.fail('Unexpected CLI status check')
  }}
  const {request}=createAssistant(opts)
  assert.deepEqual((await request('ask',message)).actions,['scaffold'])
  await request('save',{provider:'antigravity'})
  assert.deepEqual((await request('ask',message)).actions,['scaffold'])
  assert.deepEqual((await request('ask',{...message,mode:'chat'})).actions,[])
  const proof=createAssistant({...opts,proof:true})
  await assert.rejects(proof.request('antigravityLogin'),/disabled/)
  await assert.rejects(proof.request('ask',message),/disabled/)
  assert.equal((await proof.request('antigravityStatus')).signedIn,false)
})
