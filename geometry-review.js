import {readGeometry,listGeometry,queueGeometry,geometryCSV,methods} from './geometry-api.js'

const names={baseline:'Baseline',smooth:'Smooth',ensemble:'Ensemble',vina:'Vina',vinardo:'Vinardo',consensus:'Consensus'}
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className})
const hit=x=>Number.isFinite(x)&&x<=2
const fmt=x=>Number.isFinite(x)?(x>2&&x<2.005?'>2.00':x.toFixed(2)):'—'
const signed=x=>x==null?'—':(x>0?'+':'')+x.toFixed(2)
const value=(a,k,metric,best=false)=>{
  const arm=a.arms[k]
  if(!arm||arm.failure||!arm.poses.length)return null
  return Math.min(...arm.poses.slice(0,best?5:1).map(p=>p[metric]))
}
const head=(table,labels)=>{
  const row=table.createTHead().insertRow()
  for(const label of labels)row.append(Object.assign(el('th',label),{scope:'col'}))
}
const th=(row,content)=>{
  const cell=el('th')
  cell.scope='row'
  cell.append(content)
  row.append(cell)
}
const markup=`
<header><h2 id="gvTitle">Ligand flexibility &amp; pose ranking</h2>
<label>Report<select id="gvJob"><option value="">Bundled study</option></select></label>
<button id="gvRefresh">Refresh</button><button id="gvExport" class="outline" disabled>Save CSV</button><button id="gvDone">Done</button></header>
<div id="gvStrip">
<label>Atom matching<select id="gvMetric" disabled><option value="symmetry">Symmetry-aware</option><option value="named">Atom names</option></select></label>
<label>Matrix<select id="gvMode" disabled><option value="first">First pose</option><option value="best">Closest of five</option></select></label>
<span id="gvTotals" role="status">Loading study…</span></div>
<div id="gvLayout">
<section id="gvSamples" aria-label="Ligand error by method">
<div id="gvLead"><h3>Pose error <small>RMSD in Å · lower is better</small></h3><strong class="gvHit">✓ ≤ 2 Å</strong></div>
<div id="gvTable" tabindex="0" aria-label="Comparison matrix. Select a seed with the up and down arrow keys."></div>
</section>
<section id="gvDetail" aria-label="Selected seed" tabindex="0"><div id="gvHeading" aria-live="polite"></div><div id="gvBody"></div></section>
</div>
<div class="gvActions"><span id="gvStatus" role="status"></span><button class="outline" hidden id="gvQueue">Show in Scheduler</button><button class="primary" id="gvSubmit">Queue study · local CPU</button></div>`

function chart(a,metric){
  const plot=el('figure')
  const max=Math.max(4,2*Math.ceil(Math.max(...methods.map(k=>value(a,k,metric)))/2))
  const scale=n=>(100*n/max)+'%'
  const caption=el('figcaption')
  caption.append(el('span','Distance from reference, Å'),el('span','● First pose'),el('span','◇ Best of five'))
  plot.append(caption)
  const row=(label,first,last)=>{
    const line=el('div','','gvLine')
    line.append(el('span',label))
    const bar=el('div','','gvBar')
    bar.setAttribute('aria-hidden','true')
    bar.style.setProperty('--cut',scale(2))
    line.append(bar)
    if(!label){
      line.classList.add('gvAxis')
      bar.append(el('span','0'),el('b','2 Å'),el('span',max))
      line.append(el('span','First'),el('span','Best'))
    }else{
      if(Number.isFinite(first)){
        const range=el('span')
        range.style.left=scale(last)
        range.style.width=scale(first-last)
        bar.append(range)
        for(const v of [last,first]){
          const dot=el('i','',hit(v)?'gvHit':'gvMiss')
          dot.style.left=scale(v)
          bar.append(dot)
        }
      }
      for(const v of [first,last])line.append(el('b',fmt(v),hit(v)?'gvHit':'gvMiss'))
    }
    plot.append(line)
  }
  row('')
  for(const k of methods)row(names[k],value(a,k,metric),value(a,k,metric,true))
  const recovered=methods.filter(k=>hit(value(a,k,metric))).length
  const dropped=methods.filter(k=>!hit(value(a,k,metric))&&hit(value(a,k,metric,true)))
  const failed=methods.filter(k=>value(a,k,metric)==null).length
  const note=el('p',recovered+' of '+methods.length+' methods placed a hit first.','gvNote')
  if(dropped.length)note.append(' '+new Intl.ListFormat('en').format(dropped.map(k=>names[k]))+' returned a hit at rank 2–5.')
  else if(!recovered&&!failed)note.append(' No returned pose in the first five met the cutoff.')
  if(failed)note.append(' Failed methods in this seed · '+failed+'.')
  plot.append(note)
  return plot
}

