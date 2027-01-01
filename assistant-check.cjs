// Run offline by default. No caller message, project files, keys or real chat state are read.
const assert=require('node:assert/strict')
const {createAntigravity}=require('./antigravity.cjs')
const {createAssistant}=require('./assistant.cjs')
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const prompt='Synthetic project. Reply with exactly STUDIO-30. No tools.'
const result=response=>JSON.stringify({event:'result',result:{status:'SUCCESS',response}})
async function offline(){
  const userData=await fs.mkdtemp(path.join(os.tmpdir(),'ps30-check-'))
  const item={mode:'chat',messages:[{role:'user',text:prompt}],context:{tools:[]}}
  let outcome='ok',ready
  const started=new Promise(resolve=>{ready=resolve})
  const provider=createAntigravity(async()=>'test',async(_,args,signal,input)=>{
    if(args[0]==='login'){assert.equal(args[1],'--status');return ''}
    assert.deepEqual(args.slice(-2),['--model','synthetic-v1'])
    assert.ok(input.includes(prompt))
    if(outcome==='cancel')return new Promise((_,reject)=>{
      signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true})
      ready()
    })
    if(outcome==='quota')throw Object.assign(new Error('hidden'),{stderr:'429 quota PRIVATE'})
    if(outcome==='unavailable')throw Object.assign(new Error('hidden'),{stderr:'model not found PRIVATE'})
    return result(JSON.stringify({text:'STUDIO-30',actions:[]}))
  })
  const {request}=createAssistant({userData,writeSafe:fs.writeFile,antigravity:provider})
  try{
    await request('save',{provider:'antigravity',antigravityModel:'synthetic-v1'})
    assert.equal((await request('ask',item)).text,'STUDIO-30')
    for(const [mode,re] of [['unavailable',/model unavailable/i],['quota',/quota/i]]){
      outcome=mode
      await assert.rejects(request('ask',item),e=>re.test(e.message)&&!e.message.includes('PRIVATE'))
    }
    outcome='cancel'
    const pending=request('ask',item)
    await Promise.race([started,pending])
    await request('cancel')
    await assert.rejects(pending,/stopped/)
    outcome='ok'
    assert.equal((await request('ask',item)).text,'STUDIO-30')
    return {simulation:'passed',model:true,unavailable:true,quota:true,cancel:true,retry:true}
  }finally{
    await fs.rm(userData,{recursive:true,force:true})
  }
}
async function live(model){
  const agy=createAntigravity()
  const reply=await agy.ask(prompt,model,AbortSignal.timeout(90000))
  assert.equal(reply.trim(),'STUDIO-30','Unexpected synthetic response')
  const ctrl=new AbortController()
  const timer=setTimeout(()=>ctrl.abort(),1000)
  try{
    await agy.ask(prompt,model,ctrl.signal)
    return {model:model||'default',reply:true,cancel:'Request returned before cancellation'}
  }catch(e){
    if(!ctrl.signal.aborted)throw e
    return {model:model||'default',reply:true,cancel:'Aborted locally'}
  }finally{clearTimeout(timer)}
}
async function run(args){
  if(args.length&&!(args[0]==='--allow-live'&&args.length<=2))throw Error('Usage: node assistant-check.cjs [--allow-live [model-id]]')
  const simulated=await offline()
  console.log(JSON.stringify(simulated))
  if(args.length)console.log(JSON.stringify({live:await live(args[1]||'')}))
}
if(require.main===module)run(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={offline}
