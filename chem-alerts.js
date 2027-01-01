import {csv} from './reports.js'

const catalogNames=['Functional groups','PAINS','Brenk','NIH','ZINC','ChEMBL']
const meaning='A rule match is a prompt to inspect a chemical feature. It cannot establish toxicity, clinical safety, binding or efficacy.'
const numbers=ids=>ids.map(i=>i+1).join(', ')
const make=(tag,...contents)=>{const el=document.createElement(tag);el.append(...contents);return el}
export function alertCSV(report){
  const {analysis:r,input}=report
  const header=['source','smiles','rdkit','catalogs','custom_smarts','review_incomplete','warnings','rule_id','catalog','rule','source_definition','version','atom_indices_1based','matches_1based','rule_limited','override_reason','interpretation','input_sha256','rule_smarts','scope','catalog_versions']
  return csv([header,...(r.rows.length?r.rows:[{}]).map(row=>[input.name,r.smiles,r.rdkit,input.catalogs.join(' | '),input.smarts,r.limited,
    r.warnings.join(' | '),row.id,row.catalog,row.name,row.source,row.version,numbers(row.atoms||[]),(row.matches||[]).map(numbers).join(' | '),row.limited,row.override,meaning,r.sourceDigest,row.smarts,row.scope,r.catalogs.map(c=>c.name+' '+(c.version||'')).join(' | ')])])
}
export function alertReport(result,input){
  if(!Number.isInteger(result.atoms)||result.atoms<1||result.atoms>512||!Array.isArray(result.rows)||
    !Array.isArray(result.catalogs)||!Array.isArray(result.warnings))throw Error('Invalid local chemistry result.')
  const seen=new Set(),valid=list=>Array.isArray(list)&&list.every(n=>Number.isInteger(n)&&n>=0&&n<result.atoms)
  for(const row of result.rows){
    if(!row.id||seen.has(row.id)||!valid(row.atoms)||!Array.isArray(row.matches)||!row.matches.every(valid))
      throw Error('Rule identifiers or atom indices do not match the molecule.')
    seen.add(row.id)
  }
  if(result.selected&&!seen.has(result.selected))throw Error('The selected rule is unavailable.')
  const {svg,...analysis}=result
  return {format:'ps-chemical-alerts/1',input,analysis,indexing:'JSON atom indices start at zero in source order. The interface and CSV start at one.',meaning}
}
export function openChemAlerts({text='',name='',io,save,notify,highlight}){
  const dlg=make('dialog')
  dlg.id='chemAlerts'
  dlg.setAttribute('aria-labelledby','caTitle')
  dlg.innerHTML='<div class="caBar"><h2 id="caTitle">Functional groups &amp; alerts</h2><span id="caSource"></span><button id="caClose" class="outline">Done</button></div>'+
    '<div class="caForm"><details id="caInput"><summary>Input molecule</summary>'+
    '<label for="caText">One molecule · SMILES or MOL/SDF · up to 512 atoms</label><textarea id="caText" spellcheck="false" rows="3"></textarea>'+
    '<button id="caExample" class="outline">Use example</button></details><fieldset id="caCatalogs"><legend>Rule catalogs</legend></fieldset>'+
    '<div class="caLine"><label for="caSmarts">Custom SMARTS</label><input id="caSmarts" spellcheck="false" placeholder="Optional, e.g. [#8]" maxlength="1024"><button id="caRun" class="primary">Check molecule</button></div>'+
    '<small id="caMeaning"></small></div><div class="caGrid"><section aria-label="Rule matches"><div class="caLine"><h3 id="caCount">Rule matches</h3>'+
    '<input type="search" id="caFind" placeholder="Filter matches" aria-label="Filter matches"></div><div id="caResults"></div></section>'+
    '<section id="caDetail" aria-label="Selected chemical feature" tabindex="0"><img id="caImage" hidden>'+
    '<div id="caRule"></div><div id="caOverride" hidden><label for="caNote">Override reason · 256 characters</label>'+
    '<textarea id="caNote" rows="2" maxlength="256" placeholder="Why retain this compound for review?"></textarea>'+
    '<div class="caLine"><button id="caApply" class="outline">Record override</button><button id="caClear">Remove override</button></div>'+
    '<small>Overrides stay visible. Export before changing the input, changing catalogs or closing.</small></div><div id="caInfo"></div></section></div>'+
    '<div class="caBar"><span id="caStatus" role="status"></span><button id="caCSV">Export CSV</button><button id="caExport" class="outline">Export report</button></div>'
  const el=id=>dlg.querySelector('#ca'+id)
  const note=el('Note'),status=el('Status'),source=el('Text'),smarts=el('Smarts'),image=el('Image')
  let report=null,busy=false,token=0,lookup='',chosen=null
  const checks=catalogNames.map(label=>{
    const box=make('input');box.type='checkbox';box.value=label;box.checked=true
    el('Catalogs').append(make('label',box,label))
    return box
  })
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dlg.open)status.textContent=e.message;else notify?.(e.message)}}
  function mark(ids){
    if(!highlight)return
    try{Promise.resolve(highlight(ids)).catch(e=>{if(dlg.open)status.textContent=e.message})}
    catch(e){if(dlg.open)status.textContent=e.message}
  }
  function settings(){
    return {text:source.value,catalogs:checks.filter(c=>c.checked).map(c=>c.value),smarts:smarts.value.trim()}
  }
  const linked=()=>!!text&&source.value===text.replace(/\r\n?/g,'\n')
  function controls(){
    el('Run').disabled=busy||!source.value.trim()||(!smarts.value.trim()&&!checks.some(c=>c.checked))
    for(const id of ['CSV','Export'])el(id).disabled=busy||!report||!save
    el('Find').disabled=busy||!report
    el('Apply').disabled=busy||!note.value.trim()||note.value.trim()===chosen?.override
    el('Clear').disabled=busy||!chosen?.override
    note.disabled=busy
    el('Source').textContent=linked()?name||'Current molecule':'Local input'
  }
  function reset(){
    token++;report=chosen=null;busy=false
    el('Results').replaceChildren();el('Rule').replaceChildren();el('Info').replaceChildren()
    image.hidden=el('Override').hidden=true
    el('Count').textContent='Rule matches'
    status.textContent='Check the molecule to see matching rules.'
    el('Find').value=lookup=''
    mark([]);controls()
  }
  function drawList(){
    const rows=report.analysis.rows
    const filtered=rows.filter(r=>(r.catalog+' '+r.name).toLowerCase().includes(lookup))
    const list=el('Results'),scroll=list.scrollTop
    list.replaceChildren()
    el('Count').textContent=filtered.length+' of '+rows.length+' rules'
    if(!filtered.length)list.append(make('p',rows.length?'No matches for this filter.':report.analysis.limited?'Search incomplete. No hits returned.':'No matches returned by the selected checks.'))
    for(const r of filtered){
      const item=make('button',make('strong',r.name),make('small',r.catalog+' · '+(r.atoms.length?r.atoms.length+' atoms':'Indices unavailable')+
        (r.override?' · Override recorded':'')+(r.limited?' · Limited':'')))
      item.setAttribute('aria-pressed',String(chosen?.id===r.id));item.disabled=busy
      item.onclick=guard(()=>run(r.id))
      list.append(item)
    }
    list.scrollTop=scroll
  }
  function drawDetails(svg){
    const r=report.analysis,detail=el('Rule'),info=el('Info')
    // Image-only URI. Never attach the worker's XML to the renderer DOM.
    image.hidden=!svg
    if(svg)image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
    image.alt=chosen?.atoms.length?'Highlighted atoms '+numbers(chosen.atoms)+' for '+chosen.name:'Molecule with no atom highlight'
    detail.replaceChildren()
    el('Override').hidden=!chosen
    const msgs=r.warnings.map(w=>make('p',w))
    if(r.limited)msgs.unshift(make('p','The search reached a limit. Review incomplete results before interpreting matches.'))
    if(chosen){
      note.value=chosen.override||''
      detail.append(make('h3',chosen.name),make('small',chosen.catalog+' · '+chosen.source+' · '+chosen.version))
      if(chosen.scope)detail.append(make('small',chosen.scope))
      if(chosen.smarts)detail.append(make('details',make('summary','Rule SMARTS'),make('code',chosen.smarts)))
      if(chosen.limited)msgs.push(make('p','This rule reached its mapping limit.'))
      detail.append(make('p',chosen.atoms.length?'Input atoms '+numbers(chosen.atoms):'The rule supplies no atom positions.'))
      if(chosen.matches.length>1){
        const mappings=make('details',make('summary',chosen.matches.length+' atom mappings'))
        chosen.matches.forEach((ids,i)=>{
          const item=make(linked()&&highlight?'button':'p','Match '+(i+1)+' · '+numbers(ids))
          if(item.tagName==='BUTTON')item.onclick=()=>mark(ids)
          mappings.append(item)
        })
        detail.append(mappings)
      }
      if(chosen.override)detail.append(make('p','Override recorded · '+chosen.override))
    }
    const provenance=make('details',make('summary','Methods & catalogs · RDKit '+r.rdkit),
      make('code',r.smiles),...r.catalogs.map(c=>make('p',c.name+' · '+(c.available?c.count+' rules':'Unavailable')+' · '+c.source+' · '+c.version)))
    info.replaceChildren(...msgs,provenance)
    el('Detail').scrollTop=0
    if(linked())mark(chosen?.atoms||[])
  }
  async function run(id='',overrides=null){
    if(busy)return
    const params=settings(),current=++token
    if(!params.text.trim())throw Error('Enter a structure or choose Use example.')
    if(!params.catalogs.length&&!params.smarts)throw Error('Select a catalog or enter a SMARTS query.')
    if(new TextEncoder().encode(params.text).length>2*1024*1024)throw Error('Use a molecule up to 2 MiB.')
    const recorded=overrides||Object.fromEntries((report?.analysis.rows||[]).filter(r=>r.override).map(r=>[r.id,r.override]))
    busy=true;controls();status.textContent='Checking local rules…'
    try{
      const data=await io.compute('request',{action:'chemistry',op:'alerts',params:{...params,selected:id,overrides:recorded}})
      if(!dlg.open||current!==token)return
      const input={name:linked()?name:'Local input',catalogs:params.catalogs,smarts:params.smarts}
      const checked=alertReport(data,input)
      if(id&&data.selected!==id)throw Error('The molecular match changed. Check the molecule again.')
      report=checked;chosen=data.rows.find(r=>r.id===data.selected)||null
      el('Input').open=false
      busy=false
      drawList();drawDetails(data.svg)
      status.textContent='RDKit '+data.rdkit+' · '+data.atoms+' atoms · '+data.rows.filter(r=>r.override).length+' overrides'+(data.limited?' · Incomplete review':'')
      if(id)el('Results').querySelector('button[aria-pressed=true]')?.focus({preventScroll:true})
    }finally{
      if(current===token){busy=false;controls()}
    }
  }
  function setOverride(reason){
    if(!chosen)return
    const overrides=Object.fromEntries(report.analysis.rows.filter(r=>r.override&&r.id!==chosen.id).map(r=>[r.id,r.override]))
    if(reason)overrides[chosen.id]=reason
    return run(chosen.id,overrides)
  }
  async function output(json){
    if(!report||busy)return
    if(note.value.trim()!==(chosen?.override||'')&&chosen)throw Error('Record or discard the pending override before export.')
    const data=json?JSON.stringify(report,null,2):alertCSV(report)
    if(await save('chemical-alerts.'+(json?'json':'csv'),data))status.textContent='Saved rule matches, methods and review notes.'
  }
  el('Meaning').textContent=meaning
  source.value=text
  el('Input').open=!text
  source.oninput=smarts.oninput=reset
  checks.forEach(box=>box.onchange=reset)
  el('Example').onclick=()=>{source.value='Oc1cccc(O)c1O';reset()}
  el('Find').oninput=e=>{lookup=e.target.value.trim().toLowerCase();if(report)drawList()}
  note.oninput=controls
  el('Run').onclick=guard(()=>run())
  el('Apply').onclick=guard(()=>setOverride(note.value.trim()))
  el('Clear').onclick=guard(()=>setOverride(''))
  el('CSV').onclick=guard(()=>output(false))
  el('Export').onclick=guard(()=>output(true))
  el('Close').onclick=()=>dlg.close()
  dlg.addEventListener('close',()=>{token++;mark([]);dlg.remove()},{once:true})
  document.body.append(dlg);dlg.showModal()
  reset()
  if(text)guard(()=>run())()
  else source.focus()
  return dlg
}