function paired(c,metric,best){
  const block=el('details')
  block.append(el('summary','Paired errors for '+c.code+' · '+(best?'closest of five':'first pose')))
  const table=el('table')
  head(table,['Method','Pairs','Baseline, Å','Method, Å','Change, Å'])
  const body=table.createTBody()
  for(const k of methods.slice(1)){
    const pairs=c.attempts.map(t=>['baseline',k].map(m=>value(t,m,metric,best))).filter(v=>v.every(Number.isFinite))
    const row=body.insertRow()
    th(row,names[k])
    row.insertCell().textContent=pairs.length+'/'+c.attempts.length
    const avg=[0,1].map(i=>pairs.length?pairs.reduce((s,p)=>s+p[i],0)/pairs.length:null)
    for(const n of avg)row.insertCell().textContent=fmt(n)
    row.insertCell().textContent=signed(pairs.length?avg[1]-avg[0]:null)
  }
  block.append(table,el('p','Mean errors use seeds with both results. Negative change means lower error. Failed methods still count as misses in the matrix.'))
  return block
}

function inspect(box,c,a,report,metric,best){
  box.replaceChildren(chart(a,metric))
  const s=a.stats
  box.append(el('h3','Ligand shapes & convergence'))
  box.append(el('p',s?s.selected+' of '+s.embedded+' embedded conformers retained · '+s.requested+' requested.':'Conformer generation unavailable.'))
  const table=el('table')
  table.setAttribute('aria-label','Optimizer counts for this seed')
  head(table,['Optimizer','Tried','Converged','Unconverged'])
  const body=table.createTBody()
  const add=(name,n,t)=>{
    const row=body.insertRow()
    th(row,name)
    const known=Number.isFinite(t)&&Number.isFinite(n)
    for(const v of [n,t,known?n-t:null])row.insertCell().textContent=v??'—'
    if(known&&n>t)row.lastChild.className='gvMiss'
  }
  add('MMFF94s',s?.embedded,s?.converged)
  for(const k of methods.slice(0,3))add(names[k],a.arms[k].attempted,a.arms[k].converged)
  box.append(table,el('p','Vina and Vinardo do not report optimizer counts. Consensus reorders returned poses.','gvQuiet'))
  const alerts=new Map()
  for(const k of methods){
    const r=a.arms[k]
    if(r.failure)box.append(el('p',names[k]+' failed · '+r.failure,'gvMiss'))
    for(const warning of r.warnings||[])alerts.set(warning,[...(alerts.get(warning)||[]),names[k]])
    for(const [reason,n] of Object.entries(r.reasons||{}))if(n)box.append(el('p',names[k]+' · '+reason+' ('+n+')','gvMiss'))
  }
  for(const [warning,labels] of alerts)box.append(el('p',labels.join(' / ')+' · '+warning,'gvMiss'))
  box.append(paired(c,metric,best))
  const site=c.siteCheck
  if(site){
    const overlap=el('details')
    const n=site.clashes
    overlap.append(el('summary','Receptor check · '+n+' close atom '+(n===1?'pair':'pairs')),
      el('p','After scoring, the known ligand was placed against the rigid receptor. '+n+' protein–ligand atom '+(n===1?'pair was':'pairs were')+' closer than 2.2 Å. The closest pair measured '+fmt(site.closest)+' Å.'),
      el('p','This check uses the answer and cannot count as a prediction.'))
    if(site.residues?.length)overlap.append(el('p','Affected residues · '+site.residues.join(', ')))
    box.append(overlap)
  }
  const details=el('details')
  details.append(el('summary','Shape limits and methods'),
    el('p',c.inputs[0]+' receptor · '+c.inputs[1]+' ligand · '+c.aligned+' matched Cα sites · '+c.atoms+' ligand heavy atoms.'),
    el('p','Best direct fit to the known ligand · ideal '+fmt(a.idealFit)+' Å · ensemble '+fmt(a.ensembleFit)+' Å. These controls use the answer and are excluded from recovery counts.'),
    el('p','Symmetry-aware RMSD allows equivalent atoms to swap. Atom names keep the original correspondence. Neither method moves the ligand after receptor alignment.'),
    el('p','Baseline uses the original rigid ligand. Smooth changes the search objective. Ensemble applies it to up to five ETKDGv3 conformers relaxed with MMFF94s. Vina and Vinardo search ligand torsions. Consensus combines rank and geometric agreement across Ensemble, Vina and Vinardo.'),
    el('p','The binding site is supplied. Seeds repeat the same complex. Placement accuracy does not establish binding affinity.'),
    el('small','Trial manifest SHA-256'),el('code',report.trialHash))
  box.append(details)
}

