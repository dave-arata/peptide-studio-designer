import {hasNameStep} from './chain-names.js'
import {createAgentControls} from './agent-controls.js'
import {registerDock} from './studio-dock.js'
import {runAgent,lastSidebar} from './agent-loop.js'
import {collectJobs,startJobs,canUndo} from './agent-effects.js'
import {focusedContext,isChemistry,livePin,measure} from './agent-chemistry.js'
import {mountDrawer} from './agent-drawer.js'
import {reasoningOptions,modelDefaults} from './provider-options.js'
// Chats live in memory, partitioned by project and provider. No transcript enters project files.
const providers={offline:'Offline guide',antigravity:'Antigravity',ollama:'Ollama',gemini:'Gemini API',codex:'Codex',claude:'Claude',kimi:'Kimi'}
const destinations={offline:'Runs on this computer',antigravity:'Sent via Google Antigravity',ollama:'Local Ollama server',
  gemini:'Sent to Google Gemini',codex:'Sent through Codex CLI',claude:'Sent to Anthropic',kimi:'Sent to Moonshot AI'}
const agentIcon='<img class="hmPortrait" src="./agent-icon.png" alt="">'
const signs={
  detach:'M13 4h7v7M20 4l-9 9M9 5H4v15h15v-5',
  close:'M6 6 18 18M6 18 18 6',clear:'M12 5v14M5 12h14',
  settings:'M4 6h4m3 0h9M4 12h9m3 0h4M4 18h3m3 0h10M11 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm5 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-6 6a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z'
}
function el(tag,text='',className=''){
  const n=document.createElement(tag)
  if(text)n.textContent=text
  if(className)n.className=className
  return n
}
function wrap(tag,cls,...children){
  const n=el(tag,'',cls)
  n.append(...children)
  return n
}
const note=s=>el('p',s,'hmNote')
const line=(...children)=>wrap('div','hmLine',...children)
const named=(id,n)=>Object.assign(n,{id:'hm'+id})
const field=(label,input)=>wrap('label','hmField',label,input)
const button=(id,label,fn,cls='')=>{
  const b=el('button',label,cls)
  if(id)named(id,b)
  b.type='button'
  b.onclick=fn
  return b
}
function icon(id,label,sign,fn){
  const b=button(id,'',fn)
  b.setAttribute('aria-label',label)
  b.title=label
  b.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="'+signs[sign]+'"/></svg>'
  return b
}
function text(id,type='text',value=''){
  const input=named(id,el('input'))
  Object.assign(input,{type,value,spellcheck:false,autocomplete:'off'})
  return input
}
const shortError=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (Error: )?/,'').slice(0,500)

export function pluginCommands(plugins,ctx){
  const tools=new Map(ctx.tools.map(t=>[t.id,t]))
  return (plugins||[]).filter(p=>p.enabled).flatMap(p=>p.commands.filter(c=>
    (c.when==='any'||c.when===ctx.kind||c.when==='selection'&&ctx.selection)&&
    c.tools.length&&c.tools.every(id=>tools.has(id))
  ).map(c=>({
    id:JSON.stringify([p.id,c.id]),label:c.label,tools:c.tools.slice(),
    description:p.name+' · '+c.tools.map(id=>tools.get(id).label).join(' → ')
  })))
}
export function messagesForModel(messages){
  const list=messages.filter(m=>!m.failed&&!m.local).slice(-20)
  if(list[0]?.role!=='user')list.shift()
  return list.map(({role,text})=>({role,text:text.slice(0,4000)}))
}
export function toolList(mode,actions,ctx){
  if(mode!=='agent'||!Array.isArray(actions))return []
  const tools=new Map(ctx.tools.map(t=>[t.id,t]))
  return [...new Set(actions)].filter(id=>tools.has(id)).map(id=>tools.get(id))
}
function identity(doc,ctx){
  return JSON.stringify([token(doc.model),token(doc.chainNames),token(doc.preview),ctx.selection,ctx.kind,ctx.revision,doc.options?.selected,doc.options?.marked,ctx.pinKey])
}
// A transcript must not retain every 3D model and preview it has seen.
const tokens=new WeakMap()
let lastToken=0
function token(value){
  if(!value||typeof value!=='object')return value
  if(!tokens.has(value))tokens.set(value,++lastToken)
  return tokens.get(value)
}
export function anchor(doc,ctx){
  return identity(doc,ctx)
}
export function matches(stamp,doc,ctx){
  return !!doc&&stamp===identity(doc,ctx)
}

export function actionState(item,stamp,owner,ctx){
  if(item.done)return item.id==='rename-chains'?'Applied':'Done'
  if(!matches(stamp,owner,ctx)||!item.control&&!ctx.tools.some(t=>t.id===item.id))return 'Stale'
  return item.auto===false?'Review':'Run'
}

// Capture only the originating view. Tab or tool changes during inference
// defer the navigation, even if the user later switches back. This watcher
// never stops the background computation or replays its other UI actions.
export function watchSidebar(doc){
  const panel=()=>doc.querySelector('#inspectorGrid [aria-pressed="true"]')?.dataset.panelTool
  const initial=panel()
  let touched=false
  const changed=e=>{if(e.isTrusted&&!e.target.closest?.('[id^="hm"]'))touched=true}
  const events=['pointerdown','keydown','input','change','wheel']
  for(const type of events)doc.addEventListener(type,changed,true)
  return {
    end(){for(const type of events)doc.removeEventListener(type,changed,true)},
    quiet(){return !touched&&initial===panel()&&doc.visibilityState!=='hidden'&&
      !doc.querySelector('dialog[open]:not([data-workspace-docked]),#chainNameEditor,.cadActive,#workspacePanel [aria-busy="true"],#workspacePanel #toolCancel:disabled,#suiteActions:not([hidden]),#menu:not([hidden])')}
  }
}

export async function followSidebar(messages,{cancelled,available,quiet,open}){
  const receipt=lastSidebar(messages)
  if(!receipt||cancelled()||!available(receipt.sidebar))return
  if(quiet()){
    try{await open(receipt.sidebar);return}
    catch{ /* Keep the completed background work and offer a manual retry. */ }
  }
  if(cancelled())return
  receipt.detail='Opened in the background. Show this tool when ready.'
  return receipt
}

