import {deviceLabel,fastLabel,fastOption,finished,jobActions,percentage,queueGroups,sourceNote} from './pane-state.js'

const icons={
  detach:'M11 5H4v15h15v-7M14 3h7v7M21 3 10 14',
  dock:'M3 4h18v16H3zM14 4v16M17.5 7v10',
  close:'M6 6l12 12M6 18 18 6',
  refresh:'M19 13a7 7 0 1 1-2-6l2 2m0-6v6h-6',
  up:'M6 14l6-6 6 6',down:'M6 10l6 6 6-6',
  plus:'M5 12h14M12 5v14',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8Z',
  queue:'M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h9'
}

const shell = '<div class="queueTitle">'+
 '<h2>Compute Scheduler</h2>'+
 '<button id="queueRefresh" aria-label="Refresh tasks" title="Refresh tasks" data-symbol="refresh"></button>'+
 '<button id="queueDetach" aria-label="Detach Scheduler" title="Open Scheduler in a separate window" data-symbol="detach"></button>'+
 '<button id="queueDock" data-symbol="dock" title="Return Scheduler to Designer">Dock</button>'+
 '<button id="queueHide" data-symbol="close" title="Hide Scheduler" aria-label="Hide Scheduler"></button></div>'+
 '<div class="queueBar"><button class="primary" id="queueNew" data-symbol="plus">New task</button>'+
 '<button class="outline" id="queueGlobal" hidden></button></div>'+
 '<div id="queueTabs"><button id="queueTab" aria-pressed="true">Queue</button>'+
 '<button id="historyTab" aria-pressed="false">History</button></div>'+
 '<div id="queueStatus" role="status" hidden></div>'+
 '<div id="queueList" role="group" aria-label="Tasks"></div>'+
 '<section id="queueDetail" hidden aria-label="Selected task">'+
 '<div id="queueIdentity"><strong></strong><span></span></div>'+
 '<div id="queueMetadata"></div><div class="queueMetric"><progress id="queueProgress" max="100" aria-label="Task progress"></progress><b></b></div>'+
 '<div id="queueCheckpoint"></div><p id="queueInfo"></p>'+
 '<div id="queueActions"></div>'+
 '<details id="queueRoute"><summary>Change compute source</summary>'+
 '<label for="queueSource">Use device</label><select id="queueSource"></select>'+
 '<label id="queueSwitch"><input id="queueFastest" type="checkbox"><span></span></label>'+
 '<p id="queueNotice"></p><button class="outline" id="queueApply">Apply source</button></details></section>'+
 '<dialog id="queueConfirm" aria-labelledby="queueQuestion"><h2 id="queueQuestion"></h2><p></p>'+
 '<div><button class="outline">Back</button><button class="primary"></button></div></dialog>'

function svg(key){
  const node=document.createElementNS('http://www.w3.org/2000/svg','svg')
  node.setAttribute('viewBox','0 0 24 24')
  node.setAttribute('width','16')
  node.setAttribute('height','16')
  node.setAttribute('aria-hidden','true')
  const path=document.createElementNS(node.namespaceURI,'path')
  path.setAttribute('d',icons[key])
  node.append(path)
  return node
}
const first=(...fields)=>fields.find(v=>typeof v==='string'&&v.trim())||''
const metric=item=>Number(percentage(item.pct).toFixed(2))+'%'
const titleOf=item=>first(item.name,item.title,item.kind,'Task')
function deviceOf(item,devices){
  const id=item.assigned || item.target
  const d=devices.find(d=>d.id===id)
  if(item.campaign)return item.device
  return first(id==='auto'?'Automatic':'',d?.name,id)+' · '+(item.device||'').toUpperCase()
}
function labelFor(action,item){
  if(action==='release'){
    if(item.target==='colab')return 'Launch T4'
    return item.state==='Paused'?'Resume':'Release'
  }
  return {pause:'Pause',hold:'Hold',cancel:'Cancel',play:'Play trajectory',up:'Move up',down:'Move down'}[action]
}

