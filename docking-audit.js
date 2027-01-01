import {listAudits,queueAudit,readAudit,auditCSV} from './docking-audit-api.js'

const item=(tag,text='',name='')=>Object.assign(document.createElement(tag),{textContent:text,className:name})
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—'
const distance=n=>Number.isFinite(n)?fmt(n)+' Å':'—'
const available=m=>m&&!m.reason&&Number.isFinite(m.first)
const fields=['original','revised']
const names=['0.28','Replay']
const count=(attempts,method,t)=>attempts.filter(a=>available(a[method])&&a[method].first<=t).length
const delta=a=>available(a.original)&&available(a.revised)?a.revised.first-a.original.first:null
function head(table,cells){
  const row=table.createTHead().insertRow()
  for(const t of cells){
    const th=item('th',t)
    th.scope='col'
    row.append(th)
  }
  return table.createTBody()
}
function addRow(body,values){
  const row=body.insertRow()
  for(const [i,v] of values.entries()){
    const cell=i===0?item('th'):item('td')
    if(i===0)cell.scope='row'
    if(v instanceof Node)cell.append(v)
    else cell.textContent=v
    row.append(cell)
  }
  return row
}

// All values in a track use the same linear scale. Shapes are redundant with numeric columns.
function plot(a,ceiling,t){
  const chart=item('div','','daStrip')
  chart.setAttribute('aria-hidden','true')
  const point=n=>(n/ceiling*100)+'%'
  const positions=fields.map(k=>available(a[k])?a[k].first:null)
  const mark=(name,x)=>{
    const m=item('i','',name)
    m.style.left=point(x)
    chart.append(m)
    return m
  }
  mark('daThreshold',t)
  if(positions.every(Number.isFinite)){
    const [x,y]=positions
    mark('daLine',Math.min(x,y)).style.width=point(Math.abs(x-y))
  }
  positions.forEach((x,i)=>{if(Number.isFinite(x))mark(i?'daReplay':'daOld',x)})
  return chart
}

const failure=(m,t)=>{
  if(!available(m))return 'unavailable'
  if(m.first<=t)return 'hit'
  if(m.bestReturned<=t)return 'ranking'
  if(m.bestSampled<=t)return 'selection'
  return m.initialBest!=null&&m.initialBest<=t?'refinement':'sampling'
}
function explain(m,t){
  switch(failure(m,t)){
    case 'unavailable':return m?.reason||'No measurement available.'
    case 'hit':return 'The first-ranked pose was within '+t+' Å.'
    case 'ranking':return 'A retained pose met the cutoff, but its score put it below rank 1.'
    case 'selection':return 'A trial met the cutoff, but none of the retained representatives did.'
    case 'refinement':return 'A starting pose met the cutoff. After refinement none of the endpoints did.'
    case 'sampling':return 'The closest trial ended at '+distance(m.bestSampled)+'. Reranking these placements alone could not recover a hit.'
  }
}
function estimate(attempts,k,t){
  const hits=count(attempts,k,t),n=attempts.length
  if(!n)return '—'
  const z=1.959963984540054,p=hits/n,scale=1+z*z/n
  const mid=(p+z*z/(2*n))/scale,margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/scale
  return hits+'/'+n+'  ('+Math.round(100*(mid-margin))+'–'+Math.round(100*(mid+margin))+'%)'
}

