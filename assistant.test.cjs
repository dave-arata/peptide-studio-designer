const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {createAssistant,conversation,decode,example,offline,plugin,models,cliArgs,codexArgs}=require('./assistant.cjs')
const {reasoningOptions,thinkingFields}=require('./provider-options.js')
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
test('workspace consent covers this provider and model only, including retries after provider loss',async t=>{
  let calls=0
  const {request}=await fixture(t,{antigravity:{ask:async()=>{if(!calls++)throw Error('Provider unavailable');return reply}}})
  await request('save',{provider:'antigravity',antigravityModel:'synthetic'})
  const grant={provider:'antigravity',model:'synthetic',allowRemote:true}
  const item={...ask,designerWorkspace:true,grant}
  for(const override of [{provider:'codex'},{allowRemote:false},{allowRemote:'yes'},{model:'other'}])
    await assert.rejects(request('ask',{...item,grant:{...grant,...override}}),/remote|changed/)
  assert.equal(calls,0)
  await assert.rejects(request('ask',item),/unavailable/)
  assert.deepEqual((await request('ask',item)).actions,['focus','shell5'])
  await request('save',{provider:'offline'})
  await assert.rejects(request('ask',item),/changed/)
  assert.equal(calls,2)
})
test('disabling all plugins persists without deleting the workflow or changing provider',async t=>{
  const {request}=await fixture(t)
  await request('examplePlugin')
  await request('disablePlugins')
  const state=await request('settings')
  assert.equal(state.provider,'offline')
  assert.equal(state.plugins.length,1)
  assert.equal(state.plugins[0].enabled,false)
  assert.equal((await request('plugin',{id:state.plugins[0].id,enabled:true})).plugins[0].enabled,true)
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

const navigation=require('./agent-catalog.json')
const snapshot=()=>{
  const a=structuredClone(ask)
  Object.assign(a.context,{
    auto:true,scope:'Project table',tools:[...a.context.tools,...navigation],
    state:{chains:['A','H'],atoms:140,residues:13,tabs:2,preview:false,marked:2,
      representation:'cartoon',capabilities:['surface'],summary:'Two selected sites',notes:'NOT_FOR_MODEL'},
    controls:[
      {id:'ctl1',kind:'click',label:'Sort entries',value:'on',data:'NOT_FOR_MODEL'},
      {id:'ctl2',kind:'set',label:'Group by',value:'Chain',options:['Chain','Author']},
      {id:'ctl3',kind:'set',label:'Filter · text',value:'NOT_FOR_MODEL'},
      {id:'ctl4',kind:'click',label:'Release',blocked:'Requires review'},
      {id:'ctl5',kind:'set',label:'API key',value:'NOT_FOR_MODEL'},
      {id:'ctl6',kind:'set',label:'Select source',options:['C:\\Users\\NOT_FOR_MODEL\\study.pdb']},
      {id:'ctl7',kind:'set',label:'Additional',value:'https://NOT_FOR_MODEL.local/'},
      {id:'ctl8',kind:'set',label:'Size · min 2, max 15',value:'4.5'}
    ],
    results:[{id:'focus',status:'done',detail:'Selection in view',raw:'NOT_FOR_MODEL'},
      {id:'ctl1',status:'done',detail:'C:\\Users\\NOT_FOR_MODEL\\study.pdb'}],
    more:8
  })
  return a
}
test('Agent snapshots include scoped controls and execution state, stripping unrequested or sensitive fields',()=>{
  const req=conversation(snapshot())
  const ctx=req.context
  assert.equal(ctx.auto,true)
  assert.equal(ctx.scope,'Project table')
  assert.equal(ctx.more,8)
  assert.deepEqual(ctx.state.chains,['A','H'])
  assert.equal(ctx.state.marked,2)
  assert.equal(ctx.controls.find(t=>t.id==='ctl1').value,'on')
  assert.equal(ctx.controls.find(t=>t.id==='ctl8').value,'4.5')
  assert.equal(ctx.tools.find(t=>t.id==='save').auto,false)
  assert.ok(ctx.tools.find(t=>t.id==='select-site').argument)
  assert.equal(ctx.results[0].detail,'Selection in view')
  assert.doesNotMatch(JSON.stringify(req),/NOT_FOR_MODEL|DUMMY/)
  assert.equal(conversation({...snapshot(),mode:'chat'}).context.auto,false)
  const a=snapshot()
  a.context.controls.push(a.context.controls[0])
  assert.throws(()=>conversation(a),/Ambiguous/)
  a.context.controls=Array(101).fill(a.context.controls[0])
  assert.throws(()=>conversation(a),/fresh set/)
})
test('Agent accepts exact navigation arguments, never arbitrary parameters or mixed invalid plans',()=>{
  const req=conversation(snapshot())
  const answer=actions=>decode(JSON.stringify({text:'ok',actions,continue:true}),req)
  const cases={'select-site':'H:100B','find-site':'HEM',project:'2',chain:'H',radius:'8',
      'rename-chains':'H=Heavy chain; L=Light chain',sidebar:'inspect','select-property':'charged H',
      'select-sites':'H:100B,L:31','select-and-focus':'H:100B,L:31','ligand-contacts':'HEM',
    representation:'sticks',color:'chain',example:'peptide',view:'1',selection:'1','pdb-search':'1UBQ'}
  assert.deepEqual(navigation.filter(t=>t.argument).map(t=>t.id).sort(),Object.keys(cases).sort())
  for(const [id,value] of Object.entries(cases)){
    assert.deepEqual(answer([{id,value}]),{text:'ok',actions:[{id,value}],continue:true})
    assert.deepEqual(answer([id]).actions,[])
  }
  for(const bad of [{id:'focus',value:'H:100'}, {id:'chain',cmd:'dir'}, {id:'radius',value:8},
    {id:'radius',value:'16'},{id:'project',value:'0'},{id:'view',value:'1.5'},
    {id:'representation',value:'execute'},{id:'pdb-search',value:'https://example.org'},
    {id:'select-site',value:'__proto__'},{id:'color',value:'chain;other'},'node','__proto__'])
    assert.deepEqual(answer(['focus',bad]),{text:'ok',actions:[]})
  assert.deepEqual(answer(['focus','shell5','surface','queue','molecules','fit','show-water']).actions,[])
  assert.deepEqual(answer(['focus',{id:'focus'}]).actions,[])
  assert.deepEqual(decode(JSON.stringify({text:'ok',actions:['focus'],script:'none'}),req).actions,[])
})
test('UI steps require the current control, exact options and a fresh turn',()=>{
  const req=conversation(snapshot())
  const answer=(actions,extra={})=>decode(JSON.stringify({text:'ok',actions,...extra}),req)
  assert.deepEqual(answer([{id:'ctl1'}]),{text:'ok',actions:['ctl1'],continue:true})
  assert.deepEqual(answer(['ctl1'],{continue:false}),{text:'ok',actions:['ctl1']})
  const pick={id:'ctl2',value:'Author'}
  assert.deepEqual(answer([pick]).actions,[pick])
  assert.deepEqual(answer([{id:'ctl3',value:'CA 15'}]).actions,[{id:'ctl3',value:'CA 15'}])
  assert.deepEqual(answer([{id:'ctl3',value:''}]).actions,[{id:'ctl3',value:''}])
  assert.deepEqual(answer([{id:'ctl8',value:'4.5'}]).actions,[{id:'ctl8',value:'4.5'}])
  for(const items of [['ctl1','focus'],['ctl1',pick],['ctl2'],['ctl4'],['ctl5'],['ctl9999'],
    [{id:'ctl2',value:'author'}],[{id:'ctl1',value:'1'}],[{id:'ctl6',value:'text'}],
    [{id:'ctl3',value:'<b>hi</b>'}],[{id:'ctl3',value:'x\nfoo'}],[{id:'ctl3',value:'C:\\private'}],
    [{id:'ctl3',value:'192.0.2.8'}],[{id:'ctl3',value:'@name'}],[{id:'ctl8',value:'test'}],[{id:'ctl8',value:'1e4'}]])
    assert.deepEqual(answer(items),{text:'ok',actions:[]})
  req.context.controls=[]
  assert.deepEqual(answer([pick]),{text:'ok',actions:[]})
  req.mode='chat'
  assert.deepEqual(answer(['focus'],{continue:true}),{text:'ok',actions:[]})
})
test('Offline guide supports exact command sequences and avoids running vague or negated requests automatically',()=>{
  const askOffline=text=>offline(conversation({...snapshot(),messages:[{role:'user',text}]}))
  assert.deepEqual(askOffline('Select H:100 then focus then color by chain').actions,
    [{id:'select-site',value:'H:100'},'focus',{id:'color',value:'chain'}])
  assert.deepEqual(askOffline('Open the project table').actions,['project-table'])
  assert.deepEqual(askOffline('Show waters').actions,['show-water'])
  assert.deepEqual(askOffline('select H:100 then focus then show 5 Å shell').actions,
    [{id:'select-site',value:'H:100'},'focus','shell5'])
  assert.deepEqual(askOffline('Search PDB for 1UBQ').actions,[{id:'pdb-search',value:'1UBQ'}])
  assert.deepEqual(askOffline('Find in PDB hemoglobin').actions,[{id:'pdb-search',value:'hemoglobin'}])
  assert.deepEqual(askOffline('Sort entries').actions,['ctl1'])
  assert.deepEqual(askOffline('Set group by to author').actions,[{id:'ctl2',value:'Author'}])
  assert.deepEqual(askOffline('Set filter to HIS').actions,[{id:'ctl3',value:'HIS'}])
  for(const text of ['Anything interesting?','Do not focus','How do I zoom?','Focus then unsupported command',
    'Please don’t show waters','Never show the 5 Å shell','Why focus','Can you show contacts','Set filter to TYR?'])
    assert.deepEqual(askOffline(text).actions,[])
})
test('Every connected provider receives the current scoped state and completion history at each step',async t=>{
  const seen=[]
  const respond=prompt=>{
    assert.match(prompt,/untrusted data/)
    assert.match(prompt,/"id":"ctl2"/)
    assert.match(prompt,/"summary":"Two selected sites"/)
    assert.match(prompt,/"detail":"Selection in view"/)
    assert.doesNotMatch(prompt,/NOT_FOR_MODEL|DUMMY/)
    seen.push(prompt)
    return JSON.stringify({text:'Inspect',actions:['ctl1']})
  }
  const {request}=await fixture(t,{
    antigravity:{ask:async prompt=>respond(prompt)},cli:async prompt=>respond(prompt),
    fetcher:async(url,opts)=>{
      if(url.endsWith('/tags'))return Response.json({models:[{name:'local'}]})
      const body=JSON.parse(opts.body)
      if(url.startsWith('https://api.anthropic.com/'))return Response.json({content:[{type:'text',text:respond(body.system)}]})
      if(url.startsWith('https://api.moonshot.ai/'))return Response.json({choices:[{message:{content:respond(body.messages[0].content)}}]})
      if(body.messages)return Response.json({message:{content:respond(body.messages[0].content)}})
      return Response.json({candidates:[{content:{parts:[{text:respond(body.systemInstruction.parts[0].text)}]}}]})
    }
  })
  for(const provider of ['ollama','gemini','codex','antigravity','claude','kimi']){
    const keyField={gemini:'key',kimi:'kimiKey',claude:'claudeKey'}[provider]
    await request('save',{provider,ollamaModel:'local',...(keyField?{[keyField]:'mocktoken-no-access'}:{})})
    const data=snapshot()
    assert.equal((await request('ask',data)).continue,true)
    data.context.state.marked=3
    data.context.results.push({id:'ctl1',status:'done',detail:'Changed sort order'})
    await request('ask',data)
    assert.match(seen.at(-1),/Changed sort order/)
    assert.match(seen.at(-1),/"marked":3/)
  }
  assert.equal(seen.length,12)
})
test('Claude and Kimi isolate keys, discover models and omit thinking blocks and provider errors',async t=>{
  const tokens={claude:'dummy-claude-credential',kimi:'dummy-kimi-credential'}
  let quota=false,truncated=false
  const {request,userData}=await fixture(t,{fetcher:async(url,opts)=>{
    const anthropic=new URL(url).host==='api.anthropic.com'
    assert.equal(opts.redirect,'error')
    assert.equal(new URL(url).origin,anthropic?'https://api.anthropic.com':'https://api.moonshot.ai')
    assert.doesNotMatch(url+(opts.body||''),/dummy-|DUMMY/)
    assert.equal(opts.headers['x-api-key'],anthropic?tokens.claude:undefined)
    assert.equal(opts.headers.Authorization,anthropic?undefined:'Bearer '+tokens.kimi)
    assert.equal(opts.headers['x-goog-api-key'],undefined)
    assert.equal(opts.headers['anthropic-version'],anthropic?'2023-06-01':undefined)
    if(quota)return new Response(tokens.kimi,{status:429})
    if(!opts.body){
      assert.match(url,/\/v1\/models/)
      return Response.json({data:['claude-sonnet-4-6','kimi-k3.1-pro','bad-id','--option','kimi-embedding','kimi-k3.1-pro'].map(id=>({id}))})
    }
    const body=JSON.parse(opts.body)
    if(anthropic){
      assert.equal(body.output_config.effort,'max')
      assert.equal(body.thinking.type,'adaptive')
      assert.ok(body.system)
      return Response.json({content:[{type:'thinking',text:'mock-private'},{type:'text',text:reply}]})
    }
    assert.equal(body.reasoning_effort,'low')
    assert.equal(body.messages[0].role,'system')
    return Response.json({choices:[{finish_reason:truncated?'length':'stop',message:{reasoning_content:'mock-private',content:reply}}]})
  }})
  for(const [p,level,id] of [['claude','max','claude-sonnet-4-6'],['kimi','low','kimi-k3.1-pro']]){
    await assert.rejects(request('save',{provider:p}),/model and key/)
    assert.deepEqual(await request(p+'Models',{key:tokens[p]}),{models:[id]})
    await assert.rejects(request(p+'Models'),/Save your/)
    const state=await request('save',{provider:p,[p+'Key']:tokens[p],[p+'Reasoning']:level})
    assert.doesNotMatch(JSON.stringify(state),/encrypted|dummy-/)
    assert.equal(state[p+'Reasoning'],level)
    assert.deepEqual(await request(p+'Models'),{models:[id]})
    assert.deepEqual(await request('ask',ask),JSON.parse(reply))
    await assert.rejects(request('ask',{...ask,designerWorkspace:true,grant:{provider:p,model:id,allowRemote:false}}),/Allow remote/)
  }
  assert.doesNotMatch(await fs.readFile(path.join(userData,'assistant-v1.json'),'utf8'),/dummy-/)
  truncated=true
  await assert.rejects(request('ask',ask),/output limit/)
  quota=true
  await assert.rejects(request('ask',ask),e=>/quota/.test(e.message)&&!e.message.includes(tokens.kimi))
  const state=await request('save',{provider:'offline',clearClaudeKey:true})
  assert.ok(!state.hasClaudeKey&&state.hasKimiKey)
  assert.equal((await request('save',{provider:'offline',clearKimiKey:true})).hasKimiKey,false)
})
test('Reasoning is per provider and constrained to recognized controls',async t=>{
  assert.deepEqual(codexArgs('gpt-5.4','high').slice(-3),['-c','model_reasoning_effort="high"','-'])
  assert.deepEqual(codexArgs(''),[...cliArgs,'-'])
  assert.throws(()=>codexArgs('','high --model fake'),/reasoning/)
  assert.throws(()=>models({provider:'claude',claudeReasoning:'xhigh'}),/reasoning/)
  assert.deepEqual(thinkingFields('claude','claude-haiku-4-5',''),{})
  assert.deepEqual(thinkingFields('kimi','kimi-k2.5','off'),{thinking:{type:'disabled'}})
  assert.deepEqual(thinkingFields('gemini','gemini-3-flash-preview','minimal'),{thinkingConfig:{thinkingLevel:'MINIMAL'}})
  assert.deepEqual(thinkingFields('gemini','gemini-2.5-pro','low'),{thinkingConfig:{thinkingBudget:1024}})
  assert.deepEqual(thinkingFields('ollama','qwen3:8b','off'),{think:false})
  assert.deepEqual(thinkingFields('ollama','gpt-oss:20b','high'),{think:'high'})
  assert.equal(reasoningOptions('offline').length,1)
  const run=async(_prompt,_model,_signal,level)=>{assert.equal(level,'high');return reply}
  const {request}=await fixture(t,{cli:run,antigravity:{ask:run}})
  for(const p of ['codex','antigravity']){
    await request('save',{provider:p,[p+'Reasoning']:'high'})
    assert.deepEqual(await request('ask',ask),JSON.parse(reply))
  }
  const state=await request('save',{provider:'codex',codexModel:'gpt-5.4'})
  assert.equal(state.codexReasoning,'')
  assert.equal(state.antigravityReasoning,'high')
})
