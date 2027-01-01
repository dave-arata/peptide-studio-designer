import {chains,alignment,buildTemplate,defineFragment,previewSwap,editedCopy,queueReview,reviewResult} from './template-model.js'
import {toPDB} from './model.js'
import {selectedSites} from './bookmarks.js'

const pages=['Template','Donor','Refine']
const markup=`
<header>
  <h2 id="tsTitle">Templates &amp; local edits</h2><span id="tsParent"></span>
  <button id="tsDone" class="outline">Done</button>
</header>
<div id="tsTabs" role="tablist" aria-label="Tool">
  <button id="tsTemplate" role="tab" aria-controls="tsTemplatePanel">Template</button>
  <button id="tsDonor" role="tab" aria-controls="tsDonorPanel">Donor &amp; library</button>
  <button id="tsRefine" role="tab" aria-controls="tsRefinePanel">Refine</button>
</div>
<div id="tsBody">
  <div id="tsTemplatePanel" class="tsPane" role="tabpanel" aria-labelledby="tsTemplate">
    <div class="tsForm">
      <h4>Template structure</h4>
      <label>Open entry<select id="tsSource"></select></label>
      <div class="tsRow"><button id="tsFetch" class="outline">Search PDB</button><button id="tsImport" class="outline">Open file…</button></div>
      <label>Template chain<select id="tsChain"></select></label>
      <h4>Target sequence</h4>
      <div class="tsRow"><label>Copy from an open chain<select id="tsCopySource"></select></label><button class="outline" id="tsCopy">Copy</button></div>
      <label>Single-letter sequence or FASTA<textarea id="tsTarget" spellcheck="false" placeholder="Paste a sequence or copy a chain" rows="5" maxlength="12000"></textarea></label>
      <button id="tsBuild" class="primary">Preview model</button>
    </div>
    <div class="tsReview">
      <h3>Target coverage</h3>
      <p id="tsSummary"></p>
      <div class="tsMetrics" id="tsMetrics" hidden></div>
      <pre id="tsAlignment" class="tsTrace" tabindex="0" aria-label="Aligned sequences" hidden></pre>
      <small id="tsLegend" hidden><span class="tsDiff">Substitution</span> · <span class="tsGap">Gap</span> · Positions count observed residues from 1.</small>
      <p>Only the selected template chain contributes coordinates. Review uncertain side chains and missing target segments before using a copy.</p>
      <div class="tsReport" id="tsModelQuality"></div>
      <div class="tsRow tsActions">
        <button class="outline" id="tsToRefine" disabled>Open &amp; review refinement</button>
        <button class="primary" id="tsOpenModel" disabled>Open model in Designer</button>
      </div>
    </div>
  </div>
  <div id="tsDonorPanel" class="tsPane" role="tabpanel" aria-labelledby="tsDonor" hidden>
    <div class="tsForm">
      <h4>Replace in the active entry</h4>
      <label>Receiving chain<select id="tsReceiver"></select></label>
      <div class="tsRow">
        <label>Start<input type="number" min="1" value="1" id="tsStart"></label>
        <label>Count<input type="number" min="1" max="12" value="1" id="tsCount"></label>
      </div>
      <h4>Residue or loop</h4>
      <div class="tsRow"><label>Definition<select id="tsShelf"></select></label><button id="tsRemove" disabled>Remove</button></div>
      <div id="tsLive" class="tsFormLive">
        <label>Donor entry<select id="tsDonorSource"></select></label>
        <label>Donor chain<select id="tsDonorChain"></select></label>
        <div class="tsRow">
          <label>Start<input type="number" min="1" value="1" id="tsDonorStart"></label>
          <label>Count<input type="number" min="1" max="12" value="1" id="tsDonorCount"></label>
        </div>
        <div class="tsRow">
          <label>Name<input type="text" maxlength="48" id="tsName" placeholder="Library name"></label>
          <label class="tsShort">Code<input type="text" maxlength="3" id="tsCode" placeholder="Auto"></label>
        </div>
        <button class="outline" id="tsSave">Save definition locally</button>
      </div>
    </div>
    <div class="tsReview">
      <h3>Compare with the original</h3>
      <p>Start at 1 for the first observed residue, regardless of PDB numbering. Pick 1–12 residues on each side. A loop needs intact flanking anchors.</p>
      <pre class="tsTrace" id="tsDonorTrace" aria-label="Original and replacement sequences" tabindex="0"></pre>
      <p id="tsDefinition"></p>
      <p>For one residue, an optional three-character code labels a custom definition. The code adds no force-field parameters. Review geometry before accepting a change.</p>
      <div class="tsRow"><button id="tsSwap" class="outline">Preview replacement</button></div>
      <div class="tsReport" id="tsSwapQuality"></div>
      <div class="tsRow tsActions"><button class="primary" id="tsApply" disabled>Apply to a copy</button></div>
    </div>
  </div>
  <div id="tsRefinePanel" class="tsPane" role="tabpanel" aria-labelledby="tsRefine" hidden>
    <div class="tsForm">
      <h4>Local geometry</h4>
      <label>Observed positions<input id="tsSites" type="text" placeholder="e.g. 8, 11–14" maxlength="420"></label>
      <div class="tsRow"><button id="tsSelection" class="outline">Use selection</button></div>
      <label class="tsCheck"><input id="tsBackbone" type="checkbox">Include loop backbone</label>
      <p id="tsRange"></p>
      <button id="tsQueue" class="primary">Queue in Scheduler</button>
      <h4>Jobs for this entry</h4>
      <label>Refinement<select id="tsJobs"></select></label>
      <button class="outline" id="tsCheck">Check result</button>
    </div>
    <div class="tsReview">
      <h3>Refinement review</h3>
      <p>Use one complete standard heavy-atom chain of up to 600 residues. Modified residues, unresolved chemistry and missing atoms require preparation first.</p>
      <p id="tsSiteNames" class="tsMono"></p>
      <progress id="tsProgress" max="100" aria-label="Job progress" hidden></progress>
      <p id="tsState" role="status"></p>
      <div class="tsReport" id="tsReviewQuality"></div>
      <div class="tsRow tsActions"><button id="tsApplyReview" class="primary" disabled>Apply to a copy</button></div>
    </div>
  </div>
</div>
<div id="tsStatus" role="status"></div>`

