import {cofoldPilot} from './cofold-pilot.js'
import {readState,listState,queueState,stateCSV,summarize,canOverlay} from './state-api.js'

const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className})
const hit=n=>Number.isFinite(n)&&n<=2
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—'
const rms=n=>n>2&&n<2.005?'>2.00':fmt(n)
const names={baseline:'Original × 2',diverse:'Original + alt.',prepared:'Site screen'}
const origins={primary:'Input',repeat:'Repeat',variant:'Alt.'}
const caption=p=>origins[p.origin]+' · '+p.id
const poses=t=>Object.values(t.searches).flatMap(s=>s.poses)
const ranked=(t,pool)=>{
  const lookup=new Map(poses(t).map(p=>[p.key,p]))
  return t.orders[pool].map(k=>lookup.get(k))
}
const cell=(tr,value,cls='')=>{
  const td=tr.insertCell()
  td.className=cls
  td.append(value)
  return td
}
const rowHeader=(tr,value)=>{
  const th=el('th')
  th.scope='row'
  th.append(value)
  tr.append(th)
  return th
}
function table(label,head){
  const root=el('table')
  root.setAttribute('aria-label',label)
  const tr=root.createTHead().insertRow()
  for(const name of head)tr.append(Object.assign(el('th',name),{scope:'col'}))
  root.createTBody()
  return root
}
function keyboard(buttons,selected,columns=1){
  buttons.forEach((b,i)=>{
    const active=i===selected
    b.tabIndex=active?0:-1
    b.setAttribute('aria-pressed',active)
    b.onkeydown=e=>{
      const next={ArrowDown:i+columns,ArrowUp:i-columns,ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:buttons.length-1}[e.key]
      if(next==null)return
      e.preventDefault()
      buttons[next]?.click()
    }
  })
}
const markup='<header><h2 id="srTitle">Ligand states &amp; site checks</h2>'+
  '<label>Report<select id="srJob"><option value="">Bundled study</option></select></label>'+
  '<button id="srRefresh">Refresh</button><button id="srExport" class="outline" disabled>Save CSV</button><button id="srClose">Done</button></header>'+
  '<div id="srStrip"><b id="srInfo" role="status">Loading report…</b><span id="srHint"></span></div>'+
  '<div id="srMain" hidden><section id="srPanel" tabindex="0" aria-label="Paired results">'+
  '<div class="srLine"><h3>Paired searches</h3><small><label>Alignment<select id="srAlign"><option value="symmetry">Global</option><option value="local">Local site</option></select></label></small></div>'+
  '<div id="srCompare"></div><p id="srNotes" class="srMuted"></p>'+
  '<div class="srLine"><h3>RMSD by seed <small>Å</small></h3><label>Show<select id="srMetric">'+
  '<option value="first">First pose</option><option value="best">Closest of five</option></select></label></div>'+
  '<div id="srMatrix"></div><p id="srFinding"></p><div id="srMethods"></div></section>'+
  '<section id="srReview" tabindex="0" aria-label="Selected pose review">'+
  '<div id="srSelection" aria-live="polite"></div>'+
  '<div id="srOpen" hidden><button class="outline" id="srOverlay" aria-describedby="srOverlayNote">Open 3D overlay</button>'+
  '<small id="srOverlayNote">Global fit · prediction and reference in a new tab.</small></div>'+
  '<div id="srRanking"></div><div id="srPoseInfo" aria-live="polite"></div><div id="srControl"></div></section></div>'+
  '<div id="srWaiting"></div><div id="srActions"><span id="srStatus" role="status"></span>'+
  '<button id="srCofold" disabled>Cofolding pilot…</button><button class="outline" id="srQueue" hidden>Show in Scheduler</button><button class="primary" id="srSubmit">Queue study · local CPU</button></div>'

