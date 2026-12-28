// Scheduler settings are shared between the detached window and the Designer workspace.
const markup=`
<header><h2 id="csTitle">Scheduler settings</h2></header>
<div id="csTabs" role="tablist" aria-label="Settings">
  <button id="csTabDevices" role="tab" aria-controls="csDevices" aria-selected="true">Devices</button>
  <button id="csTabAdd" role="tab" aria-controls="csAdd" aria-selected="false" tabindex="-1" disabled>Add device</button>
  <button id="csTabColab" role="tab" aria-controls="csColab" aria-selected="false" tabindex="-1" hidden>Colab accounts</button>
</div>
<div id="csBody">
  <section id="csDevices" role="tabpanel" aria-labelledby="csTabDevices">
    <p id="csEmpty">Loading connected devices…</p>
    <form id="csPolicy" hidden>
      <label for="csDevice">Connected device</label>
      <div class="csPair">
        <select id="csDevice"></select>
        <button type="button" id="csProbe" class="outline">Test connection</button>
      </div>
      <div class="csFacts">
        <strong id="csAddress"></strong>
        <p id="csInfo"></p>
        <p id="csElapsed"></p>
        <p id="csReservation"></p>
        <p id="csMonitor"></p>
      </div>
      <div class="csChoice">
        <label><input type="checkbox" id="csAuto" aria-describedby="csAutoHint">Allow automatic assignment</label>
        <p id="csAutoHint">When off, you can still choose this computer for individual tasks.</p>
      </div>
      <div class="csChoice">
        <label><input type="checkbox" id="csIdle" aria-describedby="csIdleHint">Only run while idle</label>
        <p id="csIdleHint">Keyboard or mouse activity pauses work at the next safe point. If activity is unknown, work waits.</p>
        <label class="csDuration">Resume after <input id="csMinutes" aria-label="Idle time in minutes" type="number" min="1" max="240" step="1" required> min of inactivity</label>
      </div>
      <div class="csButtons">
        <button id="csSave" class="primary">Save settings</button>
        <button type="button" id="csRemove" class="csDanger" hidden>Remove device</button>
      </div>
    </form>
    <div id="csConfirm" role="alert" hidden>
      <strong id="csPrompt"></strong>
      <p>Files on that computer will stay in place.</p>
      <div class="csButtons">
        <button id="csBack" class="outline">Keep device</button>
        <button id="csDelete" class="csDanger">Remove device</button>
      </div>
    </div>
    <details id="csInstallation">
      <summary>Advanced · Compute runtime</summary>
      <p id="csPath"></p>
      <p>Each runtime has its own queue. Switching keeps jobs running in their original queue. Switch back to manage them.</p>
      <p>Choose only trusted folders. Peptide Studio runs the folder’s Python code locally.</p>
      <div class="csButtons">
        <button id="csManaged" class="outline">Use suite engine</button>
        <button id="csConnect" class="outline">Choose folder…</button>
        <button id="csRefresh">Refresh devices</button>
      </div>
    </details>
  </section>
  <section id="csAdd" role="tabpanel" aria-labelledby="csTabAdd" hidden>
    <h3>Add an SSH device</h3>
    <p>Use a computer you administer with key-based SSH, SFTP, Python 3.11–3.14 with venv and an NVIDIA driver.</p>
    <form id="csSetup" autocomplete="off">
      <div class="csSystem">
        <label>Device name (optional)<input id="csName" maxlength="60"></label>
        <label>Operating system<select id="csSystem"><option>Windows</option><option>Linux</option></select></label>
      </div>
      <div class="csEndpoint">
        <label>Hostname or IP address<input id="csHost" required maxlength="253" spellcheck="false"></label>
        <label>Port<input id="csPort" type="number" min="1" max="65535" value="22" required></label>
      </div>
      <label>SSH username<input id="csUsername" required spellcheck="false"></label>
      <label>ED25519 host fingerprint<input id="csFingerprint" required placeholder="SHA256:…" spellcheck="false"></label>
      <p>Verify the SHA256 fingerprint on the new computer.</p>
      <label for="csKey">Local SSH key file (optional)</label>
      <div class="csPair">
        <input id="csKey" placeholder="Default key" spellcheck="false" readonly>
        <button id="csBrowse" type="button" class="outline">Browse…</button>
        <button id="csClear" type="button" hidden>Clear</button>
      </div>
      <p>Select the ED25519 private key file on this computer, or leave the default selected.</p>
      <p class="csSummary">Setup verifies the host key and installs the compute environment in PeptideStudio under the remote user’s home folder. This may take several minutes.</p>
      <button id="csVerify" class="primary">Verify and add device</button>
    </form>
  </section>
  <section id="csColab" role="tabpanel" aria-labelledby="csTabColab" hidden>
    <h3>Free Colab T4</h3>
    <p>Choose the account for future notebooks. Current runs and backups keep their original account.</p>
    <div class="csFacts">
      <strong id="csIdentity">Checking account…</strong>
      <p id="csCloudState"></p>
    </div>
    <label for="csAccounts">Saved account</label>
    <div class="csPair">
      <select id="csAccounts" disabled></select>
      <button id="csUse" class="primary" disabled>Use account</button>
    </div>
    <div class="csButtons">
      <button id="csNewAccount" class="outline">Add Colab account</button>
      <button id="csCloudRefresh">Refresh</button>
    </div>
    <p>Adding an account opens Google sign-in for the Colab CLI in your browser.</p>
    <div class="csSummary">
      <strong>Launching a notebook</strong>
      <p>Choose Free Colab T4 for an eligible CUDA dynamics run and confirm the launch in Queue. A free T4 depends on available capacity.</p>
      <p>Automatic assignment and idle settings apply to computers only. Use one account within its Colab limits.</p>
    </div>
  </section>
</div>
<div class="dialogButtons">
  <div id="csStatus" role="status" aria-live="polite"></div>
  <button id="csClose" class="outline">Close</button>
</div>`

