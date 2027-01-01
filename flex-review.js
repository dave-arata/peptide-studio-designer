import {readFlex,listFlex,queueFlex,flexCSV} from './flex-api.js'

const methods=['rigid','reranked','flexible']
const titles=['Baseline','Reranked','Flexible']
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className})
const fmt=n=>Number.isFinite(n)?n.toFixed(n>2&&n<2.005?5:2):'—'
const pct=(x,max)=>100*x/max+'%'
const hit=x=>Number.isFinite(x)&&x<=2
const tableBody=(t,headers)=>{
  const h=t.createTHead().insertRow()
  for(const v of headers)h.append(Object.assign(el('th',v),{scope:'col'}))
  return t.createTBody()
}
const markup=`
<header><h2 id="fvTitle">Receptor flexibility &amp; pose ranking</h2>
<label>Report<select id="fvJob"><option value="">Bundled study</option></select></label>
<button id="fvRefresh">Refresh</button><button id="fvExport" class="outline" disabled>Save CSV</button><button id="fvDone">Done</button></header>
<div id="fvSummary"><label>Set<select id="fvSplit" disabled><option value="test">Independent cases</option><option value="control">Prior controls</option></select></label>
<strong id="fvTotals" role="status">Loading study…</strong></div>
<div id="fvLayout">
<section id="fvSamples" aria-label="Cases and seeds"><h3>Ligand RMSD <small>Å · lower is better</small></h3>
<p id="fvInfo"></p><div id="fvTable"></div></section>
<section id="fvDetail" aria-label="Selected seed" tabindex="0"><div id="fvHeading" aria-live="polite"></div><div id="fvBody"></div></section>
</div>
<div class="fvActions"><span id="fvStatus" role="status"></span><button class="outline" hidden id="fvQueue">Show in Scheduler</button><button class="primary" id="fvSubmit">Queue study · local CPU</button></div>`

function plot(run){
  const chart=el('figure')
  const values=[run.rigid.bestSampled,...methods.map(k=>run[k].first)]
  const max=Math.max(4,2*Math.ceil(Math.max(...values)/2))
  const caption=el('figcaption')
  caption.append(el('strong','Distance from the reference pose'),el('small','RMSD, Å'))
  chart.append(caption)
  function line(label,number){
    const row=el('div','','fvLine')
    const bar=el('div','','fvBar')
    bar.style.setProperty('--cut',pct(2,max))
    bar.setAttribute('aria-hidden','true')
    row.append(el('span',label),bar)
    if(number==null){
      row.classList.add('fvAxis')
      const mark=el('b','2 Å cutoff')
      mark.style.left=pct(2,max)
      bar.append(el('i','0'),mark,el('i',String(max)))
    }else{
      const filled=el('div')
      filled.style.width=pct(number,max)
      bar.append(filled)
      row.append(el('b',fmt(number)))
      row.classList.add(hit(number)?'fvHit':'fvMiss')
    }
    chart.append(row)
  }
  line('')
  values.forEach((v,i)=>line(['Closest','Baseline top','Reranked top','Flexible top'][i],v))
  return chart
}

function diagnosis(a){
  if(!a.rigid.near)return 'No sampled pose reached 2 Å. Changing the order of these placements cannot recover this pose.'
  const recovered=methods.filter(k=>hit(a[k].first))
  if(!recovered.length)return 'A close pose was sampled. None of the methods ranked it first.'
  if(recovered.length===3)return 'All three first-ranked poses met the cutoff.'
  if(hit(a.flexible.first)&&!hit(a.reranked.first))return 'Allowing side chains to move brought a close pose to first place.'
  if(!hit(a.flexible.first)&&hit(a.reranked.first))return 'The rigid reranker found a close pose. Allowing side-chain motion pushed it out of first place.'
  return hit(a.reranked.first)?'Reranking alone recovered this pose. The flexible method also met the cutoff.':'Only the original score placed a close pose first.'
}