function errorBar(group,max){
  const wrap=el('div','','srInterval')
  const track=el('span','','srTrack')
  track.setAttribute('aria-hidden','true')
  const bar=el('i','',group.pool)
  bar.style.width=(group.mean==null?0:group.mean*100/max)+'%'
  track.append(bar)
  wrap.append(track,el('span',fmt(group.mean)))
  wrap.title='Mean first-pose RMSD · '+fmt(group.mean)+' Å. Scale 0–'+max+' Å'
  return wrap
}
function comparison(root,groups,active,select){
  const t=table('Search and scoring comparison. Use up and down to inspect a method.',
    ['Search pair','Mean Å','Top 1','Top 5','Any','Valid','Pass'])
  const max=Math.max(1,Math.ceil(Math.max(...groups.map(g=>g.mean))))
  const buttons=[]
  for(const [i,g] of groups.entries()){
    const tr=t.tBodies[0].insertRow()
    if(i%2===0)tr.className='srFirst'
    const b=el('button')
    b.textContent=names[g.pool]
    b.setAttribute('aria-label',names[g.pool]+', '+g.hits+' of '+g.n+' first pose hits')
    rowHeader(tr,b)
    buttons.push(b)
    tr.onclick=()=>select(i)
    cell(tr,errorBar(g,max))
    cell(tr,g.hits,g.hits?'srHit':'')
    cell(tr,g.top5,g.top5?'srHit':'')
    cell(tr,g.available)
    cell(tr,g.valid)
    cell(tr,g.pass)
  }
  keyboard(buttons,active)
  root.replaceChildren(t)
}
function matrix(root,report,group,mode,active,select){
  const seeds=report.rows[0].attempts.map(t=>t.seed)
  const t=table(names[group.pool]+' RMSD. Select a seed with the arrow keys.',
    ['Reference','Protein · ligand',...seeds.map(n=>'Seed '+n)])
  const buttons=[]
  for(const c of report.rows){
    const tr=t.tBodies[0].insertRow()
    rowHeader(tr,el('code',c.code))
    cell(tr,c.title)
    for(const a of c.attempts){
      const list=ranked(a,group.pool)
      const v=list.length?Math.min(...list.slice(0,mode==='best'?5:1).map(p=>p[group.metric])):null
      const label=v==null?'Failed':(hit(v)?'✓ ':'')+rms(v)
      const button=el('button',label,hit(v)?'srHit':v==null?'srWarn':'')
      button.setAttribute('aria-label',c.code+' seed '+a.seed+' · '+(v==null?'Failed':(hit(v)?'Hit ':'Miss ')+rms(v)+' Å'))
      const index=buttons.push(button)-1
      button.onclick=()=>select(index)
      cell(tr,button)
    }
  }
  keyboard(buttons,active,seeds.length)
  root.replaceChildren(t)
}
function selectedPose(box,p,t,row){
  box.replaceChildren()
  if(!p)return
  const state=t.searches[p.origin].state
  const line=el('div','','srLine')
  line.append(el('b',caption(p)+' · '+(p.pass?'Screen passed':'Screen flagged'),p.pass?'srHit':'srWarn'),
    el('span','Global '+rms(p.symmetry)+' Å   ·   Local '+rms(p.local)+' Å'))
  const metrics=(...labels)=>{
    const strip=el('div','','srMetrics')
    for(const label of labels)strip.append(el('span',label))
    return strip
  }
  box.append(line,metrics('State '+state.state,'Conformer '+state.conformer,'Charge '+state.charge,'Strain '+fmt(p.strain)+' kcal/mol'),
    metrics('Geometry '+(p.valid?'passed':'flagged'),'Receptor clashes '+p.clashes,'Inversions '+p.inversions,'Internal overlaps '+p.internal))
  const sites=el('div','','srSites')
  p.sites.forEach(({distance,kind},i)=>{
    const water=kind==='water',source=[...row.waters,...row.ions][i]
    const flag=distance<(water?2.35:1.75)
    sites.append(el('span',(water?'Water ':'Zn ')+source.id+' · '+fmt(distance)+' Å'+(flag?' · close':''),flag?'srWarn':''))
  })
  if(sites.childElementCount)box.append(sites)
  if(row.gaps.length)box.append(el('span','Chain gap · '+row.gaps.map(g=>g.left+'–'+g.right).join(', '),'srWarn'))
}
function ranking(root,detail,t,group,row,best,selectPose){
  const ordered=ranked(t,group.pool)
  root.replaceChildren()
  selectedPose(detail,null)
  selectPose(null)
  if(!ordered.length){
    root.append(el('p','No pose order available for this pair of searches.','srWarn'))
    return
  }
  const tableNode=table('Poses by '+names[group.pool]+' order, scores in kcal/mol',
    ['Rank','Source','Vina','Strain',group.metric==='local'?'Local Å':'Global Å','Screen'])
  const buttons=[]
  const select=i=>{
    keyboard(buttons,i)
    selectedPose(detail,ordered[i],t,row)
    selectPose(ordered[i])
    buttons[i].focus({preventScroll:true})
    const bounds=tableNode.tBodies[0].rows[i].getBoundingClientRect()
    const top=tableNode.tHead.getBoundingClientRect().bottom
    const bottom=root.getBoundingClientRect().bottom
    if(bounds.top<top)root.scrollTop+=bounds.top-top
    else if(bounds.bottom>bottom)root.scrollTop+=bounds.bottom-bottom
  }
  for(const [i,p] of ordered.entries()){
    const tr=tableNode.tBodies[0].insertRow()
    const b=el('button',i+1)
    b.setAttribute('aria-label','Inspect rank '+(i+1)+' · '+caption(p))
    buttons.push(b)
    rowHeader(tr,b)
    tr.onclick=()=>select(i)
    cell(tr,caption(p))
    cell(tr,fmt(p.vina),'srScored')
    cell(tr,fmt(p.strain),p.strain==null||p.strain>10?'srWarn':'')
    const error=p[group.metric]
    cell(tr,(hit(error)?'✓ ':'')+rms(error),hit(error)?'srHit':'')
    cell(tr,p.pass?'Pass':'Flag',p.pass?'srHit':'srWarn')
  }
  const chosen=best?ordered.slice(0,5).reduce((a,b)=>a[group.metric]<=b[group.metric]?a:b):ordered[0]
  keyboard(buttons,ordered.indexOf(chosen))
  root.append(tableNode)
  root.scrollTop=0
  selectedPose(detail,chosen,t,row)
  selectPose(chosen)
}
function controls(root,row,t){
  root.replaceChildren()
  const details=el('details')
  details.append(el('summary','Chemistry & atom mapping · '+row.atoms+' heavy atoms'),
    el('p','Global fit · '+row.aligned+' Cα · '+fmt(row.fit)+' Å. Local fit · '+row.localAligned+' Cα · '+fmt(row.localFit)+' Å.'))
  for(const [key,s] of Object.entries(t.searches)){
    if(s.failure){root.append(el('p',origins[key]+' failed · '+s.failure,'srWarn'));continue}
    if(s.fallback?.length)root.append(el('p','Approximate atom types · '+s.fallback.join(', '),'srWarn'))
    const q=s.state
    details.append(el('b',origins[key]+' · seed '+s.seed+' · '+q.reason),
      el('p','State '+q.state+' · Conformer '+q.conformer+' · Charge '+q.charge+' · Ring RMSD '+fmt(q.ringRms)+' Å'),
      el('code',q.smiles),el('p','Input atom indices · '+q.atomMap.join(' ')))
  }
  for(const w of row.waters)details.append(el('p','Water '+w.id+' · support '+w.support+' · '+fmt(w.distance)+' Å apart'))
  root.append(details)
}
function methods(root,report){
  const details=el('details')
  details.append(el('summary','Methods and study record'),
    el('p','Each pair shares one Vina run. The second run repeats the input or switches to an alternative using the same second seed. A 22 Å box covers the known site. Up to ten poses per run are interleaved and duplicates within 1 Å removed.'),
    el('p','The site screen moves passing poses ahead of flagged ones, keeping Vina order within each group. Fixed waters and zinc are checked after docking. Their positions do not establish occupancy or coordination.'),
    el('p','Valid geometry checks receptor and internal clashes, stereocenters and local distortion. Passing also requires MMFF94s strain ≤ 10 kcal/mol and nearest heavy atoms ≥ 2.35 Å from waters and ≥ 1.75 Å from Zn. Scores do not establish affinity or the predominant chemical state.'),
    el('p','Symmetry-aware ligand RMSD uses a global or local protein fit. The 95% bootstrap interval resamples proteins with their repeated seeds together. This small panel limits generalization. Failed pairs count as misses and have no measurable RMSD.'),
    el('p',Object.entries(report.versions).map(([k,v])=>k+' '+v).join(' · ')),
    el('small','Panel SHA-256'),el('code',report.panel),el('small','Prediction manifest SHA-256'),el('code',report.trialHash))
  root.replaceChildren(details)
}

