import {deviceLabel,fastLabel,fastOption,finished,jobActions,percentage,queueCounts,queueRows,recordRows,sourceNote,taskDevices} from './pane-state.js'
import {registerDock} from './studio-dock.js'

const icons={
  detach:'M11 5H4v15h15v-7M14 3h7v7M21 3 10 14',
  dock:'M3 4h18v16H3zM14 4v16M17.5 7v10',
  close:'M6 6l12 12M6 18 18 6',
  refresh:'M19 13a7 7 0 1 1-2-6l2 2m0-6v6h-6',
  up:'M6 14l6-6 6 6',down:'M6 10l6 6 6-6',
  plus:'M5 12h14M12 5v14',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8Z',
  settings:'M9.7 2h4.6l.5 2.7 1.9 1.1 2.6-.9 2.3 4-2.1 1.8v2.6l2.1 1.8-2.3 4-2.6-.9-1.9 1.1-.5 2.7H9.7l-.5-2.7-1.9-1.1-2.6.9-2.3-4 2.1-1.8v-2.6L2.4 8.9l2.3-4 2.6.9 1.9-1.1z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
  Local:'M4 5h16v12H4z M2 20h20',
  SSH:'M3 4h18v6H3z M3 14h18v6H3z M6 7h1M6 17h1',
  Cloud:'M6 18a4.5 4.5 0 0 1-.5-9 6.5 6.5 0 0 1 12.6 1A4 4 0 1 1 18 18Z'
}

const tabs={tasks:'Tasks',queue:'Queue',history:'History',backups:'Backups'}
const shell=`
  <div class="queueTitle">
    <h2>Compute Scheduler</h2>
    <button id="queuePlans" aria-label="Investigator Campaigns" title="Open Campaigns in Investigator">Plans</button>
    <button id="queueSettings" aria-label="Settings" title="Scheduler settings" data-symbol="settings"><span>Settings</span></button>
    <button id="queueRefresh" aria-label="Refresh tasks" title="Refresh tasks (F5)" data-symbol="refresh"></button>
    <button id="queueDetach" aria-label="Detach Scheduler" title="Open Scheduler in a separate window" data-symbol="detach"></button>
    <button id="queueDock" data-symbol="dock" title="Return Scheduler to Designer">Dock</button>
    <button id="queueHide" data-symbol="close" title="Hide Scheduler" aria-label="Hide Scheduler"></button>
  </div>
  <div id="queueTabs" role="group" aria-label="Scheduler views">
    <button id="tasksTab" title="Tasks (Ctrl+1)" aria-pressed="true">Tasks</button>
    <button id="queueTab" title="Queue (Ctrl+4)" aria-pressed="false">Queue</button>
    <button id="historyTab" title="Task history (Ctrl+2)" aria-pressed="false">History</button>
    <button id="backupsTab" title="Backups (Ctrl+3)" aria-pressed="false">Backups</button>
  </div>
  <div class="queueBar">
    <button class="primary" id="queueNew" title="Complete task catalog (Ctrl+N)" data-symbol="plus">Add task</button>
    <button id="queueDesign" title="Use the current Designer project">From design</button>
    <button class="outline" id="queueGlobal" hidden></button>
  </div>
  <div id="queueSettingsBar" hidden>
    <span id="queueCounts"></span>
    <label><input id="queueShowDone" type="checkbox">Show finished</label>
  </div>
  <div id="queueSearchBar" hidden>
    <input type="search" id="queueSearch" aria-label="Search task history" placeholder="Search tasks, proteins or sites">
    <label><input id="queueEvents" type="checkbox">Show events</label>
  </div>
  <div id="queueStatus" role="status" hidden></div>
  <div id="queueList" role="group" aria-label="Tasks"></div>
  <section id="queueDetail" hidden aria-label="Selected task">
    <div id="queueIdentity"><strong></strong><span></span></div>
    <div id="queueMetadata"></div>
    <div class="queueMetric"><progress id="queueProgress" max="100" aria-label="Task progress"></progress><b></b></div>
    <div id="queueCheckpoint"></div><p id="queueInfo"></p>
    <details id="queueSteps" hidden><summary></summary><ol></ol></details>
    <div id="queueActions"></div>
    <details id="queueRoute"><summary>Change compute source</summary>
      <label for="queueSource">Use device</label><select id="queueSource"></select>
      <label id="queueSwitch"><input id="queueFastest" type="checkbox"><span></span></label>
      <p id="queueNotice"></p><button class="outline" id="queueApply">Apply source</button>
    </details>
  </section>
  <div id="queueFooter"><span></span><span></span></div>
  <dialog id="queueConfirm" aria-labelledby="queueQuestion"><h2 id="queueQuestion"></h2><p></p>
    <div><button class="outline">Back</button><button class="primary"></button></div>
  </dialog>`

