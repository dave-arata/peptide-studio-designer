import {diagnostics,diagnosticsCSV} from './recovery-diagnostics.js'
import {listRecovery,queueRecovery,readRecovery,recoveryCSV} from './recovery-api.js'

const label=(tag,text,cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
const value=(n,places=2)=>Number.isFinite(n)?n.toFixed(places):'—'
const rate=n=>Number.isFinite(n)?Math.round(n*100)+'%':'—'
const button=(text,act,pressed)=>{
  const b=label('button',text)
  b.type='button'
  b.setAttribute('aria-pressed',pressed)
  b.onclick=act
  return b
}
const layout=[
  '<header><h2 id="rrTitle">Independent recovery</h2><label>Report<select id="rrJob"></select></label><button id="rrRefresh">Refresh</button>',
  '<button class="outline" id="rrExport" disabled>Save CSV</button><button id="rrClose">Done</button></header>',
  '<div id="rrScope"><strong id="rrTotal">Loading frozen panel…</strong><span id="rrPanel"></span>',
  '<button class="outline" id="rrAudit" title="Inspect the original search and ranking errors for this complex">Docking diagnostics…</button>',
  '<label>Cases<select id="rrSplit"><option value="all">All splits</option><option value="test">Held out</option><option value="development">Development</option></select></label></div>',
  '<div id="rrLayout"><section id="rrList" aria-label="Cases by evaluation track"></section>',
  '<section id="rrDetail" aria-label="Selected complex" tabindex="0"><div id="rrHeading"></div>',
  '<div id="rrSeeds" role="group" aria-label="Prediction seeds"></div><div id="rrPoses"></div>',
  '<div id="rrTrace"></div></section></div>',
  '<div class="rrActions"><span id="rrStatus" role="status"></span><button id="rrQueue" hidden>Show in Scheduler</button>',
  '<button id="rrSubmit" class="primary">Queue repeat · local CPU</button></div>'].join('')

export function recoveryReview({io,act},payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.querySelector('dialog#recoveryReview:not([open])')?.remove()
  if(!document.getElementById('recoveryStyle'))document.head.append(Object.assign(document.createElement('link'),{
    rel:'stylesheet',id:'recoveryStyle',href:new URL('./recovery-review.css',import.meta.url).href}))
  const dialog=document.createElement('dialog')
  dialog.id='recoveryReview'
  dialog.setAttribute('aria-labelledby','rrTitle')
  dialog.innerHTML=layout
  const $=id=>dialog.querySelector('#rr'+id)
  let jobs=[],report,selected=payload.code?{code:payload.code}:null,seed=payload.seed,rank=0,epoch=0,timer,submitting=false
  const status=(text,error=false)=>{
    $('Status').textContent=text
    $('Status').classList.toggle('rrWarn',error)
  }
  const protect=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status(e.message,true)}}
  const head=(sheet,fields)=>{
    const tr=sheet.createTHead().insertRow()
    for(const f of fields)tr.append(label('th',f))
    return sheet.createTBody()
  }
  const filtered=()=>report.rows.filter(r=>$('Split').value==='all'||$('Split').value===r.split)
  function cases(){
    const rows=filtered(),audit=diagnostics(report)
    if(!rows.includes(selected))selected=rows.find(r=>r.split==='test')||rows[0]
    $('List').replaceChildren()
    for(const [track,title] of [['antibody','Antibody complexes'],['ligand','Ligand complexes']]){
      const subset=rows.filter(r=>r.track===track)
      if(!subset.length)continue
      const summary=label('h3',title)
      const tests=subset.filter(row=>row.split==='test')
      const sum=k=>tests.reduce((v,r)=>v+r.summary[k],0)
      summary.append(label('small',tests.length?sum('hits')+' / '+sum('planned')+' held-out hits':'Development only'))
      const table=document.createElement('table')
      table.setAttribute('aria-label',title)
      const tb=head(table,['Complex','Hits','95% CI','Best Å','Failed','Control Å'])
      for(const r of subset){
        const tr=tb.insertRow(),s=r.summary
        const name=button(r.code,()=>{
          selected=r;seed=undefined;rank=0;cases()
          $('List').querySelector('button[aria-pressed=true]')?.focus({preventScroll:true})
        },r===selected)
        name.setAttribute('aria-label',r.code+' · '+r.title)
        const cell=tr.insertCell()
        cell.append(name,label('small',r.split==='test'?'Held out':'Dev.'))
        tr.onclick=e=>{if(!e.target.closest('button'))name.click()}
        tr.classList.toggle('rrChosen',r===selected)
        tr.insertCell().textContent=s.hits+'/'+s.planned
        tr.insertCell().textContent=s.interval?.map(rate).join('–')||'—'
        tr.insertCell().textContent=value(s.best)
        const missed=tr.insertCell()
        missed.textContent=s.failed
        if(s.failed)missed.className='rrWarn'
        tr.insertCell().textContent=value(r.transfer)
      }
      $('List').append(summary,table)
    }
    const stats=label('div','','rrNotes')
    stats.id='rrBreakdown'
    const counts=document.createElement('table')
    counts.setAttribute('aria-label','Outcomes by split and complex type')
    const body=head(counts,['Track','Targets','First','Top 5','Lower hit','No hit','Failed'])
    for(const g of audit.groups.filter(g=>$('Split').value==='all'||g.split===$('Split').value)){
      const tr=body.insertRow()
      const name=(g.track==='antibody'?'Antibody':'Ligand')+' · '+(g.split==='test'?'Held out':'Dev.')
      for(const text of [name,g.targets,g.top1+'/'+g.planned,g.top5+'/'+g.planned,g.ranking,g.search,g.noPose])
        tr.insertCell().textContent=text
    }
    const controls=label('div','','rrResultActions')
    const download=label('button','Full diagnostic CSV','outline')
    download.id='rrDiagnosisCSV'
    download.onclick=protect(async()=>{
      const file=await io.write('csv','Pose recovery diagnostics',diagnosticsCSV(report),null)
      status(file?'Diagnostic CSV saved for all splits and seeds.':'Export canceled.')
    })
    controls.append(label('b','Search and ranking'),download)
    stats.append(controls,counts,label('p','First and Top 5 count runs. Three seeds repeat each target. At most five poses were saved per run. Lower hit means a qualifying pose ranked below first. No hit means every retained pose missed.'))
    const more=label('details','')
    more.append(label('summary','Counting rules and limits'),...audit.limitations.map(t=>label('p',t)))
    stats.append(more)
    $('List').append(stats)
    const notes=label('div','','rrNotes')
    notes.append(label('b','Reading the panel'),
      label('p','A hit is the first-ranked pose at or below '+report.threshold+' Å RMSD. The Failed column counts execution or measurement errors. These runs count as misses. Best shows the lowest RMSD across all returned poses and seeds.'),
      label('p','Control measures coordinate transfer of a known placement. It never counts as a prediction.'),
      label('p','The 95% Wilson interval describes variation across seeds for one complex. It cannot establish accuracy on new families.'))
    if(report.checks?.length){
      const evidence=label('details','','rrChecks')
      evidence.append(label('summary','Sequence checks across splits · '+report.checks.length))
      const table=document.createElement('table')
      table.setAttribute('aria-label','Sequence identity across development and held-out cases')
      const tb=head(table,['Development','Held out','Chain','Identity'])
      for(const c of report.checks){
        const row=tb.insertRow()
        for(const v of [c.development,c.test,c.chain,value(100*c.identity,2)+'%'])row.insertCell().textContent=v
      }
      evidence.append(table)
      if(report.predictionHash)evidence.append(label('p','Sealed prediction digest · '+report.predictionHash,'rrIds'))
      notes.append(evidence)
    }
    $('List').append(notes)
    $('Detail').scrollTop=0
    detail()
  }
  function detail(){
    const r=selected
    $('Heading').replaceChildren()
    $('Seeds').replaceChildren()
    $('Poses').replaceChildren()
    $('Trace').replaceChildren()
    if(!r)return
    const sub=label('p',r.code+'   /   '+(r.split==='test'?'Held out':'Development')+'   /   '+(r.track==='antibody'?'Family ':'Scaffold ')+r.group,'rrCode')
    $('Heading').append(sub,label('h3',r.title),label('p','Inputs   '+r.inputs.join('  +  '),'rrCode'))
    const method=r.track==='antibody'?'Global rigid-body search · mobile Cα RMSD':'Rigid pocket baseline · ligand atom RMSD'
    $('Heading').append(label('p',method,'rrMethod'))
    if(r.reason)$('Heading').append(label('p',r.reason,'rrWarn'))
    const attempts=r.attempts
    if(!attempts.length)return
    if(!attempts.some(t=>t.seed===seed))seed=attempts[0].seed
    for(const a of attempts){
      const b=button('Seed '+a.seed,()=>{
        seed=a.seed;rank=0;detail()
        $('Seeds').querySelector('button[aria-pressed=true]')?.focus({preventScroll:true})
      },seed===a.seed)
      b.append(label('strong',a.poses.length?value(a.poses[0].rmsd)+' Å':'Failed',a.poses.length?'':'rrWarn'))
      $('Seeds').append(b)
    }
    const a=attempts.find(t=>t.seed===seed)
    const outcome=diagnostics(report).cases.find(c=>c.code===r.code).attempts.find(x=>x.seed===a.seed)
    const diagnosis=label('p',{
      hit:'First-ranked pose meets the cutoff.',
      ranking:'Ranking miss. The first qualifying pose was rank '+outcome.firstHit+'.',
      search:'None of the '+outcome.count+' retained poses met the cutoff. Reordering these poses alone cannot recover a hit.',
      noPose:'No usable pose. This run stays in the denominator.'
    }[outcome.status],'rrDiagnosis')
    diagnosis.id='rrOutcome'
    $('Poses').append(diagnosis)
    if(a.reason)$('Poses').append(label('p',a.reason,'rrWarn'))
    if(!a.poses.length)return
    const table=document.createElement('table')
    table.setAttribute('aria-label','Predictions for seed '+seed)
    const tb=head(table,['Rank','RMSD Å','Score','Trial','Members'])
    const show=i=>{
      rank=i
      for(const [j,row] of [...tb.rows].entries()){
        row.classList.toggle('rrChosen',j===i)
        row.querySelector('button').setAttribute('aria-pressed',String(j===i))
      }
      const pose=a.poses[i]
      const extra=document.createElement('details')
      extra.append(label('summary','Unassigned trials · '+a.unassigned.length),
        label('p',a.unassigned.join(', ')||'None','rrIds'))
      $('Trace').replaceChildren(label('b','Representative trial '+pose.representative+' · '+pose.population+' member'+(pose.population===1?'':'s')),
        label('p','Trial IDs · '+pose.members.join(', '),'rrIds'),extra)
    }
    for(const [i,p] of a.poses.entries()){
      const tr=tb.insertRow()
      const b=button(String(i+1),()=>show(i),false)
      b.setAttribute('aria-label','Inspect rank '+(i+1))
      tr.insertCell().append(b)
      tr.onclick=e=>{if(!e.target.closest('button'))b.click()}
      for(const x of [value(p.rmsd),value(p.score,1),p.representative,p.population])tr.insertCell().textContent=x
    }
    $('Poses').append(table)
    show(a.poses[rank]?rank:0)
  }
  function clear(){
    clearTimeout(timer)
    report=null
    $('Panel').textContent=''
    $('Total').textContent='Loading report…'
    $('Export').disabled=$('Split').disabled=true
    $('List').replaceChildren()
    for(const k of ['Heading','Seeds','Poses','Trace'])$(k).replaceChildren()
  }
  async function refresh(id){
    const ticket=++epoch
    clear()
    const fresh=()=>dialog.open&&epoch===ticket
    status('Checking Scheduler…')
    let offline=''
    try{jobs=await listRecovery(io)}catch(e){offline=e.message;jobs=[]}
    if(!fresh())return
    const menu=$('Job')
    menu.replaceChildren(new Option('Bundled reference',''),...jobs.map(j=>new Option(j.state+' · '+j.name+' · '+j.id.slice(0,8),j.id)))
    const job=jobs.find(j=>j.id===id)
    $('Queue').hidden=!job
    if(id&&!job){
      menu.add(new Option('Unavailable · '+id.slice(0,8),id))
      menu.value=id
      $('Total').textContent='Requested report unavailable'
      status(offline||'The requested run is missing from this queue. Choose a report or refresh.',true)
      return
    }
    menu.value=id||''
    if(job&&job.state!=='Complete'){
      $('Total').textContent=job.state+(Number.isFinite(job.progress)?' · '+job.progress+'%':'')
      status(job.message||job.state,job.state==='Failed')
      if(['Queued','Running','Starting'].includes(job.state))timer=setTimeout(protect(()=>refresh(id)),8000)
      return
    }
    let next
    try{next=await readRecovery(io,id||undefined)}catch(e){
      if(fresh()){$('Total').textContent='Report unavailable';status(e.message,true)}
      return
    }
    if(!fresh())return
    report=next
    $('Export').disabled=$('Split').disabled=false
    $('Total').textContent=report.rows.length+' complexes · '+report.rows.reduce((v,r)=>v+r.summary.planned,0)+' planned runs'
    $('Panel').textContent='Panel  '+report.panelHash.slice(0,12)
    $('Panel').title=report.panelHash
    selected=report.rows.find(r=>r.code===selected?.code)
    cases()
    status(offline?'Offline · '+offline:'Frozen inputs · '+report.seeds.length+' seeds per case. Select a complex, seed and rank to trace its trials.',!!offline)
  }
  $('Refresh').onclick=$('Job').onchange=protect(()=>refresh($('Job').value))
  $('Split').onchange=()=>{if(report)cases()}
  $('Queue').onclick=protect(async()=>{await io.pane('show',{id:$('Job').value});dialog.close()})
  $('Export').onclick=protect(async()=>{
    const file=await io.write('csv','Independent recovery',recoveryCSV(report),null)
    status(file?'Complete panel saved.':'Export canceled.')
  })
  $('Submit').onclick=protect(async()=>{
    if(submitting)return
    submitting=$('Submit').disabled=true
    $('Refresh').disabled=$('Job').disabled=true
    ++epoch
    clearTimeout(timer)
    try{
      status('Submitting the frozen panel to Compute Scheduler…')
      const job=await queueRecovery(io)
      if(dialog.open)await refresh(job.id)
    }finally{
      submitting=$('Submit').disabled=$('Refresh').disabled=$('Job').disabled=false
    }
  })
  $('Close').onclick=()=>dialog.close()
  $('Audit').hidden=!act
  $('Audit').onclick=()=>{
    const selection={code:selected?.code,seed,originJobId:$('Job').value}
    dialog.close()
    return act('dockingAudit',selection)
  }
  dialog.addEventListener('close',()=>{++epoch;clearTimeout(timer);dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  protect(()=>refresh(payload.jobId||''))()
}
