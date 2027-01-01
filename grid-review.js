import {isWater,maxReportBytes,windowSize} from './grid-review-model.js'
import {kinds,priority} from './scaffold-model.js'
import {selectedSites} from './bookmarks.js'

const labels={hit:'Matched',miss:'Missed',falseMatch:'False match',clear:'No contact',missing:'No atoms',excluded:'Excluded',unscored:'Unscored'}
const site=a=>(a.chain||'–')+' '+a.residue+' '+a.number+a.icode+' · '+a.atom+(a.altloc?' / '+a.altloc:'')
const coordinates=p=>p.join(', ')
const markup=`
<header>
  <h2 id="grTitle">Easy-Scaffold <span>· Contact review</span></h2>
  <span class="flex"></span>
  <button id="grOpen" class="outline" title="Recalculate a saved JSON report against the chosen entry">Reopen report</button>
  <input hidden type="file" accept=".json" id="grFile" aria-label="Contact report">
  <button id="grSave" class="outline" disabled>Save report</button>
  <button id="grDone">Done</button>
</header>
<div id="grControls">
  <label>Structure<select id="grEntry"></select></label>
  <label>Known partner<select id="grPartner"></select></label>
  <label>Regions<select id="grMode"><option value="observed">Observed boxes</option><option value="sketch">Project sketch</option></select></label>
  <label id="grWindowLabel" title="Positions in partner order, excluding water">Partner sites<select id="grWindow"></select></label>
  <label>Cutoff (Å)<input id="grCutoff" type="number" value="4" min="1" max="10" step="0.1" required></label>
  <button id="grEdit" class="outline" hidden>Edit sketch</button>
  <button id="grRun" class="primary">Compare grids</button><button hidden id="grStop" class="outline">Stop</button>
</div>
<div id="grHint"></div>
<div id="grBlank">
  <h3>Which contacts survive a change in grid size?</h3>
  <p>Choose a chain or selected residues from one structure. The remaining atoms form the fixed reference. Each grid uses the same regions and seed.</p>
  <p>For a known interface, try D1.3 Fab with chain Y as the partner. For a single chain, select a smaller group in Designer first.</p>
</div>
<div id="grResults" hidden>
  <div id="grSummary"></div>
  <div id="grGrids" aria-label="Grid comparisons" role="group"></div>
  <div id="grReview">
    <div id="grList">
      <div id="grFilter"><strong id="grHeading"></strong><span class="flex"></span>
        <select aria-label="Region" id="grRegion"></select>
        <select aria-label="Outcome" id="grOutcome"><option value="all">All outcomes</option><option value="errors">Missed &amp; false</option></select>
      </div>
      <div id="grScroll">
        <table aria-label="Region and reference contacts"><thead><tr><th>Region</th><th>Partner</th><th>Reference</th><th>Å</th><th>Outcome</th></tr></thead><tbody id="grRows"></tbody></table>
        <p id="grEmpty"></p>
      </div>
      <div id="grPager"><span id="grCount" class="flex"></span><button id="grPrev">Previous</button><button id="grNext">Next</button></div>
    </div>
    <div id="grDetail" aria-label="Source atoms" role="region" aria-live="polite">
      <h3 id="grSite"></h3><p id="grPlacement"></p>
      <div id="grAtoms">
        <div id="grDistance"></div>
        <div id="grSource"></div>
        <button class="outline" id="grShow">Show pair in Designer</button>
      </div>
      <p id="grReason"></p>
    </div>
  </div>
</div>
<div id="grFoot">
  <span id="grStatus" class="flex" role="status"></span>
  <button id="grMethods" aria-expanded="false" aria-controls="grExplanation">How contacts are counted</button>
</div>
<div id="grExplanation" hidden>
  <p>A measurement is the closest pair of occupied, non-water heavy atoms between one region and one reference residue. Shared atoms and the major alternate are used. A distance at or below the cutoff counts once, before rounding. Overlapping regions count separately. Covalent neighbors can contribute.</p>
  <p>The best layout predicts a contact where a target block shares a face with a reference cell. The nearest atom to the cell center sets its residue. Connector blocks are ignored. A missed contact lacks a predicted face. A false match lacks an atomic contact.</p>
  <p>Unplaced targets can miss contacts. Failed searches, exclusions and targets without observed atoms are unscored. When neither method finds a contact, the nearest pair is shown for context. Geometry alone cannot establish binding.</p>
  <p>Reports include atom identifiers, distances, region bounds and grid cells. Save the matching Designer project to reopen the source atoms. Patient records stay outside the report.</p>
</div>`

