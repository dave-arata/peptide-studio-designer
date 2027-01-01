import {chains} from './template-model.js'
import {Viewport} from './viewport.js'
import {reviewVariants,reviewCSV,defaultRules,compileRules} from './variant-review-model.js'

const tabs={Sites:'Sites',Scans:'Variant scans',Pairs:'Disulfides',Motifs:'Reactive sites',Patches:'Hydrophobic patches'}
const markup=`
<header>
  <h2 id="vrTitle">Variant &amp; surface review</h2>
  <span id="vrSource"></span>
  <button class="outline" id="vrExport" disabled title="Export all results, including rows hidden by filters">Export CSV</button>
  <button id="vrDone">Done</button>
</header>
<div id="vrSources" class="vrRow">
  <label>Parent chain<select id="vrChain"></select></label>
  <label class="vrWide">Compare with<select id="vrCopy"></select></label>
  <label>Chain<select id="vrCopyChain"></select></label>
  <button id="vrHomologs" class="outline" aria-expanded="false" aria-controls="vrPanel">Homologs</button>
  <button id="vrApply" class="primary">Update</button>
</div>
<div id="vrTabs" role="tablist" aria-label="Review views">${Object.entries(tabs).map(([id,title])=>'<button role="tab" id="vr'+id+'" aria-controls="vrBody">'+title+'</button>').join('')}</div>
<div id="vrBody" role="tabpanel">
  <div id="vrList">
    <div id="vrBatch" class="vrRow" hidden>
      <select id="vrJobs" aria-label="Scan on this parent revision"></select>
      <button id="vrRefresh">Refresh</button>
      <button id="vrNew" class="outline">New scan…</button>
    </div>
    <div id="vrControls" class="vrRow">
      <input id="vrSearch" type="search" placeholder="Find a residue or number" aria-label="Find site, rule or patch">
      <select id="vrFilter" aria-label="Filter review table"></select>
      <button id="vrExtra" class="outline" aria-expanded="false" aria-controls="vrPanel"></button>
    </div>
    <div id="vrPlot" hidden>
      <div class="vrRow">
        <select id="vrMetric" aria-label="Plot measurement"></select>
        <small id="vrKey"></small>
      </div>
      <canvas id="vrGraph" role="img" aria-label="Plotted measurements. Use the table below to select points."></canvas>
    </div>
    <div id="vrScroll" tabindex="0" role="region" aria-label="Results"><table id="vrTable"><thead></thead><tbody></tbody></table><p id="vrEmpty"></p></div>
    <div id="vrPages" class="vrRow"><span id="vrCount"></span><button id="vrPrev">Previous</button><button id="vrNext">Next</button></div>
  </div>
  <div id="vrInspector">
    <div class="vrRow" id="vrPreviewTools">
      <button id="vrBase" aria-pressed="true">Parent</button>
      <button id="vrAlt" aria-pressed="false">Copy</button>
      <button id="vrFit" title="Show the entire selected chain">Fit chain</button>
      <button id="vrFocus" title="Focus on the selected atoms">Focus</button>
    </div>
    <div id="vrPreview" aria-label="Molecular preview"><span id="vrTag"></span></div>
    <div id="vrDetails" tabindex="0"></div>
    <div class="vrRow" id="vrNavigate">
      <button class="outline" id="vrParent3D" disabled>Show parent in 3D</button>
      <button class="outline" id="vrCopy3D" disabled>Show copy in 3D</button>
    </div>
  </div>
</div>
<div id="vrPanel" role="region" aria-labelledby="vrPanelTitle" hidden>
  <div class="vrRow"><h3 id="vrPanelTitle"></h3><button id="vrBack">Back to results</button></div>
  <div id="vrForm"></div>
  <div class="vrRow" id="vrActions"></div>
</div>
<div id="vrStatus" role="status" aria-live="polite"></div>`

