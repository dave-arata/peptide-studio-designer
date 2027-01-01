import {hashText,inspectionPDB,revisionLineage} from './observation-link.js'
import {createSplit} from './patient-split.js'
import {createPatientMap,loadPatientScan} from './patient-map.js'
import {demoScan} from './patient-map-volume.js'
import {registeredView,spaces,trainingScans} from './patient-registration.js'
import {createPairPanel,localCandidates} from './patient-pairs.js'
import {antibodyPanel} from './patient-antibody.js'
import {publicTemplates} from './patient-antibody-model.js'
import {contactPanel} from './patient-contacts.js'
import {timePanel} from './patient-time.js'
import {locatePlotTarget,plotModelId} from './residue-plots-model.js'
import {blank,demo,sample,parseRows,matchingSites,classify,verifyPoint,geneOK} from './patient-model.js'
const el=(tag,text,cls)=>{
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  if(cls)n.className=cls
  return n
}
const $=id=>document.getElementById(id)
const row=(...items)=>{const r=el('div',null,'pcRow');r.append(...items);return r}
const btn=(text,onclick,cls)=>{const b=el('button',text,cls);b.onclick=onclick;return b}
const valueOf=s=>s.expression??s.value
const expr=s=>valueOf(s)==null?'—':Number(valueOf(s).toPrecision(4))+' '+s.unit
const hasPoint=s=>[s.x,s.y,s.z].every(Number.isFinite)
const sorted=sites=>[...sites].sort((a,b)=>Number(!!b.mutation)-Number(!!a.mutation)||Math.abs(valueOf(b)||0)-Math.abs(valueOf(a)||0))
export function createClinic({io,docs,current,act,opened,view,report,add,notify}){
  const root=el('section'),dialog=el('dialog')
  root.id='patientDesk'
  root.hidden=true
  root.setAttribute('aria-label','Investigator patient chart')
  dialog.id='patientDialog'
  dialog.setAttribute('aria-labelledby','pcTitle')
  root.innerHTML=`
    <div id="pcHeader">
      <strong title="Investigator 1.0.0 · Designer 1.0.0 · Release candidate">Investigator</strong>
      <label>Patient <select id="pcChoose"></select></label>
      <button id="pcNew" title="Create a local chart">+ New</button>
      <div id="pcViews" role="group" aria-label="Investigator view">
        <button id="pcImage" aria-label="Imaging and anatomy" title="Imaging and anatomy">Imaging<span class="pcFullLabel"> &amp; anatomy</span></button>
        <button id="pcData" aria-label="Proteins and NGS" title="Proteins and NGS">Proteins<span class="pcFullLabel"> &amp; NGS</span></button>
        <button id="pcCampaigns" aria-controls="pcCampaignBody" aria-pressed="false">Campaigns</button>
      </div>
      <span class="flex"></span>
      <button id="pcImport">Import</button>
      <button id="pcNotes" aria-label="Chart notes"><span class="pcFullLabel">Chart notes</span><span class="pcShortLabel" hidden>Notes</span></button>
      <button id="pcHide" aria-label="Collapse Investigator" title="Collapse Investigator">⌃</button>
    </div>
    <div id="pcBody">
      <div id="pcSummary" class="pcScroll"></div>
      <div id="pcMapPane"><div id="pcMap"></div></div>
      <div id="pcFindings">
        <div class="pcRow"><input id="pcSearch" type="search" placeholder="Gene, site, change…" aria-label="Filter findings">
        <select id="pcFilter" aria-label="Assay"><option>All</option><option>NGS</option><option>RNA-seq</option><option>Mapped</option></select>
        <button id="pcCompare" class="outline">Compare specimens</button></div>
        <div id="pcList" class="pcScroll"></div>
        <small id="pcStatus" role="status"></small>
      </div>
      <div id="pcPins" class="pcScroll"></div>
      <section id="pcPaired" aria-label="Compare specimens" hidden></section>
    </div>
    <div id="pcCampaignBody" hidden></div>
    <div id="pcResize" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Resize Investigator. Up or down to resize" title="Drag to resize · double click to reset"></div>`
  document.body.prepend(root)
  document.body.append(dialog)
  const call=io.patientCharts,choose=$('pcChoose'),handle=$('pcResize')
  let index,patient,scan,rev,selected,mode='image',map,loading=0,writing=false,dialogVersion=0
  let images=[],activeSeries='',secondary,training,projection,mapped
  let pair={}
  let pipeline,openingCampaigns,activeCampaigns=false
  function resetSeries(list=[]){
    activeSeries=''
    secondary=null
    training=patient.demo?trainingScans(demoScan()):null
    images=training?[{series:'flipped',label:'Mirrored X · aligned'},{series:'unregistered',label:'Missing transform'}]:list
  }
  const status=text=>{$('pcStatus').textContent=text;$('pcStatus').title=text}
  function alertError(e){
    if(dialog.open)$('pcError').textContent=e.message
    else {status(e.message);notify(e.message,true)}
  }
  const safe=fn=>async(...args)=>{try{await fn(...args)}catch(e){alertError(e)}}
  const action=(text,fn,cls)=>btn(text,safe(fn),cls)
  function popup(title){
    dialogVersion++
    const close=btn('Close',()=>dialog.close())
    const h=el('h3',title);h.id='pcTitle'
    const area=el('div'),error=el('p')
    error.id='pcError';error.setAttribute('role','alert')
    dialog.replaceChildren(row(h,close),area,error)
    if(!dialog.open)dialog.showModal()
    return area
  }
  dialog.onclose=()=>{if(!dialog.open)dialogVersion++}
  const split=createSplit(root,handle)
  const resize=split.resize
  const group=(text,items)=>{
    if(!items.length)return
    const g=el('optgroup');g.label=text
    for(const [label,id] of items)g.append(new Option(label,id))
    choose.append(g)
  }
  async function catalog(){
    index=await call('list')
    choose.replaceChildren()
    group('Demonstration',[['SIM-01 · Synthetic','example']])
    group('My charts',index.records.filter(r=>!r.id.startsWith('public-')&&r.id!=='example').map(r=>[r.code,r.id]))
    const samples=new Map()
    for(const s of index.studies)if(!samples.has(s.sample))samples.set(s.sample,[s.sample+' · '+(s.mri?'MRI':s.label),'public-'+s.sample])
    group('Public examples',[...samples.values()])
    if(patient)choose.value=patient.id
  }
  function studies(p=patient){return index.studies.filter(s=>'public-'+s.sample===p.id)}
  async function load(id){
    if(writing){choose.value=patient.id;throw Error('Finish saving first.')}
    const token=++loading
    $('pcBody').inert=true
    try{
      const old=await call('read',{id}),example=studies({id})[0]
      const p=old?.record||(example?sample(example,blank(example.sample,id)):id==='example'?demo():null)
      if(!p)throw Error('Chart is unavailable.')
      const image=example?.mri?await call('example',{id:p.series||example.id}):old?.scan
      if(token!==loading)return
      patient=p;rev=old?.rev||0;scan=image;choose.value=id
      pair={...p.paired}
      resetSeries(old?.images)
      localStorage.setItem('chartId',id)
      selected=p.sites.find(hasPoint)?.id
      $('pcSearch').value='';$('pcFilter').value='All'
      const view=p.paired?'paired':image||p.demo?'image':'data'
      if(activeCampaigns){
        mode=view
        pipeline?.chartChanged()
      }else setMode(view)
      if(index.warning)status(index.warning)
    }finally{
      if(token===loading){$('pcBody').inert=false;if(patient)choose.value=patient.id}
    }
  }
  async function save(next,image){
    if(writing||$('pcBody').inert)throw Error('Wait for the current chart operation.')
    writing=true
    try{
      const fresh=patient?.id!==next.id
      const n=await call('save',{id:next.id,record:next,rev:fresh?0:rev,scan:image})
      patient=next;rev=n
      if(image!==undefined||fresh){scan=image;resetSeries()}
      if(fresh){pair={};await catalog();localStorage.setItem('chartId',next.id);selected=null;$('pcSearch').value='';$('pcFilter').value='All'}
      if(dialog.open)dialog.close()
      draw()
    }finally{writing=false}
  }
  function campaignView(active){
    if(!active)pipeline?.suspend()
    activeCampaigns=active
    $('pcCampaignBody').hidden=!active
    $('pcBody').hidden=active
    $('pcImport').hidden=$('pcNotes').hidden=$('pcNew').hidden=active
    $('pcCampaigns').setAttribute('aria-pressed',String(active))
    $('pcGrip').setAttribute('aria-controls',active?'pcCampaignBody':'pcBody')
    if(active)for(const id of ['pcImage','pcData'])$(id).setAttribute('aria-pressed','false')
  }
  async function campaigns(options={}){
    // Campaigns have no dependency on an open chart. Preserve a chart that is
    // already loaded, but defer loading a patient when opened via the menu.
    if(!index)try{await catalog()}catch(e){notify('Charts unavailable. Campaigns can still be used without a patient.',true)}
    root.hidden=false
    split.showChart()
    resize()
    $('patientToggle').setAttribute('aria-expanded','true')
    localStorage.setItem('chartOpen','yes')
    if(!patient){
      if(!choose.querySelector('option[value=""]')){
        const placeholder=new Option('No patient selected','')
        placeholder.disabled=true
        choose.prepend(placeholder)
      }
      choose.value=''
    }
    campaignView(true)
    if(!pipeline){
      openingCampaigns??=import('./campaigns.js').then(({mountCampaigns})=>mountCampaigns(io,{
        mount:$('pcCampaignBody'),current,chart:()=>({patient,revision:rev,selected}),
        close:safe(async()=>{await chartView(mode);$(mode==='image'?'pcImage':'pcData').focus()})
      })).catch(e=>{openingCampaigns=null;throw e})
      pipeline=await openingCampaigns
    }
    return pipeline.show(options)
  }
  async function chartView(v){
    if(!patient){
      if(!index)await catalog()
      const id=localStorage.getItem('chartId')
      await load([...choose.options].some(o=>o.value===id)?id:'example')
    }
    setMode(v)
  }
  function setMode(v){
    if(activeCampaigns)campaignView(false)
    mode=v
    $('pcBody').dataset.view=v
    $('pcImage').setAttribute('aria-pressed',v==='image')
    $('pcData').setAttribute('aria-pressed',v!=='image')
    $('pcMapPane').hidden=v!=='image'
    $('pcCompare').hidden=v!=='data'
    $('pcPins').hidden=v!=='data'
    $('pcFindings').hidden=$('pcSummary').hidden=v==='paired'
    $('pcPaired').hidden=v!=='paired'
    draw()
  }
  function showMap(){
    if(mode!=='image'||root.hidden||activeCampaigns)return
    map??=createPatientMap($('pcMap'),{select:id=>{
      selected=id
      $('pcSearch').value='';$('pcFilter').value='All'
      list(-1)
      $('pcList').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'})
      const chosen=patient.sites.find(s=>s.id===id)
      if(chosen&&geneOK(chosen.gene))safe(models)(chosen)
    }})
    map.show({...patient,...projection},selected)
  }
  function list(page=0){
    const needle=$('pcSearch').value.trim().toLowerCase(),filter=$('pcFilter').value
    const box=$('pcList')
    const items=sorted(patient.sites.filter(s=>
      (filter==='All'||(filter==='NGS'?!!s.mutation:filter==='Mapped'?mapped.has(s.id):valueOf(s)!=null))&&
      (!needle||[s.label,s.gene,s.mutation].join(' ').toLowerCase().includes(needle))))
    const step=60
    if(page===-1)page=Math.max(0,Math.floor(items.findIndex(s=>s.id===selected)/step))
    box.replaceChildren()
    status(items.length+' findings · Select a protein for PDB models')
    const head=row(el('b','Protein'),el('b','Change'),el('b','Expression'))
    head.className='pcFinding pcLegend'
    box.append(head)
    if(!items.length)box.append(el('p',patient.sites.length?'No matching findings.':'No molecular results on file.'))
    for(const s of items.slice(page*step,(page+1)*step)){
      const b=action('',()=>models(s),'pcFinding')
      const heat=el('span',expr(s))
      if(Number.isFinite(s.expression)){
        heat.style.backgroundColor=(s.expression<0?'rgba(36,137,207,':'rgba(217,69,62,')+Math.min(.42,Math.abs(s.expression)*.11)+')'
      }
      const origin=[s.specimen,s.date,s.assay,s.label,s.depth!=null?s.depth+' reads':null].filter(Boolean).join(' · ')
      b.append(el('strong',s.gene),el('span',s.mutation||'—'),heat,el('small',origin))
      b.title=[s.gene,s.mutation,origin,expr(s)].filter(Boolean).join(' · ')
      b.disabled=!geneOK(s.gene)
      b.setAttribute('aria-current',s.id===selected)
      const r=row(b)
      if(mapped.has(s.id)){
        const go=btn('◎',()=>{selected=s.id;setMode('image');map.show({...patient,...projection},selected,{locate:true});list(page)})
        go.title='Locate '+s.label+' in the scan';go.setAttribute('aria-label',go.title)
        r.append(go)
      }
      box.append(r)
    }
    if(items.length>step){
      const prev=btn('Previous',()=>list(page-1)),next=btn('Next',()=>list(page+1))
      prev.disabled=!page;next.disabled=(page+1)*step>=items.length
      box.append(row(prev,el('small',page+1+' / '+Math.ceil(items.length/step)),next))
    }
    box.scrollTop=0
  }
  function draw(){
    if(!patient||activeCampaigns)return
    const p=patient,info=$('pcSummary')
    if(mode==='paired'){
      if(map){map.destroy();map=null}
      return createPairPanel({panel:$('pcPaired'),chart:p,state:pair,safe,
        onClose:()=>{setMode('data');$('pcCompare').focus()},
        onImport:imports,onModels:models,onLocate:locatePair,onAntibodies:antibodiesForChart,onTime:timeline,
        onSave:async paired=>{
          if(patient!==p)throw Error('Return to the original chart before saving.')
          await save({...p,paired})
          $('pcAllFindings')?.focus({preventScroll:true})
        }})
    }
    $('pcPaired').replaceChildren()
    projection=registeredView(p,training?.primary||scan,secondary,activeSeries)
    mapped=new Set(projection.sites.filter(hasPoint).map(s=>s.id))
    info.replaceChildren(el('h4',p.demo?'Synthetic · Research only':studies().length?'Public sample':'Local · De-identified'),el('h3',p.code))
    const review=action('Review & share…',async()=>{
      const {openRecordReview}=await import('./record-review.js')
      if(patient!==p||writing||$('pcBody').inert)return
      return openRecordReview({io,chart:p,projection,selected,docs,current,
        valid:()=>patient===p&&!writing&&!$('pcBody').inert,
        openDoc:doc=>{split.showDesigner();add(doc);view.focus(doc.options.selected)},
        browse:site=>safe(models)(site)})
    },'outline')
    review.id='pcRecordReview'
    review.title='Inspect the research record, check registration and prepare an offline report'
    info.append(review)
    if(mode==='image'&&(images.length||scan&&!studies().length))seriesMenu(info)
    info.append(el('p',p.source))
    if(p.note)info.append(el('p',p.note,'pcSnippet'))
    if(p.notes)info.append(el('p',p.notes.slice(0,190),'pcSnippet'))
    const series=studies().filter(s=>s.mri)
    if(series.length){
      const pick=el('select')
      pick.setAttribute('aria-label','MRI sequence')
      for(const s of series)pick.append(new Option(s.mri.sequence,s.id))
      pick.value=p.series||series[0].id
      pick.onchange=safe(async()=>{
        const id=pick.value,vol=await call('example',{id})
        if(p!==patient)return
        scan=vol
        patient={...p,series:id,source:series.find(s=>s.id===id).label}
        setMode('image')
      })
      info.append(pick)
    }
    info.append(el('h4','Lab results'))
    if(!p.labs.length)info.append(el('small','No lab values recorded'))
    for(const l of p.labs.slice(-50).reverse()){
      const block=el('div',null,'pcLab')
      block.append(el('span',l.test),el('b',l.value===''?'No value':[l.value,l.unit].filter(Boolean).join(' ')),el('small',[l.specimen,l.date].filter(Boolean).join(' · ')))
      info.append(block)
    }
    if(p.labs.length>50)info.append(el('small','Last 50 entries · full list in Chart notes'))
    info.append(el('h4','Records'),el('small',mapped.size+' mapped · '+p.pins.length+' pins'))
    if(!scan&&!patient.demo)info.append(el('small','No image on file'))
    if(mode==='data'&&map){map.destroy();map=null}
    showMap();list(-1)
    const pins=$('pcPins')
    const antibodies=action('Antibody pairs · '+(p.demo?1:p.antibodies?.length||0),()=>antibodiesForChart(),'outline')
    antibodies.id='pcAntibodies'
    const time=action('Observation timeline'+(p.timeLinks?.length?' · '+p.timeLinks.length:''),()=>timeline(),'outline')
    time.id='pcTimeline'
    const compare=action('Complex contacts',compareComplexes,'outline')
    compare.id='pcContacts'
    const predictions=action('Prediction comparison',()=>act('comparisonStudio'),'outline')
    predictions.id='pcPredictions'
    const portable=action('Portable project',()=>act('portableCheck'),'outline')
    portable.id='pcPortable'
    const proteins=action('Compare proteins',()=>act('proteinPanel'),'outline')
    proteins.id='pcProteinPanel'
    const compounds=action('Compare compounds',()=>act('series'),'outline')
    compounds.id='pcCompoundSeries'
    const assays=action('Assay series',()=>act('series',{assays:true}),'outline')
    assays.id='pcAssaySeries'
    assays.title='Compare compound measurements independently of this chart'
    pins.replaceChildren(time,antibodies,compare,predictions,portable,el('h4','Compare entries'),proteins,compounds,assays,
      row(action('Align & compare',()=>act('correspondence')),action('Grid review',()=>act('gridReview'))))
    const reviews=Array.isArray(p.proteinReviews)?p.proteinReviews:[]
    if(reviews.length){
      pins.append(el('h4','Protein reviews · '+reviews.length))
      for(const [i,item] of [...reviews].reverse().entries()){
        const b=action('',()=>engineeringDetails(item),'pcProteinReview')
        b.id='pcProteinReview'+i
        b.append(el('strong',engineeringLabel(item)),el('small',item?.created?new Date(item.created).toLocaleString():'Date unavailable'))
        pins.append(b)
      }
    }
    pins.append(row(el('h4','Residue pins'),action('Open plots',()=>act('residuePlots'))))
    if(!p.pins.length)pins.append(el('p','Choose a residue in Plots and pin a measurement here.'))
    for(const item of [...p.pins].reverse()){
      const b=action('',()=>pointDetails(item),'pcPin')
      b.append(el('strong',pointName(item)),el('span',pointValue(item)),el('small',item.title+' · r'+item.revision))
      pins.append(b)
    }
    if(p.foldJobs?.length){
      pins.append(el('h4','Variant models · Scheduler'))
      for(const t of [...p.foldJobs].reverse())pins.append(action(t.gene+' '+t.change+' · '+t.method,()=>foldResult(t)))
    }
    pins.append(el('h4','Linked structures'))
    for(const item of [...(p.models||[])].reverse()){
      pins.append(action(item.gene+' '+(item.mutation||'')+' · '+item.code,()=>{
        const n=docs.findIndex(d=>d.entryId===item.entryId)
        if(n>=0)return act('tab',n)
        return models(item)
      }))
    }
    if(!p.models?.length)pins.append(el('p','Open a PDB entry from a finding to link it here.'))
    pins.append(el('h4','Peptide sequences'))
    for(const item of p.peptides||[]){
      pins.append(action(item.sequence.length+' aa · '+item.sequence.slice(0,18)+(item.sequence.length>18?'…':''),async()=>{
        const n=docs.findIndex(d=>d.entryId===item.entryId)
        if(n>=0)return act('tab',n)
        await act('new',{name:'Peptide',sequence:item.sequence,shape:'extended'})
        await save({...p,peptides:p.peptides.map(v=>v===item?{...v,entryId:current().entryId}:v)})
      }),action('Check chemistry',()=>act('peptideFormats',{text:item.sequence,name:'Peptide sequence'}),'outline'))
    }
    pins.append(action('Open a sequence…',peptide),action('Review active peptide',()=>act('peptideReview'),'outline'),
      action('Sequence formats…',()=>act('peptideFormats'),'outline'))
  }
  function pointName(p){
    const r=p.site
    const target=p.target?.atom
    const detail=target?' · '+target.name+(target.altloc?' / '+target.altloc:''):''
    return (r.chain||'_')+' · '+r.name+' '+r.number+(r.icode||'')+detail+' · '+p.quality
  }
  const fmt=n=>Number.isFinite(n)?String(+n.toFixed(3)):'Missing'
  const pointValue=p=>p.metric==='rama'?'φ '+fmt(p.values.phi)+' / ψ '+fmt(p.values.psi)+' °':p.metric+' · '+fmt(p.value)+' '+p.units
  function pointDetails(p){
    const pane=popup(pointName(p))
    pane.append(el('b',p.title+' · r'+p.revision+' · '+pointValue(p)),el('p',p.method),
      el('p',p.missing),el('p',p.chargeSource),el('p',p.context),el('small',p.structureHash))
    for(const [metric,value] of Object.entries(p.values))pane.append(row(el('span',metric),el('b',fmt(value))))
    const locate=async()=>{
      const doc=docs.find(d=>d.entryId===p.entryId)
      if(!await verifyPoint(doc,p))throw Error('Open the original entry at revision '+p.revision+'. This snapshot stays available even if its source changes.')
      dialog.close()
      await act('tab',docs.indexOf(doc))
      if(current()!==doc||!await verifyPoint(doc,p))throw Error('The linked structure changed. Reopen this measurement.')
      const atom=p.target?locatePlotTarget([doc],p.target).atom:undefined
      await act('highlightSites',{sites:[p.site.ri],atom})
      view.focus(p.site.ri)
    }
    pane.append(action('Locate in Designer',async()=>{
      await locate()
      await act('residuePlots',p.metric)
    },'primary'),action('Review or compare docking poses…',async()=>{
      await locate()
      await act('portableCheck',{poseSelection:{site:true}})
    },'outline'),el('small','Select up to four poses at this residue. The chart and measurement notes stay here.'))
  }
  async function pin(p){
    const doc=current()
    if(!await verifyPoint(doc,p))throw Error('The model changed. Select the residue again.')
    await open()
    if(activeCampaigns)await chartView('data')
    const pane=popup('Pin to '+patient.code+'?')
    pane.append(el('p',pointName(p)+' · '+pointValue(p)),el('small','Saved locally with its source revision. Switch patients first if this is the wrong chart.'))
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>resolve(false),{once:true})
      const b=action('Pin measurement',async()=>{
        if(current()!==doc||!await verifyPoint(doc,p))throw Error('The entry or atom changed. Pick the measurement again.')
        await save({...patient,pins:[...patient.pins,{...p,title:doc.name}]})
        setMode('data')
        resolve(true)
      },'primary')
      b.id='pcConfirmPin'
      pane.append(b)
    })
  }
  const reviewTypes={Alignment:'Sequence alignment',Variants:'Variant comparison',Antibody:'Antibody pair',Flags:'Developability'}
  const engineeringLabel=p=>(reviewTypes[p?.focus]||'Protein review')+' · r'+p?.revision+' · '+(p?.sites?.length||0)+' sites'
  function engineeringDoc(p){
    const matches=docs.filter(d=>d.entryId===p.entryId)
    const d=matches[0]
    if(matches.length!==1||d.preview||d.cursor!==p.revision||plotModelId(d)!==p.modelId||
        !Array.isArray(p.sites)||p.sites.length>100||p.sites.some(i=>!Number.isSafeInteger(i)||!d.model.residues[i]||d.model.residues[i].hetero))
      throw Error('Open the original entry at revision '+p.revision+' with no pending preview. The saved summary remains available.')
    return d
  }
  async function engineeringSource(p){
    const d=engineeringDoc(p),model=d.model,roles=d.roles
    const [lineage,structureHash]=await Promise.all([revisionLineage(d),hashText(inspectionPDB(model))])
    if(d!==engineeringDoc(p)||d.model!==model||roles!==d.roles||p.lineage!==lineage||p.structureHash!==structureHash)
      throw Error('The source history, chain assignments or coordinates changed. Reopen the exact structure revision.')
    return d
  }
  function engineeringSummary(pane,p){
    const source=docs.find(d=>d.entryId===p.entryId)
    pane.append(el('strong',engineeringLabel(p)),el('small','Source · '+(source?source.name+' · ':'')+p.entryId+' · model '+p.modelId))
    if(p.pair)pane.append(el('span','Heavy chain '+(p.pair.heavy||'–')+' · light chain '+(p.pair.light||'–')))
    const table=el('table'),head=el('tr')
    table.append(el('caption','Saved comparison across '+p.rows.length+' entries'),head)
    for(const name of ['Entry','Revision','Coverage','Changes','Flags']){
      const th=el('th',name);th.scope='col';head.append(th)
    }
    for(const r of p.rows){
      const tr=el('tr'),name=docs.find(d=>d.entryId===r.entryId)?.name||r.entryId.slice(0,10)
      const th=el('th',name+(r.entryId===p.entryId?' (source)':''));th.scope='row';th.title=r.entryId
      tr.append(th,el('td','r'+r.revision),el('td',Number.isFinite(r.coverage)?(r.coverage*100).toFixed(1)+'%':'—'),el('td',r.changes??'—'),el('td',r.flags))
      table.append(tr)
    }
    pane.append(table,el('small','Names are shown from open tabs. Coverage is the fraction of reference residues aligned. Flags are screening observations for review.'))
  }
  async function pinEngineering(p){
    if(dialog.open||writing||$('pcBody').inert)throw Error('Finish the current chart operation before pinning a protein review.')
    if(p?.format!=='ps-protein-review/1'||!Object.hasOwn(reviewTypes,p.focus)||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>16||
        !p.rows.some(r=>r.entryId===p.entryId&&r.revision===p.revision))throw Error('Refresh the protein review before pinning.')
    const d=engineeringDoc(p)
    // Keep only references and counts. Even project titles can contain pasted sequences.
    const rows=p.rows.map(({entryId,revision,changes,coverage,flags})=>{
      if(!docs.some(doc=>doc.entryId===entryId&&doc.cursor===revision&&!doc.preview)||!Number.isSafeInteger(flags)||
        !(changes===null||Number.isSafeInteger(changes))||!Number.isFinite(coverage))throw Error('Refresh the comparison after changing an entry.')
      return {entryId,revision,changes,coverage,flags}
    })
    const pair=p.pair?{heavy:p.pair.heavy,light:p.pair.light}:null
    if(pair&&Object.values(pair).some(c=>!d.model.residues.some(r=>r.chain===c)))throw Error('Review the antibody chain assignments first.')
    const item={format:p.format,entryId:d.entryId,revision:d.cursor,modelId:p.modelId,focus:p.focus,
      sites:[...new Set(p.sites)],pair,rows}
    const [lineage,structureHash]=await Promise.all([revisionLineage(d),hashText(inspectionPDB(d.model))])
    Object.assign(item,{lineage,structureHash})
    if(dialog.open||writing||$('pcBody').inert)throw Error('Finish the current chart operation first.')
    await open()
    if(activeCampaigns&&!patient)await chartView('data')
    if(!patient||dialog.open||writing||$('pcBody').inert)throw Error('Choose the target chart first.')
    const target=patient,version=rev,pane=popup('Pin protein review to '+target.code+'?'),epoch=dialogVersion
    engineeringSummary(pane,item)
    pane.append(el('p','Save entry references, counts, chain IDs and up to 100 site indices in this local chart. Sequences, names and coordinates stay in Designer. Close to choose another chart.'))
    const guard=()=>{
      if(!dialog.open||epoch!==dialogVersion||patient!==target||version!==rev||choose.value!==target.id||$('pcBody').inert)
        throw Error('The chart changed. Review the destination again.')
    }
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>resolve(false),{once:true})
      const confirm=action('Pin protein review',async()=>{
        guard()
        confirm.disabled=true
        try{
          if(d!==await engineeringSource(item))throw Error('Reopen the source review first.')
          guard()
          await save({...target,proteinReviews:[...(target.proteinReviews??[]),{...item,created:new Date().toISOString()}]})
          setMode('data')
          $('pcProteinReview0')?.focus()
          resolve(true)
        }finally{confirm.disabled=false}
      },'primary')
      confirm.id='pcConfirmEngineering'
      pane.append(confirm)
    })
  }
  function engineeringDetails(item){
    if(item?.format!=='ps-protein-review/1'||!Array.isArray(item.rows)||item.rows.length>16||!Array.isArray(item.sites))
      throw Error('This review format is unavailable.')
    const p=patient,pane=popup('Protein review · '+p.code),epoch=dialogVersion
    engineeringSummary(pane,item)
    pane.append(el('small','Saved '+new Date(item.created).toLocaleString()+' · source history '+item.lineage.slice(0,12)+'…'))
    const go=action(item.sites.length?'Locate sites in Designer':'Show source in Designer',async()=>{
      if(current()?.preview)throw Error('Finish the active preview before switching structures.')
      const doc=await engineeringSource(item)
      if(!dialog.open||epoch!==dialogVersion||patient!==p||current()?.preview)return
      dialog.close()
      split.showDesigner()
      await act('tab',docs.indexOf(doc))
      if(doc!==await engineeringSource(item)||current()!==doc||patient!==p)throw Error('The source or chart changed. Reopen the review.')
      if(item.sites.length){
        await act('highlightSites',{sites:item.sites})
        view.focus(undefined,item.sites)
      }
    },'primary')
    go.id='pcLocateEngineering'
    pane.append(go)
  }
  async function compareComplexes(){
    const p=patient,panel=popup('Complex contacts'),epoch=dialogVersion
    const active=()=>dialog.open&&panel.isConnected&&patient===p&&dialogVersion===epoch
    const linked=new Set((p.models||[]).map(r=>r.entryId))
    return contactPanel({panel,io,docs,current,linked,active,safe,navigate:async(entry,sites)=>{
      if(!active())throw Error('The chart changed. Reopen Complex contacts.')
      if(current()?.preview)throw Error('Finish the current preview before switching structures.')
      const doc=entry.doc||docs.find(d=>!d.preview&&!d.cursor&&d.input.text===entry.text)
      dialog.close()
      split.showDesigner()
      if(doc)await act('tab',docs.indexOf(doc))
      else await opened({name:entry.name,source:entry.source,text:entry.text,ext:'.pdb'})
      if(doc?current()!==doc:current().input.text!==entry.text)throw Error('Reopen the original structure.')
      await act('highlightSites',{sites})
      view.focus(undefined,sites)
    }})
  }
  async function timeline(selection={}){
    const p=patient,panel=popup('Observation timeline'),epoch=dialogVersion
    const active=()=>dialog.open&&panel.isConnected&&patient===p&&dialogVersion===epoch
    const guard=()=>{if(!active())throw Error('The chart changed. Reopen the timeline.')}
    return timePanel({panel,chart:p,io,active,safe,selection,onImport:imports,onSave:async(timeLinks,selected)=>{
      guard()
      await save({...p,timeLinks})
      await timeline({selected})
    },onNavigate:async(action,data)=>{
      guard()
      if(current()?.preview)throw Error('Finish the active preview first.')
      dialog.close()
      split.showDesigner()
      await act(action,data)
    }})
  }
  async function antibodiesForChart(selected){
    const p=patient,panel=popup('Paired antibody sequences'),epoch=dialogVersion
    const active=()=>dialog.open&&panel.isConnected&&patient===p&&dialogVersion===epoch
    const guard=()=>{
      if(!active())throw Error('The chart changed. Reopen the pair.')
      if(current()?.preview)throw Error('Finish the current preview before switching structures.')
    }
    return antibodyPanel({panel,chart:p,io,selected,readOnly:!!p.demo||!!studies().length,active,safe,
      onNew:newChart,
      onSave:async (antibodies,id)=>{
        if(!active())throw Error('The chart changed. Reopen the pair.')
        await save({...p,antibodies})
        if(mode!=='paired')setMode('data')
        await antibodiesForChart(id)
      },
      onReview:async pair=>{
        guard()
        dialog.close()
        split.showDesigner()
        await act('antibodyLibrary',{pair})
      },
      onBrowse:async ()=>{
        guard()
        const {browseProject}=await import('./task-editor.js')
        if(!active())return
        const file=await publicTemplates(io,browseProject)
        if(!file||!active())return
        guard()
        split.showDesigner()
        await opened(file)
      }
    })
  }
  function peptide(){
    const area=popup('Open peptide in Designer'),seq=el('textarea')
    seq.placeholder='One-letter peptide sequence'
    seq.setAttribute('aria-label',seq.placeholder)
    area.append(el('p','Creates an idealized, extended peptide in a new tab. Sequence and structure will be part of the Designer workspace.'),seq,action('Create model',async()=>{
      if(current().preview)throw Error('Finish the current preview before adding a peptide.')
      await act('new',{name:'Peptide',sequence:seq.value,shape:'extended'})
      const d=current(),item={entryId:d.entryId,sequence:d.input.sequence}
      await save({...patient,peptides:[...(patient.peptides||[]),item]})
    },'primary'))
  }
  async function models(s){
    if(current()?.preview)throw Error('Finish the current preview before switching structures.')
    selected=s.id
    if(mode!=='paired'){list(-1);showMap()}
    const p=patient,{gene}=s
    const variants=[...new Set(p.sites.filter(r=>r.gene===gene&&r.mutation&&r.mutation!=='—').map(r=>r.mutation))]
    if(s.mutation&&s.mutation!=='—'&&!variants.includes(s.mutation))variants.push(s.mutation)
    const {browseProject}=await import('./task-editor.js')
    const choice=await browseProject(io,current(),{archive:true,query:gene,filters:{field:'gene',limit:'human'},
      defer:!patient.demo&&!studies().length,chart:{gene,variants,change:s.mutation||(variants.length===1?variants[0]:'')}})
    if(!choice||patient!==p)return
    if(choice.fold)return variantModel(gene,choice.change)
    const {file,hit,change}=choice
    if(current()?.preview)throw Error('Finish the current mutation preview first.')
    split.showDesigner()
    await opened(file)
    const doc=current()
    const m=classify(hit,gene,change)
    if(!m.target.length){status('Opened '+hit.code+' separately. The target gene could not be verified.');return}
    const link={gene,mutation:change,code:hit.code,entryId:doc.entryId,id:s.id}
    await save({...patient,models:[...(patient.models||[]),link]})
    if(!change||change==='—')return
    const matches=matchingSites(file.text,doc,m,change,s.accession)
    if(!matches.length){status('Opened '+hit.code+' · No verified number match for '+change+(s.accession?' on '+s.accession:'')+'.');return}
    await act('highlightSites',{sites:matches.map(r=>r.ri)})
    view.focus()
    const menu=popup('Check '+change+' in '+hit.code)
    menu.append(el('p','Candidate positions use '+(s.accession?'accession '+s.accession+', ':'')+'matching chain, residue and UniProt DBREF endpoints. Verify isoform and sequence numbering before editing.'))
    for(const r of matches)menu.append(action(r.label+' · '+(r.letter===r.to?'Focus deposited residue':'Preview '+change),async()=>{
      await act('select',r.ri);view.focus(r.ri)
      if(r.letter!==r.to)await act('preview',{letter:r.to,rotamer:0})
      dialog.close()
    }))
  }
  function locatePair(s){
    const chart=patient,pane=popup(s.gene+' '+s.mutation+' · '+s.accession)
    pane.append(el('p','Check the reference, isoform and chain before focusing a candidate residue. PDB reference endpoints alone cannot confirm the internal numbering.'))
    let count=0
    for(const doc of docs){
      for(const c of localCandidates(doc,s,chart)){
        const model=doc.model
        const link=action(doc.name+' · '+c.label+' · '+c.origin,async()=>{
          if(chart!==patient||doc.model!==model||doc.preview||!docs.includes(doc))throw Error('Entry changed. Review the candidate again.')
          dialog.close();split.showDesigner()
          await act('tab',docs.indexOf(doc))
          await act('highlightSites',{sites:[c.ri]})
          view.focus(c.ri)
          $('pcPairLocate')?.focus({preventScroll:true})
        },'outline')
        link.classList.add('pcPairCandidate')
        pane.append(link);count++
      }
    }
    if(!count)pane.append(el('p','No unedited open model has a matching UniProt accession and residue. Open a corresponding PDB structure or reviewed variant model, then try again.'))
    pane.append(action('Browse PDB…',()=>{dialog.close();return models(s)}))
  }
  async function variantModel(gene,change){
    const pane=popup('Model '+gene+' · '+change)
    const msg=el('p','Checking the reviewed human reference from UniProt…')
    const token=dialogVersion
    pane.append(msg)
    const refs=await io.pdbArchive({action:'reference',gene})
    if(!dialog.open||token!==dialogVersion)return
    if(!refs.length)throw Error('No reviewed human reference found. Check the symbol.')
    const access=el('select'),model=el('select'),detail=el('p'),limit=el('p')
    for(const r of refs)access.append(new Option(r.accession+' · '+r.gene+' · '+r.sequence.length+' aa',r.accession))
    for(const name of ['AlphaFold DB + OpenMM','ColabFold single sequence'])model.append(new Option(name,name))
    access.setAttribute('aria-label','UniProt reference')
    model.setAttribute('aria-label','Prediction method')
    model.id='pcModelMethod'
    msg.textContent='Check the canonical sequence, isoform and residue numbering before submitting.'
    const request=action('Queue on local CPU',async()=>{
      const ref=refs[access.selectedIndex]
      const protein=await hashText(ref.sequence)
      if(!dialog.open||token!==dialogVersion)return
      request.disabled=true
      const params={method:model.value,accession:ref.accession,change,digest:protein}
      const ticket={gene,...params}
      const chart=patient
      pane.inert=true
      try{
        const result=await io.compute('request',{action:'submit',kind:'design_variant_fold',params,
          target:'local',hold:false,name:params.accession+' '+change+' · variant model'})
        ticket.id=result.id
        if(patient!==chart)throw Error('Model queued. Check Compute Scheduler for '+result.id+'.')
        await save({...chart,foldJobs:[...(chart.foldJobs||[]),ticket]})
        setMode('data')
        status('Queued '+gene+' '+change+' · Open the modeling ticket to check progress.')
      }finally{pane.inert=false;if(!ticket.id)request.disabled=false}
    },'primary')
    request.id='pcSubmitModel'
    function check(){
      const r=refs[access.selectedIndex],pos=Number(change.slice(1,-1)),actual=r.sequence[pos-1]
      detail.textContent=r.name+' · '+r.accession+' · '+(actual||'Missing')+' at '+pos
      const valid=actual===change[0]&&change.at(-1)!==actual
      const fresh=model.selectedIndex===1
      request.disabled=!valid||r.sequence.length>(fresh?600:1600)
      limit.textContent=!valid?'Reference mismatch. Check the transcript and numbering.':request.disabled?'Sequence exceeds the selected method’s local limit.':fresh?
        'New single-sequence AlphaFold2 prediction on CPU. Requires a preinstalled colabfold_batch environment and weights. No remote MSA. Long runs can require considerable RAM.':
        'Use an AlphaFold DB v6 reference. Build the substitution and minimize nearby side-chain geometry with OpenMM while the backbone stays fixed. This cannot predict a new fold.'
    }
    model.onchange=access.onchange=check
    pane.append(row(access,model),detail,limit,el('small','The job stores accession and change in Scheduler. Only the public reference ID is used for model downloads. These models do not establish stability, binding or clinical effects.'),request)
    check()
  }
  async function foldResult(ticket){
    const pane=popup(ticket.accession+' · '+ticket.change)
    const msg=el('p','Checking Compute Scheduler…')
    pane.append(msg)
    const epoch=dialogVersion
    const poll=async()=>{
      if(!dialog.open||dialogVersion!==epoch)return
      const result=await io.compute('request',{action:'foldResult',id:ticket.id})
      if(!dialog.open||dialogVersion!==epoch)return
      msg.textContent=[result.state,Number.isFinite(result.progress)?Math.round(result.progress)+'%':'',result.message].filter(Boolean).join(' · ')
      if(!result.report){
        if(!['Cancelled','Failed','Interrupted'].includes(result.state))setTimeout(safe(poll),5000)
        return
      }
      const data=result.report
      if(['accession','change','method','digest'].some(k=>data.params[k]!==ticket[k]))throw Error('Job inputs changed. Do not link this model to the selected finding.')
      pane.append(el('p',data.method),el('p',data.caveat),el('small',data.source))
      if(Number.isFinite(data.templateSitePLDDT))pane.append(el('p','Reference site pLDDT '+data.templateSitePLDDT.toFixed(1)))
      pane.append(action('Open model in Designer',async()=>{
        if(current()?.preview)throw Error('Finish the active mutation preview first.')
        const i=docs.findIndex(d=>d.entryId===ticket.entryId)
        split.showDesigner()
        if(i>=0)await act('tab',i)
        else{
          await opened({name:ticket.accession+' '+ticket.change+' · model',ext:'.pdb',text:result.text,source:ticket.method+' · predicted'})
          const entryId=current().entryId
          await save({...patient,foldJobs:patient.foldJobs.map(t=>t.id===ticket.id?{...t,entryId}:t)})
        }
        dialog.close()
        const ri=current().model.residues.findIndex(r=>r.chain==='A'&&+r.number===Number(ticket.change.slice(1,-1))&&r.letter===ticket.change.at(-1))
        if(ri>=0){await act('select',ri);view.focus(ri)}
      },'primary'))
    }
    await poll()
  }
  function seriesMenu(info){
    const pick=el('select')
    pick.id='pcSeries'
    pick.setAttribute('aria-label','Image series')
    pick.append(new Option(training?'Reference · phantom':'Reference',''))
    for(const item of images)pick.append(new Option(item.label,item.series))
    pick.value=activeSeries
    pick.onchange=safe(async()=>{
      const key=pick.value,chart=patient,token=loading
      pick.disabled=true
      if(key)status('Loading image series…')
      try{
        const volume=key?training?.[key]||await call('series',{id:chart.id,series:key}):null
        if(token!==loading||chart!==patient||!pick.isConnected||mode!=='image')return
        activeSeries=key;secondary=volume
        draw()
        $('pcSeries').focus({preventScroll:true})
      }finally{pick.disabled=false;pick.value=activeSeries}
    })
    info.append(pick)
    if(!activeSeries){
      if(!training&&images.length<7){
        const add=action('Add series',imports,'outline')
        add.id='pcAddSeries'
        info.append(add)
      }
      return
    }
    const msg=el('small',projection.warning||'Registration confirmed · '+mapped.size+' mapped')
    msg.id='pcFrameState';msg.setAttribute('role','status')
    msg.dataset.state=projection.warning?'warning':'ok'
    const review=action('Review registration',reviewSeries,'outline')
    review.id='pcReviewSeries'
    info.append(msg,review)
  }
  function reviewSeries(){
    const key=activeSeries,chart=patient,ref=training?.primary||scan
    const {review:r,approved}=projection
    const pane=popup('Series registration')
    const label=images.find(i=>i.series===key).label
    const number=x=>String(Number(x.toFixed(4)))
    const format=m=>[0,4,8].map(i=>m.slice(i,i+4).map(v=>number(v).padStart(9)).join(' ')).join('\n')
    const frame=(name,image)=>{
      const f=image.frame
      return name+' · '+image.dims.join(' × ')+'\n'+(f?.mm?spaces[f.code]+' · '+f.form+' · voxel to mm\n'+format(f.mm):f?.issue||'No transform saved')
    }
    const lead=el('div',null,'pcRegLead')
    lead.dataset.valid=String(r.ok)
    lead.append(el('b',!r.ok?'Incompatible coordinate frames':approved?'Registration confirmed':'Registration needs confirmation'),
      el('div',r.ok?'Reference → '+label+' · '+r.inside.length+' locations in view · '+r.outside.length+' outside':
        r.message+' Sample markers stay on the reference scan.'))
    pane.append(lead)
    const details=el('details')
    details.append(el('summary','Inspect coordinate frames'),el('pre',frame('Reference',ref)+'\n\n'+frame(label,secondary)))
    if(!r.ok){
      details.open=true
      pane.append(details,el('p','Use an externally registered image with an unambiguous NIfTI transform in the same frame. Equal image dimensions alone cannot establish alignment.'))
      return
    }
    details.lastChild.textContent+='\n\nReference → comparison voxels\n'+format(r.matrix)
    const points=el('div',null,'pcRegisteredSites'),table=el('table')
    const headings=el('tr')
    for(const label of ['Sample','Reference voxel','Comparison voxel'])headings.append(el('th',label))
    const head=el('thead'),body=el('tbody')
    head.append(headings)
    table.append(head,body)
    points.append(table)
    if(r.inside.length+r.outside.length){
      for(const [i,{site,from,to}] of [...r.outside,...r.inside].slice(0,100).entries()){
        const line=el('tr'),x=to.map(v=>number(v)).join(', ')
        line.append(el('td',[site.label,site.gene].join(' · ')),el('td',from.join(', ')),el('td',i<r.outside.length?'Outside · '+x:x))
        body.append(line)
      }
      pane.append(points,el('small','Zero-based voxel centers. Up to 100 findings, outside locations first. Only in-bounds locations appear on the comparison scan.'))
    }
    pane.append(details,el('div',training?'The comparison is a reindexed copy of the training phantom. Verify that X reverses while Y and Z stay fixed.':
      'Header checks cover geometry only. Confirm the same subject and anatomical registration independently, including patient motion. The original scans and biopsy coordinates stay unchanged.'))
    const check=el('input'),confirmation=el('label',null,'pcConfirmFrames')
    check.type='checkbox';check.id='pcConfirmFrame'
    confirmation.append(check,el('span','I verified that both scans share the same registered anatomy.'))
    const apply=action(approved?'Stop sharing sites':'Show sites on this series',async()=>{
      if(chart!==patient||key!==activeSeries||(!approved&&!check.checked))throw Error('Review this series again.')
      const frameChecks={...patient.frameChecks}
      if(approved)delete frameChecks[key]
      else frameChecks[key]={fingerprint:r.fingerprint,when:new Date().toISOString()}
      await save({...patient,frameChecks})
      $('pcReviewSeries')?.focus({preventScroll:true})
    },approved?'outline':'primary')
    apply.id='pcApplyFrame'
    if(!approved){
      apply.disabled=true
      check.onchange=()=>{apply.disabled=!check.checked}
      pane.append(confirmation)
    }else pane.append(el('small','Confirmed '+new Date(chart.frameChecks[key].when).toLocaleString()))
    pane.append(apply)
  }
  function newChart(){
    const a=popup('New research chart'),code=el('input')
    code.placeholder='De-identified patient code';code.maxLength=64;code.id='pcCode'
    code.setAttribute('aria-label',code.placeholder)
    a.append(el('p','Local research use only. Keep identifiers and protected health information out of this device database. It does not provide clinical record security or diagnostic interpretation.'),
      code,action('Create chart',async()=>{
        const id=code.value.trim()
        if(!id||[...choose.options].some(o=>o.text.split(' · ')[0].toLowerCase()===id.toLowerCase()))throw Error('Enter a new, unique code.')
        await save(blank(id))
        setMode('data')
      },'primary'))
    code.focus()
  }
  function notes(){
    const a=popup(patient.code+' · Chart notes'),field=el('textarea')
    field.value=patient.note||''
    field.maxLength=12000;field.setAttribute('aria-label','Research notes')
    a.append(el('p',patient.notes),field,action('Save notes',()=>save({...patient,note:field.value}),'primary'))
    for(const l of patient.labs)a.append(el('small',[l.date,l.test,l.value,l.unit].filter(Boolean).join(' · ')))
  }
  function imports(){
    const a=popup('Import data'),p=patient
    a.append(action('Paired antibody sequences…',()=>antibodiesForChart(),'outline'))
    if(p.demo||studies().length)a.append(el('p','Examples keep their original data. Create a separate local chart to load your files.'),btn('New chart',newChart,'primary'))
    else{
      const table=el('input'),image=el('input')
      table.type=image.type='file';table.accept='.csv,.tsv,.vcf';image.accept='.nii,.gz'
      table.id='pcTable';image.id='pcVolume'
      table.setAttribute('aria-label','Molecular or lab table');image.setAttribute('aria-label','NIfTI image')
      a.append(el('h4',scan?'Add a comparison scan':'Reference scan · NIfTI'),
        el('div',scan?'Use another 3D .nii or .nii.gz for this chart. Sample locations stay hidden until you review its registration.':
          'Load a 3D .nii or .nii.gz before adding mapped biopsies. The first series sets the reference grid.'))
      const label=el('input')
      if(scan){
        label.id='pcSeriesLabel';label.maxLength=48
        label.placeholder='De-identified series label, e.g. T2 follow-up'
        label.setAttribute('aria-label','Series label')
        a.append(label)
      }
      const submit=action(scan?'Add series':'Load image',async()=>{
        const f=image.files[0]
        if(!f)throw Error('Choose a volume first.')
        if(scan&&!label.value.trim())throw Error('Enter a de-identified series label.')
        submit.disabled=true
        submit.textContent='Loading…'
        try{
          const vol=await loadPatientScan(f)
          if(p!==patient||!a.isConnected||!dialog.open)return
          if(scan){
            if(writing||$('pcBody').inert)throw Error('Wait for the current chart operation.')
            writing=true
            try{
              const entry=await call('addSeries',{id:p.id,rev,scan:vol,label:label.value.trim()})
              rev=entry.rev;images.push(entry)
              activeSeries=entry.series;secondary=vol
              if(a.isConnected&&dialog.open)dialog.close()
            }finally{writing=false}
          }else await save({...p,hasScan:true},vol)
          setMode('image')
          $('pcReviewSeries')?.focus()
        }finally{submit.disabled=false;submit.textContent=label.isConnected?'Add series':'Load image'}
      })
      submit.id='pcLoadScan'
      a.append(row(image,submit))
      const specimen=el('input'),date=el('input')
      specimen.placeholder='Specimen code (optional)';specimen.id='pcSpecimen';specimen.maxLength=48
      specimen.setAttribute('aria-label','Specimen code')
      date.type='date';date.id='pcCollectionDate';date.setAttribute('aria-label','Collection date')
      a.append(el('h4','Append results · CSV, TSV or VCF'),
        el('p','Lab columns — test, value, unit, date. RNA or variant columns — gene, mutation, log2fc, label, x, y, z. Omit unused columns. For absolute expression use value and unit.'),
        el('p','To compare specimens, include specimen and date (YYYY-MM-DD) or set file defaults below. Optional fields include assay, depth (read count), alt_depth and accession (UniProt). For a mapped specimen, uncertainty_mm records the reported location uncertainty. Use de-identified labels.'),
        row(specimen,date),
        el('p','Registered biopsies use the reference image fractions x, y, z from 0 (first voxel) to 1 (last voxel). Switch to Reference before adding spatial rows. VCF reads GENE and HGVSp in INFO.'),
        row(table,action('Append rows',async()=>{
          const f=table.files[0]
          if(!f||f.size>5e6)throw Error('Choose a file up to 5 MB.')
          const data=parseRows(await f.text(),!!scan,{specimen:specimen.value,date:date.value})
          if(activeSeries&&data.sites.some(hasPoint))throw Error('Switch to the reference series before adding biopsy coordinates.')
          if(p!==patient||!a.isConnected||!dialog.open)return
          if(data.sites.length+p.sites.length>60000)throw Error('Limit charts to 60,000 molecular findings.')
          await save({...p,sites:p.sites.concat(data.sites),labs:p.labs.concat(data.labs)})
        },'primary')))
    }
    if(index.projects.length){
      a.append(el('h4','Previous Investigator samples'),el('small','Copy one assay sample into a separate chart. Original projects stay unchanged.'))
      for(const project of index.projects)a.append(action(project.title,async()=>{
        const items=await call('legacy',{id:project.id})
        if(!dialog.open||!a.isConnected)return
        const panel=popup('Choose a sample')
        for(const item of items)panel.append(action(item.code+' · '+item.label,async()=>{
          const rec=sample(item)
          if(index.records.some(r=>r.code===rec.code))rec.code=rec.code.slice(0,80)+' · '+rec.id.slice(0,6)
          await save(rec)
          setMode('data')
        }))
      }))
    }
  }
  function hide(){
    if(dialog.open)dialog.close()
    pipeline?.suspend()
    root.hidden=true;resize()
    $('patientToggle').setAttribute('aria-expanded','false')
    localStorage.setItem('chartOpen','no')
    map?.destroy();map=null
  }
  async function open(){
    if(activeCampaigns)return campaigns()
    if(!root.hidden&&patient){split.showChart();return}
    if(!index)await catalog()
    root.hidden=false;resize()
    $('patientToggle').setAttribute('aria-expanded','true')
    const id=localStorage.getItem('chartId')
    if(!patient){
      try{await load([...choose.options].some(o=>o.value===id)?id:'example')}
      catch(e){hide();throw e}
    }
    else draw()
    localStorage.setItem('chartOpen','yes')
  }
  choose.onchange=safe(()=>load(choose.value))
  $('pcNotes').onclick=notes
  $('pcImage').onclick=safe(()=>chartView('image'))
  $('pcData').onclick=safe(()=>chartView('data'))
  $('pcCampaigns').onclick=safe(()=>campaigns())
  $('pcCompare').onclick=()=>{setMode('paired');$('pcPairA')?.focus({preventScroll:true})}
  $('pcNew').onclick=newChart
  $('pcImport').onclick=imports
  $('pcHide').onclick=hide
  $('pcSearch').oninput=$('pcFilter').onchange=()=>list()
  return {open,campaigns,toggle:()=>root.hidden?open():hide(),pin,pinEngineering,showDesigner:split.showDesigner}
}