const markup=[
  '<header><h2 id="daTitle">Docking diagnostics</h2><label>Report<select id="daJob"></select></label>',
  '<button id="daRefresh">Refresh</button><button class="outline" id="daExport" disabled>Save CSV</button><button id="daClose">Done</button></header>',
  '<div id="daScope"><label>Cases<select id="daSplit" disabled><option value="test">Held out in 0.28</option><option value="development">Development</option><option value="all">All cases</option></select></label>',
  '<strong id="daTotal">Loading report…</strong><button class="outline" id="daRecovery">0.28 recovery…</button></div>',
  '<div id="daLayout"><section id="daList" aria-label="First-ranked errors by case and seed" tabindex="0"></section>',
  '<section id="daDetail" aria-label="Selected search" tabindex="0"><div id="daHeading"></div>',
  '<div id="daTabs" role="group" aria-label="Inspection view" hidden><button data-section="stages">Search stages</button><button data-section="picks">Retained poses</button><button data-section="inputs">Input checks</button></div>',
  '<div id="daBody" aria-live="polite"></div></section></div>',
  '<div class="daActions"><span id="daStatus" role="status"></span><button id="daQueue" hidden>Show in Scheduler</button>',
  '<button id="daSubmit" class="primary">Queue replay · local CPU</button></div>'].join('')