function details(a,c,report){
  const box=el('details')
  box.append(el('summary','Inputs, geometry and scoring limits'))
  box.append(el('p',c.inputs[0]+' unbound receptor · '+c.inputs[1]+' ideal ligand · '+c.aligned+' matched Cα sites · '+c.atoms+' ligand heavy atoms.'))
  box.append(el('p','The rigid ligand fitted directly to its known position gives '+fmt(c.transfer)+' Å RMSD. This control uses the answer and is excluded from hit counts.'))
  box.append(el('p','All methods use the same placements in a known pocket. The baseline is the rigid 0.29 replay. Reranking changes contact and clash scoring. Flexible scoring also tests discrete side-chain rotations with a movement penalty. Neither backbone motion nor ligand conformational change is sampled.'))
  box.append(el('p','The scores describe local geometry. They cannot establish affinity.'))
  for(const warning of new Set(methods.flatMap(k=>a[k]?.warnings||[])))box.append(el('p',warning,'fvMiss'))
  box.append(el('small','Trial manifest SHA-256'),el('code',report.trialHash))
  return box
}

function inspect(box,c,a,report){
  box.replaceChildren()
  if(a.failure){
    box.append(el('p',a.failure,'fvMiss'),el('p','This attempt remains in the denominator for every method.'))
    return
  }
  const {rigid:r,flexible:f}=a
  box.append(plot(a),el('p',diagnosis(a),'fvDiagnosis'))
  const table=el('table')
  table.setAttribute('aria-label','Ranking diagnostics')
  const tb=tableBody(table,['Pose ranking',...titles])
  for(const [label,key] of [['Top trial','firstId'],['Closest pose rank','bestRank'],['Best of five, Å','bestReturned']]){
    const row=tb.insertRow()
    row.append(Object.assign(el('th',label),{scope:'row'}))
    for(const k of methods)row.insertCell().textContent=key==='bestReturned'?fmt(a[k][key]):a[k][key]
  }
  const changes=f.details.moves
  box.append(table,el('h3','Side-chain movement'))
  if(changes.length){
    box.append(el('p','Flexible top pose · χ1 changes relative to the unbound receptor.'))
    const entries=el('ul')
    for(const m of changes)entries.append(el('li',m.residue+'  '+(m.degrees>0?'+':'')+m.degrees+'° · max displacement '+fmt(m.displacement)+' Å'))
    box.append(entries)
  }else box.append(el('p','The flexible method kept the original side chains in its top pose.'))
  box.append(el('p',f.moved.toLocaleString('en-US')+' of '+r.sampled.toLocaleString('en-US')+' placements used side-chain rotation. Across all placements, '+r.near+' met the 2 Å cutoff.','fvQuiet'))
  box.append(details(a,c,report))
}

