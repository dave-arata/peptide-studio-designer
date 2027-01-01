import {readContext,listContext,queueContext,contextCSV,summarize,canOverlay} from './context-api.js'

const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className})
const hit=n=>Number.isFinite(n)&&n<=2
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—'
const rms=n=>n>2&&n<2.005?'>2.00':fmt(n)
const names={vina:'Vina',vinardo:'Vinardo',consensus:'Consensus',apo:'Apo × 2',mixed:'Apo + alt.'}
const origins={primary:'Apo 1',repeat:'Apo 2',alternate:'Alt.',single:'Chain A'}
const caption=p=>origins[p.origin]+' · '+p.id
const poses=t=>Object.values(t.searches).flatMap(s=>s.poses)
const ranked=(t,pool,method)=>{
  const lookup=new Map(poses(t).map(p=>[p.key,p]))
  return t.orders[pool][method].map(k=>lookup.get(k))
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
const markup='<header><h2 id="crTitle">Receptor ensembles &amp; rescoring</h2>'+
  '<label>Report<select id="crJob"><option value="">Bundled study</option></select></label>'+
  '<button id="crRefresh">Refresh</button><button id="crExport" class="outline" disabled>Save CSV</button><button id="crClose">Done</button></header>'+
  '<div id="crStrip"><b id="crInfo" role="status">Loading report…</b><span id="crHint"></span></div>'+
  '<div id="crMain" hidden><section id="crPanel" tabindex="0" aria-label="Paired results">'+
  '<div class="crLine"><h3>Paired searches</h3><small>Mean pose error · lower is better</small></div>'+
  '<div id="crCompare"></div><p id="crNotes" class="crMuted"></p>'+
  '<div class="crLine"><h3>RMSD by seed <small>Å</small></h3><label>Show<select id="crMetric">'+
  '<option value="first">First pose</option><option value="best">Closest of five</option></select></label></div>'+
  '<div id="crMatrix"></div><p id="crFinding"></p><div id="crMethods"></div></section>'+
  '<section id="crReview" tabindex="0" aria-label="Selected pose review">'+
  '<div id="crSelection" aria-live="polite"></div><div id="crRanking"></div><div id="crPoseInfo" aria-live="polite"></div>'+
  '<div id="crOpen" hidden><button class="outline" id="crOverlay" aria-describedby="crOverlayNote">Open 3D overlay</button>'+
  '<small id="crOverlayNote">Predicted and experimental ligand positions in a new tab.</small></div>'+
  '<div id="crControl"></div></section></div>'+
  '<div id="crWaiting"></div><div id="crActions"><span id="crStatus" role="status"></span>'+
  '<button class="outline" id="crQueue" hidden>Show in Scheduler</button><button class="primary" id="crSubmit">Queue study · local CPU</button></div>'

function errorBar(group,max){
  const wrap=el('div','','crInterval')
  const track=el('span','','crTrack')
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
    ['Searches','Mean Å','Top 1','Top 5','Any','Pass','Clash'])
  const max=Math.max(1,Math.ceil(Math.max(...groups.map(g=>g.mean))))
  const buttons=[]
  for(const [i,g] of groups.entries()){
    const tr=t.tBodies[0].insertRow()
    if(i%2===0)tr.className='crFirst'
    const b=el('button')
    b.append(el('b',names[g.method]),el('span',names[g.pool]))
    b.setAttribute('aria-label',names[g.method]+' · '+names[g.pool]+', '+g.hits+' of '+g.n+' first pose hits')
    rowHeader(tr,b)
    buttons.push(b)
    tr.onclick=()=>select(i)
    cell(tr,errorBar(g,max))
    cell(tr,g.hits,g.hits?'crHit':'')
    cell(tr,g.top5,g.top5?'crHit':'')
    cell(tr,g.available)
    cell(tr,g.valid)
    cell(tr,g.clashes,g.clashes?'crWarn':'')
  }
  keyboard(buttons,active)
  root.replaceChildren(t)
}
function matrix(root,report,group,mode,active,select){
  const seeds=report.rows[0].attempts.map(t=>t.seed)
  const t=table(names[group.method]+' '+names[group.pool]+' RMSD. Select a seed with the arrow keys.',
    ['Reference','Protein · ligand',...seeds.map(n=>'Seed '+n)])
  const buttons=[]
  for(const c of report.rows){
    const tr=t.tBodies[0].insertRow()
    rowHeader(tr,el('code',c.code))
    cell(tr,c.title)
    for(const a of c.attempts){
      const list=ranked(a,group.pool,group.method)
      const v=list.length?Math.min(...list.slice(0,mode==='best'?5:1).map(p=>p.symmetry)):null
      const label=v==null?'Failed':(hit(v)?'✓ ':'')+rms(v)
      const button=el('button',label,hit(v)?'crHit':v==null?'crWarn':'')
      button.setAttribute('aria-label',c.code+' seed '+a.seed+' · '+(v==null?'Failed':(hit(v)?'Hit ':'Miss ')+rms(v)+' Å'))
      const index=buttons.push(button)-1
      button.onclick=()=>select(index)
      cell(tr,button)
    }
  }
  keyboard(buttons,active,seeds.length)
  root.replaceChildren(t)
}
function selectedPose(box,p) {
  box.replaceChildren()
  if(!p)return
  const label=el('b',caption(p)+' · '+(p.valid?'Pass':'Check geometry'),p.valid?'crHit':'crWarn')
  box.append(label,el('span','Chains within 5 Å · '+(p.chains.join(', ')||'none')),
    el('span','Internal overlaps '+p.internal+'   ·   Inversions '+p.inversions+'   ·   Local deviation '+p.distortion.toFixed(3)+' Å'))
}
function ranking(root,detail,t,group,selectPose){
  const ordered=ranked(t,group.pool,group.method)
  root.replaceChildren()
  selectedPose(detail,null)
  selectPose(null)
  if(!ordered.length){
    root.append(el('p','No pose order available for this pair of searches.','crWarn'))
    return
  }
  const tableNode=table('Poses by '+names[group.method]+' order, scores in kcal/mol',
    ['Rank','Source','Vina','Vinardo','RMSD Å','Clash','Check'])
  const buttons=[]
  const select=i=>{
    keyboard(buttons,i)
    selectedPose(detail,ordered[i])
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
    cell(tr,fmt(p.vina),group.method==='vina'?'crScored':'')
    cell(tr,fmt(p.vinardo),group.method==='vinardo'?'crScored':'')
    cell(tr,(hit(p.symmetry)?'✓ ':'')+rms(p.symmetry),hit(p.symmetry)?'crHit':'')
    cell(tr,p.clashes,p.clashes?'crWarn':'')
    cell(tr,p.valid?'Pass':'Flag',p.valid?'crHit':'crWarn')
  }
  keyboard(buttons,0)
  root.append(tableNode)
  root.scrollTop=0
  selectedPose(detail,ordered[0])
  selectPose(ordered[0])
}
function controls(root,row,t,group){
  root.replaceChildren()
  const warnings=new Map()
  for(const [key,run] of Object.entries(t.searches)){
    if(run.failure)root.append(el('p',origins[key]+' failed · '+run.failure,'crWarn'))
    if(run.fallback?.length){
      const sites=run.fallback.join(', ')
      warnings.set(sites,[...(warnings.get(sites)||[]),origins[key]])
    }
  }
  if(t.searches.single){
    root.append(el('h3','Partner-chain control'))
    const control=table('Comparison of original Vina searches with and without partners',['Chains','First Å','Best 5 Å','Either Å','Clash'])
    for(const [label,s] of [['Full site',t.searches.primary],['Single',t.searches.single]]){
      const tr=control.tBodies[0].insertRow()
      rowHeader(tr,label+' · '+(s.chains?.join('')||'—'))
      const p=s.poses[0]
      for(const v of [p?.symmetry,p?Math.min(...s.poses.slice(0,5).map(x=>x.symmetry)):null,p?.either])
        cell(tr,rms(v),hit(v)?'crHit':'')
      cell(tr,p?.clashes??'—',p?.clashes?'crWarn':'')
    }
    root.append(control,el('p','One Vina search per receptor at the same seed and box center. “Either” accepts either deposited ligand position for the first pose.','crMuted'))
    const p=ranked(t,group.pool,group.method)[0]
    if(p)root.append(el('p','Selected first pose · primary reference '+rms(p.symmetry)+' Å · either position '+rms(p.either)+' Å. Across the panel, '+group.either+'/'+group.n+' first poses meet the cutoff when accepting either position.','crCallout'))
  }
  if(warnings.size){
    const warning=el('details','','crWarn')
    warning.append(el('summary','Approximate atom types in incomplete residues'))
    for(const [sites,labels] of warnings)warning.append(el('p',labels.join(' / ')+' · '+sites))
    root.append(warning)
  }
  const provenance=el('details')
  provenance.append(el('summary','Search details · '+row.code),el('p',row.atoms+' ligand heavy atoms · '+row.aligned+' aligned Cα sites · Ligand '+row.inputs[1]))
  for(const [k,s] of Object.entries(t.searches))provenance.append(el('p',origins[k]+' · PDB '+(k==='alternate'?row.inputs[2]:row.inputs[0])+' · seed '+s.seed+' · '+s.poses.length+' poses · chains '+(s.chains?.join(', ')||'—')))
  root.append(provenance)
}
function methods(root,report){
  const details=el('details')
  details.append(el('summary','Methods and study record'),
    el('p','Each pair uses two searches. Apo × 2 repeats the same unbound receptor. Apo + alt. replaces the repeat with another experimental structure at the same seed. The site is supplied. All searches use Vina.'),
    el('p','Some alternative structures originally held another ligand. Comparing two fixed structures cannot isolate the effect of protein motion.'),
    el('p','The two pose lists are interleaved. A pose within 1 Å of an earlier pose is removed before scoring. Vinardo rescores the same coordinates. Consensus puts passing poses first and breaks ties by the sum of the two score ranks. Compare energy scores only within one function.'),
    el('p','RMSD accounts for symmetry. Lower is better. Top 5 counts searches with a hit among the first five results. Clash counts first poses with a receptor–ligand pair closer than 75% of their summed van der Waals radii.'),
    el('p','A pass also requires no internal overlap, no inversion at a checked stereocenter and at most 0.10 Å deviation in distances one or two bonds apart. These limited checks cannot establish affinity.'),
    el('p','The 95% bootstrap interval resamples proteins, keeping their repeated seeds together. The small panel limits generalization. Failed searches count as misses and have no measurable RMSD.'),
    el('p',Object.entries(report.versions).map(([k,v])=>k+' '+v).join(' · ')),
    el('small','Panel SHA-256'),el('code',report.panel),el('small','Prediction manifest SHA-256'),el('code',report.trialHash))
  root.replaceChildren(details)
}