export function dockingAudit({io,act},payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.querySelector('#dockingAudit:not([open])')?.remove()
  if(!document.getElementById('dockingAuditStyle'))document.head.append(Object.assign(item('link'),{
    rel:'stylesheet',id:'dockingAuditStyle',href:new URL('./docking-audit.css',import.meta.url).href}))
  const dialog=item('dialog')
  dialog.id='dockingAudit'
  dialog.setAttribute('aria-labelledby','daTitle')
  dialog.innerHTML=markup
  const $=key=>dialog.querySelector('#da'+key)
  let report,selected,attempt,section='stages',epoch=0,timer,submitting=false
  let initial=payload.code?{code:payload.code,seed:payload.seed}:null
  $('Recovery').hidden=!act
  const status=(msg,fail=false)=>{
    $('Status').textContent=msg
    $('Status').classList.toggle('daWarn',fail)
  }
  const guarded=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status(e.message,true)}}

  function choose(entry,run,row){
    selected=entry
    attempt=run
    for(const tr of $('List').querySelectorAll('tbody tr')){
      const active=tr===row
      tr.classList.toggle('daChosen',active)
      tr.querySelector('button').setAttribute('aria-pressed',String(active))
    }
    const head=$('Heading')
    head.replaceChildren(item('div',entry.code+'   /   Seed '+run.seed+'   /   '+(entry.split==='test'?'Held out in 0.28':'Development'),'daCode'),
      item('h3',entry.title),item('p',entry.track==='antibody'?'Mobile Cα RMSD in the fixed antibody frame':'Ligand heavy-atom RMSD in the receptor frame','daQuiet'))
    $('Detail').scrollTop=0
    renderView()
  }

  function cases(){
    const t=report.threshold,rows=report.rows.filter(r=>$('Split').value==='all'||r.split===$('Split').value)
    const all=rows.flatMap(r=>r.attempts),n=all.length
    const misses=all.filter(a=>available(a.original)&&a.original.first>t)
    const noSample=misses.filter(a=>a.original.bestSampled>t).length
    const list=$('List'),tests=all.filter(a=>Number.isFinite(delta(a)))
    const improved=tests.filter(a=>delta(a)<0).length
    const failed=all.filter(a=>!available(a.original)||!available(a.revised)).length
    $('Total').textContent='Hits ≤ '+t+' Å     ·     0.28   '+count(all,'original',t)+'/'+n+'     ·     Exploratory replay   '+count(all,'revised',t)+'/'+n
    const legend=item('div','','daLegend')
    legend.append(item('h3','First-ranked error (Å)'),item('span','0.28','daLegendOld'),item('span','Replay','daLegendNew'))
    list.replaceChildren(legend)
    const note=item('p','','daLead')
    if(misses.length){
      note.append(item('strong',noSample+' of '+misses.length+' original misses'),
        document.createTextNode(' had no endpoint within '+t+' Å.'))
      const lost=misses.filter(a=>a.original.bestSampled<=t&&a.original.bestReturned>t).length
      const ranked=misses.length-noSample-lost
      if(lost)note.append(' '+lost+(lost===1?' was':' were')+' lost in selection.')
      if(ranked)note.append(' '+ranked+(ranked===1?' was':' were')+' lost in ranking.')
    }else note.textContent='No measured first-ranked misses in 0.28.'
    list.append(note)
    let first,preferred
    for(const [track,title] of [['antibody','Antibody complexes'],['ligand','Ligand complexes']]){
      const group=rows.filter(r=>r.track===track)
      if(!group.length)continue
      const runs=group.flatMap(r=>r.attempts),step=track==='antibody'?10:2
      const largest=Math.max(t,...runs.flatMap(a=>fields.map(k=>a[k]?.first)).filter(Number.isFinite))
      const ceiling=step*Math.ceil(largest/step)
      const h=item('h3',title),table=item('table','','daCases')
      h.append(item('small','Scale 0–'+ceiling+' Å'))
      table.setAttribute('aria-label',title+' · paired first-ranked RMSD')
      const tb=head(table,['PDB','Seed','RMSD (Å)','0.28','Replay','Change'])
      for(const c of group){
        for(const [i,a] of c.attempts.entries()){
          const tr=tb.insertRow(),b=item('button',c.code),d=delta(a)
          const original=available(a.original)?fmt(a.original.first):'—'
          const revised=available(a.revised)?fmt(a.revised.first):'—'
          const label=c.code+' · seed '+a.seed+' · 0.28 '+original+' Å · replay '+revised+' Å'
          b.setAttribute('aria-label',label)
          tr.title=c.title+' · Seed '+a.seed+'\n0.28 · '+(a.original.diagnosis||a.original.reason)+'\nReplay · '+(a.revised.diagnosis||a.revised.reason)
          tr.insertCell().append(b)
          tr.insertCell().textContent=a.seed
          tr.insertCell().append(plot(a,ceiling,t))
          tr.insertCell().textContent=original
          tr.insertCell().textContent=revised
          const change=tr.insertCell()
          change.textContent=d==null?'—':(d>0.005?'+':'')+fmt(Math.abs(d)<.005?0:d)
          if(Math.abs(d)>=.005)change.className=d>0?'daHigher':'daLower'
          if(!i)tr.classList.add('daBreak')
          b.onclick=()=>choose(c,a,tr)
          b.onkeydown=e=>{
            if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
            e.preventDefault()
            const buttons=Array.from(list.querySelectorAll('tbody button'))
            const index=e.key==='Home'?0:e.key==='End'?buttons.length-1:buttons.indexOf(b)+(e.key==='ArrowUp'?-1:1)
            const target=buttons[index]
            if(target){target.click();target.focus()}
          }
          tr.onclick=e=>{if(!e.target.closest('button')){b.click();b.focus({preventScroll:true})}}
          first??=[c,a,tr]
          if(c.code===(initial?.code||selected?.code)&&(initial?.seed??attempt?.seed??c.attempts[0].seed)===a.seed)preferred=[c,a,tr]
        }
      }
      list.append(h,table)
    }
    const summary=item('p','','daSummary')
    summary.append(item('b',improved+' of '+tests.length+' paired searches moved closer.'),' Negative change means lower RMSD. The dashed line marks '+t+' Å.')
    if(failed)summary.append(item('span',' '+failed+' incomplete pairs. Failed runs count as misses.','daHigher'))
    list.append(summary,item('p','These targets were already examined in 0.28. Replay changes are exploratory.','daCaution'))
    $('Tabs').hidden=!first
    if(first){
      choose(...(preferred||first))
      if(preferred)preferred[2].scrollIntoView({block:'nearest'})
      else list.scrollTop=0
    }
    else $('Heading').replaceChildren(item('p','No complexes in this split.'))
    initial=null
  }

  function stages(body,c,a){
    const table=item('table','','daStage'),t=report.threshold
    const tb=head(table,['Sampling and selection',...names])
    const row=(name,read)=>addRow(tb,[name,...fields.map(k=>available(a[k])?read(a[k]):'—')])
    row('Trials sampled',m=>m.sampled.toLocaleString())
    row('Endpoints within '+t+' Å',m=>m.near)
    if(fields.some(k=>Number.isFinite(a[k]?.initialBest)))row('Best starting pose',m=>distance(m.initialBest))
    row('Best sampled endpoint',m=>distance(m.bestSampled))
    row('Best retained pose',m=>distance(m.bestReturned))
    row('First-ranked pose',m=>distance(m.first)).className='daResult'
    body.append(table)
    const d=delta(a)
    if(d!=null){
      const desc=Math.abs(d)<.005?'First-ranked error was unchanged to 0.01 Å.':
        'First-ranked error '+(d<0?'decreased':'increased')+' by '+distance(Math.abs(d))+'.'
      body.append(item('strong',desc,'daDelta'))
    }
    for(const [i,k] of fields.entries()){
      const m=a[k]
      const p=item('div','','daDiagnosis')
      const reason=explain(m,t)
      p.append(item('b',names[i]),item('span',reason))
      if(failure(m,t)==='hit')p.classList.add('daHit')
      body.append(p)
    }
    const ci=item('div','','daUncertainty')
    ci.append(item('b','Hits across this complex’s seeds · 95% Wilson interval'))
    const ciLine=item('p')
    fields.forEach((k,i)=>ciLine.append(item('span',names[i]+'   '+estimate(c.attempts,k,t))))
    ci.append(ciLine,item('p','Seed variation does not measure accuracy on other complexes.','daQuiet'))
    body.append(ci)
  }

  function retained(body,a){
    const table=item('table','','daRanks')
    table.setAttribute('aria-label','Retained representatives in score order')
    const top=table.createTHead().insertRow()
    top.append(item('th',''))
    for(const title of names)top.append(Object.assign(item('th',title),{colSpan:3,scope:'colgroup'}))
    const tb=head(table,['Rank','Trial','Score','Å','Trial','Score','Å'])
    const n=Math.max(...fields.map(k=>a[k]?.picks?.length||0))
    for(let i=0;i<n;i++){
      const tr=addRow(tb,[i+1,...fields.flatMap(k=>{
        const pick=a[k]?.picks?.[i]
        return pick?[pick.id,fmt(pick.score),fmt(pick.rmsd)]:['—','—','—']
      })])
      if(!i)tr.className='daResult'
    }
    body.append(table,item('p','Each search ranks by its own score. Compare RMSD across methods. The two score scales differ and have no affinity units.','daQuiet'))
    for(const [i,k] of fields.entries()){
      const m=a[k]
      const block=item('div','','daReadout')
      block.append(item('b',names[i]+' · closest sampled endpoint'))
      if(!available(m))block.append(item('p',m?.reason||'Unavailable','daHigher'))
      else{
        const pick=m.picks.findIndex(r=>r.id===m.bestId)
        block.append(item('p','Trial '+m.bestId+' · '+distance(m.bestSampled)+' · '+(pick<0?'outside retained set':'retained at rank '+(pick+1)),'daCode'))
        if(Number.isInteger(m.bestRank)&&m.bestRank>0)block.append(item('p','Score rank among sampled endpoints · '+m.bestRank+' of '+m.sampled,'daQuiet'))
      }
      body.append(block)
    }
  }

  function transferControl(c,a,control){
    const block=item('section','','daControl')
    block.id='daControl'
    block.setAttribute('aria-label','Known placement control')
    block.append(item('h3','Known placement · control only'),
      item('p','After the search, the known pose was mapped to the unbound receptor and scored against 512 original trials per seed. The control never enters the predicted hits.'))
    const ranks=item('table'),tb=head(ranks,['0.28 scoring',...c.attempts.map(x=>'Seed '+x.seed)])
    const row=addRow(tb,['Control rank',...control.ranks.map(n=>Number.isInteger(n)?n:'—')])
    const selected=c.attempts.indexOf(a)+1
    row.cells[selected].classList.add('daCurrent')
    row.cells[selected].setAttribute('aria-current','true')
    const checks=item('table'),values=head(checks,['Pocket Cα RMSD','Closest pair','Clashes','Score'])
    const measurements=values.insertRow()
    for(const n of [distance(control.anchorShift),distance(control.minDistance),control.clashes,fmt(control.referenceScore)]){
      measurements.insertCell().textContent=n
    }
    block.append(ranks,checks,item('p','Pocket RMSD measures movement of the Cα landmarks. Clashes count protein–ligand atom pairs closer than 2.2 Å.','daQuiet'))
    return block
  }

  function inputs(body,c,a){
    body.append(item('h3','Unbound inputs'),item('p',c.inputs.join('  +  '),'daCode'))
    const ligand=c.track==='ligand'
    body.append(item('p',ligand?
      'Both searches keep the receptor and ligand rigid at a predefined site. Replay samples 4,096 positions and orientations, scores element contacts and refines up to 32 diverse poses.':
      'The original search samples the entire antibody. Replay favors approaches toward its variable end. Both partners remain rigid.'))
    if(ligand){
      const p=c.pocket
      if(typeof p?.inside==='boolean')body.append(item('p',p.inside?
        'The reference ligand center falls inside the initial search box.':
        'The reference ligand center lies '+distance(p.boxOffset-5)+' beyond the initial box along one axis. This limits the starting positions.','daCaution'))
      if(p?.control)body.append(transferControl(c,a,p.control))
    }
    if(fields.some(k=>Number.isInteger(a[k]?.refined))){
      const table=item('table'),tb=head(table,['Trial counts',...names])
      for(const [title,key] of [['Starting poses within '+report.threshold+' Å','initialNear'],['Refined trials','refined'],['Final poses within '+report.threshold+' Å','near']]){
        addRow(tb,[title,...fields.map(k=>a[k]?.[key]??'—')])
      }
      body.append(table)
    }
    if(ligand){
      const p=c.pocket
      const check=item('div','','daReadout')
      check.append(item('b','Independent pocket search'))
      if(p&&Number.isFinite(p.distance)&&p.proposals>0){
        const table=item('table'),tb=head(table,['Center to ligand center','Top pocket','Closest'])
        addRow(tb,['Distance',distance(p.distance),distance(p.best)])
        check.append(table,item('p',p.hits+' of '+p.proposals+' proposals within 4 Å · '+(p.proposals-p.hits)+' outside the cutoff.'))
      }else check.append(item('p','No pocket measurement available.','daHigher'))
      check.append(item('p','Pocket discovery is scored separately. Its centers do not guide the placement test.','daQuiet'))
      body.append(check,item('h3','Ligand parameters'),item('p',p?.parameterNote||'No independent parameter check was supplied.','daCaution'))
    }
    if(c.reason)body.append(item('p',c.reason,'daCaution'))
    for(const [i,k] of fields.entries()){
      const notes=[a[k]?.reason,...(a[k]?.warnings||[])].filter(Boolean)
      if(notes.length){
        const block=item('div','','daReadout')
        block.append(item('b',names[i]+' · Seed '+a.seed))
        for(const note of new Set(notes))block.append(item('p',note,'daHigher'))
        body.append(block)
      }
    }
    if(Number.isFinite(c.transfer))body.append(item('p','Known placement control · '+distance(c.transfer)+'. The control fits the partner directly to its reference and does not count as a prediction.','daQuiet'))
    body.append(item('p','Frozen panel SHA-256','daQuiet'),item('p',report.panelHash,'daCode'))
    if(report.trialHash)body.append(item('p','Sealed trial manifest SHA-256','daQuiet'),item('p',report.trialHash,'daCode'))
  }

  function renderView(){
    const body=$('Body')
    body.replaceChildren()
    if(!selected||!attempt)return
    for(const b of $('Tabs').children)b.setAttribute('aria-pressed',String(b.dataset.section===section))
    if(section==='stages')stages(body,selected,attempt)
    if(section==='picks')retained(body,attempt)
    if(section==='inputs')inputs(body,selected,attempt)
  }
  for(const b of $('Tabs').children)b.onclick=()=>{
    section=b.dataset.section
    renderView()
    $('Detail').scrollTop=0
  }

  async function refresh(id){
    const token=++epoch
    clearTimeout(timer)
    report=null
    const fresh=()=>dialog.open&&epoch===token
    for(const k of ['List','Body','Heading'])$(k).replaceChildren()
    $('Tabs').hidden=$('Queue').hidden=true
    $('Split').disabled=$('Export').disabled=true
    $('Total').textContent='Checking report…'
    status('Checking Scheduler…')
    let jobs=[],offline=''
    try{jobs=await listAudits(io)}catch(e){offline=e.message||'Scheduler is unavailable.'}
    if(!fresh())return
    const menu=$('Job'),job=jobs.find(j=>j.id===id)
    menu.replaceChildren(new Option('Bundled audit',''),...jobs.map(j=>new Option(j.state+' · '+j.name+' · '+j.id.slice(0,8),j.id)))
    $('Queue').hidden=!job
    if(id&&!job){
      menu.add(new Option('Unavailable · '+id.slice(0,8),id))
      menu.value=id
      $('Total').textContent='Audit unavailable'
      status(offline||'This job is missing from the selected queue. Choose another report or refresh.',true)
      return
    }
    menu.value=id||''
    if(job&&job.state!=='Complete'){
      $('Total').textContent=job.state+(Number.isFinite(job.progress)?' · '+job.progress+'%':'')
      status(job.message||job.state,['Failed','Interrupted'].includes(job.state))
      if(['Starting','Running','Queued'].includes(job.state))timer=setTimeout(guarded(()=>refresh(id)),8000)
      return
    }
    let next
    try{next=await readAudit(io,id||undefined)}catch(e){
      if(fresh()){$('Total').textContent='Audit unavailable';status(e.message,true)}
      return
    }
    if(!fresh())return
    report=next
    if(initial?.code&&report.rows.some(c=>c.code===initial.code&&c.split!=='test'))$('Split').value='all'
    $('Split').disabled=$('Export').disabled=false
    cases()
    status(offline?'Offline · '+offline:'Use ↑ and ↓ to inspect seeds. Save CSV includes all cases and both methods.',!!offline)
  }
  $('Recovery').onclick=()=>{
    const selection={code:selected?.code,seed:attempt?.seed,jobId:payload.originJobId||''}
    dialog.close()
    return act('recoveryReview',selection)
  }
  $('Refresh').onclick=$('Job').onchange=guarded(()=>refresh($('Job').value))
  $('Split').onchange=()=>{if(report)cases()}
  $('Queue').onclick=guarded(async()=>{await io.pane('show',{id:$('Job').value});dialog.close()})
  $('Export').onclick=guarded(async()=>{
    const file=await io.write('csv','Docking diagnostics',auditCSV(report),null)
    status(file?'Complete audit saved.':'Export canceled.')
  })
  $('Submit').onclick=guarded(async()=>{
    if(submitting)return
    submitting=$('Submit').disabled=$('Job').disabled=$('Refresh').disabled=true
    ++epoch
    clearTimeout(timer)
    try{
      status('Submitting the docking audit to Compute Scheduler…')
      const job=await queueAudit(io)
      if(dialog.open)await refresh(job.id)
    }finally{
      submitting=$('Submit').disabled=$('Job').disabled=$('Refresh').disabled=false
    }
  })
  $('Close').onclick=()=>dialog.close()
  dialog.addEventListener('close',()=>{++epoch;clearTimeout(timer);dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  guarded(()=>refresh(payload.jobId||''))()
}
