import {chemistryTools,livePin,copyPin,pinRecords,bindPin} from './agent-chemistry.js'

// This drawer is private renderer UI. It is excluded from the provider's control snapshot.
export function mountDrawer({current,conversation,context,commands,open,busy,report,fill,update}){
  const box=document.createElement('details')
  box.id='hmTools'
  box.innerHTML=`<summary>Agent tools</summary>
    <div class="hmLine hmToolTabs" role="group" aria-label="Agent tools">
      <button type="button" id="hmMoleculesView" aria-controls="hmMolecules" aria-pressed="true">Molecules</button>
      <button type="button" id="hmCommandsView" aria-controls="hmCommands" aria-pressed="false">Commands</button>
      <button type="button" id="hmPastView" aria-controls="hmPast" aria-pressed="false">Action log</button>
    </div>
    <div id="hmMolecules" class="hmToolsBody">
      <div id="hmScope"></div>
      <label for="hmPinSource">Molecules to pin</label>
      <div class="hmLine"><select id="hmPinSource"></select><button type="button" id="hmPin">Pin</button><button type="button" id="hmUnpin">Clear</button></div>
      <div id="hmScopeDetails" aria-live="polite"></div><details id="hmSources"><summary>Record key</summary><div></div></details><div id="hmMethods"></div>
    </div>
    <div id="hmCommands" class="hmToolsBody" hidden>
      <label for="hmFilter">Available commands</label>
      <input type="search" placeholder="Find a tool or method" id="hmFilter" autocomplete="off">
      <div id="hmCount" role="status"></div><div id="hmCatalog"></div>
    </div>
    <div id="hmPast" class="hmToolsBody" tabindex="0" hidden><div></div><ol></ol></div>`
  const $=id=>box.querySelector('#hm'+id)
  const row=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text})
  let pins=0
  const panels=['Molecules','Commands','Past']
  function show(name){
    for(const id of panels){
      $(id).hidden=name!==id
      $(id+'View').setAttribute('aria-pressed',String(name===id))
    }
    render()
  }
  for(const name of panels)$(name+'View').onclick=()=>{show(name);if(name==='Commands')$('Filter').focus()}
  function showCommands(){
    if(!box.open||$('Commands').hidden||!current())return
    const ctx=context(),filter=$('Filter').value.trim().toLowerCase()
    const list=[...ctx.tools,...commands().map(x=>({...x,plugin:true}))]
      .filter(t=>[t.label,t.description,t.plugin?'plugin':t.id].join(' ').toLowerCase().includes(filter))
    $('Count').textContent=list.length+' available · select to draft a request'
    $('Catalog').replaceChildren(...list.map(t=>{
      const node=row('button','')
      node.type='button'
      const kind=t.plugin?'Plugin':t.auto||t.id==='rename-chains'&&conversation().full?'Auto':'Review'
      node.append(row('b',t.label),row('span',kind),row('small',t.description||t.argument||t.id))
      if(t.plugin||t.argument){
        const hint=t.plugin?'Run from Plugin tools below.':'Requires '+t.argument
        node.append(row('small',hint))
      }
      node.onclick=()=>{
        const chain=current().model?.residues[current().options?.selected]?.chain
        const draft=t.id==='rename-chains'&&chain!=null?'Rename chain '+(chain||'blank')+' to ':
          t.id==='select-property'?'Select hydrophobic residues'+(chain?' in chain '+chain:''):
          t.id==='sidebar'?'Open sidebar inspect':''
        const text=draft||(t.plugin?'Show me how to run '+t.label:t.argument?'How do I use '+t.label+'?':t.id)
        box.open=false
        fill(text,t.id==='rename-chains'&&!!draft)
      }
      return node
    }))
  }
  function render(){
    if(!current())return
    const thread=conversation(),d=current(),pin=thread.pin,live=livePin(d,pin)
    const past=thread.messages.flatMap(m=>(m.receipts||[]).map(r=>[m.site,r]))
    box.querySelector('summary').textContent='Agent tools'+(pin?' · '+(live?pin.records.length+' pinned':'pin expired'):'')+(past.length?' · '+past.length+(past.length===1?' step':' steps'):'')
    if(!box.open)return
    $('Scope').textContent=(d.name||'Active entry')+' · revision '+d.cursor
    const options=[['selection','Current selection'],['library','Project library'],...d.bookmarks.selections.map((s,i)=>[String(i),'Saved · '+s.name])]
    const old=$('PinSource').value
    $('PinSource').replaceChildren(...options.map(([value,label])=>Object.assign(row('option',label),{value})))
    $('PinSource').value=options.some(([v])=>v===old)?old:'selection'
    $('Unpin').disabled=!pin||busy()
    $('Pin').disabled=busy()||!!d.preview
    $('PinSource').disabled=busy()
    $('ScopeDetails').textContent=!pin?'Pin 1–8 ligands or use Pin to Agent in Compound search.':
      !live?'This pin expired after an edit. Pin the current molecules to continue.':
      pin.source+' · '+pin.records.length+(pin.records.length===1?' record.':' records · C1 is the reference.')+
      (pin.query?' '+pin.query+'.':'')+' Local CPU preview · 5 s scan budget · no edits.'+(pin.approximate?' Check estimated bond orders.':'')
    $('Sources').hidden=!live||!pin?.labels?.length
    $('Sources').querySelector('div').textContent=live?(pin.labels||[]).map((name,i)=>'C'+(i+1)+' = '+name).join(' · '):''
    $('Methods').replaceChildren(...chemistryTools(live?pin:null).map(t=>{
      const button=row('button',t.label)
      button.type='button'
      button.disabled=busy()
      button.title=t.description
      button.onclick=()=>{box.open=false;fill(t.id)}
      return button
    }))
    $('Past').firstElementChild.textContent=past.length?'Actions in this conversation':'No actions in this conversation.'
    $('Past').querySelector('ol').replaceChildren(...past.map(([site,r])=>row('li',[site,r.label,r.status,r.detail].filter(Boolean).join(' · '))))
    showCommands()
  }
  function pin(type,details){
    if(!current()||busy())return report('Finish the active request before changing pins.',true)
    try{
      conversation().pin=type?pinRecords(current(),type,details):null
      conversation().pinKey=++pins
      report(type?'Pinned. Choose a method and send the request.':'Pin cleared.')
      update(true)
    }catch(e){report(e.message,true)}
  }
  $('Pin').onclick=()=>pin($('PinSource').value)
  $('Unpin').onclick=()=>pin(null)
  $('Filter').oninput=showCommands
  box.ontoggle=render
  document.addEventListener('ps-agent-pin',e=>{
    if(!current())return
    const owner=current()
    queueMicrotask(()=>{
      if(owner!==current()||!owner)return
      open()
      box.open=true
      show('Molecules')
      pin('search',e.detail)
    })
  })
  function restore(copy){
    if(copy){
      conversation().pin=bindPin(current(),{...copy,source:'Background pin'})
      conversation().pinKey=++pins
    }
  }
  function snapshot(){
    const pin=conversation().pin
    return livePin(current(),pin)?copyPin(pin):null
  }
  return {box,render,snapshot,restore}
}
