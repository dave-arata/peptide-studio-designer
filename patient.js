import {hashText} from './observation-link.js'
import {createSplit} from './patient-split.js'
import {createPatientMap,loadPatientScan} from './patient-map.js'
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
export function createClinic({io,docs,current,act,opened,view,report,notify}){
  const root=el('section'),dialog=el('dialog')
  root.id='patientDesk'
  root.hidden=true
  root.setAttribute('aria-label','Investigator patient chart')
  dialog.id='patientDialog'
  dialog.setAttribute('aria-labelledby','pcTitle')
  root.innerHTML=`
    <div id="pcHeader">
      <strong title="Investigator 0.10.0 · Designer 0.23.0">Investigator</strong>
      <label>Patient <select id="pcChoose"></select></label>
      <button id="pcNew" title="Create a local chart">+ New</button>
      <div id="pcViews" role="group" aria-label="Chart view">
        <button id="pcImage">Imaging &amp; anatomy</button>
        <button id="pcData">Proteins &amp; NGS</button>
      </div>
      <span class="flex"></span>
      <button id="pcImport">Import</button>
      <button id="pcNotes">Chart notes</button>
      <button id="pcHide" aria-label="Collapse Investigator" title="Collapse Investigator">⌃</button>
    </div>
    <div id="pcBody">
      <div id="pcSummary" class="pcScroll"></div>
      <div id="pcMapPane"><div id="pcMap"></div></div>
      <div id="pcFindings">
        <div class="pcRow"><input id="pcSearch" type="search" placeholder="Gene, site, change…" aria-label="Filter findings">
        <select id="pcFilter" aria-label="Assay"><option>All</option><option>NGS</option><option>RNA-seq</option><option>Mapped</option></select></div>
        <div id="pcList" class="pcScroll"></div>
        <small id="pcStatus" role="status"></small>
      </div>
      <div id="pcPins" class="pcScroll"></div>
    </div>
    <div id="pcResize" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Resize Investigator. Up or down to resize" title="Drag to resize · double click to reset"></div>`
  document.body.prepend(root)
  document.body.append(dialog)
  const call=io.patientCharts,choose=$('pcChoose'),handle=$('pcResize')
  let index,patient,scan,rev,selected,mode='image',map,loading=0,writing=false,dialogVersion=0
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
      localStorage.setItem('chartId',id)
      selected=p.sites.find(hasPoint)?.id
      $('pcSearch').value='';$('pcFilter').value='All'
      setMode(image||p.demo?'image':'data')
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
      if(image!==undefined||fresh)scan=image
      if(fresh){await catalog();localStorage.setItem('chartId',next.id);selected=null;$('pcSearch').value='';$('pcFilter').value='All'}
      if(dialog.open)dialog.close()
      draw()
    }finally{writing=false}
  }
  function setMode(v){
    mode=v
    $('pcBody').dataset.view=v
    $('pcImage').setAttribute('aria-pressed',v==='image')
    $('pcData').setAttribute('aria-pressed',v==='data')
    $('pcMapPane').hidden=v!=='image'
    $('pcPins').hidden=v==='image'
    draw()
  }
  function showMap(){
    if(mode!=='image'||root.hidden)return
    map??=createPatientMap($('pcMap'),{select:id=>{
      selected=id
      $('pcSearch').value='';$('pcFilter').value='All'
      list(-1)
      $('pcList').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'})
      const chosen=patient.sites.find(s=>s.id===id)
      if(chosen&&geneOK(chosen.gene))safe(models)(chosen)
    }})
    map.show({...patient,scan},selected)
  }
  function list(page=0){
    const needle=$('pcSearch').value.trim().toLowerCase(),filter=$('pcFilter').value
    const box=$('pcList')
    const items=sorted(patient.sites.filter(s=>
      (filter==='All'||(filter==='NGS'?!!s.mutation:filter==='Mapped'?hasPoint(s):valueOf(s)!=null))&&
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
      b.append(el('strong',s.gene),el('span',s.mutation||'—'),heat,el('small',[s.label,s.date].filter(Boolean).join(' · ')))
      b.title=[s.gene,s.mutation,s.label,expr(s)].filter(Boolean).join(' · ')
      b.disabled=!geneOK(s.gene)
      b.setAttribute('aria-current',s.id===selected)
      const r=row(b)
      if(hasPoint(s)){
        const go=btn('◎',()=>{selected=s.id;setMode('image');map.show({...patient,scan},selected,{locate:true});list(page)})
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
    if(!patient)return
    const p=patient,info=$('pcSummary')
    info.replaceChildren(el('h4',p.demo?'Synthetic · Research only':studies().length?'Public sample':'Local · De-identified'),el('h3',p.code),el('p',p.source))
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
      block.append(el('span',l.test),el('b',[l.value,l.unit].filter(Boolean).join(' ')),el('small',l.date))
      info.append(block)
    }
    if(p.labs.length>50)info.append(el('small','Last 50 entries · full list in Chart notes'))
    info.append(el('h4','Records'),el('small',p.sites.filter(hasPoint).length+' mapped · '+p.pins.length+' pins'))
    if(!scan&&!patient.demo)info.append(el('small','No image on file'))
    if(mode==='data'&&map){map.destroy();map=null}
    showMap();list(-1)
    const pins=$('pcPins')
    pins.replaceChildren(el('h4','Compare entries'),row(action('Align & compare',()=>act('correspondence')),action('Grid review',()=>act('gridReview'))),
      row(el('h4','Residue pins'),action('Open plots',()=>act('residuePlots'))))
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
      }))
    }
    pins.append(action('Open a sequence…',peptide))
  }
  function pointName(p){
    const r=p.site
    return (r.chain||'_')+' · '+r.name+' '+r.number+(r.icode||'')+' · '+p.quality
  }
  const fmt=n=>Number.isFinite(n)?String(+n.toFixed(3)):'Missing'
  const pointValue=p=>p.metric==='rama'?'φ '+fmt(p.values.phi)+' / ψ '+fmt(p.values.psi)+' °':p.metric+' · '+fmt(p.value)+' '+p.units
  function pointDetails(p){
    const pane=popup(pointName(p))
    pane.append(el('b',p.title+' · r'+p.revision+' · '+pointValue(p)),el('p',p.method),
      el('p',p.missing),el('p',p.chargeSource),el('p',p.context),el('small',p.structureHash))
    for(const [metric,value] of Object.entries(p.values))pane.append(row(el('span',metric),el('b',fmt(value))))
    pane.append(action('Locate in Designer',async()=>{
      const doc=docs.find(d=>d.entryId===p.entryId)
      if(!await verifyPoint(doc,p))throw Error('Open the original entry at revision '+p.revision+'. This snapshot stays available even if its source changes.')
      dialog.close()
      await act('tab',docs.indexOf(doc))
      await act('highlightSites',{sites:[p.site.ri]})
      view.focus(p.site.ri)
      await act('residuePlots',p.metric)
    },'primary'))
  }
  async function pin(p){
    const doc=current()
    if(!await verifyPoint(doc,p))throw Error('The model changed. Select the residue again.')
    await open()
    const pane=popup('Pin to '+patient.code+'?')
    pane.append(el('p',pointName(p)+' · '+pointValue(p)),el('small','Saved locally with its source revision. Switch patients first if this is the wrong chart.'))
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>resolve(false),{once:true})
      const b=action('Pin measurement',async()=>{
        await save({...patient,pins:[...patient.pins,{...p,title:doc.name}]})
        setMode('data')
        resolve(true)
      },'primary')
      b.id='pcConfirmPin'
      pane.append(b)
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
    list(-1);showMap()
    const p=patient,{gene}=s
    const variants=[...new Set(p.sites.filter(r=>r.gene===gene&&r.mutation&&r.mutation!=='—').map(r=>r.mutation))]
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
    const matches=matchingSites(file.text,doc,m,change)
    if(!matches.length){status('Opened '+hit.code+' · No verified number match for '+change+'.');return}
    await act('highlightSites',{sites:matches.map(r=>r.ri)})
    view.focus()
    const menu=popup('Check '+change+' in '+hit.code)
    menu.append(el('p','Candidate positions use matching chain, residue, and UniProt DBREF endpoints. Verify isoform and sequence numbering before editing.'))
    for(const r of matches)menu.append(action(r.label+' · '+(r.letter===r.to?'Focus deposited residue':'Preview '+change),async()=>{
      await act('select',r.ri);view.focus(r.ri)
      if(r.letter!==r.to)await act('preview',{letter:r.to,rotamer:0})
      dialog.close()
    }))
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
    if(p.demo||studies().length)a.append(el('p','Examples keep their original data. Create a separate local chart to load your files.'),btn('New chart',newChart,'primary'))
    else{
      const table=el('input'),image=el('input')
      table.type=image.type='file';table.accept='.csv,.tsv,.vcf';image.accept='.nii,.gz'
      table.id='pcTable';image.id='pcVolume'
      table.setAttribute('aria-label','Molecular or lab table');image.setAttribute('aria-label','NIfTI image')
      a.append(el('h4','MRI · NIfTI'),el('p','Single 3D .nii or .nii.gz. Saves a display preview. Add images before mapped biopsies.'))
      if(scan)a.append(el('small','Scan attached. To avoid mixing coordinates, use a new chart for a different image.'))
      else a.append(row(image,action('Load image',async()=>{
        const f=image.files[0]
        if(!f)throw Error('Choose a volume first.')
        const vol=await loadPatientScan(f)
        if(p!==patient||!a.isConnected||!dialog.open)return
        await save({...p,hasScan:true},vol)
        setMode('image')
      })))
      a.append(el('h4','Append results · CSV, TSV or VCF'),
        el('p','Lab columns — test, value, unit, date. RNA or variant columns — gene, mutation, log2fc, label, x, y, z. Omit unused columns. For absolute expression use value and unit.'),
        el('p','For registered biopsies only, use native image fractions x, y, z from 0 (first voxel) to 1 (last voxel). VCF reads sites with simple GENE and HGVSp fields in INFO. Genotype calls are not interpreted.'),
        row(table,action('Append rows',async()=>{
          const f=table.files[0]
          if(!f||f.size>5e6)throw Error('Choose a file up to 5 MB.')
          const data=parseRows(await f.text(),!!scan)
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
    root.hidden=true;resize()
    $('patientToggle').setAttribute('aria-expanded','false')
    localStorage.setItem('chartOpen','no')
    map?.destroy();map=null
  }
  async function open(){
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
  $('pcImage').onclick=()=>setMode('image')
  $('pcData').onclick=()=>setMode('data')
  $('pcNew').onclick=newChart
  $('pcImport').onclick=imports
  $('pcHide').onclick=hide
  $('pcSearch').oninput=$('pcFilter').onchange=()=>list()
  return {open,toggle:()=>root.hidden?open():hide(),pin,showDesigner:split.showDesigner}
}
