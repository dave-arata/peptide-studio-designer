import {surfaceSettings,previewLimit} from './surface.js'
import {localPresets} from './task-presets.js'

// Reuse the Scheduler's allowlist. A preset must never turn on a surface,
// select a target, restore coordinates or start a calculation.
export const surfacePresetSpec={id:'molecular-surface-view',fields:[
  {key:'probe',kind:'float',min:0,max:3},{key:'opacity',kind:'float',min:.1,max:1},
  {key:'color',kind:'choice',options:['chain','element','hydrophobicity']},
  {key:'scope',kind:'choice',options:['visible','protein','selection']},{key:'pick',kind:'bool'}
]}

export function mountSurface(view,send,panel) {
  const pane=document.createElement('section')
  pane.id='molecularSurface'
  pane.setAttribute('aria-label','Molecular surface')
  pane.innerHTML=`
    <div class="surfaceHeader">
      <label><input id="surfaceToggle" type="checkbox">Surface</label>
      <button id="surfaceExpand" type="button" aria-controls="surfaceSettings" aria-expanded="false" title="Surface options in the right sidebar">Options</button>
    </div>
    <div id="surfaceSettings" hidden>
      <div class="surfaceHeader">
        <label><input id="surfacePreview" type="checkbox">Show surface</label>
        <button id="surfaceReset" type="button" title="Restore surface settings without changing visibility">Reset</button>
      </div>
      <small id="surfaceStatus" role="status"></small>
      <label>Atoms
        <select id="surfaceScope">
          <option value="visible">Visible atoms</option>
          <option value="protein">Protein only</option>
          <option value="selection">Selection only</option>
        </select>
      </label>
      <label>Color
        <select id="surfaceColor">
          <option value="chain">Chain</option>
          <option value="element">Element</option>
          <option value="hydrophobicity">Hydrophobicity</option>
        </select>
      </label>
      <div id="surfaceLegend" hidden>
        <span title="Asn, Gln, His, Ser, Thr, Asp, Glu, Lys, Arg">Polar</span>
        <span title="Gly, Pro, Tyr">Mixed</span>
        <span title="Ile, Leu, Val, Phe, Trp, Ala, Met, Cys">Hydrophobic</span>
      </div>
      <label class="surfaceRange">Probe radius<output id="surfaceRadius" for="surfaceProbe"></output>
        <input id="surfaceProbe" type="range" min="0" max="3" step="0.1" aria-label="Probe radius in angstroms">
      </label>
      <label class="surfaceRange">Opacity<output id="surfacePercent" for="surfaceOpacity"></output>
        <input id="surfaceOpacity" type="range" min="10" max="100" step="1" aria-label="Surface opacity in percent">
      </label>
      <label title="Turn off to pick the underlying structure"><input type="checkbox" id="surfacePick">Pick surface atoms</label>
      <details id="surfacePresets" class="psPrivate">
        <summary>Surface presets</summary>
        <div>
          <small>Save display settings on this computer. Each project keeps its own selection and visibility.</small>
          <label>Preset<select id="surfaceSaved"></select></label>
          <div class="surfaceHeader">
            <button type="button" id="surfaceApply" class="outline">Apply</button>
            <button type="button" id="surfaceRemove">Remove</button>
          </div>
          <input id="surfaceName" aria-label="New surface preset name" maxlength="54" placeholder="Name this preset">
          <button type="button" id="surfaceSave" class="outline">Save current settings</button>
          <small id="surfaceFeedback" role="status" hidden></small>
        </div>
      </details>
      <button class="outline" type="button" id="surfaceArea">Calculate area…</button>
      <small>Scheduler uses the full structure, including hidden chains.</small>
    </div>`
  document.getElementById('details').after(pane)
  // The panel moves the controls between the structure tree and the
  // inspector. Keep their references so updates reach the same live form.
  const controls=new Map([...pane.querySelectorAll('[id]')].map(el=>[el.id,el]))
  const get=name=>controls.get('surface'+name)
  const form=get('Settings'),expand=get('Expand')
  function open(){
    const shown=panel.open(form,{title:'Molecular surface',expandable:false,
      onClose:()=>expand.setAttribute('aria-expanded','false')})
    expand.setAttribute('aria-expanded',String(shown))
    return shown
  }
  expand.onclick=()=>panel.isOpen(form)?panel.close(form):open()
  const settings=()=>surfaceSettings(view.options.surface)
  function update(patch) {
    send('options',{surface:{...settings(),...patch}})
  }
  const saved=get('Saved'),feedback=get('Feedback')
  let presets=[]
  function message(text,error=false){
    feedback.hidden=!text
    feedback.textContent=text
    feedback.classList.toggle('warning',error)
  }
  function refreshPresets(edit){
    try{
      presets=localPresets(window.localStorage,surfacePresetSpec,edit)
      saved.replaceChildren(...presets.map(({name})=>new Option(name,name)))
      if(!presets.length)saved.add(new Option('None saved',''))
      else if(edit&&!edit.remove)saved.value=edit.name
      saved.disabled=get('Remove').disabled=get('Apply').disabled=!presets.length
      return true
    }catch(err){message(err.message,true);return false}
  }
  get('Presets').ontoggle=()=>{
    if(get('Presets').open){message('');refreshPresets()}
  }
  saved.onchange=()=>message('')
  get('Save').onclick=()=>{
    const name=get('Name').value.trim()
    if(presets.some(p=>p.name===name))return message('Choose a new name to keep the existing preset.',true)
    if(refreshPresets({name,values:settings()})){
      get('Name').value=''
      message('Preset saved.')
    }
  }
  get('Remove').onclick=()=>{
    if(saved.value&&refreshPresets({name:saved.value,remove:true}))message('Preset removed.')
  }
  get('Apply').onclick=()=>{
    const entry=presets.find(p=>p.name===saved.value)
    if(!entry)return
    update(entry.settings)
    message('Display settings applied.')
  }
  get('Toggle').onchange=()=>{
    update({enabled:get('Toggle').checked})
    if(get('Toggle').checked&&!panel.active)open()
  }
  get('Preview').onchange=()=>update({enabled:get('Preview').checked})
  get('Reset').onclick=()=>update({...surfaceSettings(),enabled:settings().enabled})
  get('Color').onchange=()=>update({color:get('Color').value})
  get('Scope').onchange=()=>update({scope:get('Scope').value})
  get('Pick').onchange=()=>update({pick:get('Pick').checked})
  get('Probe').oninput=()=>update({probe:+get('Probe').value})
  get('Opacity').oninput=()=>update({opacity:+get('Opacity').value/100})
  get('Area').onclick=()=>send('surfaceArea',{probe:settings().probe})
  view.onSurface=(s,atoms)=>{
    get('Toggle').checked=get('Preview').checked=s.enabled
    get('Color').value=s.color
    get('Scope').value=s.scope
    get('Legend').hidden=s.color!=='hydrophobicity'
    get('Pick').checked=s.pick
    get('Probe').value=s.probe
    get('Radius').value=s.probe.toFixed(1)+' Å'
    get('Opacity').value=Math.round(s.opacity*100)
    get('Percent').value=Math.round(s.opacity*100)+'%'
    let description='Enable Show surface to preview the current settings.'
    if (atoms) {
      if (atoms.overflow) description='Over '+previewLimit.toLocaleString()+' atoms. Isolate a site or hide a chain to preview.'
      else if (!atoms.ids.length) description='No visible heavy atoms in this selection.'
      else description=(s.probe?'Probe-center envelope':'Van der Waals envelope')+' · '+atoms.ids.length.toLocaleString()+
        ' heavy atoms'+(atoms.approximate?' · '+atoms.approximate+' use 1.70 Å fallback radii':'')
    }
    if (get('Status').textContent!==description) get('Status').textContent=description
    get('Toggle').title=description
  }
  view.onSurface(settings(),null)
  return {open}
}
