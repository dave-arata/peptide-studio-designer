import {parsePDB,substitutionSite,AA} from './model.js'
import {Viewport} from './viewport.js'
import {schemeNames,availableLabels,availableDefinitions} from './antibody-regions.js'
import {compareFab,fabDomains,fabCSV} from './fab.js'
import {deviceLabel} from './pane-state.js'

const refs={'3HFM':'HyHEL-10 · lysozyme','1JHL':'D11.15 · lysozyme','1BVK':'HuLys11 · lysozyme','1N8Z':'Trastuzumab · HER2','1FDL':'D1.3 · lysozyme'}
const chain=d=>d.role+' '+(d.id||'–')
const option=(control,k,v)=>control.add(new Option(v,k))
const angstrom=n=>Number.isFinite(n)?n.toFixed(2):'—'
const identity=r=>r.identity===null?'—':(r.identity*100).toFixed(1)+'%'
const point=(r,side=false)=>side?r.letter?r.letter+' '+r.donorLabel:'—':r.from?r.from+' '+r.label:'—'
const make=(tag,text)=>{
  const node=document.createElement(tag)
  node.textContent=text
  return node
}

// Every substitution is tested against the same parent structure in Scheduler.
export function contactPlan(model,rows){
  if(!rows.length||new Set(rows.map(r=>r.ri)).size!==rows.length)throw Error('Choose a set of distinct substitutions.')
  return {cutoff:4,variants:rows.map(({ri,from,letter,blocked})=>{
    if(blocked||from===letter||model.residues[ri]?.letter!==from||!Object.hasOwn(AA,letter))
      throw Error('Review the alignment before submitting a batch.')
    return {ri,to:AA[letter],atoms:substitutionSite(model,ri).build(letter).atoms}
  })}
}