const overview=`
  <div class="queueOverview">
    <div class="queueSection"><strong id="queueStudy"></strong><span id="queueTotal"></span></div>
    <div class="queueMetric"><progress max="100" aria-label="Overall progress"></progress><b></b></div>
    <div class="queueSection"><span id="queueRemaining"></span><span id="queueActive"></span></div>
  </div>
  <div id="queueFleet" role="group" aria-label="Compute sources">
    <div class="queueDevice queueColumns"><span>Compute source</span><span>Activity</span><span>ns/day</span></div>
    <div id="queueMachines"></div>
  </div>
  <div id="machineFacts">
    <div class="queueSection"><strong></strong><button id="machineSettings" data-symbol="settings" title="Settings for this compute source">Settings</button></div>
    <p></p>
    <select id="machineJob" aria-label="Tasks on this source"></select>
  </div>
  <p id="queueStudyNote"></p>`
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
const motionTab=item=>item.kind==='analysis_normal_modes'?'modes':item.kind==='analysis_helicity'?'helicity':null
function labelFor(action,item){
  if(action==='boltzReview')return 'Review Boltz-2'
  if(action==='stateReview')return 'Open ligand state study'
  if(action==='contextReview')return 'Open receptor study'
  if(action==='geometryReview')return 'Open ligand study'
  if(action==='flexReview')return 'Open ranking study'
  if(action==='dockingAudit')return 'Open docking diagnostics'
  if(action==='featureTrack')return 'Open feature chart'
  if(action==='conformers')return 'Inspect conformers'
  if(action==='recoveryReview')return 'Open recovery report'
  if(action==='motionReview')return 'Open motion report'
  if(action==='release'){
    if(item.target==='colab')return 'Launch T4'
    return item.state==='Paused'?'Resume':'Release'
  }
  if(action==='resume')return item.state.endsWith('pending')?'Keep running':item.state==='Cancelled'?'Restore':'Resume'
  return {loopReview:'Review loop models',pause:'Pause',hold:'Hold',cancel:'Cancel',play:item.analysisSource?'View comparison':'Play trajectory',up:'Move up',down:'Move down',
    output:'Open output',log:'View log',results:'Open results',backup:'Open checkpoint',edit:'Edit',
    copy:'Duplicate',repeat:'Repeat task',template:'Use as template'}[action]
}
function text(node,value=''){
  if(node.textContent!==String(value))node.textContent=value
}
function campaignPrompt(job,action){
  const cloud=job.host==='colab',label=labelFor(action,job)
  const info=cloud?'The T4 will be released after the next verified backup. Work after that checkpoint may be lost.':
    'The worker will stop at the next safe checkpoint.'
  return [label+' '+job.name+' on '+job.device+'?',action==='resume'?
    (job.state.endsWith('pending')?'Withdraw the pending stop request.':cloud?
      'Request one free T4 and load the last verified checkpoint. Availability and free limits apply.':
      'Continue this task from its saved checkpoint on the original computer.'):
    (['Paused','Interrupted'].includes(job.state)?'':info+' ')+(action==='cancel'?'Saved data will be retained.':'Other jobs will continue.'),label]
}

// Store only the edge position. A drag must never toggle a parked or hidden pane.
function movableComputeTab(button){
  const place=fraction=>{
    const y=Math.max(.02,Math.min(.98,fraction))
    button.style.setProperty('--compute-y',100*y+'%')
    return y
  }
  const saved=Number(localStorage.getItem('computeTabY'))
  if(saved>0&&saved<1)place(saved)
  let start=0,center=0,moved=false,position
  button.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return
    start=event.clientY
    const rect=button.getBoundingClientRect()
    center=rect.top+rect.height/2
    moved=false
    button.setPointerCapture(event.pointerId)
  })
  button.addEventListener('pointermove',event=>{
    if(!button.hasPointerCapture(event.pointerId))return
    const dy=event.clientY-start
    if(!moved&&Math.abs(dy)<5)return
    moved=true
    position=place((center+dy)/innerHeight)
  })
  button.addEventListener('lostpointercapture',()=>{
    if(moved)localStorage.setItem('computeTabY',String(position))
  })
  button.addEventListener('click',event=>{
    if(moved&&event.detail){
      event.stopImmediatePropagation()
      moved=false
    }
  },true)
  button.addEventListener('keydown',event=>{
    if(!event.shiftKey||!['ArrowUp','ArrowDown'].includes(event.key))return
    event.preventDefault()
    event.stopPropagation()
    const rect=button.getBoundingClientRect()
    const y=place((rect.top+rect.height/2+(event.key==='ArrowDown'?24:-24))/innerHeight)
    localStorage.setItem('computeTabY',String(y))
  })
}

