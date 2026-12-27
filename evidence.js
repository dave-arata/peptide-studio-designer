import {freeze,evaluate,saveReview,restoreReview,resultCSV,panelCSV,recoveryCSV,tutorial,checkReport,methods} from './evidence-model.js'

let session={panel:null,report:null}
const types={timed:'analysis_cpu_panel',independent:'analysis_structure_panel'}
const labels={timed:'Long loops',remote:'SSH repeat',independent:'Complexes',recovery:'Side chains',assays:'Assay comparison'}
const fmt=(n,k=2)=>Number.isFinite(n)?(+n.toFixed(k)).toLocaleString('en',{maximumFractionDigits:k}):'—'
const pct=v=>Number.isFinite(v)?fmt(100*v,1)+'%':'—'
const value=n=>!Number.isFinite(n)?'—':n!==0&&Math.abs(n)<.001?n.toExponential(3):fmt(n,4)
function el(tag,text='',cls=''){
  const n=document.createElement(tag)
  n.className=cls
  n.textContent=String(text)
  return n
}
function node(tag,cls,...children){
  const n=el(tag,'',cls)
  n.append(...children)
  return n
}
const line=(...contents)=>node('div','evLine',...contents)
const stack=(...contents)=>node('section','evStack',...contents)
const label=(title,input)=>node('label','evLabel',title,input)
const hint=text=>el('p',text,'evHint')
const title=text=>el('h3',text)
const flag=(text,type='')=>el('span',text,'evFlag '+type)
function table(caption,headers,rows){
  const th=headers.map(h=>{const n=el('th',h);n.scope='col';return n})
  const t=node('table','',el('caption',caption),node('thead','',node('tr','',...th)))
  const body=el('tbody')
  for(const row of rows)body.append(node('tr','',...row.map(c=>c instanceof Node?node('td','',c):el('td',c??'—'))))
  t.append(body)
  const area=node('div','evTable',t)
  area.setAttribute('role','region')
  area.setAttribute('aria-label',caption)
  area.tabIndex=0
  return area
}
function select(id,choices,key,callback){
  const n=el('select')
  n.id=id
  for(const [v,t] of choices)n.add(new Option(t,v))
  n.value=key
  n.onchange=()=>callback(n.value)
  return n
}
function fold(name,...contents){return node('details','',el('summary',name),...contents)}
function recovery(d,footer,btn,exportData,io){
  const tests=d.summary.filter(r=>r.partition==='test')
  const passed=tests.reduce((sum,r)=>sum+r.hits,0)
  const all=tests.reduce((sum,r)=>sum+r.hits+r.misses+r.failed,0)
  const detail=stack()
  function render(id){
    const subset=d.rows.filter(r=>r.code===id)
    detail.replaceChildren(table('Sites in '+id+' · χ1 in degrees',
      ['Residue','Reference','Recovered angle','Absolute error','Result'],
      subset.map(r=>[r.chain+' · '+r.site,fmt(r.target,1),fmt(r.observed,1),fmt(r.error,1),
        r.reason?flag(r.reason,'hold'):r.passed?'Within 30°':'Miss'])))
  }
  const selector=select('evSiteCode',d.summary.map(r=>[r.code,r.code+' · '+r.group]),tests[0].code,render)
  render(selector.value)
  footer.replaceChildren(
    btn('RecoveryCSV','Export sites',()=>exportData('csv','Side chain results',recoveryCSV(d))),
    btn('Calibration','Export for Investigator',async()=>exportData('csv','Recovery check',await io.example('calibration'))))
  const rows=d.summary.map(r=>[r.code,r.group,r.partition==='test'?'Test':'Supplement',r.hits,r.misses,r.failed])
  return stack(line(flag('Synthetic perturbations','model'),el('b','Side-chain recovery'),hint(d.summary.length+' structures · '+d.rows.length+' sites')),
    el('p',passed+' / '+all+' test sites recovered within 30°. Giving each of the '+Object.keys(d.byGroup).length+' groups equal weight gives '+pct(d.average)+'.','evFinding'),
    hint('Each trial starts with one χ1 angle rotated by 120°. The editor attempts to restore it with the other sites fixed. Unscorable sites count as misses and appear separately. Three additional Fab structures are outside the test estimate.'),
    hint('Leaving out one group at a time gives '+d.leaveOneGroupOut.map(pct).join(' to ')+'. This range describes sensitivity to group choice. The fixed 55% baseline in the Investigator export cannot distinguish individual sites or predict binding.'),
    line(label('Inspect structure',selector)),detail,
    fold('All structures and exclusions',table('Results by structure',['PDB','Group','Use','Within 30°','Outside 30°','Unscorable'],rows)),
    hint('In Investigator, open a project and choose Check predictions to review the calibration export.'),
    hint('Panel SHA-256   '+d.digest))
}
function timed(d){
  const {summary:s,plan:p}=d
  const delta=s.medianDelta
  const note=d.smoke?'Installation check only. Short trials can finish without a usable selection.':
    s.paired?('Median paired change, Long loop minus Guided, was '+fmt(delta)+' Å. '+
    (s.interval.every(Number.isFinite)?'The 95% grouped interval was '+fmt(s.interval[0])+' to '+fmt(s.interval[1])+' Å. '+
      (s.interval[0]<=0&&s.interval[1]>=0?'It includes zero. Neither method has a clear advantage on this panel.':'Interpret with caution given the small panel.'):'Too few groups for an interval.')):'No paired measurements.'
  const banner=line(flag('Generated models','model'),el('b','CDR-H3 reconstruction'),hint(p.secondsPerSeed+' CPU s per seed · '+p.seeds.length+' seeds · '+s.total+' structures'))
  const metrics=table('Matched searches · '+s.paired+' pairs from '+s.groups+' groups',
    ['Method','Selected','CPU seconds','Median first pick','Median closest','Within 2 Å'],
    methods.map((m,i)=>[i?'Long loop':'Guided',s[m].completed+' / '+s.total,fmt(s[m].cpuSeconds),fmt(s[m].medianSelected)+' Å',fmt(s[m].medianClosest)+' Å',s[m].within2+' / '+s[m].completed]))
  const calibration=table('Confidence and agreement', ['Method','Estimated ≤2 Å','Observed ≤2 Å','Brier score','Median seed distance'],
    methods.map((m,i)=>[i?'Long loop':'Guided',pct(s[m].meanConfidence),pct(s[m].observed),fmt(s[m].brier,3),fmt(s[m].medianAgreement)+' Å']))
  const data=table('Results by structure · first pick versus reference',['PDB','Group','Context','Length','Guided (Å)','Long loop (Å)','Status'],
    d.results.map(r=>[r.code,r.group,r.context,r.length,...methods.map(m=>fmt(r[m].selected)),methods.every(m=>r[m].status==='complete')?'Both complete':
      flag(methods.map((m,i)=>r[m].status==='complete'?'':(i?'Long ':'Guided ')+r[m].status).filter(Boolean).join(' · '),'hold')]))
  return stack(banner,metrics,el('p',note,'evFinding'),calibration,
    hint('Confidence estimates the chance of a first pick within 2 Å using geometry from other groups. The Brier score measures squared probability error. Seed distance measures agreement between independent runs. Close agreement alone cannot establish accuracy.'),
    hint('These previously studied structures give a small exploratory check. With few or no successes the probability estimates depend heavily on smoothing.'),
    data,fold('Search details and failed seeds',table('Runs retained in this comparison',['PDB','Method','Seed','CPU s','Kept batches','Outcome'],
      d.results.flatMap(r=>methods.flatMap(m=>r[m].runs.map(run=>[r.code,m,run.seed,fmt(run.cpuSeconds),run.complete,run.error||'Completed']))))),
    hint('The timing cap applies to completed batches. A final unfinished batch can add measured CPU time. Error is Cα RMSD against hidden experimental coordinates. Medians use only pairs with selections from both methods.'))
}
function independent(d){
  const groups=new Map()
  for(const r of d.rows){
    const key=r.method+' · '+r.metric
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(r)
  }
  const rows=[...groups].map(([key,list])=>[key,new Set(list.map(r=>r.group)).size,'≤ '+list[0].threshold+list[0].unit,
    list.filter(r=>r.passed).length+' / '+list.length,list.filter(r=>r.status==='failed').length])
  const head=line(flag('Generated models','model'),el('b','Independent structural checks'),hint(new Set(d.rows.map(r=>r.group)).size+' complexes · '+d.rows.length+' checks'))
  const summary=table('Recovery against experimental coordinates',['Check','Groups','Threshold','Passed / planned','Failed to run'],rows)
  const details=el('div','','evStack')
  function show(filter){
    const checks=d.rows.filter(r=>filter==='all'||filter==='miss'&&!r.passed||filter===r.group)
    details.replaceChildren(table('Individual checks · '+checks.length+' shown',['Case','Method','Measure','Start','Final error','Outcome'],checks.map(r=>[
      r.id,r.method,r.metric,r.initial==null?'—':fmt(r.initial)+r.unit,r.observed==null?'—':fmt(r.observed)+r.unit,
      r.status==='failed'?flag(r.reason,'hold'):r.passed?flag('Within threshold','ok'):flag('Miss','hold')])))
  }
  const filter=select('evFilter',[['all','All cases'],['miss','Missed or failed'],...[...new Set(d.rows.map(r=>r.group))].map(x=>[x,x])],'all',show)
  show('all')
  return stack(head,summary,el('p','Checks on the same complex share a reference. Individual sites and seeds do not count as independent complexes.','evFinding'),
    fold('Methods and interpretation',...d.notes.map(hint)),line(label('Show',filter)),details)
}
function evidenceRows(panel,report){
  const reference=panel.rows[0].source==='synthetic'?'Synthetic example':'Measured assay'
  const host=stack()
  const list=report?.cases||panel.rows
  if(report){
    const kept=list.filter(r=>Number.isFinite(r.error)).length
    host.append(line(flag(reference,'assay'),el('b',kept+' / '+list.length+' predictions compared'),hint((list.length-kept)+' held or failed · '+report.unmatched.length+' outside panel')))
    host.append(table('Group-weighted mean absolute error',['Origin','Condition','Endpoint','Used / planned','Groups used','Mean error magnitude'],
      report.summary.map(s=>[s.kind,s.condition,s.endpoint,s.usable+' / '+s.total,s.groups,s.mae===null?'—':value(s.mae)+' '+s.unit])))
    host.append(hint('Each related group with eligible results contributes equally within its condition, endpoint, unit and prediction type. Review the held rows before interpreting the average.'))
  }
  const td=(r,n)=>Number.isFinite(n)?value(n)+' '+(r.unitOut||r.unit):'—'
  const tag=r=>flag(r.kind==='model'?'Model':'Simulation',r.kind)
  const pages=stack()
  const draw=start=>{
    const contents=report?table('Predictions and observations · signed error = prediction − mean',
      ['Series / group','Origin','Condition / endpoint','Prediction','Assay mean ± SD','Error','Review'],
      list.slice(start,start+80).map(r=>[stack(el('b',r.series),hint(r.group)),tag(r),stack(el('span',r.condition),hint(r.endpoint)),
        td(r,r.normalized),r.reference?.mean==null?'—':value(r.reference.mean)+' ± '+value(r.reference.sd)+' '+r.reference.unit,
        td(r,r.error),r.reason?flag((r.status==='failed'?'Failed · ':'')+r.reason,'hold'):flag('Compared','ok')])):
      table('Planned cases',['Series','Group','Condition','Endpoint','Origin','Prediction','Status'],
        list.slice(start,start+80).map(r=>[r.series,r.group,r.condition,r.endpoint,tag(r),td(r,r.value),r.reason||r.status]))
    pages.replaceChildren(contents)
    if(list.length>80){
      const step=(offset,text)=>{
        const b=el('button',text)
        b.disabled=start+offset<0||start+offset>=list.length
        b.onclick=()=>{draw(start+offset);pages.querySelector('[role=region]').focus()}
        return b
      }
      pages.append(line(step(-80,'Previous'),hint('Rows '+(start+1)+'–'+Math.min(list.length,start+80)+' of '+list.length),step(80,'Next')))
    }
  }
  draw(0)
  host.append(pages)
  if(report){
    const groups=[...report.cases.flatMap(r=>r.reference?[r.reference]:[]),...report.unmatched]
    const detail=el('div')
    const show=i=>{
      const g=groups[i]
      detail.replaceChildren(table('Original measurements · '+g.source,['Replicate','Qualifier','Value','Unit','Lower limit'],
        g.rows.map(r=>[r.replicate,r.qualifier||'=',r.value??'—',r.unit,r.limit??'—'])))
    }
    show(0)
    host.append(fold('Inspect individual replicates and detection limits',
      label('Assay series',select('evGroup',groups.map((g,i)=>[String(i),g.series+' · '+g.condition+' · '+g.endpoint]),'0',show)),detail),
      hint('Assay SHA-256   '+report.digest))
  }
  return host
}