const pref='ps.variant.review.motifs.v1'
const clone=rules=>rules.map(({id,name,pattern,offset,enabled})=>({id,name,pattern,offset,enabled:enabled!==false}))
function storedRules(){
  try{
    const list=JSON.parse(localStorage.getItem(pref))
    if(Array.isArray(list)&&list.length<=32&&list.every(r=>r&&[r.id,r.name,r.pattern].every(s=>typeof s==='string')&&Number.isInteger(r.offset)))
      return clone(compileRules(clone(list)))
  }catch{}
  return clone(defaultRules)
}
const node=(type,text='',cls='')=>{
  const n=document.createElement(type)
  n.textContent=text
  if(cls)n.className=cls
  return n
}
const button=(title,fn,cls='')=>{
  const b=node('button',title,cls)
  b.type='button'
  b.onclick=fn
  return b
}
function field(label,type,value,props={}){
  const l=node('label',label)
  const input=Object.assign(node('input'),{type,value},props)
  l.append(input)
  return l
}
const missing='—'
const n=v=>Number.isFinite(v)
const num=(v,d=1)=>n(v)?v.toFixed(d):missing
const int=v=>n(v)?String(v):missing
const pct=v=>n(v)?Math.round(100*v)+'%':missing
const plural=(v,t)=>int(v)+' '+t+(v===1?'':'s')
const hasSite=i=>Number.isInteger(i)&&i>=0
const chainText=c=>'Chain '+(c.chain||'–')+' · '+c.ids.length
const unique=values=>[...new Set(values.filter(hasSite))]
const pageSize=80
const caption=d=>d.name+' · r'+d.cursor
const keysFor=side=>side==='parent'?['ri','label']:['ci','copyLabel']
const selectOptions=(sel,items,value)=>{
  sel.replaceChildren(...items.map(([label,v])=>new Option(label,v)))
  if(value!=null&&items.some(a=>a[1]===value))sel.value=value
}
const sortValue=(a,b,dir)=>{
  if(a==null||b==null)return a==null&&b==null?0:a==null?1:-1
  return dir*(n(a)&&n(b)?a-b:String(a).localeCompare(String(b),'en',{numeric:true}))
}
const chartMetrics={
  Sites:[
    ['Exposed area (Å²)','exposed','copyExposed'],['Nonpolar area (Å²)','nonpolar','copyNonpolar'],
    ['B factor (Å²)','bfactor','copyBfactor'],['Conservation (%)','conservation']
  ],
  Scans:[['Clash pairs','before','clashes'],['Contact changes','gained','lost']],
  Patches:[['Nonpolar area (Å²)','area']]
}
function plot(canvas,rows,metric,selected){
  const [,a,b]=metric,scale=Math.min(2,window.devicePixelRatio||1)
  const values=key=>rows.map(r=>key==='conservation'&&n(r[key])?100*r[key]:r[key])
  const first=values(a),second=b?values(b):[]
  const width=canvas.clientWidth,height=canvas.clientHeight
  if(!width||!height)return []
  canvas.width=width*scale;canvas.height=height*scale
  const ctx=canvas.getContext('2d')
  ctx.scale(scale,scale)
  const left=35,right=width-12,top=11,bottom=height-19
  const stride=(right-left)/rows.length,x=i=>left+stride*(i+.5)
  const all=first.concat(second).filter(n)
  const max=a==='conservation'?100:Math.max(1,Math.ceil(Math.max(...all)))
  const min=Math.min(0,Math.floor(Math.min(...all)))
  const y=v=>bottom-(v-min)/(max-min)*(bottom-top)
  ctx.fillStyle='#f6f9fa'
  ctx.fillRect(left,top,right-left,bottom-top)
  ctx.font='11px "Segoe UI", sans-serif'
  ctx.fillStyle='#4a6473'
  ctx.textAlign='right'
  for(const t of [min,...(max-min>1?[Math.round((max+min)/2)]:[]),max]){
    ctx.fillText(String(t),left-5,y(t)+4)
    ctx.fillStyle='#d8e4e8'
    ctx.fillRect(left,y(t),right-left,1)
    ctx.fillStyle='#4a6473'
  }
  const index=rows.indexOf(selected)
  if(index>=0){
    ctx.fillStyle='#fde7bd'
    ctx.fillRect(x(index)-Math.max(3,stride/2),top,Math.max(6,stride),bottom-top)
  }
  ctx.textAlign='center'
  rows.forEach((r,i)=>{
    if(i%Math.ceil(rows.length/10)===0){
      ctx.fillStyle='#4a6473'
      ctx.fillText(String(i+1),x(i),bottom+14)
    }
    for(const [v,dx,color] of [[first[i],b?-.17:0,'#08766c'],[second[i],.17,'#925523']]){
      const shift=dx*Math.min(36,stride)
      if(!n(v))continue
      const w=Math.min(12,stride*(b?.31:.53)),base=y(0),h=y(v)
      ctx.fillStyle=color
      ctx.fillRect(x(i)+shift-w/2,Math.min(base,h)-1,Math.max(1,w),Math.max(1,Math.abs(base-h)+1))
    }
    if(!n(first[i])&&!n(second[i])){ctx.fillStyle='#973143';ctx.fillText('×',x(i),bottom-3)}
  })
  return rows.map((_,i)=>x(i))
}