export function stateReview({io,openOverlay},{id,jobId=id}={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.getElementById('stateReview')?.remove()
  if(!document.getElementById('srStyle'))document.head.append(Object.assign(el('link'),{
    id:'srStyle',rel:'stylesheet',href:new URL('./state-review.css',import.meta.url).href}))
  const dialog=el('dialog')
  dialog.id='stateReview'
  dialog.setAttribute('aria-labelledby','srTitle')
  dialog.innerHTML=markup
  const $=name=>dialog.querySelector('#sr'+name)
  let report,groups,seeds,methodIndex=2,seedIndex=0,epoch=0,timer,selected,showOverlay=false
  function status(message,warning=false){
    $('Status').textContent=message
    $('Status').classList.toggle('srWarn',warning)
  }
  function inspect(i,focus=false){
    seedIndex=i
    const group=groups[methodIndex],{row,t}=seeds[i]
    keyboard([...$('Matrix').querySelectorAll('button')],i,row.attempts.length)
    if(focus)$('Matrix').querySelector('[aria-pressed=true]').focus()
    const [first]=ranked(t,group.pool)
    const [before]=ranked(t,group.pool==='prepared'?'diverse':'baseline')
    const label=el('div','','srLine')
    label.append(el('h3',row.title),el('code',row.code+' · seed '+t.seed))
    const result=el('p','','srCallout')
    if(!first)result.append('Search unavailable')
    else {
      const brief=p=>caption(p)+' ('+rms(p[group.metric])+' Å)'
      const labels=group.pool==='prepared'?['Alternative Vina','Site screen']:['Original pair','Alternative pair']
      if(before&&before.key!==first.key)result.append(el('b',labels[0]+' '),brief(before)+' → ',el('b',labels[1]+' '),brief(first))
      else result.append(el('b',names[group.pool]+'   '),'First pose · '+brief(first))
    }
    const choice=t.requested===t.choice?t.choice:t.requested+' requested → '+t.choice+' used'
    $('Selection').replaceChildren(label,
      el('p','Apo '+row.inputs[0]+'   ·   Ligand '+row.inputs[1]+'   ·   '+t.generated+' generated   ·   '+choice,t.requested===t.choice?'srMuted':'srWarn'),
      result,el('small','Vina and strain in kcal/mol · select a rank to inspect site distances'))
    ranking($('Ranking'),$('PoseInfo'),t,group,row,$('Metric').value==='best',p=>{
      selected=p
      $('Open').hidden=!p||!showOverlay
      $('Overlay').title=p?'Open '+row.code+' · seed '+t.seed+' · '+caption(p):''
    })
    controls($('Control'),row,t,group)
    $('Review').scrollTop=0
  }
  function select(i,focus=false){
    methodIndex=i
    const group=groups[i]
    keyboard([...$('Compare').querySelectorAll('button')],i)
    if(focus)$('Compare').querySelector('[aria-pressed=true]').focus()
    const n=seeds.filter(({t})=>t.orders[group.pool][0]&&t.orders.baseline[0]&&t.orders[group.pool][0]!==t.orders.baseline[0]).length
    $('Finding').replaceChildren(el('b',names[group.pool]+'. '),
      'A pose within 2 Å was available in '+group.available+' of '+group.n+' trials. '+group.hits+' ranked first.'+
      (group.pool==='baseline'?'':' The top pose differed from the original pair in '+n+' trials.')+
      (group.missing?' Failed trials · '+group.missing+'.':''),
      el('span','First poses · '+group.clashes+' with clashes · mean strain '+fmt(group.strain)+' kcal/mol.'))
    $('Finding').append(el('span',group.low===group.high?
      'No variation in first-pose hit rates across proteins. Bootstrap uncertainty cannot be estimated.':
      'First-pose hit rate · 95% protein bootstrap interval '+fmt(group.low)+'–'+fmt(group.high)+'%.','srMuted'))
    matrix($('Matrix'),report,group,$('Metric').value,seedIndex,i=>inspect(i,true))
    inspect(seedIndex)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status(e.message,true)}}
  function waiting(note,message,error=false){
    $('Waiting').textContent=note
    $('Info').textContent='Ligand states'
    status(message,error)
  }
  async function refresh(id){
    const current=++epoch,valid=()=>dialog.open&&current===epoch
    clearTimeout(timer)
    $('Cofold').disabled=$('Export').disabled=true
    selected=null
    $('Open').hidden=true
    $('Main').hidden=$('Queue').hidden=true
    $('Waiting').hidden=false
    for(const k of ['Compare','Matrix','Selection','Ranking','PoseInfo','Control','Methods','Hint'])$(k).replaceChildren()
    waiting('Loading report…','Checking Compute Scheduler…')
    let jobs=[],offline=''
    try{jobs=await listState(io)}catch(e){offline=e.message||'Offline'}
    if(!valid())return
    const menu=$('Job'),job=jobs.find(j=>j.id===id)
    menu.replaceChildren(new Option('Bundled study',''),...jobs.map(j=>new Option(j.state+' · '+j.name+' · '+j.id.slice(0,8),j.id)))
    if(id&&!job)menu.add(new Option('Unavailable · '+id.slice(0,8),id))
    menu.value=id||''
    $('Queue').hidden=!job
    if(id&&!job){
      waiting('Report unavailable',offline||'This report is absent from the current queue. Choose another report or refresh.',true)
      return
    }
    if(job&&job.state!=='Complete'){
      waiting(job.state+(Number.isFinite(job.progress)?' · '+job.progress+'%':''),job.message||job.state,['Failed','Interrupted'].includes(job.state))
      if(['Running','Queued','Starting'].includes(job.state))timer=setTimeout(guard(()=>refresh(id)),8000)
      return
    }
    try{
      const next=await readState(io,id||undefined)
      if(!valid())return
      if(!next?.rows?.length){waiting('No results','Choose another study or queue a new search.');return}
      report=next
      showOverlay=!!openOverlay&&canOverlay(report)
      seeds=report.rows.flatMap(row=>row.attempts.map(t=>({row,t})))
      update()
      methods($('Methods'),report)
      const failed=seeds.reduce((n,{t})=>n+Object.values(t.searches).filter(s=>s.failure).length,0)
      $('Info').textContent=report.rows.length+' proteins × '+report.rows[0].attempts.length+' seeds · two searches per pair'+(failed?' · '+failed+' failed searches':'')
      $('Hint').textContent='✓ Pose recovered · symmetry RMSD ≤ 2 Å'
      $('Notes').textContent='Mean error, valid geometry and screen passes refer to first poses. Top 1, Top 5 and Any count trials with pose recovery by that rank. Site screen reorders the same alternative pool.'
      $('Waiting').hidden=true
      $('Main').hidden=$('Cofold').disabled=$('Export').disabled=false
      status(offline?'Offline · '+offline:'Select a ranking, then a seed. Use the arrow keys to move within a table.',!!offline)
    }catch(e){if(valid())waiting('Report unavailable',e.message,true)}
  }
  function update(){
    const metric=$('Align').value
    groups=summarize(report,metric).map(g=>({...g,metric}))
    comparison($('Compare'),groups,methodIndex,i=>select(i,true))
    select(methodIndex)
  }
  $('Align').onchange=update
  $('Metric').onchange=()=>select(methodIndex)
  $('Job').onchange=$('Refresh').onclick=guard(()=>refresh($('Job').value))
  $('Close').onclick=()=>dialog.close()
  $('Cofold').onclick=guard(()=>{
    if(!report||$('Cofold').disabled)return
    cofoldPilot({report,io,owner:dialog,onInspect(code,t,pool,fit){
      if(!dialog.open||$('Main').hidden)return
      $('Align').value=fit
      $('Metric').value='first'
      methodIndex=['baseline','diverse','prepared'].indexOf(pool)
      seedIndex=seeds.findIndex(item=>item.row.code===code&&item.t.seed===t.seed)
      update()
      $('Ranking').querySelectorAll('tbody button')[t.inspect]?.click()
      status((t.rank?'First recovered pose':'Closest miss')+' · '+code+' · seed '+t.seed+' · rank '+(t.inspect+1))
    }})
  })
  $('Overlay').onclick=guard(async()=>{
    if(!selected||!showOverlay||$('Overlay').disabled)return
    const {row,t}=seeds[seedIndex]
    $('Overlay').disabled=true
    try{
      await openOverlay(report,row.code,t.seed,selected.key)
      if(dialog.open)dialog.close()
    }finally{$('Overlay').disabled=false}
  })
  $('Export').onclick=guard(async()=>{
    const now=epoch
    const file=await io.write('csv','Ligand states and site checks',stateCSV(report),null)
    if(dialog.open&&epoch===now)status(file?'Study saved.':'Export canceled.')
  })
  $('Queue').onclick=guard(async()=>{await io.pane('show',{id:$('Job').value});dialog.close()})
  $('Submit').onclick=guard(async()=>{
    if($('Submit').disabled)return
    $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=true
    epoch++
    clearTimeout(timer)
    try{
      status('Submitting the public study to Compute Scheduler…')
      const task=await queueState(io)
      if(dialog.open)await refresh(task.id)
    }finally{
      $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=false
    }
  })
  dialog.addEventListener('close',()=>{epoch++;clearTimeout(timer);dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  $('Metric').value='first'
  guard(()=>refresh(jobId||''))()
}