function node(tag,text,cls=''){
  const el=document.createElement(tag)
  el.textContent=text
  if(cls)el.className=cls
  return el
}
const chainName=c=>'Chain '+(c.chain||'–')+' · '+c.ids.length+' aa'
const options=(el,pairs,pick)=>{
  el.replaceChildren(...pairs.map(([t,v])=>new Option(t,v)))
  if(pairs.some(([,v])=>String(v)===pick))el.value=pick
  el.disabled=!pairs.length
}
const nameOf=(r)=>[r.chain,r.name,r.number+(r.icode||'')].filter(Boolean).join(' ')
function readList(key){
  try{
    const records=JSON.parse(localStorage.getItem(key)||'[]')
    return Array.isArray(records)?records.filter(x=>x&&typeof x==='object'):[]
  }catch{return []}
}
const modelsKey='templateDefinitions-v1',jobsKey='localRefinement-v1'
function renderSequence(host,a){
  host.replaceChildren()
  let offsetA=1,offsetB=1
  for(let from=0;from<a.top.length;from+=50){
    const top=a.top.slice(from,from+50),bottom=a.bottom.slice(from,from+50)
    for(const [name,line,number] of [['Template',top,offsetA],['Target',bottom,offsetB]]){
      host.append(node('strong',name.padEnd(9)+String(number).padStart(4)+'  '))
      let text='',prev=''
      for(let i=0;i<line.length;i++){
        const style=top[i]===bottom[i]?'':top[i]==='-'||bottom[i]==='-'?'tsGap':'tsDiff'
        if(style!==prev&&text){host.append(node('span',text,prev));text=''}
        text+=(i&&i%10===0?' ':'')+line[i]
        prev=style
      }
      host.append(node('span',text,prev),'\n')
    }
    host.append('\n')
    offsetA+=top.replaceAll('-','').length
    offsetB+=bottom.replaceAll('-','').length
  }
}
function review(host,result){
  const q=result.quality
  host.replaceChildren(node('h4','Local geometry'))
  const count=(n,unit)=>n+' '+unit+(n===1?'':'s')
  host.append(node('p',count(q.errors,'error')+' · '+count(q.warnings,'warning')+' · '+count(result.sites.length,'site')+' to review'))
  const list=node('ul','')
  for(const item of result.notes||[])list.append(node('li',item))
  if(list.childElementCount)host.append(list)
  if(q.issues?.length){
    const more=node('details',''),items=node('ul','')
    more.append(node('summary','Inspect geometry flags ('+q.issues.length+')'),items)
    for(const issue of q.issues)items.append(node('li',issue))
    more.open=!!q.errors
    host.append(more)
  }
}