export function sshDetails(values) {
  const port=Number(values.port), host=values.host.trim(), user=values.user.trim()
  if(!host||!user||!['Windows','Linux'].includes(values.os)) throw Error('Enter the SSH address, username and operating system.')
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Use an SSH port from 1 to 65535.')
  const fingerprint=values.fingerprint.trim()
  if(!/^SHA256:[a-zA-Z0-9+/]{43}$/.test(fingerprint))throw Error('Use the full SHA256 fingerprint of the server’s ED25519 host key.')
  return {action:'deviceAdd',host,user,os:values.os,port,fingerprint,name:values.name.trim(),key:values.key}
}

export function assignment(device,auto,idleOnly,threshold) {
  const minutes=Number(idleOnly?threshold:device.minutes)
  if(!Number.isInteger(minutes)||minutes<1||minutes>240) throw Error('Enter an idle period from 1 to 240 whole minutes.')
  return {action:'deviceSave',id:device.id,auto,idleOnly,minutes}
}

export function idleTime(seconds) {
  if(!Number.isFinite(seconds)||seconds<0)return 'Idle time unknown'
  return seconds<60?'Idle for less than a minute':'Idle for '+Math.floor(seconds/60)+' min'
}

export function openSettings(io,{deviceId='local'}={}) {
  if(document.getElementById('computeSettings'))return Promise.resolve()
  if(!document.getElementById('csSheet')){
    const sheet=document.createElement('link')
    sheet.rel='stylesheet'
    sheet.href=new URL('./compute-settings.css',import.meta.url).href
    sheet.id='csSheet'
    document.head.append(sheet)
  }
  const dialog=document.createElement('dialog')
  dialog.id='computeSettings'
  dialog.setAttribute('aria-labelledby','csTitle')
  dialog.innerHTML=markup
  document.body.append(dialog)
  const at=id=>dialog.querySelector('#cs'+id)
  const tabs=[...at('Tabs').querySelectorAll('[role=tab]')]
  const request=(action,fields={})=>io.compute('request',{action,...fields})
  let devices=[],activeEmail='',busy=false,writing=false
  const current=()=>devices.find(d=>d.id===at('Device').value)
  function note(text='',error=false) {
    at('Status').textContent=text
    at('Status').classList.toggle('csError',error)
  }
  async function send(message,operation,success,write=false,failure) {
    if(busy||!dialog.open)return
    busy=true
    writing=write
    const focus=document.activeElement
    at('Tabs').inert=at('Body').inert=true
    at('Close').disabled=writing
    dialog.setAttribute('aria-busy','true')
    note(message)
    try{
      const result=await operation()
      if(!dialog.open)return
      note()
      success(result)
    }catch(err){
      if(dialog.open){
        failure?.()
        note(err.message||'Could not reach Compute Scheduler.',true)
      }
    }finally{
      busy=writing=false
      dialog.removeAttribute('aria-busy')
      at('Tabs').inert=at('Body').inert=at('Close').disabled=false
      if(dialog.open&&focus?.isConnected&&focus.closest('#computeSettings')&&!focus.closest('[hidden]')){
        focus.focus({preventScroll:true})
      }
    }
  }
  function selectTab(id) {
    note()
    for(const tab of tabs){
      const selected=tab.id==='csTab'+id
      tab.setAttribute('aria-selected',String(selected))
      tab.tabIndex=selected?0:-1
      dialog.querySelector('#'+tab.getAttribute('aria-controls')).hidden=!selected
    }
    at('Body').scrollTop=0
  }
  function activate(tab) {
    if(busy||tab.hidden||tab.disabled)return
    selectTab(tab.id.slice('csTab'.length))
    if(tab===at('TabColab'))cloud('colabStatus')
  }
  for(const tab of tabs)tab.onclick=()=>activate(tab)
  at('Tabs').onkeydown=e=>{
    const options=tabs.filter(t=>!t.hidden&&!t.disabled)
    const idx=options.indexOf(e.target)
    if(idx<0)return
    const pos={Home:0,End:options.length-1,ArrowLeft:idx-1,ArrowRight:(idx+1)%options.length}[e.key]
    if(pos===undefined)return
    e.preventDefault()
    options.at(pos).focus()
    activate(options.at(pos))
  }
  function showDevice(d,options=true) {
    if(!d)return
    at('Address').textContent=[d.os,d.id==='local'?'Local computer':d.user+'@'+d.host+' · SSH port '+d.port].join(' · ')
    at('Info').textContent=d.info||''
    at('Info').classList.toggle('csReady',!!d.available)
    at('Elapsed').textContent=idleTime(d.idle)
    at('Reservation').textContent=d.reserved||''
    at('Monitor').textContent=d.idleStatus||''
    if(options){
      at('Auto').checked=d.auto
      at('Idle').checked=d.idleOnly
      at('Minutes').value=d.minutes
      at('Minutes').disabled=!d.idleOnly
      at('Remove').hidden=!d.custom
      at('Confirm').hidden=true
      at('Policy').inert=false
    }
  }
  function populate(data,id) {
    devices=data.devices
    at('Device').replaceChildren(...devices.map(d=>new Option([d.name,d.gpu].filter(Boolean).join(' · '),d.id)))
    if(devices.some(d=>d.id===id))at('Device').value=id
    at('Policy').hidden=!devices.length
    at('Empty').hidden=!!devices.length
    at('Empty').textContent='No computers registered. Add an SSH device or check the compute runtime.'
    showDevice(current())
  }
  async function load(id='local'){
    await send('Reading Scheduler settings…',()=>request('deviceList'),data=>{
      populate(data,id)
      at('TabColab').hidden=!data.canColab
      at('TabAdd').disabled=false
      at('Path').textContent=data.schedulerRoot||''
      at('Installation').open=false
    },false,()=>{
      devices=[]
      at('Policy').hidden=at('Confirm').hidden=at('TabColab').hidden=at('TabAdd').disabled=true
      at('Empty').hidden=false
      at('Empty').textContent='Choose the suite engine or a trusted runtime folder to manage devices.'
      at('Path').textContent=''
      at('Installation').open=true
    })
    if(id==='colab'&&dialog.open&&!at('TabColab').hidden)activate(at('TabColab'))
  }
  at('Refresh').onclick=()=>load(current()?.id)
  at('Managed').onclick=()=>switchRuntime('Connecting to the suite engine…',()=>io.connect('managed'))
  at('Connect').onclick=()=>switchRuntime('Select a trusted compute runtime…',()=>io.connect())
  async function switchRuntime(message,connect){
    let folder
    await send(message,connect,path=>{folder=path},true)
    if(folder&&dialog.open) {
      at('Setup').reset()
      clearKey()
      activeEmail=''
      at('Accounts').replaceChildren()
      await load()
    }
  }
  at('Device').onchange=()=>{note();showDevice(current())}
  at('Idle').onchange=()=>{at('Minutes').disabled=!at('Idle').checked}
  at('Probe').onclick=()=>{
    const id=current().id
    send('Checking connection and desktop activity…',()=>request('deviceProbe',{id}),data=>{
      const d=data.devices.find(entry=>entry.id===id)
      if(!d)throw Error('The device is no longer registered. Refresh the list.')
      devices=devices.map(entry=>entry.id===id?d:entry)
      showDevice(d,false)
      note(d.available?'Connection verified.':'Check the connection details above.',!d.available)
    })
  }
  at('Policy').onsubmit=e=>{
    e.preventDefault()
    let payload
    try{payload=assignment(current(),at('Auto').checked,at('Idle').checked,at('Minutes').value)}
    catch(err){note(err.message,true);at('Minutes').focus();return}
    send('Saving device settings…',()=>io.compute('request',payload),data=>{
      populate(data,payload.id)
      note(data.message||'Device settings saved.')
    },true)
  }
  at('Remove').onclick=()=>{
    if(!current()?.custom)return
    note()
    at('Prompt').textContent='Remove '+current().name+' from Scheduler?'
    at('Remove').hidden=true
    at('Confirm').hidden=false
    at('Policy').inert=true
    at('Back').focus()
    at('Confirm').scrollIntoView({block:'nearest'})
  }
  at('Back').onclick=()=>{
    at('Confirm').hidden=true
    at('Policy').inert=false
    at('Remove').hidden=false
    at('Remove').focus()
  }
  at('Delete').onclick=()=>{
    const d=current()
    if(!d?.custom||at('Confirm').hidden)return
    send('Removing computer…',()=>request('deviceRemove',{id:d.id}),data=>{
      populate(data,'local')
      note(data.message)
      at('Body').scrollTop=0
    },true)
  }
  function clearKey(){
    at('Key').value=''
    at('Clear').hidden=true
  }
  at('Clear').onclick=clearKey
  at('Browse').onclick=()=>send('Select a local key file…',()=>io.compute('pick',{kind:'key',title:'Select local ED25519 key file'}),path=>{
    if(path){
      at('Key').value=path
      at('Clear').hidden=false
    }
  })
  at('Setup').onsubmit=e=>{
    e.preventDefault()
    let payload
    try{
      payload=sshDetails({host:at('Host').value,user:at('Username').value,os:at('System').value,
        port:at('Port').value,name:at('Name').value,fingerprint:at('Fingerprint').value,key:at('Key').value})
    }catch(err){note(err.message,true);return}
    send('Verifying SSH and preparing the compute environment…',()=>io.compute('request',payload),data=>{
      at('Setup').reset()
      clearKey()
      populate(data,data.id)
      selectTab('Devices')
      note(data.message)
    },true)
  }
  function allowSwitch(){
    at('Use').disabled=!at('Accounts').value||at('Accounts').value===activeEmail
  }
  function cloud(action){
    const messages={colabStatus:'Checking your Colab account…',colabConnect:'Sign in with Google in the browser and follow the code prompt.',colabSwitch:'Verifying the selected account…'}
    const args=action==='colabSwitch'?{email:at('Accounts').value}:{}
    send(messages[action],()=>request(action,args),data=>{
      activeEmail=data.email||''
      at('Identity').textContent=activeEmail||'No verified account'
      at('CloudState').textContent=data.message
      at('CloudState').classList.toggle('csReady',!!data.ready)
      const accounts=data.accounts||[]
      at('Accounts').replaceChildren(...accounts.map(email=>new Option(email,email)))
      if(accounts.includes(activeEmail))at('Accounts').value=activeEmail
      at('Accounts').disabled=!accounts.length
      at('Accounts').title=at('Accounts').value
      allowSwitch()
      if(action!=='colabStatus')note('Account saved for future notebooks.')
    },action!=='colabStatus',()=>{
      at('CloudState').classList.remove('csReady')
      at('Identity').textContent='Account status unavailable'
      at('CloudState').textContent='Refresh to verify your account.'
      at('Use').disabled=at('Accounts').disabled=true
    })
  }
  at('Accounts').onchange=()=>{at('Accounts').title=at('Accounts').value;allowSwitch()}
  at('Use').onclick=()=>cloud('colabSwitch')
  at('NewAccount').onclick=()=>cloud('colabConnect')
  at('CloudRefresh').onclick=()=>cloud('colabStatus')
  at('Close').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(writing)e.preventDefault()}
  const closed=new Promise(resolve=>dialog.onclose=()=>{dialog.remove();resolve()})
  dialog.showModal()
  load(deviceId)
  return closed
}
