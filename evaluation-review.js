import {auditCSV} from './evaluation-plan.js'
import {openAudit,saveAudit} from './evaluation-replay.js'

const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{className:cls,textContent:text})
const pct=n=>(100*n).toFixed(1)+'%'
const number=n=>Number.isFinite(n)?String(n):'—'
const fmtTime=t=>Number.isFinite(t)?Number(t.toFixed(2))+' s':'—'
const memory=b=>!Number.isFinite(b)?'—':b<1048576?(b/1024).toFixed(1)+' KiB':Number((b/1048576).toPrecision(4))+' MiB'
const short=n=>Number.isFinite(n)?Number(n.toFixed(3)).toString():'—'
export function measurement(a){
  if(!Number.isFinite(a.rmsd))return a.status
  // Never make a miss appear equal to the cutoff by rounding its display.
  const shown=short(a.rmsd)==='2'&&a.rmsd!==2?String(a.rmsd):short(a.rmsd)
  return shown+' Å · '+a.status
}
function table(headings,title){
  const t=el('table'),tr=t.createTHead().insertRow()
  t.setAttribute('aria-label',title)
  for(const name of headings)tr.append(Object.assign(el('th',name),{scope:'col'}))
  t.createTBody()
  return t
}
function add(t,...data){
  const row=t.tBodies[0].insertRow()
  for(const item of data)row.insertCell().append(item)
  return row
}
const isGap=row=>[row.plain,row.potentials].some(v=>!Number.isFinite(v.rmsd))
const outcome=row=>row.plain.hit!==row.potentials.hit?row.plain.hit?'Lost':'Gained':isGap(row)?'Incomplete':row.plain.hit?'Both hit':'Both missed'
const view=`
  <header><h2>Paired recovery review</h2>
    <button id="prExample" class="outline">Example</button><button id="prOpen" class="outline">Open results…</button>
    <button id="prClose" class="outline">Close</button></header>
  <section id="prStart">
    <h3>Check a saved comparison</h3>
    <p>Open a .psaudit file to recount the same targets with Boltz-2 physics off and on. This review runs offline.</p>
    <p>To create a file, open <strong>Predict complex → Evaluation plan</strong>. Freeze the plan, refresh the results and choose <strong>Review &amp; save</strong>.</p>
    <button id="prDemo" class="primary">Explore the synthetic example</button>
  </section>
  <section id="prContent" hidden>
    <div id="prLead">
      <div id="prTitle"><strong id="prScope"></strong><span id="prState"></span></div>
      <p id="prCriteria"></p>
      <div id="prScores"><div id="prRates"></div><div id="prCounts"></div></div>
    </div>
    <div id="prLayout">
      <section id="prCases">
        <div class="prRow"><label>Cases <select id="prFilter">
          <option value="all">All held out</option><option value="switch">Gained or lost</option>
          <option value="gap">Missing or invalid</option><option value="retry">Retried</option>
          <option value="clash">Clashes</option><option value="register">Full register</option>
        </select></label><span id="prShowing"></span></div>
        <div id="prRows"></div>
      </section>
      <section id="prDetail" aria-label="Selected case" tabindex="0"></section>
    </div>
    <details id="prMethod"><summary>Counting rules, file contents and limits</summary><div id="prInfo"></div></details>
  </section>
  <footer><div id="prStatus" role="status"></div>
    <button id="prCSV" class="outline" disabled>Per-case CSV</button><button id="prSave" class="primary" disabled>Save results…</button></footer>`