export function contextReview({io,openOverlay},{jobId}={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.getElementById('contextReview')?.remove()
  if(!document.getElementById('crStyle'))document.head.append(Object.assign(el('link'),{
    id:'crStyle',rel:'stylesheet',href:new URL('./context-review.css',import.meta.url).href}))
  const dialog=el('dialog')
  dialog.id='contextReview'
  dialog.setAttribute('aria-labelledby','crTitle')
  dialog.innerHTML=markup
  const $=name=>dialog.querySelector('#cr'+name)
  let report,groups,seeds,methodIndex=1,seedIndex=0,epoch=0,timer,selected,showOverlay=false
  function status(message,warning=false){
    $('Status').textContent=message
    $('Status').classList.toggle('crWarn',warning)
  }
  function inspect(i,focus=false){
    seedIndex=i
    const group=groups[methodIndex],{row,t}=seeds[i]
    keyboard([...$('Matrix').querySelectorAll('button')],i,row.attempts.length)
    if(focus)$('Matrix').querySelector('[aria-pressed=true]').focus()
    const [first]=ranked(t,group.pool,group.method)
    const [initial]=ranked(t,group.pool,'vina')
    const [base]=ranked(t,'apo',group.method)
    const label=el('div','','crLine')
    label.append(el('h3',row.title),el('code',row.code+' · seed '+t.seed))
    const [primary,,alternate]=row.inputs
    const result=el('p','','crCallout')
    result.append(el('b',names[group.method]+' · '+names[group.pool]+'   '))
    if(first){
      const before=group.method==='vina'?base:initial
      const baseline=group.method==='vina'?'apo repeat':'Vina'
      if(!before||group.method==='vina'&&group.pool==='apo')result.append('First pose · '+caption(first)+' ('+rms(first.symmetry)+' Å)')
      else if(before.key===first.key)result.append('Same first pose as '+baseline+' · '+caption(first)+' ('+rms(first.symmetry)+' Å)')
      else result.append('First pose changed from '+baseline+' · '+caption(before)+' ('+rms(before.symmetry)+' Å) → '+caption(first)+' ('+rms(first.symmetry)+' Å)')
    }else result.append('Search unavailable')
    $('Selection').replaceChildren(label,
      el('p','Apo '+primary+'   ·   Alternative '+alternate+'   ·   Ligand '+row.inputs[1],'crMuted'),
      result,el('small','Fixed poses · scores in kcal/mol · lower within each method is better'))
    ranking($('Ranking'),$('PoseInfo'),t,group,p=>{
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
    const n=seeds.filter(({t})=>{
      const key=t.orders[group.pool][group.method][0]
      return key&&key!==t.orders[group.pool].vina[0]
    }).length
    $('Finding').replaceChildren(el('b',names[group.method]+' · '+names[group.pool]+'. '),
      'A hit was available in '+group.available+' of '+group.n+' trials. '+group.hits+' ranked first.'+
      (group.method==='vina'?'':' Rescoring changed the top pose in '+n+' trials.')+
      (group.missing?' Failed trials · '+group.missing+'.':''))
    $('Finding').append(el('span',group.low===group.high?
      'No variation in first-pose hit rates across proteins. Bootstrap uncertainty cannot be estimated.':
      'First-pose hit rate · 95% protein bootstrap interval '+fmt(group.low)+'–'+fmt(group.high)+'%.','crMuted'))
    matrix($('Matrix'),report,group,$('Metric').value,seedIndex,i=>inspect(i,true))
    inspect(seedIndex)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status(e.message,true)}}
  function waiting(note,message,error=false){
    $('Waiting').textContent=note
    $('Info').textContent='Receptor comparison'
    status(message,error)
  }
  async function refresh(id){
    const current=++epoch,valid=()=>dialog.open&&current===epoch
    clearTimeout(timer)
    $('Export').disabled=true
    selected=null
    $('Open').hidden=true
    $('Main').hidden=$('Queue').hidden=true
    $('Waiting').hidden=false
    for(const k of ['Compare','Matrix','Selection','Ranking','PoseInfo','Control','Methods','Hint'])$(k).replaceChildren()
    waiting('Loading report…','Checking Compute Scheduler…')
    let jobs=[],offline=''
    try{jobs=await listContext(io)}catch(e){offline=e.message||'Offline'}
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
      const next=await readContext(io,id||undefined)
      if(!valid())return
      if(!next?.rows?.length){waiting('No results','Choose another study or queue a new search.');return}
      report=next
      showOverlay=!!openOverlay&&canOverlay(report)
      const summary=summarize(report)
      groups=['vina','vinardo','consensus'].flatMap(method=>['apo','mixed'].map(pool=>summary.find(g=>g.pool===pool&&g.method===method)))
      seeds=report.rows.flatMap(row=>row.attempts.map(t=>({row,t})))
      comparison($('Compare'),groups,methodIndex,i=>select(i,true))
      methods($('Methods'),report)
      select(methodIndex)
      const failed=seeds.reduce((n,{t})=>n+Object.values(t.searches).filter(s=>s.failure).length,0)
      $('Info').textContent=report.rows.length+' proteins × '+report.rows[0].attempts.length+' seeds · two searches per pair'+(failed?' · '+failed+' failed searches':'')
      $('Hint').textContent='✓ Hit · symmetry RMSD ≤ 2 Å'
      $('Notes').textContent='Apo × 2 repeats one receptor. Apo + alt. uses two structures. “Any” counts trials with a hit at any rank. Pass, clash and mean error refer to first poses.'
      $('Waiting').hidden=true
      $('Main').hidden=$('Export').disabled=false
      status(offline?'Offline · '+offline:'Select a ranking, then a seed. Use the arrow keys to move within a table.',!!offline)
    }catch(e){if(valid())waiting('Report unavailable',e.message,true)}
  }
  $('Metric').onchange=()=>select(methodIndex)
  $('Job').onchange=$('Refresh').onclick=guard(()=>refresh($('Job').value))
  $('Close').onclick=()=>dialog.close()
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
    const file=await io.write('csv','Receptor ensembles and rescoring',contextCSV(report),null)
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
      const task=await queueContext(io)
      if(dialog.open)await refresh(task.id)
    }finally{
      $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=false
    }
  })
  dialog.addEventListener('close',()=>{epoch++;clearTimeout(timer);dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  $('Metric').value='best'
  guard(()=>refresh(jobId||''))()
}