export function geometryReview({io},payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.querySelector('#geometryReview')?.remove()
  if(!document.getElementById('gvStyle'))document.head.append(Object.assign(el('link'),{
    rel:'stylesheet',id:'gvStyle',href:new URL('./geometry-review.css',import.meta.url).href}))
  const dialog=el('dialog')
  dialog.id='geometryReview'
  dialog.setAttribute('aria-labelledby','gvTitle')
  dialog.innerHTML=markup
  const $=key=>dialog.querySelector('#gv'+key)
  let report,epoch=0,timer,chosen
  function status(text,warn=false){
    $('Status').textContent=text
    $('Status').classList.toggle('gvMiss',warn)
  }
  function cases(){
    const metric=$('Metric').value,best=$('Mode').value==='best'
    const attempts=report.rows.flatMap(c=>c.attempts)
    const failures=attempts.reduce((n,a)=>n+methods.filter(k=>value(a,k,metric)==null).length,0)
    $('Totals').textContent=report.rows.length+' complexes × '+report.rows[0].attempts.length+' seeds per method'+(failures?' · '+failures+' failed':'')
    const table=el('table')
    table.setAttribute('aria-label',$('Metric').selectedOptions[0].text+' RMSD by seed in ångströms')
    head(table,['Seed',...methods.map(k=>names[k])])
    for(const [label,top] of [['First',false],['Best 5',true]]){
      const row=table.tHead.insertRow()
      row.classList.toggle('gvActive',top===best)
      th(row,label)
      for(const k of methods){
        const count=attempts.filter(t=>hit(value(t,k,metric,top))).length
        const cell=row.insertCell()
        cell.textContent=count+'/'+attempts.length
        cell.setAttribute('aria-label',names[k]+' '+label+' hits, '+count+' of '+attempts.length)
      }
    }
    const buttons=[]
    let initial
    for(const c of report.rows){
      const tb=table.createTBody()
      const title=el('th','','gvGroup')
      title.append(el('code',c.code),document.createTextNode(c.title))
      tb.insertRow().append(Object.assign(title,{colSpan:methods.length+1,scope:'rowgroup'}))
      for(const a of c.attempts){
        const row=tb.insertRow()
        const button=el('button',a.seed)
        th(row,button)
        button.setAttribute('aria-label',c.code+' seed '+a.seed)
        const idx=buttons.push(button)-1
        for(const k of methods){
          const n=value(a,k,metric,best)
          const cell=el('td',n==null?'Failed':fmt(n),hit(n)?'gvHit':'gvMiss')
          if(n==null)cell.title=a.arms[k]?.failure||'No poses'
          row.append(cell)
        }
        function select(focus){
          chosen=c.code+'-'+a.seed
          for(const b of buttons){
            b.tabIndex=b===button?0:-1
            b.setAttribute('aria-pressed',String(b===button))
          }
          if(focus)button.focus({preventScroll:true})
          const bounds=row.getBoundingClientRect()
          const top=table.tHead.getBoundingClientRect().bottom
          const bottom=$('Table').getBoundingClientRect().bottom
          if(bounds.top<top)$('Table').scrollTop+=bounds.top-top
          else if(bounds.bottom>bottom)$('Table').scrollTop+=bounds.bottom-bottom
          $('Heading').replaceChildren(el('h3',c.title),el('code',c.code+' · seed '+a.seed))
          inspect($('Body'),c,a,report,metric,best)
          $('Detail').scrollTop=0
        }
        if(!initial||chosen===c.code+'-'+a.seed)initial=select
        row.onclick=()=>select(true)
        button.onkeydown=e=>{
          const next={ArrowUp:idx-1,ArrowDown:idx+1,Home:0,End:buttons.length-1}[e.key]
          if(next==null)return
          e.preventDefault()
          buttons[next]?.click()
        }
      }
    }
    $('Table').replaceChildren(table)
    initial(false)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status(e.message,true)}}
  async function refresh(id){
    const now=++epoch,valid=()=>dialog.open&&epoch===now
    clearTimeout(timer)
    report=null
    for(const key of ['Table','Heading','Body'])$(key).replaceChildren()
    $('Metric').disabled=$('Mode').disabled=$('Export').disabled=true
    $('Queue').hidden=true
    $('Totals').textContent='Loading study…'
    status('Checking Scheduler…')
    let jobs=[],offline=''
    try{jobs=await listGeometry(io)}catch(e){offline=e.message||'Scheduler unavailable.'}
    if(!valid())return
    const menu=$('Job'),job=jobs.find(j=>j.id===id)
    menu.replaceChildren(new Option('Bundled study',''),...jobs.map(j=>new Option(j.state+' · '+j.name+' · '+j.id.slice(0,8),j.id)))
    if(id&&!job)menu.add(new Option('Unavailable · '+id.slice(0,8),id))
    menu.value=id||''
    $('Queue').hidden=!job
    if(id&&!job){
      $('Totals').textContent='Report unavailable'
      status(offline||'This job is absent from the current queue. Choose another report or refresh.',true)
      return
    }
    if(job&&job.state!=='Complete'){
      $('Totals').textContent=job.state+(Number.isFinite(job.progress)?' · '+job.progress+'%':'')
      status(job.message||job.state,['Failed','Interrupted'].includes(job.state))
      if(['Starting','Running','Queued'].includes(job.state))timer=setTimeout(guard(()=>refresh(id)),8000)
      return
    }
    let next
    try{next=await readGeometry(io,id||undefined)}catch(e){
      if(valid()){$('Totals').textContent='Report unavailable';status(e.message,true)}
      return
    }
    if(!valid())return
    report=next
    cases()
    $('Metric').disabled=$('Mode').disabled=$('Export').disabled=false
    status(offline?'Offline · '+offline:'↑ ↓  Select seed     ·     CSV includes all six methods.',!!offline)
  }
  $('Metric').onchange=$('Mode').onchange=()=>{if(report)cases()}
  $('Refresh').onclick=$('Job').onchange=guard(()=>refresh($('Job').value))
  $('Submit').onclick=guard(async()=>{
    if($('Submit').disabled)return
    $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=true
    ++epoch
    clearTimeout(timer)
    try{
      status('Submitting to Compute Scheduler…')
      const job=await queueGeometry(io)
      if(dialog.open)await refresh(job.id)
    }finally{
      $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=false
    }
  })
  $('Queue').onclick=guard(async()=>{await io.pane('show',{id:$('Job').value});dialog.close()})
  $('Export').onclick=guard(async()=>{
    const file=await io.write('csv','Ligand geometry',geometryCSV(report),null)
    status(file?'Study saved.':'Export canceled.')
  })
  $('Done').onclick=()=>dialog.close()
  dialog.addEventListener('close',()=>{++epoch;clearTimeout(timer);dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  guard(()=>refresh(payload.jobId||''))()
}