export function fabWorkbench({body,actions,doc,api,run,apply,fail,clearError,dialog,cancel}){
  body.innerHTML=[
    '<section id="fabScene"><div class="fabBar"><b id="fabHeading">Variable domain</b><button id="fabFit">Fit domain</button><button id="fabPNG">Save PNG</button></div>',
    '<div id="fabCanvas" class="dkViewport" aria-label="Parent ribbon and superimposed donor backbone"></div>',
    '<div class="fabBar fabLegend"><span>Parent ribbon</span><span>Selected region</span><label><input type="checkbox" id="fabOverlay" checked> Donor backbone</label></div>',
    '<div id="fabMetrics"><table><thead><tr><th>Region</th><th title="Parent and donor observed lengths">Lengths</th><th>Identity</th><th>Gaps</th><th>Cα pairs</th><th>RMSD (Å)</th></tr></thead><tbody></tbody></table></div></section>',
    '<section id="fabReview"><div id="fabEmpty" hidden><h3>Start with a numbered antibody</h3>',
    '<p>Use Number antibody chains in Compute Scheduler. Apply the returned domains, then open the workbench again. Repeat numbering after sequence edits.</p>',
    '<p>For an offline example, open the D1.3 Fab complex with lysozyme. Both chains already have reference maps.</p>',
    '<button class="primary" id="fabExample">Open 1FDL example</button> <button id="fabNumber">Number antibody chains…</button></div>',
    '<div id="fabReady" hidden><div class="fabBar fabTools"><button id="fabPredict">Predict loop…</button><button id="fabPair">Pairing and germline…</button></div><div class="fabFields"><label>Parent chain<select id="fabParent"></select></label><label>Compare with<select id="fabDonor"></select></label>',
    '<label>CDR boundaries<select id="fabDefinition"></select></label><label>Position labels<select id="fabDisplay"></select></label></div>',
    '<div id="fabDetails"></div><div class="fabBar"><label>Review <select id="fabRegion" aria-label="Region"></select></label>',
    '<label><input type="checkbox" id="fabChanges" checked> Differences only</label><button id="fabFocus">Focus region</button></div>',
    '<p id="fabAdvice"></p><div class="fabBar"><button id="fabTake">Take donor</button><button id="fabBack">Retain parent</button><button id="fabClear">Reset all</button></div>',
    '<div id="fabRows"><table><thead><tr><th>Use</th><th>IMGT</th><th>Region</th><th>Parent</th><th>Donor</th><th>Δ Cα (Å)</th></tr></thead><tbody></tbody></table></div>',
    '<b id="fabCount" role="status"></b><p id="fabPlan"></p>',
    '<details><summary>Fit, sequence grafts and back-mutations</summary><p id="fabNotes"></p></details>',
    '<div class="fabBar"><label for="fabDevice">Compute</label><select id="fabDevice"></select><button id="fabConnect">Connect…</button></div>',
    '<p id="fabStatus" role="status">Scheduler checks each change separately against the parent at 4 Å. Review the batch under Tools → Batch variant design.</p></div></section>'
  ].join('')
  actions.innerHTML='<button id="fabCSV" disabled>Export review CSV</button><button id="fabOpen" hidden>Show in Scheduler</button><button id="fabQueue" disabled>Queue contact checks</button><button class="primary" id="fabFork" disabled>Open edited copy</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#fab'+id)
  const io=window.studio,selected=new Set(),considered=new Set()
  let view,parents=[],donors=[],parent,donor,alignment,job
  const guard=work=>()=>{clearError();try{work()}catch(e){fail(e.message)}}
  const picked=()=>alignment.rows.filter(r=>selected.has(r.ri))
  const region=()=>get('Region').value
  const within=name=>region()==='Framework'?name?.startsWith('FR'):name===region()
  const shown=()=>alignment.rows.filter(r=>within(r.region)||within(r.donorRegion))
  const current=()=>region()==='Framework'?alignment.framework:alignment.regions.find(r=>r.name===region())
  const loop=()=>region().startsWith('CDR')
  const eligible=r=>r.changed&&!r.blocked&&(!loop()||current().canGraft)
  function tally(){
    get('Predict').textContent=selected.size?'Predict on edited copy…':'Predict parent loop…'
    get('Pair').disabled=!!considered.size
    get('Pair').title=considered.size?'Export the review and reset changes before switching tools.':'Inspect the parent antibody.'
    get('Fork').disabled=!selected.size
    get('Queue').disabled=!selected.size||!get('Device').value
    const kept=considered.size-selected.size
    get('Count').textContent=selected.size+' substitution'+(selected.size===1?'':'s')+' · '+kept+' retained parent site'+(kept===1?'':'s')
    const descriptions=[]
    for(const reg of alignment.regions){
      const rows=alignment.rows.filter(r=>r.region===reg.name&&r.changed)
      const changes=rows.filter(r=>selected.has(r.ri)).length
      if(changes)descriptions.push(reg.name+' '+(reg.canGraft&&reg.name.startsWith('CDR')&&changes===rows.length?'sequence graft':changes+(changes===1?' edit':' edits')))
    }
    get('Plan').textContent=descriptions.length?descriptions.join(' · ')+'. Parent backbone retained. Check geometry before use.':'Choose donor residues. Uncheck a site to keep the parent amino acid.'
  }
  function decide(r,keep){
    considered.add(r.ri)
    if(keep)selected.add(r.ri)
    else selected.delete(r.ri)
  }
  function renderSites(){
    const section=get('Rows').querySelector('tbody')
    section.replaceChildren()
    const list=shown(),summary=current()
    const options=list.filter(eligible)
    get('Take').textContent=loop()?'Take loop sequence':'Take aligned changes'
    get('Take').disabled=get('Back').disabled=!options.length
    get('Advice').textContent=loop()?summary.canGraft?
      'This loop has matching boundaries. A full sequence graft replaces all differing residues.':
      'Graft unavailable. '+summary.reason+' Compare the observed shapes below.':
      'Keep the parent CDRs. Select aligned framework changes, then uncheck any sites to back-mutate.'
    get('Advice').classList.toggle('warning',loop()&&!summary.canGraft)
    for(const row of list){
      if(get('Changes').checked&&!row.changed&&row.from&&row.letter&&!row.blocked)continue
      const tr=section.insertRow(),cell=tr.insertCell()
      if(eligible(row)){
        const box=document.createElement('input')
        box.type='checkbox'
        box.setAttribute('aria-label','Take '+point(row,true)+' at IMGT '+row.imgt)
        box.checked=selected.has(row.ri)
        box.onchange=()=>{decide(row,box.checked);tally()}
        cell.append(box)
      }else {
        cell.textContent=row.blocked||row.changed?'–':'='
        cell.title=row.blocked||summary.reason||'Identical residues'
      }
      tr.insertCell().textContent=row.imgt
      tr.insertCell().textContent=row.region||row.donorRegion
      const site=tr.insertCell()
      if(row.ri!==null){
        const focus=make('button',point(row))
        focus.title='Focus parent site '+row.author
        focus.onclick=()=>view.focus(row.ri)
        site.append(focus)
      }else site.textContent='—'
      tr.insertCell().textContent=point(row,true)
      tr.insertCell().textContent=angstrom(row.distance)
      tr.title=row.blocked||''
    }
    if(!section.rows.length){
      const cell=section.insertRow().insertCell()
      cell.colSpan=6
      cell.textContent='Same sequence. Clear Differences only to view all positions.'
    }
    get('Rows').scrollTop=0
    tally()
  }
  function renderRegion(){
    get('Predict').disabled=!loop()
    get('Predict').title=loop()?'Predict the selected parent loop or apply the proposed edits to a copy first.':'Choose a CDR to predict.'
    for(const tr of get('Metrics').querySelectorAll('tbody tr'))
      tr.classList.toggle('chosen',tr.dataset.region===region())
    view.update({highlight:shown().filter(r=>within(r.region)&&r.ri!==null).map(r=>r.ri)})
    view.dockOverlay({backbone:get('Overlay').checked?alignment.lines:[]})
    renderSites()
  }
  function align(reset=true){
    const which=region()
    get('Ready').classList.remove('invalid')
    if(reset){selected.clear();considered.clear()}
    alignment=null
    get('Fork').disabled=get('Queue').disabled=get('CSV').disabled=true
    get('Rows').querySelector('tbody').replaceChildren()
    const metrics=get('Metrics').querySelector('tbody')
    metrics.replaceChildren()
    view.dockOverlay({})
    try {alignment=compareFab(parent,donor,get('Definition').value,get('Display').value)}
    catch(e){
      get('Ready').classList.add('invalid')
      view.setModel(doc.model,{style:'cartoon',isolate:parent.positions.map(p=>p.ri)})
      get('Heading').textContent=chain(parent)+' · No comparison available'
      throw e
    }
    const {framework:f,regions,warnings}=alignment
    get('CSV').disabled=false
    get('Heading').textContent=chain(parent)+'  /  '+donor.label
    get('Heading').title=get('Heading').textContent
    get('Details').textContent='Framework fit · '+f.identical+'/'+f.matched+' identical · '+angstrom(f.rmsd)+' Å over '+f.measured+' Cα pairs'
    get('Notes').textContent='One fit uses paired IMGT positions in both frameworks. RMSD measures Cα displacement after that fit. Identity counts paired sequence positions. Grafts change side chains only. Unchecked donor changes retain the corresponding parent residue. 1N8Z is a humanized reference with a different target. Similarity cannot establish affinity or immunogenicity. '+warnings.join(' ')
    get('Region').replaceChildren()
    for(const r of [f,...regions]){
      option(get('Region'),r.name,r.name)
      const tr=metrics.insertRow(),b=make('button',r.name)
      tr.dataset.region=r.name
      b.onclick=guard(()=>{get('Region').value=r.name;renderRegion()})
      tr.insertCell().append(b)
      for(const text of [r.parent+' / '+r.donor,identity(r),r.gaps,r.measured,angstrom(r.rmsd)])tr.insertCell().textContent=text
      tr.title=r.reason
    }
    get('Region').value=which||'CDR1'
    if(reset)view.setModel(doc.model,{style:'cartoon',color:'chain',isolate:parent.positions.map(p=>p.ri)})
    renderRegion()
  }
  function setDonor(parentChanged=false){
    donor=donors[+get('Donor').value]
    for(const [key,fn] of [['Definition',availableDefinitions],['Display',availableLabels]]){
      const select=get(key),previous=parentChanged?parent[key.toLowerCase()]:select.value
      select.replaceChildren()
      const supported=fn(parent).filter(k=>fn(donor).includes(k))
      for(const name of supported)option(select,name,name==='manual'?'Saved ranges':schemeNames[name])
      if(supported.includes(previous))select.value=previous
    }
    align()
  }
  function setParent(){
    parent=parents[+get('Parent').value]
    const select=get('Donor'),prior=donor?.origin
    select.replaceChildren()
    for(const [index,d] of donors.entries())if(d.role===parent.role)option(select,index,d.label)
    const index=donors.findIndex(d=>d.role===parent.role&&d.origin===(prior||Object.keys(refs).find(key=>key!==parent.source)))
    if(index>=0)select.value=String(index)
    setDonor(true)
  }
  function devices(list){
    get('Device').replaceChildren()
    for(const d of list.filter(d=>d.kinds?.includes('analysis_variants')&&d.id!=='colab'))
      option(get('Device'),d.id,deviceLabel(d,'cpu'))
    if(!get('Device').options.length)option(get('Device'),'','Scheduler offline')
    if(alignment)tally()
  }
  get('Pair').onclick=()=>apply('Opening pairing review…',()=>setTimeout(()=>api.showTool('pairReview'),0))
  get('Predict').onclick=()=>apply('Opening loop prediction…',()=>{
    const ids=shown().filter(r=>r.ri!=null&&within(r.region)).map(r=>r.ri)
    const name=parent.role+' '+region()+' · '+get('Definition').selectedOptions[0].text
    if(selected.size)api.forkAntibody(picked(),chain(parent)+' · '+donor.label+' · '+selected.size+' edits')
    setTimeout(()=>api.showTool('loops',{ids,name}),0)
  })
  get('Example').onclick=()=>apply('Opening example…',()=>api.showTool('example','antibody'))
  get('Number').onclick=()=>apply('Opening Scheduler…',()=>setTimeout(()=>api.showTool('numbering'),0))
  get('Parent').onchange=guard(setParent)
  get('Donor').onchange=guard(setDonor)
  get('Definition').onchange=guard(()=>align())
  get('Display').onchange=guard(()=>align(false))
  get('Region').onchange=guard(renderRegion)
  get('Changes').onchange=guard(renderSites)
  get('Overlay').onchange=guard(renderRegion)
  get('Fit').onclick=()=>view.fit()
  get('Focus').onclick=guard(()=>{
    const rows=shown().filter(r=>r.ri!==null)
    if(rows.length)view.focus(undefined,rows.map(r=>r.ri))
  })
  get('Take').onclick=guard(()=>{shown().filter(eligible).forEach(r=>decide(r,true));renderSites()})
  get('Back').onclick=guard(()=>{shown().filter(eligible).forEach(r=>decide(r,false));renderSites()})
  get('Clear').onclick=guard(()=>{selected.clear();considered.clear();renderSites()})
  get('Connect').onclick=()=>run('Reading Scheduler devices…',async()=>{await api.connect();return api.devices()},devices)
  get('PNG').onclick=()=>run('Saving image…',()=>io.write('png',doc.name+' domain fit',view.snapshot(),null),()=>{})
  get('CSV').onclick=()=>run('Saving review…',()=>io.write('csv',doc.name+' antibody review',fabCSV(alignment,
    {selected,considered,parentName:doc.name+' r'+doc.cursor,donorName:donor.label}),null),()=>{})
  get('Fork').onclick=()=>apply('Building an unrelaxed copy…',()=>api.forkAntibody(picked(),
    chain(parent)+' · '+donor.label+' · '+selected.size+' edits'))
  get('Queue').onclick=()=>run('Saving independent contact checks…',()=>{
    api.route(get('Device').value)
    return api.job('variants','submit',contactPlan(doc.model,picked()))
  },task=>{
    job=task
    get('Open').hidden=false
    get('Status').textContent='Held · '+task.settings.variants.length+' changes saved. Release in Scheduler, then review in Batch variant design on this parent.'
    io.pane('refresh').catch(e=>fail(e.message))
  },true)
  get('Open').onclick=()=>apply('Opening Scheduler…',()=>io.pane('show',{id:job.id}))
  dialog.addEventListener('close',()=>view?.dispose(),{once:true})
  return ()=>run('Reading antibody maps…',async()=>{
    const cache={...JSON.parse(await io.example('fab-domains')),...JSON.parse(await io.example('1JHL-domains')),...JSON.parse(await io.example('1BVK-domains')),...JSON.parse(await io.example('h3-domains')),...JSON.parse(await io.example('rank-domains'))}
    parents=fabDomains(doc,cache).sort((a,b)=>a.role.localeCompare(b.role))
    if(!parents.length)return []
    for(const [key,name] of Object.entries(refs)){
      const model=parsePDB(await io.example(key))
      for(const d of fabDomains({model},cache))donors.push({...d,origin:key,label:key+' '+d.id+' · '+name})
    }
    for(const [i,tab] of api.antibodyTabs().entries()){
      for(const d of fabDomains(tab,cache))donors.push({...d,origin:'tab'+i,label:tab.label+' · '+chain(d)})
    }
    return api.devices().catch(()=>[])
  },list=>{
    view=new Viewport(get('Canvas'))
    if(!parents.length){
      get('Empty').hidden=false
      view.setModel(doc.model,{style:'cartoon'})
      get('Overlay').disabled=true
      return
    }
    get('Ready').hidden=false
    parents.forEach((p,i)=>option(get('Parent'),i,chain(p)))
    devices(list)
    setParent()
  })
}