function element(tag,text,cls){
  const e=document.createElement(tag)
  if(text!=null)e.textContent=text
  if(cls)e.className=cls
  return e
}

export async function openGridReview({docs,current,act,io,view,clinic},initial){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  if(current()?.preview)throw Error('Apply or cancel the mutation preview first.')
  if(!document.getElementById('grStyle')){
    const link=document.createElement('link')
    Object.assign(link,{id:'grStyle',rel:'stylesheet',href:new URL('./grid-review.css',import.meta.url).href})
    document.head.append(link)
  }
  const dialog=element('dialog')
  dialog.id='gridReview'
  dialog.setAttribute('aria-labelledby','grTitle')
  dialog.innerHTML=markup
  const $=id=>dialog.querySelector('#gr'+id)
  const set=(id,value)=>$(id).textContent=value
  const status=(message,error=false)=>{
    set('Status',message)
    $('Status').classList.toggle('grError',error)
  }
  const doc=()=>docs.find(d=>d.entryId===$('Entry').value)
  let worker,timer,report,text,source,gridIndex=0,page=0,chosen,partners=[]
  const pageSize=60
  function invalidate(){
    report=text=chosen=source=null
    $('Results').hidden=$('Save').disabled=true
    $('Blank').hidden=false
    status('Reports reopen against the selected entry and revision. Keep the matching Designer project.')
  }
  function settings(params){
    invalidate()
    const d=doc()
    const selected=selectedSites(d.options).filter(i=>d.model.residues[i]&&!isWater(d.model.residues[i]))
    const counts=new Map()
    for(const r of d.model.residues)if(!isWater(r))counts.set(r.chain,1+(counts.get(r.chain)||0))
    partners=[]
    if(counts.size>1)for(const [chain,n] of counts)partners.push({value:{chain},label:'Chain '+(chain||'–')+' · '+n,count:n})
    if(selected.length&&selected.length<=64)partners.push({value:{sites:selected},label:'Selection · '+selected.length,count:selected.length})
    if(params?.partner?.sites&&!partners.some(p=>JSON.stringify(p.value)===JSON.stringify(params.partner))){
      const {sites}=params.partner
      partners.push({value:{sites},label:'Saved sites · '+sites.length,count:sites.length})
    }
    $('Partner').replaceChildren(...partners.map((p,i)=>new Option(p.label,i)))
    if(!partners.length)$('Partner').add(new Option('Select 1–64 sites',''))
    if(partners.length)$('Partner').value=params?.partner?partners.findIndex(p=>JSON.stringify(p.value)===JSON.stringify(params.partner)):Math.max(0,counts.size-1)
    $('Mode').value=params?.mode||'observed'
    if(params)$('Cutoff').value=params.cutoff
    windowOptions()
    if(params?.start!=null)$('Window').value=params.start
  }
  function windowOptions(){
    invalidate()
    const count=partners[+$('Partner').value]?.count||0
    const sketch=$('Mode').value==='sketch'
    $('WindowLabel').hidden=sketch
    $('Edit').hidden=!sketch
    $('Window').replaceChildren()
    for(let start=0;start<count;start+=windowSize)
      $('Window').add(new Option((start+1)+'–'+Math.min(count,start+windowSize),start))
    $('Run').disabled=!count
    set('Hint',sketch?
      'Use this revision’s sketch and seed. Each region samples observed partner atoms inside its shape and tolerance. Empty regions stay unscored.':
      'Each box encloses one observed residue. Site ranges follow partner order. The layout search excludes the entire partner and leaves source coordinates unchanged.')
  }
  function showDetail(row){
    chosen=row
    const {region:index,placement,reason,pair}=row
    const {box,atoms}=report.support[index]
    const grid=report.grids[gridIndex]
    const kind=report.settings.mode==='observed'?'Observed residue':box.amino||kinds[box.kind][0]
    set('Site','Region '+(index+1)+(box?' · '+kind+' · '+priority(box):' · No observed box'))
    $('Detail').scrollTop=0
    set('Placement',box?'Min ('+coordinates(box.min)+') Å · '+box.size.join(' × ')+' Å · '+atoms+' partner atoms'+
      (placement?' · placed at cell ('+coordinates(placement.cell)+')':''):'No occupied heavy atoms at this site.')
    $('Atoms').hidden=!pair
    if(pair){
      set('Distance',pair.distance.toFixed(3)+' Å · '+labels[pair.outcome])
      $('Distance').className='gr-'+pair.outcome
      $('Source').replaceChildren()
      for(const [label,a] of [['Partner',pair.partner],['Reference',pair.reference]]){
        const atom=source.model.atoms[a.index]
        $('Source').append(element('small',label+' · serial '+(a.serial??'–')+' · index '+a.index),
          element('strong',site(a)),element('code',[atom.x,atom.y,atom.z].map(v=>v.toFixed(3)).join('  ')+' Å'))
      }
    }
    set('Reason',grid.unavailable||reason||(row.outcome==='excluded'?'Reserved space. No contact test.':row.outcome==='missing'?
      'No partner atom lies in this region. The contact count is unknown.':pair?.face?
        'At '+grid.grid+' Å, cell ('+coordinates(pair.face.cell)+') shares a face with ('+coordinates(pair.face.neighbor)+'), assigned to '+site(pair.face.owner)+' (index '+pair.face.owner.index+').':
        'No target face touches a cell assigned to this reference residue.'))
  }
  function rows(){
    const grid=report.grids[gridIndex]
    const outcome=$('Outcome').value,ri=+$('Region').value
    const all=(grid.results||[]).flatMap(r=>{
      if(ri>=0&&r.region!==ri)return []
      return r.pairs.length?r.pairs.map(pair=>({...r,pair,outcome:pair.outcome})):[{...r,outcome:report.support[r.region].status}]
    }).filter(r=>outcome==='all'||r.outcome===outcome||outcome==='errors'&&['miss','falseMatch'].includes(r.outcome))
    const start=page*pageSize,shown=all.slice(start,start+pageSize)
    set('Heading',grid.grid+' Å grid')
    set('Count',all.length?(start+1)+'–'+(start+shown.length)+' of '+all.length+' records':'No records')
    $('Prev').disabled=!page
    $('Next').disabled=start+shown.length>=all.length
    $('Rows').replaceChildren()
    $('Scroll').scrollTop=0
    set('Empty',grid.unavailable||'No records match this filter.')
    $('Empty').hidden=!!shown.length
    $('Detail').hidden=!shown.length
    chosen=null
    let last
    for(const row of shown){
      const {pair,outcome}=row
      const tr=element('tr'),button=element('button',String(row.region+1)),cell=element('td')
      cell.append(button)
      const r=source.model.residues[report.support[row.region].ri]
      const partner=pair?site(pair.partner):r?(r.chain||'–')+' '+r.name+' '+r.number+(r.icode||''):'–'
      tr.append(cell,element('td',partner),element('td',pair?site(pair.reference):'–'),
        element('td',pair?pair.distance.toFixed(3):'–'),element('td',labels[outcome],'gr-'+outcome))
      button.setAttribute('aria-label','Inspect region '+(row.region+1)+' '+labels[outcome]+(pair?' '+site(pair.partner)+' and '+site(pair.reference):''))
      tr.onclick=()=>{
        last?.setAttribute('aria-pressed','false')
        last=button
        button.setAttribute('aria-pressed','true')
        showDetail(row)
      }
      $('Rows').append(tr)
      if(!chosen)tr.onclick()
    }
  }
  function selectGrid(index){
    gridIndex=index
    Array.from($('Grids').children).forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i)))
    page=0
    rows()
  }
  function draw(){
    $('Results').hidden=false
    $('Blank').hidden=true
    $('Save').disabled=false
    $('Outcome').value='all'
    $('Region').replaceChildren(new Option('All regions',-1),...report.support.map((r,i)=>new Option('Region '+(i+1),i)))
    const measured=report.support.filter(s=>s.status==='measured').length
    const prefix=measured?report.contacts+' atomic contacts':'No partner atoms in target regions'
    set('Summary',prefix+' · '+measured+' / '+report.support.length+' regions measured · '+report.referenceAtoms.toLocaleString()+' reference atoms · seed '+report.seed)
    $('Grids').replaceChildren()
    const max=Math.max(1,...report.grids.map(g=>(report.contacts??0)+(g.totals?.falseMatch||0)))
    for(const [index,g] of report.grids.entries()){
      const button=element('button'),top=element('span'),bar=element('span',null,'grBar'),legend=element('span',null,'grLegend')
      top.append(element('strong',g.grid+' Å'),element('small',g.totals?g.placed+' / '+g.targets+' placed':'Unavailable'))
      if(g.totals&&measured){
        for(const key of ['hit','miss','falseMatch']){
          const segment=element('i',null,'gr-'+key)
          segment.style.width=(100*g.totals[key]/max)+'%'
          bar.append(segment)
          legend.append(element('span',g.totals[key]+' '+({hit:'matched',miss:'missed',falseMatch:'false'})[key],'gr-'+key))
        }
      }else legend.textContent=g.unavailable?'Search unavailable':'No measured regions'
      button.append(top,bar,legend)
      button.onclick=()=>selectGrid(index)
      $('Grids').append(button)
    }
    selectGrid(Math.max(0,report.grids.findIndex(g=>g.totals)))
  }
  function finish(message,error=false){
    clearTimeout(timer)
    worker?.terminate()
    worker=null
    for(const el of $('Controls').querySelectorAll('select,input'))el.disabled=false
    $('Stop').hidden=true
    $('Run').hidden=$('Open').disabled=$('Edit').disabled=false
    if(message)status(message,error)
  }
  function compare(replay){
    if(worker)return
    const d=doc()
    if(!d||d.preview)return status('Choose a saved revision without a preview.',true)
    if(!replay&&!$('Cutoff').reportValidity())return
    invalidate()
    const {model,cursor:revision,entryId}=d
    const params={partner:partners[+$('Partner').value]?.value,mode:$('Mode').value,start:+$('Window').value,cutoff:+$('Cutoff').value}
    const input={model:{atoms:model.atoms,residues:model.residues},revision,entryId,params,
      sketches:replay||params.mode==='sketch'?d.sketch:undefined}
    for(const el of $('Controls').querySelectorAll('select,input'))el.disabled=true
    $('Stop').hidden=false
    $('Run').hidden=$('Open').disabled=$('Edit').disabled=true
    status('Identifying occupied heavy atoms…')
    try{
      worker=new Worker(new URL('./grid-review-worker.js',import.meta.url),{type:'module'})
      timer=setTimeout(()=>finish('Comparison stopped after 30 seconds. Use fewer regions.',true),30000)
      worker.onerror=()=>finish('Unable to load the comparison worker.',true)
      worker.onmessage=({data})=>{
        if(data.error)return finish(data.error,true)
        if(data.grid)return status('Checking the '+data.grid+' Å grid…')
        if(!docs.includes(d)||d.model!==model||d.cursor!==revision||d.preview)return finish('The source revision changed. Reopen the review.',true)
        if(replay)settings(data.report.settings)
        source={model,revision,entryId}
        report=data.report
        text=data.text
        draw()
        finish(replay?'Verified against the original revision and all recalculated grids.':'Choose a grid, then select a region to inspect the closest atom pair.')
      }
      worker.postMessage({input,replay})
    }catch(e){finish(e.message,true)}
  }
  $('Show').onclick=async()=>{
    const d=doc()
    if(!chosen?.pair||!d||d.model!==source.model||d.cursor!==source.revision||d.preview||current().preview)
      return status('The source changed. Reopen the original revision first.',true)
    const {partner,reference}=chosen.pair
    try{
      if(d!==current())await act('tab',docs.indexOf(d))
      const sites=[reference.ri,partner.ri]
      const ligand=sites.find(ri=>d.model.residues[ri].hetero)
      await act('highlightSites',{sites,ligand})
      await act('options',{atom:partner.index,distance:[partner.index,reference.index]})
      clinic?.showDesigner?.()
      view.focus(undefined,sites)
      dialog.close()
    }catch(e){status(e.message,true)}
  }
  $('Open').onclick=()=>$('File').click()
  $('Edit').onclick=async()=>{
    const d=doc()
    if(!d||d.preview||current().preview)return status('Choose a saved revision without a preview.',true)
    const initial={mode:'sketch',partner:partners[+$('Partner').value]?.value,cutoff:+$('Cutoff').value||4}
    const model=d.model
    dialog.close()
    try{
      if(current()!==d)await act('tab',docs.indexOf(d))
      await act('scaffold')
      if(current()===d&&model===d.model&&!d.preview)await openGridReview({docs,current,act,io,view,clinic},initial)
    }catch(e){
      if(!dialog.isConnected)document.body.append(dialog)
      dialog.showModal()
      status(e.message,true)
    }
  }
  $('File').onchange=async()=>{
    const file=$('File').files[0]
    $('File').value=''
    if(!file)return
    if(!file.size||file.size>maxReportBytes)return status('Choose a JSON report up to 6 MB.',true)
    try{
      const replay=await file.text()
      if(dialog.open)compare(replay)
    }catch(e){status(e.message,true)}
  }
  $('Save').onclick=async()=>{
    if(!report)return
    try{
      if(await io.write('json','Easy-Scaffold contacts',text))
        status('Report saved. Reopen it with the same project, revision and sketch.')
    }catch(e){status(e.message,true)}
  }
  $('Methods').onclick=()=>{
    $('Explanation').hidden=!$('Explanation').hidden
    $('Methods').setAttribute('aria-expanded',String(!$('Explanation').hidden))
  }
  $('Run').onclick=()=>compare()
  $('Stop').onclick=()=>finish('Stopped.')
  $('Done').onclick=()=>dialog.close()
  $('Entry').onchange=()=>settings()
  $('Partner').onchange=$('Mode').onchange=windowOptions
  $('Window').onchange=$('Cutoff').oninput=invalidate
  $('Outcome').onchange=$('Region').onchange=()=>{page=0;rows()}
  $('Prev').onclick=()=>{page--;rows()}
  $('Next').onclick=()=>{page++;rows()}
  for(const [id,name] of Object.entries(labels))$('Outcome').add(new Option(name,id))
  for(const d of docs)if(!d.preview)$('Entry').add(new Option(d.name+' · r'+d.cursor,d.entryId))
  $('Entry').value=current().entryId
  settings(initial)
  document.body.append(dialog)
  dialog.onclose=()=>{finish();dialog.remove()}
  dialog.showModal()
}