// Both views use the same queue API, no background process belongs to this pane.
export function setupPane(host={}) {
  const floating=document.body.classList.contains('queueWindow')
  const io=window.studio
  const panel=document.getElementById('queuePane'),toggle=document.getElementById('queueToggle')
  panel.innerHTML=shell
  const $=selector=>panel.querySelector(selector)
  const at=id=>$('#'+id)
  const list=at('queueList'),detail=at('queueDetail'),status=at('queueStatus'),global=at('queueGlobal')
  const source=at('queueSource'),fast=at('queueFastest'),route=at('queueRoute'),confirm=at('queueConfirm')
  let mode,tab='queue',selected=null,desired=null,current=null,data=null,pollTimer,request=0,busy=false
  let lastRoute='',lastActions='',lastRows='',lastGlobal='',dismiss
  const visible=()=>!panel.hidden
  at('queueDetach').hidden=floating
  at('queueDock').hidden=!floating
  panel.querySelectorAll('[data-symbol]').forEach(b=>b.prepend(svg(b.dataset.symbol)))
  const compact=window.matchMedia('(max-width:1280px)')
  const replacedInspector=()=>!floating&&visible()&&compact.matches
  function updateInspector(){
    if(floating)return
    const b=document.querySelector('[data-action=right]')
    b.setAttribute('aria-pressed',String(!replacedInspector()&&!document.getElementById('inspector').hidden))
  }
  compact.addEventListener('change',updateInspector)
  function message(text='',error=false) {
    clearTimeout(dismiss)
    status.textContent=text
    status.hidden=!text
    status.classList.toggle('queueError',error)
    if(text&&!error)dismiss=setTimeout(()=>message(),6500)
  }
  function fail(error){
    if(!visible()&&!floating)host.toast(error.message||String(error),true)
    else message(error.message||String(error),true)
  }
  function send(action,detail) {
    return io.pane(action,detail).catch(fail)
  }
  function ask(title,body,ok) {
    return new Promise(resolve=>{
      at('queueQuestion').textContent=title
      $('#queueConfirm p').textContent=body
      const accept=$('#queueConfirm .primary'),back=$('#queueConfirm .outline')
      accept.textContent=ok
      accept.onclick=()=>confirm.close('ok')
      back.onclick=()=>confirm.close('back')
      confirm.returnValue=''
      confirm.addEventListener('close',()=>resolve(confirm.returnValue==='ok'),{once:true})
      confirm.showModal()
      back.focus()
    })
  }
  function remember(){
    try{localStorage.setItem('scheduler-selection-v1',JSON.stringify({tab,selected}))}catch{}
  }
  function recall(){
    try{
      const prior=JSON.parse(localStorage.getItem('scheduler-selection-v1'))
      if(prior?.tab==='queue'||prior?.tab==='history')tab=prior.tab
      if(typeof prior?.selected==='string')selected=prior.selected
    }catch{}
  }
  function arm(){
    clearTimeout(pollTimer)
    if(visible())pollTimer=setTimeout(()=>refresh(),data?.connected?5000:15000)
  }
  async function refresh() {
    if(!visible()||busy)return
    if(confirm.open)return arm()
    const gen=++request
    clearTimeout(pollTimer)
    at('queueRefresh').setAttribute('aria-busy','true')
    try{
      const reply=await io.compute('queue',{})
      if(gen!==request||!visible())return
      data=reply
      render()
      if(status.classList.contains('offline')){message();status.classList.remove('offline')}
    }catch(error){
      if(gen===request){
        status.classList.add('offline')
        fail(error)
        if(!data)render()
      }
    }finally{
      if(gen===request){
        at('queueRefresh').removeAttribute('aria-busy')
        arm()
      }
    }
  }
  function setMode(value){
    if(mode===value)return
    mode=value
    const open=floating?mode==='detached':mode==='docked'
    if(toggle){
      toggle.setAttribute('aria-expanded',String(mode!=='hidden'))
      toggle.title=mode==='detached'?'Show floating Scheduler':open?'Hide Scheduler':'Open Compute Scheduler'
    }
    panel.hidden=!open
    updateInspector()
    if(!open){++request;clearTimeout(pollTimer);return}
    recall()
    if(!data)empty('Reading task queue…')
    refresh()
  }
  function empty(text){
    lastRows=''
    const p=document.createElement('p')
    p.className='queueEmpty'
    p.textContent=text
    list.replaceChildren(p)
  }
  function makeRow(item){
    const b=document.createElement('button')
    b.className='queueJob'
    b.dataset.id=item.id
    b.innerHTML='<span class="queueName"></span><span class="queueState"></span>'+
      '<span class="queueMachine"></span><span class="queuePct"></span>'+
      '<progress max="100" aria-hidden="true"></progress>'
    b.onclick=()=>{
      selected=item.id
      remember()
      render()
    }
    return b
  }
  function renderList(items) {
    if(!items.length){
      empty(!data?.connected?'Connect to a local Scheduler through New task to view its queue.':
        tab==='history'?'Completed, cancelled and failed tasks will appear here.':
        'No active tasks. Choose New task to work on the current structure.')
      return
    }
    const signature=JSON.stringify(items.map(i=>i.id))
    if(signature!==lastRows){
      const focused=list.contains(document.activeElement)?document.activeElement.dataset.id:null
      const top=list.scrollTop
      list.replaceChildren(...items.map(makeRow))
      if(focused)Array.from(list.children).find(b=>b.dataset.id===focused)?.focus({preventScroll:true})
      list.scrollTop=top
      lastRows=signature
    }
    for(const [i,item] of items.entries()){
      const b=list.children[i]
      const active=selected===item.id
      b.setAttribute('aria-pressed',String(active))
      b.dataset.state=item.state
      const name=titleOf(item)
      b.title=name+(item.message?'\n'+item.message:'')
      const machine=item.campaign?'Campaign · '+deviceOf(item,data.devices):deviceOf(item,data.devices)
      const fields=[name,item.state,machine,finished(item)?item.stamp||'':metric(item)]
      fields.forEach((value,n)=>{if(b.children[n].textContent!==value)b.children[n].textContent=value||''})
      const bar=b.lastElementChild
      bar.hidden=finished(item)||item.pct<=0
      bar.value=percentage(item.pct)
    }
  }
  function routeNotice(){
    if(!current||route.hidden)return
    const target=source.value
    const allowFast=fastOption(current,target)
    $('#queueSwitch span').textContent=fastLabel(target)
    at('queueSwitch').hidden=!allowFast
    fast.disabled=!allowFast
    if(!allowFast)fast.checked=false
    const notice=sourceNote(current,target,fast.checked)
    at('queueNotice').textContent=notice
    at('queueNotice').hidden=!notice
    const same=target===current.target&&fast.checked===!!current.fastest
    at('queueApply').disabled=busy||!target||same
  }
  function renderRoute(item){
    route.hidden=!(item.canMove&&item.targets?.length&&!finished(item))
    const choices=data.devices.filter(d=>item.targets?.includes(d.id))
    const key=JSON.stringify([item.id,item.target,item.fastest,item.canFastest,choices.map(d=>d.id),route.hidden])
    if(key===lastRoute){
      // A background device health refresh must not reset an open source menu.
      if(!route.hidden)for(const option of source.options){
        const device=choices.find(d=>d.id===option.value)
        if(device&&option.text!==deviceLabel(device,item.device))option.text=deviceLabel(device,item.device)
      }
      return
    }
    lastRoute=key
    route.open=false
    if(route.hidden)return
    source.replaceChildren(...choices.map(d=>new Option(deviceLabel(d,item.device),d.id)))
    if(!choices.some(d=>d.id===item.target))source.prepend(new Option('Select a device…',''))
    source.value=choices.some(d=>d.id===item.target)?item.target:''
    fast.checked=!!item.fastest
    routeNotice()
  }
  source.onchange=()=>{
    fast.checked=source.value==='auto'&&fastOption(current,'auto')
    routeNotice()
  }
  fast.onchange=routeNotice
  route.ontoggle=()=>{
    if(route.open)at('queueApply').scrollIntoView({block:'nearest'})
  }
  function renderActions(item){
    const actions=jobActions(item,tab==='history')
    const key=JSON.stringify([item.id,actions,item.state,item.target])
    if(key===lastActions)return
    lastActions=key
    const buttons=actions.map(action=>{
      const b=document.createElement('button')
      b.id='queue'+action[0].toUpperCase()+action.slice(1)
      const name=labelFor(action,item)
      if(action==='up'||action==='down'){
        b.title=name
        b.setAttribute('aria-label',name)
        b.append(svg(action))
      }else{
        b.textContent=name
        if(action==='play')b.prepend(svg('play'))
        b.className=action==='cancel'?'queueCancel':'primary'
      }
      b.onclick=()=>command(action)
      return b
    })
    at('queueActions').replaceChildren(...buttons)
    at('queueActions').hidden=!buttons.length
  }
  function renderDetail(item){
    detail.hidden=!item
    if(!item){current=null;lastRoute='';return}
    const changed=item.id!==current?.id
    current=item
    if(changed)detail.scrollTop=0
    const title=first(item.title,item.name,item.kind)
    $('#queueIdentity strong').textContent=title
    $('#queueIdentity strong').title=titleOf(item)
    $('#queueIdentity span').textContent=item.state
    const id=item.campaign?'Campaign':(item.designer&&item.revision!=null?'r'+item.revision+' · ':'')+item.id.slice(0,8)
    const next=item.pendingTarget && data.devices.find(d=>d.id===item.pendingTarget)
    at('queueMetadata').textContent=id+' · '+deviceOf(item,data.devices)+(next?' → '+next.name:'')
    at('queueMetadata').title=item.id
    at('queueProgress').value=percentage(item.pct)
    $('.queueMetric b').textContent=metric(item)
    $('.queueMetric').hidden=finished(item)&&item.state!=='Complete'
    at('queueCheckpoint').hidden=!item.checkpoint || item.checkpoint==='—'
    at('queueCheckpoint').textContent=item.checkpoint?(item.campaign?'Checkpoint':'Saved locally')+' · '+item.checkpoint:''
    const rates=[Number(item.rate)>0?item.rate+' ns/day':'',item.eta&&item.eta!=='—'?'ETA '+item.eta:''].filter(Boolean)
    const text=[rates.join(' · '),item.message].filter(Boolean).join('\n')
    at('queueInfo').textContent=text
    at('queueInfo').hidden=!text
    renderActions(item)
    renderRoute(item)
    detail.dataset.state=item.state
  }
  function render() {
    const connected=!!data?.connected
    global.hidden=!connected
    if(lastGlobal!==!!data?.paused){
      global.replaceChildren(svg(data?.paused?'play':'pause'),data?.paused?'Resume queue':'Pause queue')
      lastGlobal=!!data?.paused
    }
    global.title=data?.paused?'Start dispatching queued tasks':'Hold new starts. Running tasks continue.'
    if(data?.status==='Checking worker' && !status.textContent) message('Checking the Scheduler worker…')
    const groups=queueGroups(data||{})
    let scrollTo=null
    if(desired){
      for(const key of ['queue','history'])if(groups[key].some(i=>i.id===desired)){
        tab=key
        scrollTo=selected=desired
        desired=null
      }
    }
    for(const key of ['queue','history']){
      const button=at(key+'Tab')
      button.setAttribute('aria-pressed',String(tab===key))
      const text=(key==='queue'?'Queue':'History')+' · '+groups[key].length
      if(button.textContent!==text)button.textContent=text
    }
    const items=groups[tab]
    const item=items.find(i=>i.id===selected)||items.find(i=>i.state==='Running')||items[0]
    selected=item?.id
    remember()
    renderList(items)
    renderDetail(item)
    if(scrollTo)list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  }
  async function command(action){
    if(busy||confirm.open||!data?.connected)return
    const job=current
    const all=action==='pauseQueue'||action==='startQueue'
    if(!all&&!job)return
    if(action==='play')return send('play',{id:job.id})
    const move=action==='move'
    const cloud=action==='release'&&job.target==='colab'
    const target=source.value,fastest=fast.checked
    let question
    if(action==='cancel')question=['Cancel task?',titleOf(job)+' will stop. Existing files are retained.','Cancel task']
    if(cloud)question=['Launch a free Colab T4?',titleOf(job)+' will upload inputs to the configured Google Colab account. Free GPU availability and runtime limits apply.','Launch T4']
    if(move){
      const label=source.selectedOptions[0]?.textContent||target
      const checkpointed=['Running','Paused'].includes(job.state)||!!job.checkpoint
      if(checkpointed||target!=='local')question=['Change compute source?',
        [titleOf(job)+' → '+label,job.state==='Running' && target!==job.assigned && (target!=='auto'||job.assigned==='colab')?
          'The task will pause at a checkpoint before moving.':'',
          sourceNote(job,target,fastest)].filter(Boolean).join('\n\n'),'Apply source']
    }
    const gen=++request
    clearTimeout(pollTimer)
    busy=true
    try{
      if(question&&!(await ask(...question)))return
      if(!visible()||gen!==request)return
      const cmd=move?{id:job.id,target,fastest}:{id:all?'':job.id,action,confirm:cloud}
      message('Updating Scheduler…')
      global.disabled=true
      detail.inert=true
      list.inert=true
      const result=await io.compute(move?'move':'change',cmd)
      if(move)lastRoute=''
      if(!all&&action!=='cancel')desired=job.id
      message(result?.message||'Queue updated.')
    }catch(error){fail(error)}
    finally{
      busy=false
      global.disabled=false
      detail.inert=false
      list.inert=false
      refresh()
    }
  }
  toggle?.addEventListener('click',()=>send(mode==='docked'?'hide':mode==='detached'?'detach':'dock'))
  at('queueDetach').onclick=()=>{remember();send('detach')}
  at('queueDock').onclick=()=>{remember();send('dock')}
  at('queueHide').onclick=()=>send('hide')
  at('queueRefresh').onclick=()=>refresh()
  at('queueNew').onclick=()=>send('new')
  global.onclick=()=>command(data?.paused?'startQueue':'pauseQueue')
  at('queueApply').onclick=()=>command('move')
  for(const key of ['queue','history']){
    at(key+'Tab').onclick=()=>{
      if(busy)return
      tab=key
      selected=desired=null
      render()
      list.scrollTop=0
    }
  }
  io.onPane(event=>{
    if(event.mode)setMode(event.mode)
    if(event.action==='refresh'&&visible())refresh()
    if(event.action==='select'&&visible()){
      desired=event.id
      refresh()
    }
    if(floating)return
    if(event.action==='new'){
      if(!document.querySelector('dialog[open]'))host.send('scheduler')
      else document.querySelector('dialog[open]').focus()
    }
    if(event.action==='play'){
      if(document.querySelector('dialog[open]'))return host.toast('Close the open dialog before playing a trajectory.',true)
      window.dispatchEvent(new CustomEvent('studio-playback',{detail:{id:event.id}}))
    }
  })
  if(floating) {
    // The owner publishes its final mode once this document is loaded.
    setMode('detached')
  }else io.pane('status').then(setMode).catch(fail)
  return {replacedInspector,show:()=>send('show'),hide:()=>send('hide')}
}

if(document.body.classList.contains('queueWindow'))setupPane()
