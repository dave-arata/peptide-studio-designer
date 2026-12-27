import {surfaceSettings,previewLimit} from './surface.js'

export function mountSurface(view,send) {
  const pane=document.createElement('section')
  pane.id='molecularSurface'
  pane.setAttribute('aria-label','Molecular surface')
  pane.innerHTML=`
    <div class="surfaceHeader">
      <label><input id="surfaceToggle" type="checkbox">Surface</label>
      <button id="surfaceExpand" type="button" aria-controls="surfaceSettings" aria-expanded="false">Options</button>
    </div>
    <div id="surfaceSettings" hidden>
      <label>Show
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
      <label class="surfaceRange">Probe<output id="surfaceRadius" for="surfaceProbe"></output>
        <input id="surfaceProbe" type="range" min="0" max="3" step="0.1" aria-label="Probe radius in angstroms">
      </label>
      <label class="surfaceRange">Opacity<output id="surfacePercent" for="surfaceOpacity"></output>
        <input id="surfaceOpacity" type="range" min="10" max="100" step="1" aria-label="Surface opacity in percent">
      </label>
      <label title="Turn off to pick the underlying structure"><input type="checkbox" id="surfacePick">Pick surface atoms</label>
      <small id="surfaceStatus" role="status"></small>
      <button class="outline" type="button" id="surfaceArea">Calculate area…</button>
      <small>Scheduler uses the full structure, including hidden chains.</small>
    </div>`
  document.getElementById('details').after(pane)
  const get=name=>pane.querySelector('#surface'+name)
  const expand=open=>{
    get('Settings').hidden=!open
    get('Expand').setAttribute('aria-expanded',String(open))
  }
  get('Expand').onclick=()=>expand(get('Settings').hidden)
  const settings=()=>surfaceSettings(view.options.surface)
  function update(patch) {
    send('options',{surface:{...settings(),...patch}})
  }
  get('Toggle').onchange=()=>{
    expand(get('Toggle').checked)
    update({enabled:get('Toggle').checked})
  }
  get('Color').onchange=()=>update({color:get('Color').value})
  get('Scope').onchange=()=>update({scope:get('Scope').value})
  get('Pick').onchange=()=>update({pick:get('Pick').checked})
  get('Probe').oninput=()=>update({probe:+get('Probe').value})
  get('Opacity').oninput=()=>update({opacity:+get('Opacity').value/100})
  get('Area').onclick=()=>send('surfaceArea',{probe:settings().probe})
  view.onSurface=(s,atoms)=>{
    if (get('Toggle').checked!==s.enabled) expand(s.enabled)
    get('Toggle').checked=s.enabled
    get('Color').value=s.color
    get('Scope').value=s.scope
    get('Legend').hidden=s.color!=='hydrophobicity'
    get('Pick').checked=s.pick
    get('Probe').value=s.probe
    get('Radius').value=s.probe.toFixed(1)+' Å'
    get('Opacity').value=Math.round(s.opacity*100)
    get('Percent').value=Math.round(s.opacity*100)+'%'
    let description='Turn on Surface to preview.'
    if (atoms) {
      if (atoms.overflow) description='Over '+previewLimit.toLocaleString()+' atoms. Isolate a site or hide a chain to preview.'
      else if (!atoms.ids.length) description='No visible heavy atoms in this selection.'
      else description=(s.probe?'Probe-center envelope':'Van der Waals envelope')+' · '+atoms.ids.length.toLocaleString()+
        ' heavy atoms'+(atoms.approximate?' · '+atoms.approximate+' use 1.70 Å fallback radii':'')
    }
    if (get('Status').textContent!==description) get('Status').textContent=description
  }
  view.onSurface(settings(),null)
}
