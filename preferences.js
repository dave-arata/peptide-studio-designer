const key='peptideStudio.preferences.v1'
export const defaultPreferences=Object.freeze({
  gridOpen:true,showDeposited:true,style:'auto',color:'chain',water:false,ligands:true,
  radius:5,mode:'orbit',speed:1
})

const options={
  style:{auto:'Automatic',cartoon:'Cartoon',sticks:'Sticks',spheres:'Spheres',backbone:'Backbone'},
  color:{chain:'Chain',residue:'Residue',element:'Element',secondary:'Secondary structure'},
  mode:{orbit:'Orbit',fly:'Fly'}
}
export function normalizePreferences(values){
  const next={...defaultPreferences}
  if(!values||typeof values!=='object'||Array.isArray(values))return next
  for(const name of Object.keys(next)){
    if(!Object.hasOwn(values,name))continue
    const value=values[name]
    if(typeof value!==typeof next[name])continue
    if(options[name]&&!Object.hasOwn(options[name],value))continue
    if(name==='radius'&&!(Number.isInteger(value)&&value>=2&&value<=15))continue
    if(name==='speed'&&!(Number.isInteger(value*4)&&value>=0.25&&value<=4))continue
    next[name]=value
  }
  return next
}
export function readPreferences(storage){
  try{return normalizePreferences(JSON.parse((storage??globalThis.localStorage).getItem(key)))}
  catch{return {...defaultPreferences}}
}
export function writePreferences(values,storage=globalThis.localStorage){
  const next=normalizePreferences(values)
  storage.setItem(key,JSON.stringify(next))
  return next
}

const categories={Workspace:'Workspace',Chains:'Chain names',Display:'Display',Navigation:'Navigation',Agent:'Agent',Compute:'Compute'}
const selectOptions=name=>Object.entries(options[name]).map(([value,label])=>
  `<option value="${value}">${label}</option>`).join('')
const sections={
  Workspace:`
    <label><input id="prefGridOpen" type="checkbox"> Expand the tool grid in the right sidebar</label>
    <p>Keep the tools in view or collapse the grid to leave more room for the active tool.</p>
    <div class="prefNote">Workspace and chain name changes take effect when you save. Display and navigation defaults apply to new structures. Saved projects keep their own views.</div>`,
  Chains:`
    <label><input id="prefShowDeposited" type="checkbox"> Show deposited chain names when available</label>
    <p>Use the molecule names in the PDB or mmCIF file. A name you enter for a chain always takes priority.</p>
    <div class="prefNote">Names are labels for the workspace. The chain IDs, residue numbers and coordinates stay the same.</div>`,
  Display:`
    <label class="prefRow">Representation<select id="prefStyle">${selectOptions('style')}</select></label>
    <label class="prefRow">Color by<select id="prefColor">${selectOptions('color')}</select></label>
    <label class="prefRow">Neighborhood radius<select id="prefRadius">${Array.from({length:14},(_,n)=>
      `<option value="${n+2}">${n+2} Å</option>`).join('')}</select></label>
    <label><input id="prefLigands" type="checkbox"> Show ligands</label>
    <label><input id="prefWater" type="checkbox"> Show water molecules</label>`,
  Navigation:`
    <label class="prefRow">Camera mode<select id="prefMode">${selectOptions('mode')}</select></label>
    <div class="prefRow">
      <label for="prefSpeed">Fly speed</label>
      <div class="prefSpeed"><input id="prefSpeed" type="range" min="0.25" max="4" step="0.25"><output id="prefSpeedValue" for="prefSpeed"></output></div>
    </div>
    <div class="prefNote" id="prefControls"></div>`,
  Agent:`
    <p>Choose a provider and model, configure sign-in and review which actions the assistant can take.</p>
    <button class="outline" id="prefAgentSettings"></button>
    <p class="prefTransition"></p>`,
  Compute:`
    <p>Manage devices, connections and idle settings in Compute Scheduler.</p>
    <button class="outline" id="prefComputeSettings"></button>
    <p class="prefTransition"></p>`
}