export async function openVariantReview(ctx,payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  // close events are asynchronous. An immediate reopen must not duplicate IDs.
  document.querySelector('dialog#variantReview:not([open])')?.remove()
  const {current,docs,io,act}=ctx,doc=current()
  if(doc.preview)throw Error('Finish the active preview before comparing entries.')
  if(!document.getElementById('vrStyle')){
    document.head.append(Object.assign(node('link'),{id:'vrStyle',rel:'stylesheet',href:new URL('./variant-review.css',import.meta.url).href}))
  }
  const sources=docs.filter(d=>!d.preview).map(d=>({doc:d,id:d.entryId,model:d.model,revision:d.cursor,rows:chains(d.model)})).filter(e=>e.rows.length)
  const source=sources.find(e=>e.doc===doc)
  if(!source)throw Error('Open a protein chain before reviewing variants.')
  const initial=source.rows.find(c=>c.ids.includes(doc.options.selected))||source.rows[0]
  const dialog=node('dialog')
  dialog.id='variantReview'
  dialog.setAttribute('aria-labelledby','vrTitle')
  dialog.innerHTML=markup
  const $=id=>dialog.querySelector('#vr'+id)
  const text=(id,s)=>{$(id).textContent=s}
  const val=id=>$(id).value
  const status=(message,error=false)=>{
    text('Status',message)
    $('Status').classList.toggle('vrError',error)
  }
  const safe=fn=>async(...args)=>{
    try{await fn(...args)}catch(e){if(dialog.open&&e?.name!=='AbortError')status(e.message||String(e),true)}
  }
  const activeSites=new Set([...(doc.options.marked||[]),doc.options.selected].filter(hasSite))
  const startTab=Object.keys(tabs).find(k=>k.toLowerCase()===payload?.tab?.toLowerCase?.())
  let tab=startTab||'Sites',compare=null,homologs=[],rules=storedRules(),minArea=20,radius=6
  let history=[],job=null,loaded=false,building=false
  let data=null,shown=[],page=0,sortBy=-1,dir=1,columns=[],filters=[],metrics=[],picked,scope=[]
  let parentMap=new Map(),copyMap=new Map(),activeSide='parent',scene,focusMember,chartPoints=[],pageRows=[]
  let work,iteration=0,panelReturn,changed=false
  const selectedCopy=()=>sources.find(e=>e.id===val('Copy'))||null
  const guard=(copy=compare,other=homologs)=>{
    if(!dialog.open||doc!==current()||[source,copy,...other.map(h=>h.entry)].some(e=>e&&
       (!docs.includes(e.doc)||e.doc.preview||e.doc.cursor!==e.revision||e.doc.model!==e.model||e.doc.entryId!==e.id)))
      throw Error('An entry changed. Reopen this review to use the new revision.')
  }
  text('Source',caption(doc))
  $('Source').title=caption(doc)
  selectOptions($('Chain'),source.rows.map(c=>[chainText(c),c.chain]),initial.chain)
  selectOptions($('Copy'),[['No comparison',''],...sources.filter(e=>e!==source).map(e=>[caption(e.doc),e.id])],payload?.copyId)
  function updateCopy(){
    const rows=selectedCopy()?.rows||[]
    selectOptions($('CopyChain'),rows.length?rows.map(c=>[chainText(c),c.chain]):[['—','']],val('Chain'))
    $('CopyChain').disabled=!rows.length
  }
  updateCopy()
  const siteOf=ri=>parentMap.get(ri)
  const siteLabel=r=>r?.label||r?.copyLabel||missing
  const memberText=s=>[s.label,s.copyLabel].filter(Boolean).join(' → ')
  const isSelected=s=>activeSites.has(s.ri)
  const summary=()=>{
    const warnings=data.notes.filter(s=>!/^Area uses|^Patches join|^Related patches|^Paired-site distances|^Conservation is|^The chosen batch/.test(s))
    const count=compare?plural(data.sites.filter(s=>s.changed).length,'changed site')+' · ':''
    if(tab==='Scans'){
      if(job)return job.state+' · '+(data.variants.length?job.message||'Review contacts and clashes for this chain.':'This batch contains no substitutions on the selected chain.')
      if(data.variants.length)return 'These substitutions come from the open copy. Choose a batch or start a new scan to measure contact changes.'
      return history.length?'Choose a scan from this parent revision.':'No batches found for this parent revision. Start a new scan or open the original entry.'
    }
    const note={
      Sites:count+plural(homologs.length,'homolog')+' · '+(data.notes.find(s=>s.startsWith('Area uses'))||''),
      Pairs:data.notes.find(s=>s.startsWith('Paired-site distances')),
      Motifs:'Sequence flags require a continuous observed chain. A rule marks one position within each match.',
      Patches:data.notes.find(s=>s.startsWith('Patches join'))
    }[tab]
    return [...warnings,note].filter(Boolean).join(' ')
  }
  const mapSites=r=>{
    if(!r)return []
    if(tab==='Sites')return [r]
    if(tab==='Scans')return [siteOf(r.ri)].filter(Boolean)
    if(tab==='Pairs')return [siteOf(r.a),siteOf(r.b)].filter(Boolean)
    if(tab==='Motifs')return [r.site]
    return r.sites
  }
  const idsFor=side=>unique(scope.map(s=>s[keysFor(side)[0]]))
  const fields={
    Sites:()=>[
      ['Parent',r=>r.label],...(compare?[['Copy',r=>r.copyLabel]]:[]),
      ['Area Å²',r=>r.exposed,num],...(compare?[['Δ Å²',r=>n(r.copyExposed)&&n(r.exposed)?r.copyExposed-r.exposed:null,num]]:[]),
      ['B Å²',r=>r.bfactor,num],['Conserved',r=>r.conservation,pct],['Refinement',r=>r.refinement]
    ],
    Scans:()=>[
      ['Variant',r=>siteLabel(siteOf(r.ri))+' → '+r.to],['State',r=>r.state],['Parent',r=>r.before,int],
      ['Clashes',r=>r.clashes,int],['Gained',r=>r.gained,int],['Lost',r=>r.lost,int],['Refinement',r=>r.refinement]
    ],
    Pairs:()=>[
      ['First',r=>r.left],['Second',r=>r.right],['Proposal',r=>r.kind],
      ['Cα Å',r=>r.ca,num],['Cβ Å',r=>r.cb,num],['Sγ Å',r=>r.sg,num]
    ],
    Motifs:()=>[
      ['Site',r=>r.side==='parent'?r.site.label:r.site.copyLabel],['Source',r=>r.side==='parent'?'Parent':'Copy'],
      ['Rule',r=>r.name],['Match',r=>r.match],['Area Å²',r=>r.side==='parent'?r.site.exposed:r.site.copyExposed,num],
      ['B Å²',r=>r.side==='parent'?r.site.bfactor:r.site.copyBfactor,num]
    ],
    Patches:()=>[
      ['Patch',r=>r.id],['Source',r=>r.side==='parent'?'Parent':'Copy'],['Sites',r=>r.sites.length,int],
      ['Area Å²',r=>r.area,num],['Related',r=>r.related?.join(', ')||null],['Gained',r=>r.gained,int],['Lost',r=>r.lost,int]
    ]
  }
  function configure(){
    const selection=['In selection',r=>mapSites(r).some(isSelected)]
    filters=[
      ['All '+(tab==='Pairs'?'pairs':tab==='Scans'?'variants':tab.toLowerCase()),()=>true],
      ...({
        Sites:[...(compare?[['Changed',r=>r.changed],['No match',r=>!hasSite(r.ri)||!hasSite(r.ci)]]:[]),
          ['Exposed ≥ 20 Å²',r=>n(r.exposed)&&r.exposed>=20],['Buried < 20 Å²',r=>n(r.exposed)&&r.exposed<20],
          ['Missing area / B',r=>!n(r.exposed)||!n(r.bfactor)],['Motif hit',r=>r.motifs?.length||r.copyMotifs?.length],
          ['Conserved ≥ 80%',r=>r.conservation>=.8],['Variable < 80%',r=>n(r.conservation)&&r.conservation<.8]],
        Pairs:['Addition','Removal','Review'].map(k=>[k,r=>r.kind===k]),
        Scans:[['Fewer clashes',r=>n(r.clashes)&&n(r.before)&&r.clashes<r.before],
          ['More clashes',r=>n(r.clashes)&&n(r.before)&&r.clashes>r.before],['No result',r=>!n(r.clashes)],
          ['Exposed ≥ 20 Å²',r=>siteOf(r.ri)?.exposed>=20],
          ['Buried < 20 Å²',r=>n(siteOf(r.ri)?.exposed)&&siteOf(r.ri).exposed<20],
          ['Conserved ≥ 80%',r=>siteOf(r.ri)?.conservation>=.8],
          ['Variable < 80%',r=>n(siteOf(r.ri)?.conservation)&&siteOf(r.ri).conservation<.8]],
        Motifs:[...rules.filter(r=>r.enabled).map(k=>[k.name,r=>r.id===k.id])],
        Patches:[['Changed',r=>r.changed],['Parent only',r=>r.side==='parent'],['Copy only',r=>r.side==='copy']]
      }[tab]),selection]
    columns=fields[tab]()
    selectOptions($('Filter'),filters.map(([label],i)=>[label,String(i)]))
    metrics=chartMetrics[tab]||[]
    selectOptions($('Metric'),metrics.map(([label],i)=>[label,String(i)]))
    $('Batch').hidden=tab!=='Scans'
    text('Extra',({Sites:'Alignments',Pairs:'Criteria',Scans:'Open task',Motifs:'Edit rules',Patches:'Thresholds'})[tab])
    $('Extra').disabled=tab==='Scans'&&!job
    $('Search').value=''
    page=0;sortBy=-1;dir=1
  }
  const fmt=(r,c)=>{
    const v=c[1](r)
    return v==null?missing:c[2]?c[2](v):String(v)
  }
  function collect(keepSelection=false){
    const sourceRows=tab==='Motifs'?data.sites.flatMap(site=>[
      ...(site.motifs||[]).map(m=>({...m,site,side:'parent'})),
      ...(site.copyMotifs||[]).map(m=>({...m,site,side:'copy'}))
    ]):data[({Sites:'sites',Pairs:'pairs',Scans:'variants',Patches:'patches'})[tab]]
    const q=val('Search').trim().toLowerCase()
    const include=filters[+val('Filter')][1]
    shown=sourceRows.filter(r=>include(r)&&(!q||columns.some(c=>fmt(r,c).toLowerCase().includes(q))||
      mapSites(r).some(s=>memberText(s).toLowerCase().includes(q))))
    if(sortBy>=0){
      const key=columns[sortBy][1]
      shown.sort((a,b)=>sortValue(key(a),key(b),dir))
    }
    picked=(keepSelection&&shown.includes(picked)?picked:null)||shown.find(r=>mapSites(r).some(isSelected))||shown[0]
    page=Math.max(0,Math.floor(shown.indexOf(picked)/pageSize))
    drawTable()
  }
  function drawTable(){
    const offset=page*pageSize
    pageRows=shown.slice(offset,offset+pageSize)
    const head=node('tr')
    for(const [i,c] of columns.entries()){
      const col=node('th')
      col.scope='col'
      if(sortBy===i)col.setAttribute('aria-sort',dir===1?'ascending':'descending')
      col.append(button(c[0]+(sortBy===i?dir===1?' ↑':' ↓':''),()=>{
        dir=sortBy===i?-dir:1;sortBy=i;collect(true)
        $('Table').tHead.querySelectorAll('button')[i].focus()
      }))
      head.append(col)
    }
    $('Table').tHead.replaceChildren(head)
    const body=$('Table').tBodies[0]
    body.replaceChildren()
    for(const [i,r] of pageRows.entries()){
      const tr=node('tr')
      const select=()=>pick(r)
      const focus=button(fmt(r,columns[0]),null)
      focus.setAttribute('aria-label',columns.map(c=>c[0]+' '+fmt(r,c)).join(', '))
      focus.onkeydown=e=>{
        const move={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:pageRows.length-1}[e.key]
        if(move==null)return
        e.preventDefault()
        if(!pageRows[move])return
        pick(pageRows[move]);body.children[move].querySelector('button').focus()
      }
      tr.onclick=select
      for(const [j,c] of columns.entries()){
        const td=node('td')
        if(!j)td.append(focus)
        else td.textContent=fmt(r,c)
        if(c[2])td.className='vrNumber'
        tr.append(td)
      }
      if(tab==='Scans'&&job&&!n(r.clashes))tr.className='vrMissing'
      body.append(tr)
    }
    const message=val('Search')||+val('Filter')?'No rows match these filters.':({
      Sites:'This chain has no comparable sites.',Scans:summary(),
      Pairs:'No pairs pass the geometric screen on this chain.',Motifs:'No sites match the enabled rules. Open Edit rules to inspect or change them.',
      Patches:'No qualifying patches at these thresholds. Review the nonpolar area and distance limits.'
    })[tab]
    text('Empty',shown.length?'':message)
    text('Count',shown.length?(offset+1)+'–'+(offset+pageRows.length)+' of '+shown.length+' · '+missing+' unavailable':'0 rows')
    $('Prev').disabled=!page
    $('Next').disabled=offset+pageRows.length>=shown.length
    $('Plot').hidden=!metrics.length||!pageRows.length||tab==='Scans'&&!pageRows.some(r=>n(r.clashes))
    pick(pageRows.includes(picked)?picked:pageRows[0],true)
  }
  function drawChart(){
    if($('Plot').hidden)return
    const m=metrics[+val('Metric')]
    if(!m||!pageRows.length)return
    const both=!!m[2]&&(tab==='Scans'||!!compare)
    const key=tab==='Scans'?(+val('Metric')?['Gained','Lost']:['Parent','Variant']):tab==='Patches'?['Patch']:['Parent','Copy']
    $('Key').replaceChildren(node('b',key[0]))
    if(both)$('Key').append(node('b',key[1]))
    $('Key').append('Rows on this page')
    chartPoints=plot($('Graph'),pageRows,both?m:m.slice(0,2),picked)
  }
  function pick(r,scroll=false){
    picked=r;focusMember=null;scope=mapSites(r)
    activeSide=r?.side==='copy'||!idsFor('parent').length&&idsFor('copy').length?'copy':'parent'
    for(const [i,tr] of [...$('Table').tBodies[0].children].entries()){
      const active=r===pageRows[i]
      tr.setAttribute('aria-current',String(active))
      tr.querySelector('button').tabIndex=active?0:-1
      if(active&&scroll)tr.scrollIntoView({block:'nearest',inline:'nearest'})
    }
    detail()
    drawChart()
    preview()
  }

  function detail(){
    const pane=$('Details'),r=picked
    const h=t=>pane.append(node('h3',t))
    const p=t=>pane.append(node('p',t))
    const metrics=values=>{
      const dl=node('dl')
      for(const [k,v] of values)dl.append(node('dt',k),node('dd',v??missing))
      pane.append(dl)
    }
    pane.replaceChildren()
    pane.scrollTop=0
    if(!r){
      h(tabs[tab])
      p(tab==='Scans'?'Load a batch from the current parent revision. Failed variants stay visible even when measurements are missing.':$('Empty').textContent)
      return
    }
    if(tab==='Sites'){
      h(memberText(r))
      const diff=(a,b,format)=>compare?format(a)+' → '+format(b):format(a)
      metrics([['Area (Å²)',diff(r.exposed,r.copyExposed,num)],['Nonpolar (Å²)',diff(r.nonpolar,r.copyNonpolar,num)],
        ['B factor (Å²)',diff(r.bfactor,r.copyBfactor,num)],['Conservation',pct(r.conservation)+' · '+plural(r.support,'homolog')],
        ['Patch',diff(r.patch,r.copyPatch,v=>v||missing)],['Refinement',r.refinement]])
      if(r.ambiguous)p('Uncertain sequence alignment. This residue is shown separately.')
      if(r.reason)p('Parent · '+r.reason)
      if(r.copyReason)p('Copy · '+r.copyReason)
      if(!homologs.length)p('Add homologs to estimate conservation. The comparison copy is excluded.')
      const tags=[...(r.motifs||[]),...(r.copyMotifs||[])]
      if(tags.length)p('Rule matches · '+[...new Set(tags.map(m=>m.name))].join(', '))
    }else if(tab==='Scans'){
      const parent=siteOf(r.ri)
      h(siteLabel(parent)+' → '+r.to)
      metrics([['Scan state',r.state],['Clash pairs',int(r.before)+' → '+int(r.clashes)],['Gained / lost',int(r.gained)+' / '+int(r.lost)],['Refinement',r.refinement],
        ['Parent area (Å²)',num(parent.exposed)],['Conservation',pct(parent.conservation)+' · '+plural(parent.support,'homolog')]])
      if(r.message)p(r.message)
      if(job){
        p('Parent revision '+job.revision+' · '+job.settings.cutoff+' Å contact cutoff · '+job.id.slice(0,8))
        p(n(r.clashes)?'The preview locates the parent site. This scan measures changes in contacts and clashes on a fixed parent.':'Measurements remain blank until the scan completes.')
      }
      pane.append(button('Review parent site',()=>{switchTab('Sites');locate(parent);$('Sites').focus()},'outline'))
    }else if(tab==='Pairs'){
      h(r.left+' · '+r.right)
      metrics([['Proposal',r.kind],['Cα / Cβ (Å)',num(r.ca)+' / '+num(r.cb)],['Sγ (Å)',num(r.sg)]])
      if(r.note)p(r.note)
      p('Review geometry in the parent. No covalent bond is added or removed here.')
    }else if(tab==='Motifs'){
      h(r.name)
      const rule=rules.find(k=>k.id===r.id)
      metrics([['Site',memberText(r.site)],['Rule ID',r.id],['Pattern',r.pattern],['Observed',r.match],
        ['Marker position',rule?String(rule.offset+1):missing]])
      p('A sequence match alone cannot establish chemical modification.')
    }else if(tab==='Patches'){
      h((r.side==='parent'?'Parent':'Copy')+' patch '+r.id+' · '+num(r.area)+' Å²')
      p((compare?r.changed?'Membership changed · ':'No confirmed change · ':'')+plural(r.sites.length,'site')+'. Geometry alone cannot predict aggregation.')
      if(r.unknown)p(plural(r.unknown,'uncertain site')+' excluded from gained and lost counts.')
      if(r.related?.length){
        const list=node('div','Related patches','vrRow')
        for(const id of r.related)list.append(button(id,()=>locate(data.patches.find(k=>k.id===id)),'outline'))
        pane.append(list)
      }
      const list=node('div','','vrMembers')
      list.append(node('h4',compare?'Parent → copy':'Parent residues'))
      for(const s of r.sites){
        const b=button((compare?(s.label||missing)+' → '+(s.copyLabel||missing):s.label)+' · '+
          num(r.side==='parent'?s.sideArea:s.copySideArea)+' Å²',()=>{
            const toggle=focusMember===s
            focusMember=toggle?null:s
            scope=toggle?r.sites:[s]
            if(!idsFor(activeSide).length)activeSide=r.side
            for(const x of list.querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b&&!toggle))
            preview()
          })
        b.title='Select this member. Click again for the entire patch.'
        list.append(b)
      }
      pane.append(list)
    }
  }
  function locate(r){
    if(!r)return
    if(!shown.includes(r)){
      $('Filter').value='0';$('Search').value=''
      collect()
    }
    picked=r;page=Math.floor(shown.indexOf(r)/pageSize)
    drawTable()
  }
  function preview(){
    const par=idsFor('parent'),alt=idsFor('copy')
    $('Base').disabled=$('Parent3D').disabled=!par.length
    $('Alt').disabled=$('Copy3D').disabled=!alt.length
    $('Alt').hidden=$('Copy3D').hidden=!compare
    const onCopy=activeSide==='copy'&&!!compare
    const entry=onCopy?compare:source,model=entry.model,ids=onCopy?alt:par
    $('Base').setAttribute('aria-pressed',String(!onCopy))
    $('Alt').setAttribute('aria-pressed',String(onCopy))
    $('Focus').disabled=!ids.length
    $('Fit').disabled=false
    const group=entry.rows.find(c=>c.chain===(onCopy?data.copy.chain:data.parent.chain))?.ids
    const label=ids.length===1?scope.find(r=>r[keysFor(activeSide)[0]]===ids[0])?.[keysFor(activeSide)[1]]:ids.length?ids.length+' highlighted sites':caption(entry.doc)
    text('Tag',label)
    if(!scene)return
    if(scene.model!==model||scene.options.isolate!==group)scene.setModel(model,{style:'cartoon',color:'chain',isolate:group,selected:ids[0]??-1,marked:ids,ligands:false})
    else scene.update({selected:ids[0]??-1,marked:ids})
    const lines=[]
    if(tab==='Pairs'&&ids.length===2){
      const anchor=ri=>{
        const atoms=model.residues[ri].atoms.map(i=>model.atoms[i])
        return ['SG','CB','CA'].map(name=>atoms.find(a=>a.name===name)).find(Boolean)
      }
      const [a,b]=ids.map(anchor)
      if(a&&b)lines.push({a,b})
    }
    scene.dockOverlay({lines})
    if(ids.length)scene.focus(undefined,ids)
    else scene.fit()
  }
  function showPanel(title,trigger){
    $('Body').hidden=true
    $('Panel').hidden=false
    $('Form').replaceChildren();$('Actions').replaceChildren()
    text('PanelTitle',title)
    panelReturn=trigger;trigger.setAttribute('aria-expanded','true')
    $('Back').focus()
  }
  function closePanel(){
    $('Panel').hidden=true
    $('Body').hidden=false
    panelReturn?.setAttribute('aria-expanded','false')
    panelReturn?.focus()
    panelReturn=null
    if(data)drawChart()
  }
  function message(t){$('Form').append(node('p',t))}
  function submitPanel(fn,title='Apply'){
    const b=button(title,safe(fn),'primary')
    b.id='vrSubmit'
    $('Actions').append(b)
  }
  function chooseHomologs(){
    showPanel('Homologs for this parent chain',$('Homologs'))
    message('Choose up to eight chains from other entries. Check the alignments before interpreting conservation. The parent and comparison copy are excluded.')
    const items=[]
    for(const entry of sources){
      if(entry===source||entry===selectedCopy())continue
      for(const c of entry.rows){
        const label=node('label','','vrChoice')
        const input=node('input')
        input.type='checkbox'
        input.checked=homologs.some(h=>h.entry===entry&&h.chain===c.chain)
        label.append(input,caption(entry.doc)+' · '+chainText(c))
        $('Form').append(label)
        items.push({entry,chain:c.chain,input})
      }
    }
    if(!items.length)message('Open another protein in Designer first.')
    submitPanel(()=>{
      const chosen=items.filter(h=>h.input.checked)
      if(chosen.length>8)throw Error('Select at most eight chains.')
      homologs=chosen.map(({entry,chain})=>({entry,chain}))
      closePanel()
      return compute()
    },'Use selected chains')
  }
  function alignments(){
    showPanel('Sequence alignments',$('Extra'))
    if(!data.alignments.length)message('Add at least one homolog to display an alignment. The comparison copy is excluded.')
    for(const note of data.notes.filter(s=>s.startsWith('Conservation is')))message(note)
    for(const a of data.alignments){
      const title=node('h4',a.name+' · chain '+(a.chain||'–'))
      const rows=[]
      for(let i=0;i<a.top.length;i+=60){
        const top=a.top.slice(i,i+60),bottom=a.bottom.slice(i,i+60)
        rows.push('Parent    '+top,'          '+[...top].map((v,j)=>v===bottom[j]?'|':' ').join(''),'Aligned   '+bottom,'')
      }
      const pre=node('pre',rows.join('\n'))
      pre.tabIndex=0
      $('Form').append(title,node('p','Identity '+pct(a.identity)+' · coverage '+pct(a.coverage)),pre)
    }
  }
  function thresholds(){
    showPanel('Hydrophobic patch thresholds',$('Extra'))
    message('Group residues by exposed nonpolar area and closest side-chain heavy-atom distance. The same thresholds apply to both entries.')
    for(const note of data.notes.filter(s=>s.startsWith('Related patches')))message(note)
    const area=field('Minimum nonpolar area (Å²)','number',minArea,{id:'vrArea',min:0,max:500,step:'any',required:true})
    const dist=field('Maximum atom distance (Å)','number',radius,{id:'vrRadius',min:3,max:12,step:'any',required:true})
    $('Form').append(area,dist)
    submitPanel(()=>{
      if(!$('Area').reportValidity()||!$('Radius').reportValidity())return
      minArea=$('Area').valueAsNumber;radius=$('Radius').valueAsNumber
      closePanel();return compute()
    })
  }
  function editRules(){
    showPanel('Reactive site rules',$('Extra'))
    message('Use a one-letter sequence, X for any residue, [ST] for either residue, or [^P] to exclude one. Set the marker position counting from 1. Changes are stored on this device.')
    const rows=node('div','','vrRules')
    const head=node('div')
    for(const k of ['On','Name','Pattern','Marker','']) head.append(node('strong',k))
    rows.append(head);$('Form').append(rows)
    const append=r=>{
      if(rows.childElementCount>32)throw Error('Use up to 32 rules.')
      const row=node('div')
      row.dataset.rule=r.id
      const add=(name,type,props)=>{
        const i=Object.assign(node('input'),{type,...props})
        i.setAttribute('aria-label',name+' · '+r.id)
        row.append(i)
      }
      add('Active','checkbox',{checked:r.enabled!==false})
      add('Rule name','text',{value:r.name,required:true,maxLength:60})
      add('Sequence pattern','text',{value:r.pattern,required:true,maxLength:96})
      add('Marker position','number',{value:r.offset+1,required:true,min:1,max:16})
      const remove=button('Remove',()=>row.remove())
      remove.setAttribute('aria-label','Remove '+r.id)
      row.append(remove);rows.append(row)
    }
    for(const r of rules)append(r)
    const add=button('Add rule',safe(()=>{
      append({id:'r'+crypto.randomUUID(),name:'',pattern:'',offset:0,enabled:true})
      rows.lastElementChild.children[1].focus()
    }),'outline')
    add.id='vrAddRule'
    $('Actions').append(add,button('Restore defaults',()=>{
      rows.replaceChildren(head);for(const r of defaultRules)append(r)
    }))
    submitPanel(async()=>{
      const list=[]
      for(const row of rows.querySelectorAll('[data-rule]')){
        const [enabled,name,pattern,position]=row.querySelectorAll('input')
        for(const i of [name,pattern,position])if(!i.reportValidity())return
        list.push({id:row.dataset.rule,enabled:enabled.checked,name:name.value.trim(),pattern:pattern.value.trim().toUpperCase(),offset:position.valueAsNumber-1})
      }
      compileRules(list)
      const success=await compute(list)
      if(success){
        closePanel()
        localStorage.setItem(pref,JSON.stringify(rules))
      }
    },'Save rules')
  }

  function switchTab(k){
    tab=k
    for(const t of Object.keys(tabs)){
      $(t).setAttribute('aria-selected',String(t===k))
      $(t).tabIndex=t===k?0:-1
    }
    $('Body').setAttribute('aria-labelledby','vr'+k)
    if(!data)return
    configure();collect()
    status(changed?'Settings changed. Update the review to recalculate.':summary())
    if(tab==='Scans'&&!loaded&&!building)void refreshJobs()
  }
  function dirty(){
    changed=true
    $('Export').disabled=true
    $('Body').inert=true
    status('Sources changed. Click Update to recalculate.')
  }
  function busy(on){
    building=on
    $('Sources').inert=$('Tabs').inert=$('Panel').inert=on
    $('Body').inert=on||!data||changed
    $('Export').disabled=on||!data||changed
    dialog.setAttribute('aria-busy',String(on))
  }
  async function compute(nextRules=rules,nextJob=job){
    work?.abort()
    const request=++iteration
    work=new AbortController()
    const copy=selectedCopy()
    const matches=homologs.filter(r=>r.entry!==copy)
    busy(true)
    status('Measuring surfaces and matching sites…')
    try{
      guard(copy,matches)
      const result=await reviewVariants(doc,copy?.doc||null,{
        chain:val('Chain'),copyChain:val('CopyChain'),homologs:matches.map(h=>({doc:h.entry.doc,chain:h.chain})),
        rules:nextRules,minArea,radius,job:nextJob,signal:work.signal
      })
      if(!dialog.open||request!==iteration)return false
      guard(copy,matches)
      data=result;compare=copy;homologs=matches;rules=nextRules;job=nextJob;changed=false
      parentMap=new Map();copyMap=new Map()
      for(const r of data.sites){
        if(hasSite(r.ri))parentMap.set(r.ri,r)
        if(hasSite(r.ci))copyMap.set(r.ci,r)
      }
      text('Homologs','Homologs · '+homologs.length)
      switchTab(tab)
      return true
    }catch(e){
      if(request===iteration&&dialog.open)status(e.message||String(e),true)
      return false
    }finally{
      if(request===iteration&&dialog.open){
        busy(false)
        if(data&&tab==='Scans'&&!loaded)void refreshJobs()
      }
    }
  }
  function jobChoices(){
    selectOptions($('Jobs'),[[compare?'Open copy only':'Choose a batch',''],...history.map(j=>[
      j.state+' · '+plural(j.settings.variants.length,'variant')+' · '+j.settings.cutoff+' Å · '+j.id.slice(0,8),j.id
    ])],job?.id)
  }
  const loadJob=safe(async(refresh=false)=>{
    if(building)return
    guard()
    busy(true)
    const previous=history
    try{
      let id=val('Jobs')
      if(refresh){
        status('Checking Scheduler for batches from this revision…')
        history=(await ctx.scans()).filter(j=>j.kind==='variants'&&j.revision===source.revision&&Array.isArray(j.settings?.variants))
        if(!dialog.open)return
        id=job?.id||(!loaded?payload?.jobId||history[0]?.id:'')
        loaded=true
      }
      guard()
      const target=history.find(j=>j.id===id)
      let next=null
      if(target){
        status('Reading the scan for revision '+doc.cursor+'…')
        next=await ctx.scan(target)
        if(!dialog.open)return
        guard()
        if(next?.id!==target.id||next.kind!=='variants'||next.revision!==source.revision||
            next.digest!==target.digest||next.key!==target.key||next.settings?.cutoff!==target.settings.cutoff||
            next.settings?.variants?.length!==target.settings.variants.length||
            target.settings.variants.some((v,i)=>v.ri!==next.settings.variants[i].ri||v.to!==next.settings.variants[i].to))
          throw Error('The returned batch does not match the requested scan settings and revision. Refresh and retry.')
        history=history.map(j=>j===target?{...j,state:next.state}:j)
      }
      if(next||job){
        if(!await compute(rules,next))history=previous
      }else if(id)status('This batch is unavailable for this revision. Choose another scan.',true)
      else status(summary())
    }catch(e){
      if(job)history=previous
      throw e
    }finally{
      if(dialog.open){
        jobChoices()
        busy(false)
      }
    }
  })
  const refreshJobs=()=>loadJob(true)
  function navigate(side){
    guard()
    const sites=idsFor(side)
    if(!sites.length)throw Error('No mapped sites on this entry.')
    const label=tabs[tab]+' · '+(tab==='Patches'?picked.id:tab==='Motifs'?picked.name:tab==='Pairs'?picked.kind:memberText(scope[0]))
    dialog.close()
    return ctx.mark({doc:side==='parent'?doc:compare.doc,sites,label})
  }
  for(const t of Object.keys(tabs)){
    $(t).onclick=()=>{if(panelReturn)closePanel();switchTab(t)}
    $(t).onkeydown=e=>{
      const names=Object.keys(tabs),i=names.indexOf(t),count=names.length
      const target={ArrowLeft:(i+count-1)%count,ArrowRight:(i+1)%count,Home:0,End:count-1}[e.key]
      if(target==null)return
      e.preventDefault()
      $(names[target]).focus();$(names[target]).click()
    }
  }
  $('Prev').onclick=()=>{page--;drawTable()}
  $('Next').onclick=()=>{page++;drawTable()}
  $('Search').oninput=$('Filter').onchange=()=>collect()
  $('Metric').onchange=drawChart
  $('Graph').onclick=e=>{
    const x=e.clientX-$('Graph').getBoundingClientRect().left
    const best=chartPoints.reduce((best,v,i)=>Math.abs(x-v)<Math.abs(x-chartPoints[best])?i:best,0)
    if(pageRows[best])pick(pageRows[best],true)
  }
  $('Base').onclick=()=>{activeSide='parent';preview()}
  $('Alt').onclick=()=>{activeSide='copy';preview()}
  $('Parent3D').onclick=safe(()=>navigate('parent'))
  $('Copy3D').onclick=safe(()=>navigate('copy'))
  $('Fit').onclick=()=>scene?.fit()
  $('Focus').onclick=()=>scene?.focus()
  $('Homologs').onclick=()=>{if(panelReturn)closePanel();chooseHomologs()}
  $('Chain').onchange=$('Copy').onchange=()=>{updateCopy();dirty()}
  $('CopyChain').onchange=dirty
  $('Apply').onclick=safe(()=>{if(panelReturn)closePanel();return compute()})
  $('Extra').onclick=safe(()=>{
    if(tab==='Sites')alignments()
    if(tab==='Pairs'){
      showPanel('Paired-site review',$('Extra'))
      message('Use Cα and Cβ separations to inspect possible additions. Sγ distances and link records help identify existing cysteine pairs. Missing atoms stay unmeasured. A pair still requires a structural check before editing.')
      for(const note of data.notes||[])message(note)
    }
    if(tab==='Motifs')editRules()
    if(tab==='Patches')thresholds()
    if(tab==='Scans'&&job){guard();dialog.close();return io.pane('show',{id:job.id})}
  })
  $('Jobs').onchange=()=>loadJob()
  $('Refresh').onclick=refreshJobs
  $('New').onclick=safe(()=>{guard();dialog.close();return act('variantBatch')})
  $('Back').onclick=closePanel
  $('Export').onclick=safe(async()=>{
    guard()
    const csv=reviewCSV(data)
    const result=await io.write('csv',doc.name+' site review r'+doc.cursor,csv,null)
    if(result&&dialog.open)status('Exported all sites and comparisons to '+result.name+'.')
  })
  $('Done').onclick=()=>dialog.close()
  dialog.addEventListener('cancel',e=>{if(panelReturn){e.preventDefault();closePanel()}})
  const observer=new ResizeObserver(()=>{if(dialog.open&&data)drawChart()})
  dialog.addEventListener('close',()=>{
    iteration++
    work?.abort()
    observer.disconnect()
    scene?.dispose()
    dialog.remove()
  },{once:true})
  document.body.append(dialog)
  switchTab(tab)
  dialog.showModal()
  $(tab).focus()
  try{
    scene=new Viewport($('Preview'),{pick:i=>{
      const ri=scene.model.atoms[i]?.ri
      const site=(activeSide==='copy'?copyMap:parentMap).get(ri)
      if(!site||!data||building)return
      const side=activeSide
      if(tab!=='Sites')switchTab('Sites')
      locate(site)
      if(side==='copy'&&idsFor('copy').length){activeSide='copy';preview()}
    }})
    scene.canvas.setAttribute('aria-label','Rotate the chain, zoom or pick a site. All sites are also accessible from the table.')
  }catch{
    $('Preview').append(node('p','3D preview unavailable. Select a table row to open it in Designer.'))
  }
  observer.observe($('Graph'))
  await compute()
}