export function openTemplateStudio(ctx,payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  const {current,docs,act,io,add,makeProject}=ctx
  const doc=current(),parent=doc.model
  if(doc.preview)throw Error('Finish the active mutation preview first.')
  if(!document.getElementById('tsStyle')){
    const link=document.createElement('link')
    Object.assign(link,{id:'tsStyle',rel:'stylesheet',href:new URL('./template-studio.css',import.meta.url).href})
    document.head.append(link)
  }
  const dialog=node('dialog','')
  dialog.id='templateStudio'
  dialog.setAttribute('aria-labelledby','tsTitle')
  dialog.innerHTML=markup
  const $=id=>dialog.querySelector('#ts'+id)
  const value=id=>$(id).value
  const text=(id,s)=>$(id).textContent=s
  const status=(s,error=false)=>{
    text('Status',s)
    $('Status').classList.toggle('tsError',error)
    $('Status').scrollTop=0
  }
  const safe=fn=>async()=>{
    try{await fn()}catch(e){status(e.message||String(e),true)}
  }
  const guard=()=>{
    if(doc!==current()||doc.model!==parent||doc.preview)throw Error('The source changed. Reopen this tool from the current model.')
  }
  const saved=readList(modelsKey),chainMap=new Map(),copies=[]
  for(const d of docs.filter(d=>!d.preview)){
    try{
      const set=chains(d.model)
      if(set.length){
        chainMap.set(d,set)
        for(const chain of set)copies.push({d,chain})
      }
    }catch{ /* A non-protein entry is ineligible as a template. */ }
  }
  const entries=[...chainMap.keys()]
  const entry=id=>entries.find(d=>d.entryId===value(id))
  const chosen=(d,id)=>chainMap.get(d)?.find(c=>c.chain===value(id))
  const mainChain=chainMap.get(doc)?.[0],marked=selectedSites(doc.options)
  const selectedChain=chainMap.get(doc)?.find(c=>c.ids.includes(marked.at(-1)))||mainChain
  const label=d=>d.name+' · r'+d.cursor
  const chainOptions=(d,id,c)=>options($(id),(chainMap.get(d)||[]).map(r=>[chainName(r),r.chain]),c)
  text('Parent',label(doc))
  options($('Source'),entries.map(d=>[label(d),d.entryId]),doc.entryId)
  options($('DonorSource'),entries.map(d=>[label(d),d.entryId]),entries.find(d=>d!==doc)?.entryId)
  options($('CopySource'),copies.map(({d,chain},i)=>[d.name+' · '+chainName(chain),i]))
  chainOptions(entry('Source'),'Chain',selectedChain?.chain)
  chainOptions(doc,'Receiver',selectedChain?.chain)
  chainOptions(entry('DonorSource'),'DonorChain')
  if(selectedChain){
    const positions=marked.map(ri=>selectedChain.ids.indexOf(ri)).filter(i=>i>=0).sort((a,b)=>a-b)
    if(positions.length){
      $('Start').value=positions[0]+1
      if(positions.length<=12&&positions.at(-1)-positions[0]+1===positions.length)$('Count').value=positions.length
    }
  }
  // Template review. A stale preview must never open after a field change.
  let built,swap,refined,previewTimer,poll,epoch=0
  function readTarget(){
    const c=chosen(entry('Source'),'Chain')
    if(!c)throw Error('Open a protein structure file or find a template in Peptide Explorer.')
    return c
  }
  function updateAlignment(a){
    const pct=v=>(100*v).toFixed(1)+'%'
    const stats=[['Coverage',pct(a.coverage)],['Identity',pct(a.identity)],['Aligned',a.paired],[a.changes===1?'Change':'Changes',a.changes],[a.gaps===1?'Gap':'Gaps',a.gaps]]
    $('Metrics').replaceChildren(...stats.map(([label,n])=>{
      const span=node('span',label)
      span.prepend(node('b',n))
      return span
    }))
    const count=(n,label)=>n+' '+label+' residue'+(n===1?'':'s')
    text('Summary',count(a.template.length,'template')+' · '+count(a.target.length,'target'))
    renderSequence($('Alignment'),a)
    $('Metrics').hidden=$('Alignment').hidden=$('Legend').hidden=false
  }
  function refreshTarget(){
    clearTimeout(previewTimer)
    built=null
    $('OpenModel').disabled=$('ToRefine').disabled=true
    $('Metrics').hidden=$('Alignment').hidden=$('Legend').hidden=true
    $('ModelQuality').replaceChildren()
    text('Summary','Choose a template and enter the sequence you want to inspect.')
    const ready=!!value('Target').trim()&&!!entry('Source')
    $('Build').disabled=!ready
    if(!ready)return
    text('Summary','Comparing sequences…')
    previewTimer=setTimeout(()=>{
      try{updateAlignment(alignment(readTarget().sequence,value('Target')))}
      catch(e){text('Summary',e.message);$('Build').disabled=true}
    },160)
  }
  const selectSource=()=>{
    chainOptions(entry('Source'),'Chain')
    refreshTarget()
  }
  $('Source').onchange=selectSource
  $('Chain').onchange=refreshTarget
  $('Copy').disabled=!copies.length
  $('Copy').onclick=()=>{
    $('Target').value=copies[+value('CopySource')].chain.sequence
    refreshTarget()
    $('Target').focus()
  }
  $('Target').oninput=$('Target').onchange=refreshTarget
  if(payload?.target)$('Target').value=String(payload.target)
  else if(selectedChain){
    $('CopySource').value=String(copies.findIndex(c=>c.chain===selectedChain))
    $('Target').value=selectedChain.sequence
  }
  refreshTarget()
  for(const [id,command] of [['Fetch','fetch'],['Import','open']])$(id).onclick=safe(async()=>{
    const target=value('Target')
    dialog.close()
    try{await act(command)}
    finally{if(current()&&!document.querySelector('dialog[open]:not([data-workspace-docked])'))openTemplateStudio(ctx,{target})}
  })
  $('Build').onclick=safe(()=>{
    guard()
    clearTimeout(previewTimer)
    const src=entry('Source')
    const result=buildTemplate(src.model,readTarget().chain,value('Target'))
    updateAlignment(result.alignment)
    built={...result,src,modelAtBuild:src.model,chain:value('Chain')}
    review($('ModelQuality'),built)
    $('OpenModel').disabled=false
    $('ToRefine').disabled=!result.sites.length
    status('Review the aligned residues and quality flags. Opening a copy leaves the template unchanged.')
  })
  function openCopy(copy,sites,refine=false){
    guard()
    const picked=[...new Set(sites.filter(i=>copy.model.residues[i]))]
    if(picked.length){
      copy.options.selected=picked.at(-1)
      copy.options.marked=picked
    }
    dialog.close()
    add(copy)
    if(refine)openTemplateStudio(ctx,{tab:'refine'})
  }
  function openBuilt(refine){
    if(!built||built.src.model!==built.modelAtBuild||!docs.includes(built.src))throw Error('Preview the current template again.')
    const source=label(built.src)+' · chain '+(built.chain||'–')
    const a=built.alignment
    const copy=makeProject({kind:'pdb',text:toPDB(built.model)},{
      name:'Model · '+built.src.name,source:'Template · '+source,
      description:'Template-based model · '+a.paired+' aligned sites · '+a.gaps+(a.gaps===1?' gap.':' gaps.')+' Inspect changed sites and missing coordinates first.'})
    copy.properties={'Template':source.slice(0,120),'Target coverage (%)':+(a.coverage*100).toFixed(2),
      'Identity (%)':+(a.identity*100).toFixed(2),'Alignment gaps':a.gaps,'Substitutions':a.changes}
    copy.dirty=true
    copy.saved=-1
    openCopy(copy,built.sites,refine)
  }
  $('OpenModel').onclick=safe(()=>openBuilt(false))
  $('ToRefine').onclick=safe(()=>openBuilt(true))
  // Coordinates and labels of saved definitions stay local to this profile.
  function populateLibrary(index=''){
    options($('Shelf'),[['From an open entry',''],...saved.map((r,i)=>[r.name+' · '+r.sequence,i])],index)
    refreshDonor()
  }
  function span(d,id,start,count){
    const c=chosen(d,id)
    if(!c)throw Error('Choose an available protein chain.')
    const i=Number(value(start))-1,n=Number(value(count))
    if(!Number.isInteger(i)||i<0||!Number.isInteger(n)||n<1||n>12||i+n>c.ids.length)
      throw Error('Choose 1–12 residues inside the observed sequence of chain '+(c.chain||'–')+'.')
    return {chain:c.chain,start:i,count:n}
  }
  const receiver=()=>span(doc,'Receiver','Start','Count')
  function donor(){
    if(value('Shelf')!=='')return saved[+value('Shelf')]
    const d=entry('DonorSource')
    const region=span(d,'DonorChain','DonorStart','DonorCount')
    const name=value('Name').trim()||((region.chain||'–')+' '+(region.start+1)+' · '+d.name).slice(0,40)
    return defineFragment(d.model,{...region,name,code:region.count===1?value('Code').trim().toUpperCase():''})
  }
  function refreshDonor(){
    swap=null
    $('Apply').disabled=true
    $('SwapQuality').replaceChildren()
    $('Live').hidden=value('Shelf')!==''
    $('Remove').disabled=!$('Live').hidden
    $('Code').disabled=+value('DonorCount')!==1
    $('Swap').disabled=true
    $('Save').disabled=true
    text('DonorTrace','')
    try{
      const fragment=donor()
      $('Save').disabled=false
      const kind=fragment.sequence.length===1?(fragment.code||'observed coordinates'):'donor backbone angles'
      text('Definition',fragment.name+' · '+kind)
      const {start,count}=receiver(),c=chosen(doc,'Receiver')
      const before=c.sequence.slice(Math.max(0,start-6),start),after=c.sequence.slice(start+count,start+count+6)
      const pad=Math.max(fragment.sequence.length,count)
      const row=(label,seq)=>label.padEnd(12)+before+'  '+seq.padEnd(pad,'-')+'  '+after
      text('DonorTrace',row('Original',c.sequence.slice(start,start+count))+'\n'+row('Proposed',fragment.sequence))
      $('Swap').disabled=false
    }catch(e){
      text('DonorTrace','Choose an observed range.')
      text('Definition',e.message)
    }
  }
  for(const id of ['Start','Count','DonorStart','DonorCount','Name','Code'])$(id).oninput=$(id).onchange=refreshDonor
  $('Receiver').onchange=$('DonorChain').onchange=$('Shelf').onchange=refreshDonor
  $('DonorSource').onchange=()=>{chainOptions(entry('DonorSource'),'DonorChain');refreshDonor()}
  $('Save').onclick=safe(()=>{
    const f=donor()
    if(saved.length>=80)throw Error('Remove a definition before saving another. This library holds 80 entries.')
    localStorage.setItem(modelsKey,JSON.stringify([...saved,f]))
    saved.push(f)
    populateLibrary(String(saved.length-1))
    status('Saved '+f.name+' in this local library.')
  })
  $('Remove').onclick=safe(()=>{
    if(!confirm('Remove this definition from the local library? Open structures will keep their coordinates.'))return
    const i=+value('Shelf')
    localStorage.setItem(modelsKey,JSON.stringify(saved.filter((_,n)=>n!==i)))
    saved.splice(i,1)
    populateLibrary()
    status('Removed the saved definition.')
  })
  $('Swap').onclick=safe(()=>{
    guard()
    swap=previewSwap(parent,{...receiver(),fragment:donor()})
    review($('SwapQuality'),swap)
    $('Apply').disabled=false
    status('Check the proposed geometry. Undo in the copy returns to its original coordinates.')
  })
  $('Apply').onclick=safe(()=>openCopy(editedCopy(doc,swap.edit),swap.sites))
  populateLibrary()

  const tickets=readList(jobsKey).filter(x=>x.entryId===doc.entryId&&typeof x.id==='string')
  if(typeof payload?.jobId==='string'&&!tickets.some(t=>t.id===payload.jobId))
    tickets.unshift({id:payload.jobId,revision:doc.cursor})
  function jobs(id){
    options($('Jobs'),tickets.map(j=>['r'+j.revision+' · '+(j.label||'Review')+' · '+j.id.slice(0,8),j.id]),id)
    $('Check').disabled=!tickets.length
    invalidateReview()
  }
  function invalidateReview(){
    clearTimeout(poll)
    epoch++
    refined=null
    $('ApplyReview').disabled=true
    $('Progress').hidden=true
    $('ReviewQuality').replaceChildren()
    text('State',tickets.length?'Check a saved job to review its original sites and results.':'Queue a refinement to review its geometry here.')
  }
  function siteList(){
    if(!mainChain||chainMap.get(doc).length!==1||mainChain.ids.length!==parent.residues.length)
      throw Error('Choose a single protein chain with standard residues only.')
    const ids=new Set()
    const loop=$('Backbone').checked
    for(const token of value('Sites').trim().split(/[,;\s]+/)){
      const m=token.match(/^(\d+)(?:[-–](\d+))?$/)
      if(!m)throw Error('Enter positions such as 3, 7 or 11–14.')
      const start=Number(m[1]),end=Number(m[2]||m[1])
      if(start<1||end<start||end>mainChain.ids.length)throw Error('Enter positions from 1 to '+mainChain.ids.length+'.')
      for(let i=start;i<=end;i++)ids.add(mainChain.ids[i-1])
    }
    const sites=[...ids].sort((a,b)=>a-b)
    if(sites.length>(loop?12:32))throw Error('Choose at most '+(loop?12:32)+' positions.')
    if(loop&&(!sites[0]||sites.at(-1)===parent.residues.length-1||sites.at(-1)-sites[0]+1!==sites.length))
      throw Error('Choose an internal consecutive loop with a flanking residue on each side.')
    return sites
  }
  const describe=sites=>sites.map(i=>nameOf(parent.residues[i])).join(' · ')
  function checkSites(){
    const loop=$('Backbone').checked
    text('Range',loop?'Choose 1–12 consecutive internal positions. Positions start at 1.':'Select up to 32 side chains. Count from 1 in the observed chain.')
    try{
      text('SiteNames','Current selection · '+describe(siteList()))
      $('Queue').disabled=false
    }catch(e){
      text('SiteNames',e.message)
      $('Queue').disabled=true
    }
  }
  const useSelection=()=>{
    $('Sites').value=marked.map(i=>i+1).join(', ')
    checkSites()
  }
  const checkJob=safe(async()=>{
    guard()
    const id=value('Jobs')
    if(!id)return
    invalidateReview()
    const at=epoch
    text('State','Checking Scheduler…')
    let r
    try{r=await reviewResult(io,doc,id)}
    catch(e){
      if(!dialog.open||epoch!==at)return
      text('State',e.message||String(e))
      throw e
    }
    if(!dialog.open||epoch!==at)return
    guard()
    const caption=[r.state,Number.isFinite(r.progress)?Math.round(r.progress)+'%':'',r.message].filter(Boolean)
    text('State',caption.join(' · '))
    if(r.edit){
      refined=r
      text('State',r.state+' · '+(r.backbone?'Loop':'Side chains')+' · '+describe(r.sites))
      $('ApplyReview').disabled=false
      review($('ReviewQuality'),r)
      if(!$('RefinePanel').hidden)status('Finished '+id.slice(0,8)+'. Check the geometry before applying the result to a copy.')
    }else if(!['Failed','Canceled','Cancelled','Interrupted','Complete'].includes(r.state)){
      $('Progress').hidden=false
      if(Number.isFinite(r.progress))$('Progress').value=r.progress
      else $('Progress').removeAttribute('value')
      poll=setTimeout(checkJob,5000)
    }else if(!$('RefinePanel').hidden)status(caption.join(' · '),true)
  })
  $('Queue').onclick=safe(async()=>{
    guard()
    const sites=siteList(),loop=$('Backbone').checked,revision=doc.cursor
    $('RefinePanel').inert=true
    $('Done').disabled=true
    status('Submitting the selected coordinates to Compute Scheduler…')
    try{
      const result=await queueReview(io,doc,sites,loop)
      const job={id:result.id,entryId:doc.entryId,revision,label:(loop?'Loop':'Side chains')+' · '+sites.length}
      const existing=readList(jobsKey).filter(j=>j.id!==job.id)
      const old=tickets.findIndex(t=>t.id===job.id)
      if(old>=0)tickets.splice(old,1)
      tickets.unshift(job)
      jobs(job.id)
      status('Queued '+job.id+'. You can close this window and return to Refine later.')
      try{localStorage.setItem(jobsKey,JSON.stringify([job,...existing].slice(0,300)))}
      catch{status('Queued '+job.id+'. Local history is full. Keep the job ID to reopen from Scheduler.',true)}
      if(dialog.open)void checkJob()
    }finally{
      $('RefinePanel').inert=false
      $('Done').disabled=false
    }
  })
  $('Selection').onclick=useSelection
  $('Sites').oninput=$('Sites').onchange=$('Backbone').onchange=checkSites
  $('Jobs').onchange=invalidateReview
  $('Check').onclick=checkJob
  $('ApplyReview').onclick=safe(()=>openCopy(editedCopy(doc,refined.edit),refined.sites))
  useSelection()
  jobs(payload?.jobId)

  function page(tab,focus=true){
    for(const id of pages){
      $(id).setAttribute('aria-selected',String(tab===id))
      $(id).tabIndex=tab===id?0:-1
      $(id+'Panel').hidden=tab!==id
    }
    $('Body').scrollTop=0
    status(tab==='Template'?'Select a chain, then replace the target sequence to review its alignment.':
      tab==='Donor'?'Saved definitions stay in this local profile. Undo in the edited copy restores its parent.':
      'Scheduler keeps running after you close this tool. Review results on the original entry and revision.')
    if(focus)$(tab).focus()
  }
  for(const [i,tab] of pages.entries()){
    $(tab).onclick=()=>page(tab)
    $(tab).onkeydown=e=>{
      const to={ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[e.key]
      if(to!=null){e.preventDefault();page(pages[to])}
    }
  }
  $('Done').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if($('Done').disabled)e.preventDefault()}
  dialog.onclose=()=>{
    clearTimeout(previewTimer)
    clearTimeout(poll)
    epoch++
    dialog.remove()
  }
  const tab=payload?.jobId?'Refine':pages.find(t=>t.toLowerCase()===payload?.tab)||'Template'
  page(tab,false)
  document.body.append(dialog)
  dialog.showModal()
  $(tab).focus()
  if(payload?.jobId)void checkJob()
}