export function flexReview({io},payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.querySelector('#flexReview')?.remove()
  if(!document.getElementById('fvStyle'))document.head.append(Object.assign(el('link'),{
    rel:'stylesheet',id:'fvStyle',href:new URL('./flex-review.css',import.meta.url).href}))
  const dialog=el('dialog')
  dialog.id='flexReview'
  dialog.setAttribute('aria-labelledby','fvTitle')
  dialog.innerHTML=markup
  const $=key=>dialog.querySelector('#fv'+key)
  let report,epoch=0,timer,chosen
  function status(text,warn=false){
    $('Status').textContent=text
    $('Status').classList.toggle('fvMiss',warn)
  }
  function cases(){
    const subset=report.rows.filter(c=>c.split===$('Split').value)
    const seeds=subset.flatMap(c=>c.attempts)
    const total=seeds.length
    const failures=seeds.filter(a=>a.failure).length
    $('Totals').textContent='Top poses ≤ 2 Å     '+methods.map((k,i)=>titles[i]+'  '+seeds.filter(a=>hit(a[k]?.first)).length+'/'+total).join('     ·     ')
    $('Info').textContent=subset.length+' complexes × '+subset[0].seeds.length+' seeds. Closest is the best sample. The last three columns show each method’s first choice.'+
        (failures?' Failed attempts included · '+failures:'')
    const table=el('table')
    table.setAttribute('aria-label','Ligand RMSD by seed in ångströms')
    const buttons=[]
    let first
    for(const c of subset){
      const tb=table.tHead?table.createTBody():tableBody(table,['Seed','Closest',...titles])
      const title=el('th','','fvGroup')
      title.append(el('code',c.code),document.createTextNode(c.title))
      tb.insertRow().append(Object.assign(title,{colSpan:5,scope:'rowgroup'}))
      for(const a of c.attempts){
        const row=tb.insertRow()
        const button=el('button',a.seed)
        const head=el('th')
        head.scope='row'
        head.append(button)
        row.append(head)
        button.setAttribute('aria-label',c.code+' seed '+a.seed)
        const idx=buttons.push(button)-1
        if(a.failure)row.append(Object.assign(el('td','Failed','fvMiss'),{colSpan:4}))
        else for(const n of [a.rigid.bestSampled,...methods.map(k=>a[k].first)])
          row.append(el('td',fmt(n),hit(n)?'fvHit':'fvMiss'))
        function select(focus){
          chosen=c.code+'-'+a.seed
          for(const b of buttons){
            b.tabIndex=b===button?0:-1
            b.setAttribute('aria-pressed',String(b===button))
          }
          if(focus){
            button.focus({preventScroll:true})
            button.scrollIntoView({block:'nearest'})
          }
          $('Heading').replaceChildren(el('code',c.code+' · seed '+a.seed),el('h3',c.title))
          inspect($('Body'),c,a,report)
          $('Detail').scrollTop=0
        }
        if(!first||chosen===c.code+'-'+a.seed)first=select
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
    $('Samples').scrollTop=0
    first(false)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status(e.message,true)}}
  async function refresh(id){
    const now=++epoch,valid=()=>dialog.open&&epoch===now
    clearTimeout(timer)
    report=null
    for(const key of ['Table','Heading','Body','Info'])$(key).replaceChildren()
    $('Split').disabled=$('Export').disabled=true
    $('Queue').hidden=true
    $('Totals').textContent='Loading study…'
    status('Checking Scheduler…')
    let jobs=[],offline=''
    try{jobs=await listFlex(io)}catch(e){offline=e.message||'Scheduler unavailable.'}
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
    try{next=await readFlex(io,id||undefined)}catch(e){
      if(valid()){$('Totals').textContent='Report unavailable';status(e.message,true)}
      return
    }
    if(!valid())return
    report=next
    cases()
    $('Split').disabled=$('Export').disabled=false
    status(offline?'Offline · '+offline:'↑ ↓  Select seed     ·     CSV includes both sets and all three methods.',!!offline)
  }
  $('Split').onchange=()=>{if(report)cases()}
  $('Refresh').onclick=$('Job').onchange=guard(()=>refresh($('Job').value))
  $('Submit').onclick=guard(async()=>{
    if($('Submit').disabled)return
    $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=true
    ++epoch
    clearTimeout(timer)
    try{
      status('Submitting to Compute Scheduler…')
      const job=await queueFlex(io)
      if(dialog.open)await refresh(job.id)
    }finally{
      $('Submit').disabled=$('Refresh').disabled=$('Job').disabled=false
    }
  })
  $('Queue').onclick=guard(async()=>{await io.pane('show',{id:$('Job').value});dialog.close()})
  $('Export').onclick=guard(async()=>{
    const file=await io.write('csv','Pose ranking',flexCSV(report),null)
    status(file?'Both sets saved.':'Export canceled.')
  })
  $('Done').onclick=()=>dialog.close()
  dialog.addEventListener('close',()=>{++epoch;clearTimeout(timer);dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  guard(()=>refresh(payload.jobId||''))()
}