export function mountHitman({io,current,context:baseContext,execute,revision,workspace,merge,visit}){
  const css=el('link')
  Object.assign(css,{rel:'stylesheet',href:new URL('./hitman.css',import.meta.url).href})
  document.head.append(css)
  const call=(op,data={})=>io.assistant(op,data)
  const toggle=button('Toggle','',()=>open())
  toggle.insertAdjacentHTML('afterbegin',agentIcon+'<span>Agent</span>')
  toggle.setAttribute('aria-label','Open Cancer Hitman agent')
  toggle.title='Cancer Hitman (Ctrl+Shift+H)'
  toggle.setAttribute('aria-controls','hmPane')
  toggle.setAttribute('aria-expanded','false')
  toggle.setAttribute('aria-keyshortcuts','Control+Shift+H')
  document.body.append(toggle)
  // Slide the tab along the left edge when it covers a control.
  const y=Number(localStorage.getItem('agentTabY'))
  if(y>0&&y<1)toggle.style.setProperty('--agent-y',100*y+'%')
  let startY,moved
  toggle.onpointerdown=e=>{
    if(e.button!==0)return
    toggle.setPointerCapture(e.pointerId)
    startY=e.clientY;moved=false
  }
  toggle.onpointermove=e=>{
    if(!toggle.hasPointerCapture(e.pointerId)||Math.abs(e.clientY-startY)<5&&!moved)return
    moved=true
    toggle.style.setProperty('--agent-y',100*Math.max(.02,Math.min(.98,e.clientY/innerHeight))+'%')
  }
  toggle.addEventListener('click',e=>{
    if(!moved||!e.detail)return
    moved=false
    e.stopImmediatePropagation()
    localStorage.setItem('agentTabY',parseFloat(toggle.style.getPropertyValue('--agent-y'))/100)
  },true)

  const pane=named('Pane',el('aside'))
  pane.hidden=true
  pane.setAttribute('aria-label','Cancer Hitman')
  const present=registerDock(pane,toggle,'Cancer Hitman')
  const setup=icon('Settings','Provider and plugin settings','settings',()=>configuration())
  const clear=icon('New','Start new conversation','clear',clearChat)
  const hide=icon('Close','Close Cancer Hitman','close',()=>close())
  const detach=icon('Detach','Detach Cancer Hitman','detach',floatAgent)
  const dock=button('Dock','Dock',()=>redock(true))
  dock.title='Return Cancer Hitman to Designer'
  dock.hidden=true
  let floating
  const header=wrap('div','hmHead',el('h2','Cancer Hitman'),clear,setup,detach,dock,hide)
  header.insertAdjacentHTML('afterbegin',agentIcon)
  const chat=button('Chat','Chat',()=>setMode('chat'))
  const agent=button('Agent','Agent',()=>setMode('agent'))
  const source=button('Source','Offline guide',()=>configuration())
  const bar=wrap('div','hmMode',chat,agent,source)
  bar.setAttribute('role','group')
  bar.setAttribute('aria-label','Conversation mode')
  const automatic=named('Auto',el('input'))
  automatic.type='checkbox'
  automatic.checked=true
  const automation=wrap('label','hmAuto',automatic,'Run steps automatically')
  const background=named('Background',el('input'))
  background.type='checkbox'
  background.checked=!!io.agentStart
  const bgLabel=wrap('label','hmAuto',background,'Work in background')
  bgLabel.title='Use a private copy of this tab. A conflicting result opens in a separate tab. Uncheck to watch the tools in this window.'
  const activity=button('Activity','',async()=>{
    try{await visit(sending?.entryId||lastEntry)}
    catch(e){report(shortError(e),true)}
  },'hmActivity')
  let lastEntry
  activity.hidden=true
  automation.title='Execute supported steps until a review or stop. Uncheck to review each command.'
  const full=named('Full',el('input'))
  full.type='checkbox'
  const fullLabel=wrap('label','hmAuto',full,'Full access · edits and remote jobs')
  const warning=named('Warning',note('This tab can apply edits and send task inputs to configured workers. Undo or cancel below. Colab still asks.'))
  full.setAttribute('aria-describedby','hmWarning')
  full.onchange=()=>{
    if(!shown||sending||running)return
    shown.full=full.checked
    if(full.checked)automatic.checked=true
    update(true)
  }
  automatic.onchange=()=>{
    if(shown&&!automatic.checked)shown.full=false
    update(true)
  }
  const selection=named('Selection',el('b')),meta=named('Meta',el('span'))
  const site=wrap('div','hmSite',selection,meta)
  const log=named('Log',el('div'))
  log.tabIndex=0
  log.setAttribute('aria-label','Conversation on this project')
  log.setAttribute('role','log')
  log.setAttribute('aria-relevant','additions')
  const guide=named('Guide',el('div')),plugins=named('Shortcuts',el('div'))
  const status=named('Status',el('div'))
  status.setAttribute('role','status')
  const composer=named('Input',el('textarea'))
  composer.setAttribute('aria-label','Message Cancer Hitman')
  composer.maxLength=4000
  composer.rows=3
  const send=button('Send','Send',submit,'primary')
  const disclosure=el('details'),privacy=note(''),info=el('summary')
  disclosure.append(info,privacy)
  const cancel=button('Stop','Stop',stop,'outline')
  cancel.hidden=true
  const remote=named('Remote',el('input')),consent=el('span')
  remote.type='checkbox'
  remote.onchange=()=>{if(shown&&!sending&&!running)shown.allowRemote=remote.checked;sync()}
  const shareLabel=wrap('label','hmAuto',remote,consent)
  const bottom=wrap('div','hmCompose',status,composer,shareLabel,line(disclosure,cancel,send))
  const drawer=mountDrawer({current,conversation,context,commands,open:()=>{open();setMode('agent')},
    busy:()=>!!sending||running,report,fill,update})
  pane.append(header,wrap('div','hmTop',bar,automation,bgLabel,fullLabel,warning,activity,drawer.box),site,log,bottom)
  let config={provider:'offline',plugins:[]},loading,mode='chat',sending=null,running=false
  let shown=null,prior='',configured=false
  const threads=new WeakMap()
  const external=()=>!['offline','ollama'].includes(config.provider)
  function context(){
    const ctx=baseContext()
    if(!current())return ctx
    const {pin,pinKey}=conversation()
    return livePin(current(),pin)?focusedContext(ctx,pin,pinKey):ctx
  }
  function conversation(){
    const doc=current()
    if(!threads.has(doc))threads.set(doc,new Map())
    const key=config.provider+'/'+(config[config.provider+'Model']||'')
    const set=threads.get(doc)
    if(!set.has(key))set.set(key,{messages:[],draft:''})
    return set.get(key)
  }
  function report(message='',error=false){
    status.classList.toggle('hmError',error)
    status.textContent=message
  }
  function refresh(){
    loading=call('settings').then(result=>{config=result;configured=true;update(true);return result})
      .catch(e=>{report(shortError(e),true);return null})
    return loading
  }
  function commands(){return current()?pluginCommands(config.plugins,context()):[]}
  function redock(closeWindow,hidePanel=false){
    if(!floating)return
    const child=floating
    floating=null
    pane.ownerDocument.getElementById('hmConfig')?.close()
    const scroll=log.scrollTop
    document.getElementById('agentDock').prepend(pane)
    pane.hidden=hidePanel
    toggle.dataset.floating='no'
    dock.hidden=true;detach.hidden=false
    present()
    log.scrollTop=scroll
    if(closeWindow&&!child.closed)child.close()
    if(!hidePanel)composer.focus({preventScroll:true})
  }
  function floatAgent(){
    if(floating){floating.focus();return}
    try{
      const scroll=log.scrollTop
      const child=window.open('about:blank','studio-agent','popup,width=444,height=735')
      if(!child)throw Error('The Agent window could not open.')
      floating=child
      const doc=child.document
      doc.documentElement.lang='en'
      doc.title='Peptide Studio – Cancer Hitman'
      for(const file of ['ui.css','hitman.css','menu-help.css','contextual-help.css']){
        const link=doc.createElement('link')
        Object.assign(link,{rel:'stylesheet',href:new URL(file,import.meta.url).href})
        if(file==='hitman.css')link.onload=()=>{log.scrollTop=scroll}
        doc.head.append(link)
      }
      doc.body.className='hmWindow'
      child.addEventListener('pagehide',()=>{if(floating===child)redock(false)},{once:true})
      import('./contextual-help.js').then(({mountContextualHelp})=>{
        if(floating===child)mountContextualHelp(doc)
      })
      child.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&sending&&pane.contains(e.target)){
          e.preventDefault();e.stopImmediatePropagation();stop()
        }
      },true)
      // Move the live DOM. Chat, controls, and workspace identity keep a single owner.
      pane.style.removeProperty('width')
      doc.body.append(pane)
      dock.hidden=false;detach.hidden=true
      toggle.dataset.floating='yes'
      present()
      composer.focus({preventScroll:true})
    }catch(error){redock(true);report(shortError(error),true)}
  }
  function close(focus=true){
    if(floating&&!focus)return
    if(floating)redock(true,true)
    pane.hidden=true
    present()
    if(focus)toggle.focus({preventScroll:true})
  }
  function open(prompt){
    if(!current())return
    if(floating&&!floating.closed)floating.focus()
    else {if(floating)redock(false);pane.hidden=false;present()}
    update(true)
    if(typeof prompt==='string'&&prompt.trim())fill(prompt)
    composer.focus({preventScroll:true})
  }
  function fill(prompt,append=false){
    composer.value=shown.draft=prompt.slice(0,4000)
    composer.focus({preventScroll:true})
    if(append)composer.setSelectionRange(composer.value.length,composer.value.length)
    else composer.select()
    sync()
  }
  function setMode(value){
    if(shown&&value==='chat')shown.full=false
    mode=value
    update(true)
    composer.focus()
  }
  function clearChat(){
    if(!shown||sending)return
    if((shown.messages.length||composer.value)&&!confirm('Clear this conversation on the current project?'))return
    shown.messages=[]
    shown.draft=''
    shown.pin=null
    shown.allowRemote=false
    composer.value=''
    report()
    update(true)
    composer.focus()
  }
  function sync(){
    background.disabled=!!sending||running||!automatic.checked
    toggle.classList.toggle('hmBusy',!!sending)
    activity.hidden=!lastEntry||current()?.entryId===lastEntry
    remote.disabled=!!sending||running
    send.disabled=!configured||!!sending||running||!composer.value.trim()||external()&&!shown?.allowRemote
    cancel.hidden=!sending
    send.hidden=!!sending
    setup.disabled=source.disabled=clear.disabled=!!sending||running
    full.disabled=automatic.disabled=chat.disabled=agent.disabled=!!sending||running
    for(const b of pane.querySelectorAll('[data-command]'))b.disabled=!!sending||running||b.dataset.current!=='yes'
  }
  async function invoke(ids,stamp,owner){
    if(running||sending)throw Error('Finish the current request first.')
    running=true
    sync()
    try{
      for(const id of ids){
        if(owner!==current()||!matches(stamp,current(),context())||!context().tools.some(t=>t.id===id))
          throw Error('Selection or revision changed. Review the current tools before running this action.')
        if(document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Close the current dialog first.')
        if(id==='edit')close(false)
        await execute(id)
      }
    }finally{running=false;update(true)}
  }
  async function runCommand(id){
    const cmd=commands().find(c=>c.id===id)
    if(!cmd)throw Error('This command no longer applies to the selection.')
    const owner=current(),thread=conversation(),ctx=context()
    const receipt={label:cmd.label,status:'Running',detail:cmd.description}
    thread.messages.push({role:'assistant',site:(ctx.selection||'Structure')+' · r'+ctx.revision,
      provider:'offline',local:true,text:'Plugin · '+cmd.label,receipts:[receipt]})
    try{
      await invoke(cmd.tools,anchor(owner,ctx),owner)
      receipt.status='Done'
    }catch(e){receipt.status='Stopped';receipt.detail=shortError(e);throw e}
    finally{update(true)}
  }
  const dialog=()=>[...document.querySelectorAll('dialog[open]:not([data-workspace-docked])')].at(-1)
  const sidebarButton=key=>[...document.querySelectorAll('#inspectorGrid [data-panel-tool]')].find(n=>n.dataset.panelTool===key)
  async function showSidebar(key,owner){
    if(owner!==current()||!context().tools.some(t=>t.id==='sidebar')||!sidebarButton(key))
      throw Error('This sidebar tool is unavailable in this entry.')
    await execute('sidebar',key)
    await settle()
    if(current()!==owner||sidebarButton(key)?.getAttribute('aria-pressed')!=='true')
      throw Error('The sidebar did not switch. Check the current tool and selection.')
  }
  const controls=createAgentControls(document,()=>!!sending?.full&&!sending.cancelled&&sending.thread===conversation())
  const halt=button('RunStop','Stop agent · Esc',stop)
  halt.type='button'
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const displayStop=()=>{
    const modal=dialog()
    if(!modal||!sending||sending.cancelled||!sending.auto)halt.remove()
    else if(halt.parentNode!==modal)modal.append(halt)
  }
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&sending&&(!sending.background||pane.contains(event.target))){
      event.preventDefault()
      event.stopImmediatePropagation()
      stop()
    }
  },true)
  // Modal workflows can resolve only after manual import or dismissal. Once a
  // modal is visible, give control to its own UI and observe the promise later.
  async function step(item){
    if(item.control){
      const request=sending,doc=current(),from=doc.cursor,modal=dialog()
      const jobs=[],end=request?.full?collectJobs(jobs):()=>{}
      try{
        const outcome=controls.run({id:item.id,value:item.value})
        if(!outcome.ok)throw Error(outcome.message)
        await settle()
        displayStop()
        if(outcome.effect==='job'){
          if(!jobs.length)throw Error('No submission receipt. Check the task in Scheduler before retrying.')
          await startJobs(io,jobs,()=>!request.cancelled&&current()===doc&&!request.intervened)
          if(!request.intervened&&modal?.open&&modal.querySelector('#toolCancel'))modal.close()
          return jobs.map(j=>j.created?j.state:'Existing or unverified task').join(', ')
        }
        if(outcome.effect==='edit'&&doc.cursor===from)throw Error('No new revision was recorded. Check the selected site or edit settings.')
        return outcome.message
      }finally{
        end()
        if(request?.full){
          const msg=request.thread.messages.at(-1)
          if(jobs.length)msg.jobs=jobs
          if(doc.cursor>from&&!request.intervened)msg.edit={from,to:doc.cursor,last:doc.history[doc.cursor-1]}
          if((msg.edit||msg.jobs)&&!dialog()&&pane.hidden&&doc===current())open()
        }
      }
    }
    if(dialog())throw Error('Complete the open dialog first.')
    if(!context().tools.some(t=>t.id===item.id))throw Error('Tool no longer available for this selection.')
    if(item.id==='sidebar'){
      await showSidebar(item.value,current())
      return 'Opened '+sidebarButton(item.value).getAttribute('aria-label')
    }
    if(isChemistry(item.id)){
      const doc=current(),thread=conversation(),pin=thread.pin,request=sending
      const result=await measure(io,item.id,pin,()=>!request?.cancelled&&!request?.intervened&&doc===current()&&
        thread===conversation()&&thread.pin===pin&&livePin(doc,pin),true)
      result.table.labels=pin.labels
      return result
    }
    const nameDoc=current(),priorNames=nameDoc.chainNames
    const pending=Promise.resolve(execute(item.id,item.value))
    if(item.id==='rename-chains'){
      const detail=await pending
      if(sending?.full&&nameDoc.chainNames!==priorNames)sending.thread.messages.at(-1).names=nameDoc.chainNames
      return detail
    }
    if(['fetch','molecules','pdb-search','scaffold','evidence','campaigns','observation','boltzReview'].includes(item.id)){
      let timer
      try{
        await Promise.race([pending,new Promise(resolve=>{
          timer=setInterval(()=>{if(dialog()||sending?.cancelled)resolve()},60)
        })])
      }finally{clearInterval(timer)}
      if(dialog())pending.catch(error=>report(shortError(error),true))
    }else{
      const result=await pending
      if(typeof result==='string'&&['select-property','ligand-contacts','select-sites','select-and-focus'].includes(item.id))return result
    }
    await settle()
    displayStop()
    const title=dialog()?.querySelector('h2')?.textContent
    return title?'Opened '+title:''
  }
  async function settle(){
    const deadline=Date.now()+45000
    do{
      await sleep(90)
      if(Date.now()>deadline)throw Error('The tool is still busy. Check its status before retrying.')
    }while(document.querySelector('dialog[open][aria-busy=true],dialog[open] [inert] #taskSave')&&!sending?.cancelled)
    const error=document.querySelector('dialog[open] #toolError:not([hidden])')
    if(error?.textContent)throw Error(error.textContent)
  }
  function recoveryButtons(block,msg,doc){
    const add=(label,handler,cls)=>{
      const b=button('',label,async()=>{
        if(sending||running||current()!==doc)return
        running=true
        try{sync();await handler();report()}
        catch(error){report(shortError(error),true)}
        finally{running=false;update(true)}
      },'hmAction '+cls)
      b.disabled=!!sending||running
      block.append(b)
    }
    if(msg.copy)add('Open result tab',()=>visit(msg.copy),'hmVisit')
    if(msg.pendingSidebar){
      const receipt=msg.pendingSidebar,key=receipt.sidebar
      const name=sidebarButton(key)?.getAttribute('aria-label')||key
      add('Open '+name+' in this tab',async()=>{
        await showSidebar(key,doc)
        receipt.detail='Opened in this tab.'
        delete msg.pendingSidebar
      },'hmVisit')
    }
    if(msg.names&&msg.names===doc.chainNames&&hasNameStep(doc,'undo'))add('Undo chain names',async()=>{
      if(msg.names!==doc.chainNames||!hasNameStep(doc,'undo'))throw Error('These names have since changed.')
      await execute('undo')
    },'hmUndo')
    if(canUndo(doc,msg.edit))add('Undo edit · back to r'+msg.edit.from,async()=>{
      if(!canUndo(doc,msg.edit))throw Error('This revision changed. Use the revision history.')
      await revision(msg.edit.from)
    },'hmUndo')
    for(const job of msg.jobs||[]){
      const name=job.id.slice(0,8)
      add('Show job '+name+' · '+(job.created?job.state:'Matched or unverified'),()=>io.pane('show',{id:job.id}),'hmShowJob')
      if(job.created&&!job.cancelled)add('Cancel job '+name,async()=>{
        await io.compute('change',{id:job.id,action:'cancel'})
        job.cancelled=true
        job.state='Cancel requested'
        await io.pane('refresh')
      },'hmCancelJob')
    }
  }
  function actionButton(item,msg,owner,ctx){
    const state=actionState(item,msg.stamp,owner,ctx)
    const ok=state==='Review'||state==='Run'
    const b=button('',item.label+(item.value!=null?' · '+item.value:''),async()=>{
      if(!ok||item.done||running||sending||owner!==current()||!matches(msg.stamp,current(),context()))return
      try{
        running=true
        sync()
        report()
        const thread=conversation(),before=owner.chainNames,detail=await step(item)
        item.done=true
        if(item.id==='rename-chains'&&owner.chainNames!==before)msg.names=owner.chainNames
        if(isChemistry(item.id)){
          thread.messages.push({role:'assistant',site:'Pinned molecules · r'+ctx.revision,provider:'offline',text:'Local preview',
            receipts:[{label:item.label,status:'Done',detail:detail.summary,table:detail.table}]})
        }
        if(owner===current())report('Ran '+item.label+'.')
      }catch(e){report(shortError(e),true)}
      finally{running=false;update(true)}
    },'hmAction')
    b.dataset.command=item.id
    b.dataset.current=ok?'yes':'no'
    b.title=ok?(item.description||item.label):item.done?'This step has already run.':'Selection or revision changed. Ask again.'
    b.append(el('span',state))
    return b
  }
  function measurement({columns,cells,caption,header,labels}){
    const table=el('table')
    table.append(el('caption',header))
    const head=table.createTHead().insertRow()
    columns.forEach(text=>head.append(Object.assign(el('th',text),{scope:'col'})))
    const body=table.createTBody()
    cells.forEach(([id,...values],i)=>{
      const tr=body.insertRow()
      tr.append(Object.assign(el('th',id),{scope:'row',title:labels?.[i]||id}))
      values.forEach(value=>tr.append(el('td',value)))
      if(values.length===1)tr.lastChild.colSpan=columns.length-1
    })
    const section=wrap('div','hmGrid',table,note(caption))
    if(labels?.length)section.append(wrap('details','',el('summary','Record key'),note(labels.map((name,i)=>'C'+(i+1)+' = '+name).join(' · '))))
    section.tabIndex=0
    section.setAttribute('aria-label',header)
    return section
  }
  function renderLog(ctx){
    const oldPosition=log.scrollTop
    const atEnd=log.scrollHeight-oldPosition-log.clientHeight<16
    const doc=current()
    log.replaceChildren()
    if(!shown.messages.length){
      const summary=mode==='chat'?'Ask about the selected site or a tool.':full.checked?'Try “scheduler then queue inspection”. Turn off Full access to restore review.':automatic.checked?'Try “focus then shell5” or “sticks then color by chain”. Edits and jobs require review.':'Review each proposed command before running it.'
      guide.replaceChildren(el('h3',mode==='agent'?'Work with this structure':'Explore this selection'),note(summary))
      const choices=ctx.recommended.map(id=>ctx.tools.find(t=>t.id===id)).filter(Boolean).slice(0,3)
      for(const item of choices){
        const b=button('',item.label,()=>fill(mode==='chat'?'How do I use '+item.label+' on this selection?':'Use '+item.label+' on this selection.'),'hmPrompt')
        b.append(el('small',item.description))
        b.title='Prepare a question about '+item.label
        guide.append(b)
      }
      log.append(guide)
    }else{
      for(const msg of shown.messages){
        const role=msg.role==='user'?'You':providers[msg.provider]
        const byline=line(el('b',role),el('small',msg.site))
        const block=wrap('article','hmTurn '+msg.role,byline,el('p',msg.text))
        for(const receipt of msg.receipts||[]){
          block.append(wrap('div','hmReceipt'+(receipt.status==='Stopped'?' failed':''),el('b',receipt.status),el('small',receipt.label+(receipt.detail&&!receipt.table?' · '+receipt.detail:''))))
          if(receipt.table)block.append(measurement(receipt.table))
        }
        if(mode==='agent'&&msg.role==='assistant'&&msg.actions?.length){
          for(const tool of msg.actions)block.append(actionButton(tool,msg,doc,ctx))
        }
        if(msg.edit||msg.names||msg.jobs||msg.copy||msg.pendingSidebar)recoveryButtons(block,msg,doc)
        if(msg.failed)block.classList.add('hmError')
        log.append(block)
      }
    }
    const enabled=commands()
    plugins.replaceChildren()
    if(mode==='agent'&&enabled.length){
      plugins.append(el('h4','Plugin tools'))
      for(const cmd of enabled){
        const b=button('',cmd.label,async()=>{
          try{report();await runCommand(cmd.id);report(cmd.label+' complete.')}
          catch(e){report(shortError(e),true)}
        },'hmAction')
        b.append(el('span','Run'))
        b.title=cmd.description
        b.dataset.command=cmd.id
        b.dataset.current='yes'
        plugins.append(b)
      }
      log.append(plugins)
    }
    log.scrollTop=atEnd?log.scrollHeight:oldPosition
  }
  function update(force=false){
    const doc=current()
    if(!doc||pane.hidden)return
    const ctx=context()
    const next=conversation()
    const fp=identity(doc,ctx)+'/'+JSON.stringify([ctx.tools.map(t=>t.id),ctx.recommended])
    if(shown===next&&prior===fp&&force!==true)return
    if(next!==shown){
      shown=next
      composer.value=shown.draft
      report()
    }
    prior=fp
    selection.textContent=ctx.selection||'Whole structure'
    meta.textContent='Revision '+ctx.revision
    site.title=selection.textContent+' · '+meta.textContent
    bgLabel.hidden=fullLabel.hidden=automation.hidden=mode!=='agent'
    drawer.box.hidden=mode!=='agent'
    drawer.render()
    full.checked=!!(shown.full&&automatic.checked&&mode==='agent')
    warning.hidden=!full.checked
    chat.setAttribute('aria-pressed',String(mode==='chat'))
    agent.setAttribute('aria-pressed',String(mode==='agent'))
    source.textContent=providers[config.provider]
    const model=config[config.provider+'Model']||'',level=config[config.provider+'Reasoning']
    const effort=level&&reasoningOptions(config.provider,model).find(([id])=>id===level)?.[1]
    source.title=['Change provider',model||source.textContent,effort&&'Reasoning · '+effort].filter(Boolean).join(' · ')
    composer.placeholder=mode==='chat'?'Ask about this selection…':'What do you want to do?'
    info.textContent=[destinations[config.provider],effort].filter(Boolean).join(' · ')
    shareLabel.hidden=!external()
    remote.checked=shown.allowRemote===true
    consent.textContent='Allow '+providers[config.provider]+' to receive this conversation, structure summary and step results'
    privacy.textContent='Includes recent messages, selection, PDB metadata, component IDs and available tools. Agent also sends control labels and numeric results. Pinned molecule files and query text stay local. Clear this conversation to reset permission. Avoid sensitive details.'
    renderLog(ctx)
    sync()
  }
  async function stop(){
    if(!sending)return
    const pending=sending
    pending.cancelled=true
    cancel.disabled=true
    try{
      if(pending.background&&pending.auto)await io.agentStop()
      else await call('cancel')
    }catch(e){if(sending===pending)report(shortError(e),true)}
    finally{
      cancel.disabled=false
      if(sending===pending)report('Stopping request…')
    }
  }
  async function submit(){
    const question=composer.value.trim()
    if(!configured||!question||sending||running||!current())return
    const doc=current(),ctx=context(),thread=conversation()
    if(external()&&!thread.allowRemote){
      remote.focus()
      return report('Allow remote processing here or choose Offline guide or local Ollama.',true)
    }
    const grant={provider:config.provider,model:config[config.provider+'Model']||'',allowRemote:thread.allowRemote===true}
    drawer.box.open=false
    const siteLabel=(ctx.selection||'Structure')+' · r'+ctx.revision
    const provider=config.provider
    const request={cancelled:false,auto:mode==='agent'&&automatic.checked,thread,
      background:!io.agentCopy&&(mode==='chat'||automatic.checked&&background.checked),entryId:doc.entryId,
      full:mode==='agent'&&automatic.checked&&thread.full===true}
    sending=request
    thread.messages.push({role:'user',site:siteLabel,text:question})
    const messages=messagesForModel(thread.messages)
    composer.value=thread.draft=''
    const active=()=>doc===current()&&conversation()===thread
    const progress=message=>{
      if(thread===shown)report(message)
      update(true)
      if(!request.background)displayStop()
      if(io.agentCopy)io.agentReply('progress',message)
      log.scrollTop=log.scrollHeight
    }
    lastEntry=doc.entryId
    activity.textContent='Working · '+doc.name
    progress('Waiting for '+providers[provider]+'…')
    try{
      if(mode==='chat'){
        const answer=await call('ask',{mode,messages,context:ctx,grant})
        if(!request.cancelled)thread.messages.push({role:'assistant',site:siteLabel,provider,text:answer.text})
        if(thread===shown)report(request.cancelled?'Stopped.':'')
        return
      }
      if(request.background){
        if(doc.preview||ctx.state.preview)throw Error('Finish the current preview before starting a background run.')
        const frozen=workspace(),before=frozen.docs[frozen.active],originalStamp=anchor(doc,ctx)
        const watch=watchSidebar(document)
        request.endWatch=watch.end
        const answer=await io.agentStart({workspace:frozen,full:request.full,messages,provider,grant,pin:drawer.snapshot()})
        const responses=answer.messages
        const unchanged=active()&&doc.entryId===request.entryId&&matches(originalStamp,doc,context())
        const applied=merge(doc,before,answer)
        for(const m of responses){
          delete m.edit
          delete m.names
          for(const r of m.receipts||[])if(r.table)r.table.labels=thread.pin?.labels
          if(m.actions?.some(x=>x.control))m.actions=[]
          if(m.actions?.length)m.stamp=originalStamp
        }
        if(!responses.length)responses.push({role:'assistant',site:siteLabel,provider,text:'No steps completed.'})
        Object.assign(responses.at(-1),applied)
        const pending=await followSidebar(responses,{
          cancelled:()=>request.cancelled,available:sidebarButton,
          quiet:()=>unchanged&&active()&&!applied.copy&&!doc.preview&&watch.quiet(),
          open:key=>showSidebar(key,doc)
        })
        if(pending)responses.at(-1).pendingSidebar=pending
        thread.messages.push(...responses)
        if(thread===shown)report(applied.copy?'Result in a new tab. Your changes are preserved.':request.cancelled?'Stopped.':'')
        return
      }
      let stamp,modal,signature
      let userInput=0
      const userChanged=e=>{
        if(e.isTrusted&&!e.target.closest('[id^="hm"]')){userInput++;request.intervened=true}
      }
      const guarded=['pointerdown','keydown','input']
      guarded.forEach(type=>document.addEventListener(type,userChanged,true))
      request.endWatch=()=>guarded.forEach(type=>document.removeEventListener(type,userChanged,true))
      const signatureFor=c=>JSON.stringify([anchor(doc,c),c.state.summary,c.state.preview,userInput])
      const outcome=await runAgent({
        snapshot:()=>{
          const details=context()
          stamp=anchor(doc,details)
          signature=signatureFor(details)
          modal=dialog()
          if(mode==='chat')return details
          const observed=controls.snapshot()
          const state={...details.state,fullAccess:request.full,capabilities:[...details.state.capabilities,
            request.full?'Full access. Apply requested edits and submit requested jobs. New desktop jobs start automatically.':'The user must review permanent edits and submissions.']}
          if(modal)state.capabilities=[...state.capabilities,'A dialog is open. Use only the current dialog controls until it closes.']
          const tools=details.tools.map(t=>request.full&&t.id==='rename-chains'?{...t,auto:true}:t)
          return {...details,...observed,state,tools,...(modal?{tools:[],recommended:[]}:{} )}
        },
        ask:context=>call('ask',{mode,messages,context,grant}),
        active,unchanged:()=>!request.intervened&&modal===dialog()&&signature===signatureFor(context()),
        cancelled:()=>request.cancelled,auto:request.auto,progress,replan:provider!=='offline',
        perform:async item=>{
          const before=userInput
          const result=await step(item)
          if(userInput!==before)throw Error('Manual interaction detected. Review the current view before continuing.')
          return result
        },
        log:msg=>{
          msg.role='assistant'
          msg.site=(context().selection||'Structure')+' · r'+doc.cursor
          msg.provider=provider
          msg.stamp=stamp
          thread.messages.push(msg)
          update(true)
          log.scrollTop=log.scrollHeight
        }
      })
      if(active()&&thread.messages.at(-1)?.actions?.length)
        thread.messages.at(-1).stamp=anchor(doc,context())
      if(thread===shown)report(outcome)
    }catch(e){
      if(thread.messages.at(-1)?.role==='user')thread.messages.at(-1).failed=true
      thread.messages.push({role:'assistant',site:siteLabel,provider,text:shortError(e),failed:true})
      if(thread===shown){
        report(request.cancelled?'Stopped.':'Request stopped. Review the last step.',!request.cancelled)
        if(!composer.value)composer.value=thread.draft=question
      }else if(!thread.draft)thread.draft=question
    }finally{
      request.endWatch?.()
      activity.textContent='View response · '+doc.name
      sending=null
      halt.remove()
      if(thread.messages.length>60)thread.messages.splice(0,thread.messages.length-60)
      update(true)
      if(thread===shown&&!pane.hidden)log.scrollTop=log.scrollHeight
    }
  }

  async function configuration(){
    if(pane.ownerDocument.getElementById('hmConfig')||running||sending)return
    const dlg=named('Config',el('dialog'))
    dlg.setAttribute('aria-labelledby','hmConfigTitle')
    const title=named('ConfigTitle',el('h2','Cancer Hitman settings'))
    const result=named('ConfigStatus',el('p'))
    result.setAttribute('role','status')
    const body=el('div','','hmBody'),actions=el('div','','hmFoot')
    const header=wrap('header','',title,icon('ConfigClose','Close settings','close',()=>dlg.close()))
    const providerPage=button('Providers','Provider',()=>tab('provider'))
    const pluginPage=button('Plugins','Plugins',()=>tab('plugins'))
    const navigation=wrap('div','hmTabs',providerPage,pluginPage)
    dlg.append(header,navigation,body,actions)
    pane.ownerDocument.body.append(dlg)
    let checking=false,finding=false
    const credentials={}
    const clearSecrets=()=>{for(const {key} of Object.values(credentials))key.value=''}
    dlg.onclose=()=>{
      if(checking||finding)call('cancel').catch(()=>{})
      clearSecrets()
      dlg.remove();update(true);setup.focus()
    }
    dlg.showModal()
    const feedback=(msg='',err=false)=>{
      result.textContent=msg
      result.classList.toggle('hmError',err)
    }
    let busy=false
    const attempt=fn=>async()=>{
      if(busy)return
      feedback()
      busy=true
      body.inert=navigation.inert=actions.inert=true
      try{await fn()}
      catch(e){feedback(shortError(e),true)}
      finally{body.inert=navigation.inert=actions.inert=false;busy=false}
    }
    const spinner=note('Loading your settings…')
    body.append(spinner)
    await loading
    if(!dlg.open)return
    const provider=named('Provider',el('select'))
    for(const [key,name] of Object.entries(providers))provider.add(new Option(key==='antigravity'?'Google Antigravity · Google account':name,key))
    provider.value=config.provider
    const controls=el('div','','hmControls')
    const ollama=text('Ollama','text',config.ollamaModel||'')
    ollama.placeholder='Choose an installed model'
    const gemini=text('Gemini','text',config.geminiModel||modelDefaults.gemini)
    const codex=text('Codex','text',config.codexModel||'')
    codex.placeholder='CLI default'
    const agy=text('Antigravity','text',config.antigravityModel||'')
    agy.placeholder='Use the Antigravity default'
    const inputs={ollama,gemini,codex,antigravity:agy,
      claude:text('Claude','text',config.claudeModel||modelDefaults.claude),
      kimi:text('Kimi','text',config.kimiModel||modelDefaults.kimi)}
    for(const [id,label,issuer] of [['gemini','Gemini','Google AI Studio'],['claude','Claude','Anthropic'],['kimi','Kimi','Moonshot AI']]){
      const suffix=id==='gemini'?'':label
      const saved=!!config['has'+suffix+'Key']
      const key=text(suffix+'Key','password')
      key.placeholder=saved?'Saved · leave blank to keep':issuer+' API key'
      key.autocomplete='new-password'
      credentials[id]={key,label,issuer,saved,forget:text('Forget'+suffix,'checkbox'),
        keyName:id==='gemini'?'key':id+'Key',clearName:'clear'+suffix+'Key'}
    }
    // Keep drafts per model. Typing an incomplete ID never discards a previous choice.
    const efforts=new Map()
    const effortKey=id=>id+'/'+(inputs[id]?.value.trim()||'')
    for(const id of Object.keys(inputs))efforts.set(effortKey(id),config[id+'Reasoning']||'')
    const reasoning=named('Reasoning',el('select'))
    const explanation=named('ReasoningHelp',note(''))
    reasoning.setAttribute('aria-describedby',explanation.id)
    reasoning.onchange=()=>{
      efforts.set(effortKey(provider.value),reasoning.value)
      reasoning.title=reasoning.selectedOptions[0]?.textContent||''
    }
    function refreshReasoning(){
      const id=provider.value,choices=reasoningOptions(id,inputs[id]?.value.trim()||'')
      reasoning.replaceChildren(...choices.map(([value,label])=>new Option(label,value)))
      const draft=efforts.get(effortKey(id))
      reasoning.value=choices.some(([value])=>value===draft)?draft:''
      reasoning.disabled=choices.length===1
      reasoning.title=reasoning.selectedOptions[0]?.textContent||''
      explanation.hidden=reasoning.disabled
      explanation.textContent=id==='ollama'?'More reasoning may take longer on this computer.':'More reasoning may take longer and use more of your quota.'
    }
    for(const input of Object.values(inputs))input.oninput=input.onchange=refreshReasoning
    const back=button('ConfigCancel','Cancel',()=>dlg.close())
    const save=button('Save','Save settings',attempt(async()=>{
      const id=provider.value,data={provider:id}
      if(inputs[id]){
        data[id+'Model']=inputs[id].value.trim()
        data[id+'Reasoning']=reasoning.value
      }
      const credential=credentials[id]
      if(credential?.key.value.trim())data[credential.keyName]=credential.key.value.trim()
      if(id==='offline')for(const {forget,clearName} of Object.values(credentials))if(forget.checked)data[clearName]=true
      config=await call('save',data)
      configured=true
      clearSecrets()
      report('Provider set to '+providers[config.provider]+'.')
      dlg.close()
    }),'primary')
    function models(kind,input,credential){
      const picker=named('Models',el('select'))
      picker.setAttribute('aria-label','Available models')
      picker.hidden=true
      picker.onchange=()=>{if(picker.value){input.value=picker.value;refreshReasoning()}}
      const reload=button('ModelsLoad','Find models',attempt(async()=>{
        feedback('Looking for available models…')
        const key=credential?.key.value.trim()
        let models
        finding=true
        try{({models}=await call(kind,key?{key}:{}))}finally{finding=false}
        if(!dlg.open)return
        picker.replaceChildren(new Option('Choose a model…',''))
        for(const m of models)picker.add(new Option(m,m))
        picker.hidden=!models.length
        feedback(models.length?models.length+' models found. Choose one from the list.':'No models available. Check the provider.')
      }),'outline')
      if(credential){
        const {key,saved}=credential
        key.oninput=()=>{
          reload.disabled=!saved&&!key.value.trim()
          picker.hidden=true
          feedback()
        }
        key.oninput()
        reload.title='List models with your '+credential.issuer+' key. No chat or workspace data is sent.'
      }
      return line(reload,picker)
    }
    function googleAccount(){
      const state=named('Account',el('div','','hmAccount'))
      state.setAttribute('role','status')
      const check=button('CheckGoogle','Check sign-in',()=>connect(false),'outline')
      const login=button('Google','Sign in with Google',()=>connect(true),'primary')
      const install=wrap('div','hmInstall',note('In Windows PowerShell, run this command. Then choose Check sign-in.'),
        el('code','winget install --id Google.AntigravityCLI --exact'))
      install.hidden=true
      const help=note('Your default browser will open. Choose your Google account and personal plan, then return here. Google sets usage limits. Paid plans may incur charges.')
      const extra=el('details')
      extra.append(el('summary','Model and account details'),field('Model ID (optional)',agy),
        note('The Antigravity CLI manages sign-in, models and conversation history. To switch accounts, run agy logout in a terminal, then sign in again here. This also signs you out of other sessions using that CLI.'))
      controls.append(state,line(login,check),install,help,extra)
      async function connect(signIn){
        if(checking||!dlg.open)return
        checking=true
        state.textContent=signIn?'Waiting for Google in your browser…':'Checking Antigravity CLI…'
        state.dataset.state='waiting'
        save.disabled=check.disabled=login.disabled=provider.disabled=pluginPage.disabled=providerPage.disabled=true
        feedback()
        try{
          const result=await call(signIn?'antigravityLogin':'antigravityStatus')
          state.textContent=result.message
          state.dataset.state=result.signedIn?'ready':'pending'
          login.hidden=result.signedIn||!result.installed
          install.hidden=result.installed
          save.disabled=!result.signedIn
          if(result.signedIn){
            help.textContent='Choose Save settings to use this account for Chat and Agent. Google sets usage limits. Paid plans may incur charges.'
            if(signIn)save.focus()
          }else if(result.installed){
            help.textContent='Your default browser will open. Choose your Google account and personal plan, then return here. Google sets usage limits. Paid plans may incur charges.'
          }
          help.hidden=!result.installed
        }catch(e){
          state.textContent=shortError(e)
          state.dataset.state='error'
          login.hidden=false
        }finally{
          checking=check.disabled=login.disabled=provider.disabled=pluginPage.disabled=providerPage.disabled=false
        }
      }
      connect(false)
    }
    function providerControls(){
      controls.replaceChildren()
      save.disabled=false
      feedback()
      if(provider.value==='offline'){
        controls.append(el('h3','Built-in tool guide'),
          note('Matches requests to actions available for the current selection. Try “focus”, “show conformation” or “inspect”. It runs locally without a language model.'))
        for(const {forget,label,saved} of Object.values(credentials))if(saved)controls.append(wrap('label','hmAuto',forget,'Remove saved '+label+' API key'))
      }else if(provider.value==='antigravity'){
        googleAccount()
      }else if(provider.value==='ollama'){
        controls.append(field('Ollama model',ollama),models('models',ollama),
          note('Start Ollama on this computer and install a local chat model. Use Find models or type the model name.'))
      }else if(credentials[provider.value]){
        const id=provider.value,credential=credentials[id],input=inputs[id]
        controls.append(field(credential.issuer+' API key',credential.key),
          field(credential.label+' model',input),models(id+'Models',input,credential),
          note('Find models uses your '+credential.issuer+' key. API usage may cost money.'+
            (credential.saved?' To remove the saved key, choose Offline guide.':'')))
      }else{
        controls.append(field('Codex model (optional)',codex),
          button('StatusCheck','Check Codex CLI',attempt(async()=>{
            const status=await call('codexStatus')
            feedback(status.message,!status.available)
          }),'outline'),note('Use the installed Codex CLI and its sign-in. Your account limits apply.'))
      }
      refreshReasoning()
      controls.append(wrap('div','hmReasoningGroup',field('Reasoning level',reasoning),explanation))
      if(provider.value!=='offline'){
        const where={codex:'Codex',antigravity:'Google Antigravity',ollama:'your local Ollama server',gemini:'Google Gemini',claude:'Anthropic',kimi:'Moonshot AI'}
        controls.append(note('On Send, '+where[provider.value]+' receives recent messages, the selection, PDB annotations, chain roles, component IDs, available tools and in Agent mode, eligible control labels, choices and results. No project files are attached. Avoid confidential information.'))
      }
    }
    provider.onchange=providerControls
    function listPlugins(){
      body.replaceChildren(note('Plugins add shortcuts to the selection menu and Agent tab. They call existing Designer tools. Installation and changes take effect immediately.'))
      function manage(op,data,message){
        return attempt(async()=>{
          const settings=await call(op,data)
          if(!settings)return
          config=settings
          listPlugins()
          update(true)
          feedback(message)
        })
      }
      const add=button('Install','Install plugin…',manage('installPlugin',{},'Plugin installed.'),'primary')
      const sample=button('Example','Install example',manage('examplePlugin',{},'Example added.'),'outline')
      const download=button('Export','Export template',attempt(async()=>{
        if(await call('exportPlugin',{context:context()}))feedback('Template exported.')
      }))
      body.append(line(add,sample,download))
      if(config.plugins.some(p=>p.enabled))body.append(button('DisableAll','Disable all plugins',
        manage('disablePlugins',{},'Every plugin is disabled.'),'outline'))
      if(!config.plugins.length)body.append(el('h3','No installed plugins'),note('Install the example to try a shortcut on the active selection.'))
      for(const plugin of config.plugins){
        const enabled=button('',plugin.enabled?'Disable':'Enable',manage('plugin',{id:plugin.id,enabled:!plugin.enabled},plugin.enabled?'Plugin disabled.':'Plugin enabled.'),'outline')
        enabled.setAttribute('aria-label',enabled.textContent+' '+plugin.name)
        const remove=button('','Remove',()=>{
          if(confirm('Remove '+plugin.name+' from Designer?'))manage('plugin',{id:plugin.id,remove:true},'Plugin removed.')()
        })
        remove.setAttribute('aria-label','Remove '+plugin.name)
        const block=wrap('section','hmPlugin',line(el('h3',plugin.name),enabled,remove),note(plugin.description))
        for(const cmd of plugin.commands){
          block.append(line(el('b',cmd.label),el('small',cmd.when+' · '+cmd.tools.join(' → '))))
        }
        body.append(block)
      }
    }
    function tab(page){
      const plugins=page==='plugins'
      providerPage.setAttribute('aria-pressed',String(!plugins))
      pluginPage.setAttribute('aria-pressed',String(plugins))
      body.replaceChildren()
      feedback()
      if(plugins){
        listPlugins()
        actions.replaceChildren(result,button('Done','Done',()=>dlg.close(),'primary'))
      }else{
        body.append(field('Provider',provider),controls)
        providerControls()
        actions.replaceChildren(result,back,save)
      }
      body.scrollTop=0
    }
    tab('provider')
    provider.focus()
  }
  composer.oninput=()=>{shown.draft=composer.value;sync()}
  composer.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
      e.preventDefault()
      submit()
    }
    if(e.key==='Escape'){e.preventDefault();close()}
    e.stopPropagation()
  }
  pane.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();close()}
  })
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='h'&&!document.querySelector('dialog[open]:not([data-workspace-docked])')){
      e.preventDefault()
      if(!floating&&!toggle.offsetWidth)close()
      else toggle.click()
    }
  },true)
  async function runCopy(task){
    await loading
    if(!configured||config.provider!==task.provider)throw Error('The provider changed. Please try again.')
    mode='agent'
    open()
    const thread=conversation()
    if(task.grant?.model!==(config[config.provider+'Model']||''))throw Error('The model changed. Start a new request.')
    thread.allowRemote=task.grant?.allowRemote===true
    drawer.restore(task.pin)
    thread.full=task.full===true
    thread.messages=task.messages.slice(0,-1)
    fill(task.messages.at(-1).text)
    await submit()
    return thread.messages.slice(task.messages.length)
  }
  io.onProgress?.(text=>{
    if(!sending?.background)return
    if(shown===sending.thread)report(text)
    activity.textContent=text
  })
  refresh()
  return {open,close,update,commands,runCommand,runCopy,stop,settings:configuration}
}