export async function evidence(io){
  if(document.getElementById('evidenceReview'))return
  const dialog=el('dialog','','ev')
  dialog.id='evidenceReview'
  const heading=el('h2','Evaluate predictions')
  heading.id='evTitle'
  dialog.setAttribute('aria-labelledby','evTitle')
  const main=stack(),nav=line(),footer=line(),status=el('p','','evMessage')
  const area=node('div','evBody',main)
  area.tabIndex=0
  area.setAttribute('aria-label','Evidence details')
  status.id='evStatus'
  status.setAttribute('role','status')
  let page='timed',busy=false,revision=0,chosen={},pending=null
  function message(text='',bad=false){
    status.textContent=text
    status.classList.toggle('evError',bad)
  }
  async function use(fn){
    if(busy)return
    busy=true
    dialog.setAttribute('aria-busy','true')
    message()
    try{await fn()}catch(err){message(err.message,true)}
    finally{busy=false;dialog.removeAttribute('aria-busy')}
  }
  function btn(id,text,fn,cls='outline'){
    const b=el('button',text,cls)
    b.id='ev'+id
    b.type='button'
    b.onclick=()=>use(fn)
    return b
  }
  const close=btn('Close','Close',()=>dialog.close(),'')
  dialog.append(node('div','evHeader',heading,close),nav,area,node('div','evFooter',status,footer))
  document.body.append(dialog)
  const done=new Promise(resolve=>dialog.onclose=()=>{revision++;dialog.remove();resolve()})
  dialog.showModal()
  const exportData=async(ext,name,text)=>{if(await io.write(ext,name,text))message('Saved '+name+'.'+ext)}
  const change=async(key,focus=false)=>{
    revision++
    page=key
    nav.replaceChildren()
    main.replaceChildren()
    footer.replaceChildren()
    area.scrollTop=0
    for(const [id,name] of Object.entries(labels)){
      const b=btn('Tab-'+id,name,()=>change(id,true),'')
      b.setAttribute('aria-pressed',String(page===id))
      nav.append(b)
      if(id===key&&focus)b.focus()
    }
    if(page==='assays')return assays()
    const fixture=JSON.parse(await io.example(key))
    if(key==='remote'){
      const data=checkReport('timed',fixture,JSON.parse(await io.example('timed')))
      main.append(hint('Independent run on a second Windows CPU through SSH. The structures and time budget are identical. Hardware and batch counts differ.'),timed(data),hint('Frozen panel SHA-256   '+data.panelSha256))
      footer.replaceChildren(btn('RepeatCSV','Export all cases',()=>exportData('csv','SSH repeat',panelCSV('timed',data))))
      return
    }
    if(key==='recovery'){
      main.append(recovery(fixture,footer,btn,exportData,io))
      return
    }
    let current=checkReport(page,fixture,fixture)
    const runBox=line(),content=stack()
    main.append(runBox,content)
    const draw=()=>{
      content.replaceChildren(page==='timed'?timed(current):independent(current),
        hint('Frozen panel SHA-256   '+(current.panelSha256||current.panelHash)))
      footer.replaceChildren(btn('PanelCSV','Export all cases',()=>exportData('csv',page+' validation',panelCSV(page,current))))
    }
    draw()
    const kind=types[key]
    const req=(action,data={})=>io.compute('request',{action,...data})
    async function populate(){
      const rev=revision
      if(!await io.scheduler('location')){
        runBox.replaceChildren(hint('Showing the bundled report.'),btn('Connect','Connect Scheduler',async()=>{if(await io.connect())await populate()}))
        return
      }
      const {jobs}=await req('evaluation',{kind})
      if(!dialog.open||revision!==rev)return
      const pull=async id=>{
        const result=id?await req('evaluation',{kind,id}):null
        current=checkReport(key,result?result.report:fixture,fixture)
        chosen[key]=id
        draw()
      }
      const options=[['','Bundled study'],...jobs.filter(j=>j.state==='Complete').map(j=>[j.id,j.name+' · '+j.id.slice(0,8)])]
      const id=options.some(([v])=>chosen[key]===v)?chosen[key]:''
      const selectReport=select('evRun',options,id,v=>use(async()=>{
        selectReport.value=chosen[key]||''
        await pull(v)
        selectReport.value=v
      }))
      const queue=btn('Schedule','Run in Scheduler…',async()=>{
        const {openTask}=await import('./task-editor.js')
        const result=await openTask(io,{presetKind:kind})
        if(result?.id){await populate();message('Task '+result.id.slice(0,8)+' added. Refresh to load a completed run.')}
      })
      runBox.replaceChildren(label('Report',selectReport),btn('Refresh','Refresh',populate),
        btn('Jobs','Queue',async()=>{await io.pane('show',{id:chosen[key]||jobs[0]?.id});dialog.close()}),queue)
      if(jobs.length&&jobs[0].state!=='Complete'){
        const job=jobs[0]
        runBox.append(hint('Latest · '+job.id.slice(0,8)+' · '+job.target+' · '+job.state+' · '+fmt(job.progress,1)+'%  '+job.message))
      }
      if(id)await pull(id)
    }
    try{await populate()}catch(error){
      message('Showing the bundled study. Check the connected Scheduler and refresh. '+error.message,true)
      runBox.replaceChildren(btn('Refresh','Refresh',populate),btn('Connect','Change Scheduler',async()=>{if(await io.connect())await populate()}))
    }
  }

  function assays(){
    const {panel,report}=session
    const controls=line()
    if(!panel){
      main.append(title('Freeze predictions before comparing assays'),
        hint('Start with a model or simulation table. List each planned case once, including failures. Use a single group name for related cases. Only then attach the replicate table exported by Investigator.'))
      const stage=async text=>{
        if(!text)return
        const rows=await freeze(text)
        pending=rows
        await change('assays')
        document.getElementById('evFreeze')?.focus()
      }
      controls.append(btn('Predictions','Open predictions…',async()=>stage(await io.evidenceOpen('results')),'primary'),
        btn('Example','Use example',()=>stage(tutorial)),btn('Template','Export template',()=>exportData('csv','prediction template',tutorial)),
        btn('Restore','Open review…',async()=>{
          const file=await io.evidenceOpen('review')
          if(!file)return
          session=await restoreReview(file)
          pending=null
          await change('assays')
        }))
      main.append(controls)
      if(pending){
        const groups=new Set(pending.rows.map(r=>r.group)).size
        main.append(line(flag(pending.rows[0].source==='synthetic'?'Synthetic reference':'Measured reference','assay'),
          hint(pending.rows.length+' cases · '+groups+' related groups')),evidenceRows(pending,null))
        footer.append(btn('Freeze','Freeze panel',async()=>{
          session={panel:pending,report:null};pending=null
          await change('assays')
          document.getElementById('evAssays').focus()
        },'primary'))
      }
      main.append(fold('Prediction table format',hint('Use the example headers in order. The source specifies the intended assay set, measured or synthetic. Kind is model or simulation. Enter ok with an exact numeric value, or failed with a reason and no value.'),
        hint('Series, condition and endpoint must match the assay export exactly. Concentrations are reported in nM. Percentages remain separate. Exclude names or other identifying details.')))
    }else{
      const attach=async text=>{
        if(!text)return
        session.report=await evaluate(panel,text)
        await change('assays')
        document.getElementById('evExport').focus({preventScroll:true})
      }
      main.append(line(flag('Frozen panel','ok'),el('b',panel.rows.length+' planned cases'),hint('SHA-256   '+panel.panel)))
      if(!report){
        controls.append(btn('Assays','Attach Investigator CSV…',async()=>attach(await io.evidenceOpen('assay')),'primary'))
        if(panel.input===tutorial)controls.append(btn('AttachExample','Attach example assays',async()=>attach(await io.example('assay-example'))))
        main.append(hint('Use a reviewed export with a source column. A comparison requires two distinct exact replicates in compatible units. Censored or below-limit values hold the entire group.'))
      }
      main.append(controls,evidenceRows(panel,report))
      if(report)footer.append(btn('Export','Export comparison',()=>exportData('csv','assay comparison',resultCSV(panel,report))))
      footer.append(btn('Save','Save review',()=>exportData('psevidence','evidence review',saveReview(panel,report)),'primary'))
      footer.prepend(btn('Clear','Start over',async()=>{
        if(!confirm('Clear the review in memory? Save a copy first to keep these inputs.'))return
        session={panel:null,report:null}
        await change('assays')
      },''))
      main.append(hint('Save review keeps the original tables together. Reopening verifies their checksums and recalculates the comparison. Closing this window keeps inputs in memory until you quit Designer.'))
    }
    main.append(hint('Affinity ranking is disabled. A comparison requires independent validation of the target, assay and prediction method before it can support ranking.'))
  }
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  await use(()=>change(page,true))
  return done
}