export function openPreferences({onSave,agentSettings,computeSettings}={}){
  const existing=document.getElementById('preferencesDialog')
  if(existing?.open)return existing
  existing?.remove()
  const dialog=document.createElement('dialog')
  dialog.id='preferencesDialog'
  dialog.setAttribute('aria-labelledby','prefTitle')
  dialog.innerHTML=`
    <header><h2 id="prefTitle">Preferences</h2><button id="prefClose" aria-label="Close without saving" title="Close without saving">×</button></header>
    <div id="prefBody">
      <div id="prefTabs" role="tablist" aria-label="Preferences" aria-orientation="vertical">
        ${Object.entries(categories).map(([id,title])=>`<button id="prefTab${id}" role="tab" aria-controls="prefPanel${id}">${title}</button>`).join('')}
      </div>
      ${Object.entries(categories).map(([id,title])=>`<section id="prefPanel${id}" role="tabpanel" aria-labelledby="prefTab${id}" hidden>
        <h3>${title}</h3>${sections[id]}</section>`).join('')}
    </div>
    <div class="prefScope">
      <label><input type="checkbox" id="prefApplyCurrent"> Also apply display and navigation to the current tab</label>
      <p id="prefError" role="alert" hidden></p>
    </div>
    <div class="dialogButtons">
      <button id="prefReset">Reset to defaults</button>
      <span role="status" id="prefStatus"></span>
      <button id="prefCancel" class="outline">Cancel</button>
      <button id="prefSave" class="primary">Save</button>
    </div>`
  const byId=id=>dialog.querySelector('#'+id)
  const tabs=Array.from(dialog.querySelectorAll('[role="tab"]'))
  function activate(tab){
    for(const item of tabs){
      const active=item===tab
      item.setAttribute('aria-selected',String(active))
      item.tabIndex=active?0:-1
      byId(item.getAttribute('aria-controls')).hidden=!active
    }
    if(dialog.open)tab.focus()
  }
  tabs.forEach((tab,index)=>{
    tab.onclick=()=>activate(tab)
    tab.onkeydown=event=>{
      const next={ArrowDown:index+1,ArrowUp:index-1,Home:0,End:tabs.length-1}[event.key]
      if(next===undefined)return
      event.preventDefault()
      activate(tabs[(next+tabs.length)%tabs.length])
    }
  })
  const original=readPreferences()
  const controls=Object.keys(original).map(name=>[name,byId('pref'+name[0].toUpperCase()+name.slice(1))])
  const apply=byId('prefApplyCurrent')
  const links={Agent:agentSettings,Compute:computeSettings}
  function formValues(){
    return Object.fromEntries(controls.map(([name,field])=>[name,field.type==='checkbox'?field.checked:
      typeof original[name]==='number'?Number(field.value):field.value]))
  }
  function pending(values){
    return apply.checked||controls.some(([name])=>values[name]!==original[name])
  }
  function refresh(){
    const values=formValues()
    const changed=pending(values)
    byId('prefSpeedValue').textContent=values.speed+'×'
    byId('prefControls').textContent=values.mode==='orbit'?
      'Drag to rotate the structure. Scroll to zoom. The speed setting applies when you switch to Fly.':
      'Drag to look around. Move with WASD or the arrow keys. Hold Space to rise, Ctrl to descend or Shift to move faster.'
    byId('prefStatus').textContent=changed?'Unsaved changes':''
    for(const id of Object.keys(links)){
      const button=byId('pref'+id+'Settings')
      button.disabled=typeof links[id]!=='function'
      button.textContent=(changed?'Save and open ':'Open ')+id+' settings'
      button.nextElementSibling.textContent=button.disabled?'Settings are unavailable in this window.':
        changed?'This saves your preferences and closes this window first.':'This closes Preferences.'
    }
  }
  function fill(values){
    for(const [name,field] of controls){
      if(field.type==='checkbox')field.checked=values[name]
      else field.value=values[name]
    }
    apply.checked=false
    refresh()
  }
  function finish(openSettings){
    const values=normalizePreferences(formValues())
    const save=!openSettings||pending(values)
    if(save){
      try{writePreferences(values)}
      catch{
        const error=byId('prefError')
        error.textContent='Could not save preferences. Check local storage and try again.'
        error.hidden=false
        return
      }
    }
    dialog.close()
    if(save)onSave?.(values,apply.checked)
    openSettings?.()
  }
  for(const [id,open] of Object.entries(links))byId('pref'+id+'Settings').onclick=()=>finish(open)
  byId('prefCancel').onclick=byId('prefClose').onclick=()=>dialog.close()
  byId('prefReset').onclick=()=>fill(defaultPreferences)
  byId('prefSave').onclick=()=>finish()
  dialog.addEventListener('input',refresh)
  dialog.addEventListener('change',refresh,true)
  dialog.onclose=()=>dialog.remove()
  activate(tabs[0])
  fill(original)
  document.body.append(dialog)
  dialog.showModal()
  tabs[0].focus()
  return dialog
}