// Both views use the same queue API, no background process belongs to this pane.
export function setupPane(host={}) {
  const floating=document.body.classList.contains('queueWindow')
  const io=window.studio
  const panel=document.getElementById('queuePane'),toggle=document.getElementById('queueToggle')
  panel.innerHTML=shell
  const $=(selector,parent=panel)=>parent.querySelector(selector)
  const at=id=>$('#'+id)
  const list=at('queueList'),detail=at('queueDetail'),status=at('queueStatus'),global=at('queueGlobal')
  const source=at('queueSource'),fast=at('queueFastest'),route=at('queueRoute'),confirm=at('queueConfirm')
  let manualMachine=false,machineId=null,recovered=0,mode,tab='tasks',selected=null,desired=null,current=null,data=null,pollTimer,request=0,busy=false
  let lastRoute='',lastActions='',lastRows='',lastGlobal='',dismiss
  const visible=()=>!panel.hidden
  at('queueDetach').hidden=floating
  at('queueDock').hidden=!floating
  panel.querySelectorAll('[data-symbol]').forEach(b=>b.prepend(svg(b.dataset.symbol)))
  if(!floating&&toggle)movableComputeTab(toggle)
  const present=floating?null:registerDock(panel,toggle,'Compute Scheduler')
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
    try{localStorage.setItem('scheduler-selection-v2',JSON.stringify({tab,selected,machineId,showDone:at('queueShowDone').checked}))}catch{}
  }
  function recall(){
    try{
      const prior=JSON.parse(localStorage.getItem('scheduler-selection-v2'))
      if(prior&&Object.hasOwn(tabs,prior.tab))tab=prior.tab
      if(typeof prior?.machineId==='string')machineId=prior.machineId
      at('queueShowDone').checked=prior?.showDone!==false
      if(typeof prior?.selected==='string')selected=prior.selected
    }catch{}
  }
  function arm(){
    clearTimeout(pollTimer)
    if(visible())pollTimer=setTimeout(()=>refresh(),data?.connected?5000:15000)
  }
  async function refresh(refreshDevices=false) {
    if(!visible()||busy)return
    if(confirm.open)return arm()
    const gen=++request
    clearTimeout(pollTimer)
    at('queueRefresh').setAttribute('aria-busy','true')
    try{
      const reply=await io.compute('queue',refreshDevices?{refreshDevices:true}:{})
      if(gen!==request||!visible())return
      data=reply
      render()
      if(reply.stale&&Date.now()-recovered>45000){
        recovered=Date.now()
        io.compute('request',{action:'recover'}).catch(fail)
      }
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
    if(toggle)toggle.dataset.floating=mode==='detached'?'yes':'no'
    const fromTab=toggle===document.activeElement
    const fromPane=panel.contains(document.activeElement)
    panel.hidden=!open
    present?.()
    if(open&&fromTab)at(tab+'Tab')?.focus({preventScroll:true})
    if(!open&&fromPane&&toggle&&!toggle.hidden)toggle.focus({preventScroll:true})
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
  function connectHint(){
    if(!at('queueConnect')){
      empty('The suite compute engine is unavailable. Check its setup or select a trusted runtime folder.')
      const button=document.createElement('button')
      button.className='primary'
      button.id='queueConnect'
      button.textContent='Select compute runtime…'
      button.onclick=()=>dialog('connect')
      list.append(button)
    }
  }
  function makeRow(item){
    const b=document.createElement('button')
    b.className='queueJob'
    b.dataset.id=item.id
    b.innerHTML='<span class="queueName"></span><span class="queueState"></span>'+
      '<span class="queueMachine"></span><span class="queuePct"></span>'+
      '<progress max="100" aria-hidden="true"></progress>'
    b.onclick=()=>{
      if(busy)return
      selected=b.dataset.id
      remember()
      render()
    }
    if(item.record){
      b.ondblclick=()=>openRecord()
      b.onkeydown=e=>{
        if(e.key==='Enter'){
          e.preventDefault()
          b.click()
          openRecord()
        }
      }
    }
    return b
  }
  function openRecord(){
    if(current?.tracked&&current.hasReport&&current.kind==='analysis_boltz')return command('boltzReview')
    if(current?.record&&current.record.canOpen)command(tab==='backups'?'backup':'results')
  }
  function renderList(items) {
    if(!items.length){
      empty(tab==='backups'?'No saved outputs yet.':tab==='history'?
        (at('queueSearch').value?'No tasks match your search.':'Completed tasks and saved studies will appear here.'):
        'No pending jobs. Choose Add task or start from your current design.')
      return
    }
    const signature=tab+JSON.stringify(items.map(i=>i.id))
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
      b.setAttribute('aria-pressed',String(selected===item.id))
      b.dataset.state=item.state
      const rec=item.record
      const name=rec?.title||titleOf(item)
      b.title=[name,rec?.detail||item.message].filter(Boolean).join('\n')
      const machine=rec?first(rec.taskType,rec.detail):deviceOf(item,data.devices)
      const fields=[name,item.idle?'Waiting for idle':item.state,machine,rec||finished(item)?item.stamp||'':metric(item)]
      fields.forEach((v,n)=>text(b.children[n],v))
      const bar=b.lastElementChild
      bar.hidden=!!rec||finished(item)||!(item.pct>0)
      bar.value=percentage(item.pct)
    }
  }
  function machineRow(d){
    const b=document.createElement('button')
    b.className='queueDevice'
    b.dataset.id=d.id
    b.innerHTML='<span class="machineName"><strong></strong><small></small></span>'+
      '<span class="machineState"></span><span class="machineSpeed"><b></b><small></small></span>'
    $('.machineName',b).prepend(svg(icons[d.source]?d.source:'SSH'))
    b.onclick=()=>{
      if(busy)return
      manualMachine=true
      machineId=d.id
      selected=null
      render()
      const bottom=detail.hidden?at('machineFacts'):detail
      if(bottom.getBoundingClientRect().bottom>list.getBoundingClientRect().bottom)
        bottom.scrollIntoView({block:'nearest'})
    }
    return b
  }
  function beginOverview(){
    list.innerHTML=overview
    at('machineFacts').after(detail)
    at('machineSettings').prepend(svg('settings'))
    at('machineSettings').onclick=()=>dialog('settings',{deviceId:machineId})
    at('machineJob').onchange=e=>{
      selected=e.target.value
      render()
    }
    lastRows=''
  }
  function renderOverview(){
    if(!at('queueFleet'))beginOverview()
    const fleet=taskDevices(data)
    const remembered=fleet.find(d=>d.id===machineId)
    const machine=manualMachine&&remembered||remembered?.active&&remembered||fleet.find(d=>d.active)||remembered||fleet[0]
    machineId=machine?.id
    const tasks=machine?.tasks||[]
    const rememberedJob=tasks.find(j=>j.id===selected)
    const item=rememberedJob&&(!finished(rememberedJob)||!machine.active)?rememberedJob:tasks[0]
    selected=item?.id
    const meta=item?.tracked&&!finished(item)?{name:item.name,percent:item.pct,total:item.completed,remaining:item.state}:data.summary||{}
    text(at('queueStudy'),meta.name||'Task progress')
    text(at('queueTotal'),meta.total||'')
    text(at('queueRemaining'),meta.remaining||'')
    text(at('queueActive'),fleet.filter(d=>d.active).length+' / '+fleet.length+' active')
    const note=meta.note===item?.message?'':meta.note
    text(at('queueStudyNote'),note||'')
    at('queueStudyNote').hidden=!note
    $('.queueOverview progress').value=percentage(meta.percent)
    text($('.queueOverview b'),metric({pct:meta.percent}))
    const machines=at('queueMachines')
    const signature=JSON.stringify(fleet.map(d=>[d.id,d.source]))
    if(signature!==lastRows){
      lastRows=signature
      machines.replaceChildren(...fleet.map(machineRow))
    }
    fleet.forEach((d,i)=>{
      const b=machines.children[i]
      const rate=d.rate??d.lastRate
      const availability=d.available===false?'Offline':d.available?'Ready':d.source==='Cloud'?'On request':'Unchecked'
      const sub=[d.source,d.gpu&&!(d.name||'').includes(d.gpu)?d.gpu:'',d.active?'':availability].filter(Boolean).join(' · ')
      b.dataset.active=String(d.active)
      b.dataset.offline=String(d.available===false&&!d.active)
      b.setAttribute('aria-pressed',String(d.id===machineId))
      text($('strong',b),d.name||d.gpu||d.id)
      text($('.machineName small',b),sub)
      text($('.machineState',b),d.active?'Active':d.state==='Reserved'?'Reserved':'Inactive')
      text($('.machineSpeed b',b),rate==null?'—':rate.toFixed(1))
      text($('.machineSpeed small',b),d.rate?'Live':d.lastRate?'Last':'No data')
      b.title=[d.name,sub,d.status,d.rate?'Current speed':d.lastRate?'Last measured speed':'',rate==null?'':rate.toFixed(1)+' ns/day'].filter(Boolean).join('\n')
    })
    at('machineFacts').hidden=!machine
    if(machine){
      const choice=at('machineJob')
      const opts=JSON.stringify(tasks.map(j=>[j.id,j.name,j.state]))
      if(opts!==choice.dataset.items){
        choice.replaceChildren(...tasks.map(j=>new Option(titleOf(j)+' · '+j.state,j.id)))
        choice.dataset.items=opts
      }
      choice.value=selected||''
      choice.hidden=tasks.length<2
      text($('#machineFacts strong'),machine.name||machine.gpu)
      const status=[machine.status,machine.idleOnly?'Only run while idle':''].filter(Boolean).join(' · ')
      text($('#machineFacts p'),status)
      $('#machineFacts p').hidden=!status||status===item?.name
    }
    renderDetail(item)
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
    const record=item.record
    const actions=record?[]:jobActions(item)
    if(record){
      if(item.playable)actions.push('play')
      if(record.canOpen)actions.push(tab==='backups'?'backup':'results')
      if(tab==='history'&&record.sourceId&&!item.tracked)actions.push('repeat','template')
    }else if(!item.campaign&&!item.tracked&&tab==='queue'){
      if(item.canEdit)actions.push('edit')
      actions.push('copy')
    }
    if(item.tool==='loops'&&item.state==='Complete'&&(!record||item.jobId))actions.unshift('loopReview')
    const tracks=item.kind==='analysis_feature_track'
    const shapes=item.kind==='prepare_conformers'
    const recovery=item.kind==='analysis_blind_recovery'
    const audit=item.kind==='analysis_docking_audit'
    const flex=item.kind==='analysis_flex_validation'
    const boltz=item.kind==='analysis_boltz'&&(!item.tracked||item.hasReport)
    const states=item.kind==='analysis_state_study'
    const context=item.kind==='analysis_context_study'
    const geometry=item.kind==='analysis_geometry_study'
    const hasViewer=boltz||!item.tracked&&(tracks||shapes||recovery||audit||flex||geometry||context||states||motionTab(item))
    const canReview=hasViewer&&item.state==='Complete'&&(!record||tab==='history'&&item.jobId)
    if(canReview)actions.unshift(tracks?'featureTrack':shapes?'conformers':boltz?'boltzReview':states?'stateReview':context?'contextReview':geometry?'geometryReview':flex?'flexReview':audit?'dockingAudit':recovery?'recoveryReview':'motionReview')
    if(item.canLog)actions.push('log')
    if(!record&&item.canOpen)actions.push('output')
    const key=JSON.stringify([tab,item.id,actions,item.state,item.target,item.up,item.down])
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
        b.disabled=!item[action]
      }else{
        b.textContent=name
        if(action==='play')b.prepend(svg('play'))
        if(action==='cancel')b.className='queueCancel'
        if(['boltzReview','stateReview','contextReview','geometryReview','flexReview','dockingAudit','recoveryReview','motionReview','featureTrack','loopReview','play','pause','hold','release','resume','backup'].includes(action)||action==='results'&&!canReview&&!item.playable&&item.tool!=='loops')b.className='primary'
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
    const changed=item.id!==current?.id||current?.record?.id!==item.record?.id
    current=item
    if(changed)detail.scrollTop=0
    const rec=item.record
    const title=rec?.title||titleOf(item)
    text($('#queueIdentity strong'),title)
    $('#queueIdentity strong').title=title
    text($('#queueIdentity span'),item.idle?'Waiting for idle':item.state)
    const id=item.tracked?'Monitored':item.campaign?(item.role||'Campaign'):(item.designer&&item.revision!=null?'r'+item.revision+' · ':'')+item.id.slice(0,8)
    const next=item.pendingTarget && data.devices.find(d=>d.id===item.pendingTarget)
    text(at('queueMetadata'),rec?[rec.taskType,rec.stamp].filter(Boolean).join(' · '):
      [id,item.campaign?'':item.title,deviceOf(item,data.devices)+(next?' → '+next.name:'')].filter(Boolean).join(' · '))
    at('queueMetadata').title=item.id
    at('queueProgress').value=percentage(item.pct)
    text($('#queueDetail .queueMetric b'),metric(item))
    const inOverview=tab==='tasks'&&item.tracked&&!finished(item)
    $('#queueDetail .queueMetric').hidden=!!rec||inOverview||(finished(item)&&item.state!=='Complete')
    at('queueCheckpoint').hidden=!item.checkpoint || item.checkpoint==='—'
    text(at('queueCheckpoint'),item.checkpoint?(item.campaign?'Checkpoint':'Saved locally')+' · '+item.checkpoint:'')
    const rates=[Number(item.rate)>0?item.rate+' ns/day':'',item.eta&&item.eta!=='—'?'ETA '+item.eta:'',item.memory,
      item.campaign&&Number.isFinite(item.completed)?item.completed.toFixed(2)+' ns':''].filter(Boolean)
    const prefix=item.completed+' · '
    const message=inOverview&&item.completed&&item.message?.startsWith(prefix)?item.message.slice(prefix.length):item.message
    const info=rec?rec.detail:[rates.join(' · '),message].filter(Boolean).join('\n')
    text(at('queueInfo'),info||'')
    at('queueInfo').hidden=!info
    const parts=at('queueSteps'),steps=item.steps||[]
    parts.hidden=!steps.length
    if(changed)parts.open=false
    if(steps.length){
      text($('summary',parts),inOverview?'Task steps ('+steps.length+')':item.completed||'Task steps')
      const ol=$('ol',parts)
      while(ol.children.length>steps.length)ol.lastChild.remove()
      steps.forEach((s,i)=>{
        const li=ol.children[i]||ol.appendChild(document.createElement('li'))
        if(!li.children.length)li.append(document.createElement('b'),document.createElement('span'))
        text(li.children[0],s.label)
        text(li.children[1],[s.state,s.detail].filter(Boolean).join(' · '))
        li.dataset.state=s.state
      })
      parts.title='Reported by a separate worker. Status only.'
    }
    renderActions(item)
    renderRoute(item)
    detail.dataset.state=item.state
  }
  function records(){
    const history=tab==='history'
    const list=history?recordRows(data.history||[],at('queueSearch').value,at('queueEvents').checked):data.backups||[]
    const lookup=new Map(data.items.map(j=>['job:'+j.id,j]))
    return list.map(record=>{
      const linked=lookup.get(record.sourceId)
      return {...linked,id:record.id,name:record.title,state:record.state,stamp:record.stamp,
        canMove:false,record,jobId:linked?.id,playable:history&&!!linked?.playable}
    })
  }
  function switchTab(key){
    if(!status.classList.contains('queueError'))message()
    tab=key
    manualMachine=false
    desired=selected=machineId=null
    render()
    list.scrollTop=0
  }
  function render() {
    const connected=!!data?.connected
    const jobs=data?.items||[]
    const pending=jobs.filter(j=>!finished(j))
    let reveal=false
    if(desired){
      const job=jobs.find(i=>i.id===desired)
      if(job){
        const record=finished(job)&&data.history?.find(r=>r.sourceId==='job:'+job.id)
        if(!record&&finished(job))at('queueShowDone').checked=true
        if(record)at('queueSearch').value=''
        tab=record?'history':'queue'
        selected=record?record.id:job.id
        desired=null
        reveal=true
      }
    }
    for(const [key,label] of Object.entries(tabs)){
      const button=at(key+'Tab')
      button.setAttribute('aria-pressed',String(tab===key))
      text(button,key==='queue'&&pending.length?label+' ('+pending.length+')':label)
      button.disabled=!connected
    }
    panel.dataset.tab=tab
    global.hidden=!connected||tab!=='queue'&&!data.paused
    if(lastGlobal!==!!data?.paused){
      global.replaceChildren(svg(data?.paused?'play':'pause'),data?.paused?'Resume queue':'Pause queue')
      lastGlobal=!!data?.paused
    }
    global.title=data?.paused?'Start dispatching queued tasks':'Hold new starts. Running tasks continue.'
    at('queueSettingsBar').hidden=!connected||tab!=='queue'
    at('queueSearchBar').hidden=!connected||tab!=='history'
    at('queueFooter').hidden=!connected
    if((!connected||tab!=='tasks')&&list.contains(detail))list.after(detail)
    if(!connected){
      renderDetail(null)
      connectHint()
      return
    }
    const disk=Number.isFinite(data.free)?data.free.toFixed(1)+' GiB free':''
    const updated=data.updated?'Updated '+data.updated:''
    let caption=data.status
    if(tab==='tasks'){
      renderOverview()
    }else{
      const {active,waiting,held}=queueCounts(pending)
      text(at('queueCounts'),active+' active · '+waiting+' waiting · '+held+' held')
      const rows=tab==='queue'?queueRows(jobs,at('queueShowDone').checked):records()
      const item=rows.find(i=>i.id===selected)||rows[0]
      selected=item?.id
      renderList(rows)
      renderDetail(item)
      if(reveal)list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
      if(tab==='history')caption=rows.length+' entries'
      else if(tab==='backups')caption=(data.backupTitle||'Backups')+' · '+rows.length
      else caption=(data.status||'')+' · '+(jobs.length-pending.length)+' finished'
    }
    text($('#queueFooter span'),[caption,disk].filter(Boolean).join(' · '))
    text($('#queueFooter span:last-child'),updated)
    at('queueFooter').title=[caption,disk,updated].filter(Boolean).join(' · ')
    remember()
  }
  async function dialog(kind,opts={}){
    if(busy||confirm.open)return
    const gen=++request
    clearTimeout(pollTimer)
    busy=true
    try{
      if(kind==='connect'||!data?.connected){
        const path=await io.connect()
        if(!path)return
        if(kind==='connect')return message('Compute engine connected.')
      }
      if(kind==='settings'){
        const {openSettings}=await import('./compute-settings.js')
        await openSettings(io,opts)
      }else{
        const {openTask}=await import('./task-editor.js')
        const result=await openTask(io,{...opts,onHistory:()=>switchTab('history')})
        if(result?.id&&gen===request){
          desired=result.id
          message(result.warning||'Task saved.',!!result.warning)
        }
      }
    }catch(error){fail(error)}
    finally{
      busy=false
      refresh()
    }
  }
  async function command(action){
    if(busy||confirm.open||!data?.connected)return
    const job=current
    const all=action==='pauseQueue'||action==='startQueue'
    if(!all&&(!job||job.tracked&&action!=='boltzReview'))return
    if(action==='loopReview')return send('loopReview',{id:job.jobId||job.id,revision:job.revision})
    if(action==='boltzReview')return send('boltzReview',{id:job.jobId||job.id})
    if(action==='stateReview')return send('stateReview',{id:job.jobId||job.id})
    if(action==='contextReview')return send('contextReview',{id:job.jobId||job.id})
    if(action==='geometryReview')return send('geometryReview',{id:job.jobId||job.id})
    if(action==='flexReview')return send('flexReview',{id:job.jobId||job.id})
    if(action==='dockingAudit')return send('dockingAudit',{id:job.jobId||job.id})
    if(action==='featureTrack')return send('featureTrack',{id:job.jobId||job.id})
    if(action==='conformers')return send('conformers',{id:job.jobId||job.id})
    if(action==='recoveryReview')return send('recoveryReview',{id:job.jobId||job.id})
    if(action==='motionReview')return send('motionReview',{id:job.jobId||job.id,tab:motionTab(job)})
    if(action==='play')return send('play',job.analysisSource?
      {id:job.analysisSource,analysis:job.jobId||job.id}:{id:job.jobId||job.id})
    if(['edit','copy','repeat','template'].includes(action))return dialog('editor',{
      saved:job.record?.sourceId||'job:'+job.id,edit:action==='edit',adapt:action==='template'})
    if(['results','backup','log','output'].includes(action)){
      const record=['results','backup'].includes(action)
      try{
        await io.compute('open',{id:record?job.record.id:(job.jobId||job.id),what:record?'record':action})
      }catch(error){fail(error)}
      return
    }
    const campaign=!all&&job.campaign
    const move=action==='move'
    const cloud=action==='release'&&job.target==='colab'
    const target=source.value,fastest=fast.checked
    let question
    if(campaign)question=campaignPrompt(job,action)
    else if(action==='cancel')question=['Cancel task?',titleOf(job)+' will stop. Existing files are retained.','Cancel task']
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
      const cmd=move?{id:job.id,target,fastest}:{id:all?'':job.id,action,confirm:!!(cloud||campaign)}
      message('Updating Scheduler…')
      global.disabled=true
      detail.inert=true
      list.inert=true
      const result=await io.compute(campaign?'campaign':move?'move':'change',cmd)
      if(move)lastRoute=''
      if(!all&&!campaign&&tab==='queue'&&action!=='cancel')desired=job.id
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
  at('queueRefresh').onclick=()=>refresh(true)
  at('queuePlans').onclick=()=>send('campaigns')
  at('queueSettings').onclick=()=>dialog('settings')
  at('queueNew').onclick=()=>dialog('editor')
  at('queueDesign').onclick=()=>send('new')
  global.onclick=()=>command(data?.paused?'startQueue':'pauseQueue')
  at('queueApply').onclick=()=>command('move')
  for(const key of Object.keys(tabs)){
    at(key+'Tab').onclick=()=>{if(!busy)switchTab(key)}
  }
  at('queueShowDone').onchange=()=>render()
  at('queueSearch').oninput=at('queueEvents').onchange=()=>{
    selected=desired=null
    render()
    list.scrollTop=0
  }
  const shortcut=e=>{
    if(!visible()||busy||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
    const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey
    if(key==='f5')refresh(true)
    else if(ctrl&&key==='n')dialog('editor')
    else if(ctrl&&key==='f'&&data?.connected){
      switchTab('history')
      at('queueSearch').focus()
      at('queueSearch').select()
    }else if(ctrl&&['1','2','3','4'].includes(key)&&data?.connected){
      switchTab(['tasks','history','backups','queue'][Number(key)-1])
    }else return
    e.preventDefault()
    e.stopPropagation()
  }
  ;(floating?window:panel).addEventListener('keydown',shortcut)
  io.onPane(event=>{
    if(event.mode)setMode(event.mode)
    if(event.action==='refresh'&&visible())refresh()
    if(event.action==='select'&&visible()){
      present?.()
      desired=event.id
      refresh()
    }
    if(floating)return
    if(event.action==='campaigns'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Finish the open dialog to switch to Campaigns.',true)
      return host.send('campaigns',{monitor:true})
    }
    if(event.action==='new'){
      if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.send('scheduler')
      else document.querySelector('dialog[open]:not([data-workspace-docked])').focus()
    }
    if(event.action==='loopReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog before reviewing a prediction.',true)
      return host.send('loopReview',{id:event.id,revision:event.revision})
    }
    if(event.action==='boltzReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review the prediction.',true)
      return host.send('boltzReview',{jobId:event.id})
    }
    if(event.action==='stateReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review the ligand states.',true)
      return host.send('stateReview',{jobId:event.id})
    }
    if(event.action==='contextReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review the receptor study.',true)
      return host.send('contextReview',{jobId:event.id})
    }
    if(event.action==='geometryReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review the ligand study.',true)
      return host.send('geometryReview',{jobId:event.id})
    }
    if(event.action==='flexReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review ranking.',true)
      return host.send('flexReview',{jobId:event.id})
    }
    if(event.action==='dockingAudit'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review docking diagnostics.',true)
      return host.send('dockingAudit',{jobId:event.id})
    }
    if(event.action==='featureTrack'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog before reviewing the trajectory.',true)
      return host.send('featureTrack',{job:event.id})
    }
    if(event.action==='conformers'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to inspect conformers.',true)
      return host.send('conformers',{job:event.id})
    }
    if(event.action==='recoveryReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog to review recovery.',true)
      return host.send('recoveryReview',{jobId:event.id})
    }
    if(event.action==='motionReview'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog before reviewing motion.',true)
      return host.send('motionStudio',{tab:event.tab,jobId:event.id})
    }
    if(event.action==='play'){
      if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return host.toast('Close the open dialog before playing a trajectory.',true)
      window.dispatchEvent(new CustomEvent('studio-playback',{detail:{id:event.id,analysis:event.analysis}}))
    }
  })
  if(floating) {
    // The owner publishes its final mode once this document is loaded.
    setMode('detached')
  }else io.pane('status').then(setMode).catch(fail)
  return {show:()=>send('show'),hide:()=>send('hide')}
}

if(document.body.classList.contains('queueWindow')){
  setupPane()
  import('./contextual-help.js').then(({mountContextualHelp})=>mountContextualHelp(document))
}