export function openPairedReview({io},{text,name,plan,report}={}){
  if(document.getElementById('pairedReview'))return
  const d=document.createElement('dialog')
  d.id='pairedReview'
  d.setAttribute('aria-label','Paired recovery review')
  d.innerHTML=view
  const $=id=>d.querySelector('#pr'+id)
  let result,content,selected,busy=false
  function status(message,warning=false){
    $('Status').textContent=message
    $('Status').classList.toggle('prWarning',warning)
  }
  function guard(fn){
    return async()=>{
      if(busy)return
      busy=true
      d.setAttribute('aria-busy','true')
      $('CSV').disabled=$('Save').disabled=$('Example').disabled=$('Open').disabled=$('Demo').disabled=true
      try{await fn()}catch(e){
        status((e instanceof SyntaxError?'Invalid result file.':e.message)+(result?' The previous review remains open.':''),true)
      }finally{
        busy=false
        d.removeAttribute('aria-busy')
        $('Example').disabled=$('Open').disabled=$('Demo').disabled=false
        $('CSV').disabled=$('Save').disabled=!result
      }
    }
  }
  function rates(){
    const {stats,rows,gained,lost,pending}=result.report
    const group=$('Rates')
    group.replaceChildren()
    if(pending===rows.length&&rows.every(r=>r.state!=='Complete')){
      group.append(el('strong','Awaiting the first result'),el('p','Recovery rates will appear when results are available.'))
      $('Counts').replaceChildren(el('strong',pending+' planned targets'),el('p','No completed comparison yet.'))
      return
    }
    for(const [k,label] of [['plain','Physics off'],['potentials','Physics on']]){
      const s=stats[k],line=el('div','','prRate'),bar=el('span','','prBar')
      const [lo,hi]=s.interval
      const range=el('i'),point=el('b')
      range.style.left=100*lo+'%';range.style.width=100*(hi-lo)+'%'
      point.style.left=100*s.hits/s.n+'%'
      bar.setAttribute('aria-hidden','true')
      bar.append(range,point)
      line.append(el('strong',label),el('span',s.hits+' / '+s.n),bar,el('strong',pct(s.hits/s.n)),el('span',pct(lo)+' – '+pct(hi)))
      group.append(line)
    }
    group.append(el('small','Recovery rate and 95% Wilson interval for each setting. The scale runs from 0 to 100%.'))
    const paired=rows.filter(r=>!isGap(r))
    const gap=rows.length-paired.length
    const bothGains=paired.filter(r=>!r.plain.hit&&r.potentials.hit).length
    const bothLosses=paired.filter(r=>r.plain.hit&&!r.potentials.hit).length
    const unver=rows.filter(r=>r.state==='Unverified').length
    $('Counts').replaceChildren(el('strong',gained+' gained · '+lost+' lost with physics on'),
      el('p','Both settings measured for '+paired.length+' of '+rows.length+' targets. Among these, '+bothGains+' gained and '+bothLosses+' lost.'),
      el('small',gap+' incomplete · '+pending+' outstanding · '+unver+' unverified. Missing results count as misses.'))
  }
  function detail(code){
    const row=result.report.rows.find(r=>r.code===code),item=result.plan.protocol.rows.find(r=>r.code===code)
    const box=$('Detail')
    box.replaceChildren()
    if(!item){box.append(el('p','No cases match this filter.'));return}
    const head=el('div','','prRow')
    head.append(el('h3',code),el('span',item.role))
    box.append(head)
    if(item.key)box.append(el('p',item.family+' / '+item.series+' · Training overlap · '+item.training))
    if(item.reason)box.append(el('p',item.reason))
    if(!row){
      box.append(el('p','Outside the recovery denominator.'))
      return
    }
    const check=el('div',row.state+' · '+outcome(row),'prStateLine')
    if(isGap(row))check.append(el('p',row.state==='Unverified'?row.plain.status+'. Both results count as misses.':
      'Incomplete pair. A change in the count can reflect missing data.'))
    if(row.attempts.length>1)check.append(el('p','Only attempt 1 counts. Later submissions are listed below.'))
    box.append(check)
    const t=table(['Measurement','Off','On'],'First-attempt measurements for '+code)
    const pair=(title,fn)=>add(t,title,fn(row.plain),fn(row.potentials))
    pair('Pose recovery',a=>a.status)
    pair('Ligand RMSD (Å)',a=>number(a.rmsd))
    pair('Receptor fit (Å)',a=>short(a.fit))
    pair('Contacts retained',a=>a.contacts?a.retained+' / '+a.contacts:'—')
    pair('Clashes in prediction',a=>number(a.clashes))
    pair('Clashes after transfer',a=>number(a.transferClashes))
    pair('Run time',a=>fmtTime(a.seconds))
    pair('Peak process memory',a=>memory(a.peakRSSBytes))
    pair('Peak CUDA allocation',a=>memory(a.cudaAllocatedBytes))
    box.append(t)
    if(row.seconds!=null)box.append(el('p','Elapsed for the pair · '+fmtTime(row.seconds)))
    if(!row.attempts.length)box.append(el('p','No submission recorded. This case stays in the denominator.'))
    else{
      box.append(el('h4','Attempt history'))
      for(const [i,j] of row.attempts.entries()){
        const when=new Date(j.created*1000)
        box.append(el('p',(i?'Retry '+i+' · excluded':'First · counted')+' · '+j.state+' · '+(Number.isNaN(when.getTime())?'Unknown time':when.toISOString())),el('code',j.id))
      }
    }
    const ids=el('details')
    ids.append(el('summary','Input and report fingerprints'))
    for(const [label,h] of Object.entries({'Frozen input':item.key.input,'Reference protein':item.key.proteinRef,
      'Reference ligand':item.key.ligandRef,'Scheduler report':row.report,'Physics off model':row.plain.model,'Physics on model':row.potentials.model}))
      if(h)ids.append(el('p',label),el('code',h))
    box.append(ids)
    box.scrollTop=0
  }
  function cases(){
    const {plan,report}=result,filter=$('Filter').value,reg=filter==='register'
    const show=report.rows.filter(r=>filter==='switch'?r.plain.hit!==r.potentials.hit:filter==='gap'?isGap(r):
      filter==='retry'?r.attempts.length>1:filter==='clash'?[r.plain,r.potentials].some(a=>a.clashes||a.transferClashes):true)
    const rows=reg?plan.protocol.rows:show
    if(!rows.some(r=>r.code===selected))selected=rows[0]?.code
    const t=table(reg?['Case','Split','Reason or review note']:['Case','Physics off','Physics on','Change'],'Paired cases')
    for(const r of rows){
      const b=el('button',r.code)
      b.type='button'
      b.setAttribute('aria-pressed',String(selected===r.code))
      b.onclick=()=>{
        selected=r.code
        for(const x of t.querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b))
        detail(selected)
        if(matchMedia('(max-width:950px)').matches)$('Detail').scrollIntoView({block:'nearest'})
      }
      if(reg)add(t,b,r.role,r.reason||'—')
      else{
        const measure=v=>el('span',measurement(v),v.hit?'prHit':Number.isFinite(v.rmsd)?'prMiss':'prAbsent')
        const tr=add(t,b,measure(r.plain),measure(r.potentials),outcome(r))
        if(isGap(r)&&outcome(r)!=='Incomplete')tr.cells[3].append(el('small','Partial data'))
      }
    }
    $('Rows').replaceChildren(t)
    $('Showing').textContent=rows.length+' shown · '+report.rows.length+' counted'
    $('Rows').scrollTop=0
    detail(selected)
  }
  async function load(raw,title){
    status('Checking fingerprints and recounting outcomes…')
    const checked=await openAudit(raw)
    if(!d.open)return
    result=checked
    content=raw.trim()
    selected=null
    const {protocol:p}=result.plan
    $('Content').hidden=false
    $('Start').hidden=true
    $('Scope').textContent=p.scope
    $('State').textContent=result.report.pending?'Interim':'First submissions'
    $('Criteria').textContent='Ligand RMSD ≤ 2 Å after whole-receptor alignment · '+p.platform+' · seed '+p.seed+' · one pose per setting'
    $('Filter').value='all'
    $('Method').open=false
    const run=p.rows.find(c=>c.key).key
    $('Info').replaceChildren(el('p',p.rules.population+'. '+p.rules.method+'. '+p.rules.count),
      el('p',p.rules.endpoint+'. '+p.rules.missing+' '+p.rules.overlap),
      el('p','Recounting checks the supplied measurements against the saved plan. It cannot remeasure coordinates, authenticate the author or detect absent history. Keep the source files for independent verification.'),
      el('p','Review case labels, notes and scope before sharing. The file includes them along with task IDs, measurements and fingerprints. Coordinates and raw worker messages are omitted.'),
      el('p','A recovered pose measures geometry only. Check clashes and retained contacts separately. No confidence or experimental affinity is inferred.'),
      el('p','Frozen '+new Date(p.created).toISOString()+' · Boltz-2 '+run.release+' · RDKit '+run.rdkit),
      el('p','Plan SHA-256'),el('code',result.plan.sha256),el('p','Audit payload SHA-256'),el('code',result.sha256))
    rates()
    cases()
    $('Content').scrollTop=0
    status(title+' · Counts verified. Check case labels and notes before sharing.')
  }
  $('Filter').onchange=cases
  $('Close').onclick=()=>d.close()
  $('Open').onclick=guard(async()=>{
    const file=await io.open('psaudit')
    if(file)await load(file.text,file.name||'Saved results')
  })
  $('Example').onclick=$('Demo').onclick=guard(async()=>load(await io.example('paired-audit'),'Synthetic example'))
  async function save(type){
    const {plan,report}=result
    const data=type==='csv'?auditCSV(plan,report):content
    const out=await io.write(type,'Paired recovery '+plan.sha256.slice(0,12),data,null)
    status(out?'Saved '+(out.name||type.toUpperCase())+'.':'Save canceled.')
  }
  $('Save').onclick=guard(()=>save('psaudit'))
  $('CSV').onclick=guard(()=>save('csv'))
  d.onclose=()=>d.remove()
  document.body.append(d)
  d.showModal()
  if(text!=null||plan)guard(async()=>load(text??await saveAudit(plan,report),name||'Current evaluation'))()
  else status('No connection to Scheduler or model weights required.')
}
