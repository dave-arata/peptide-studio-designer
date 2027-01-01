// This view never claims work, runs an imported instruction or polls a device.
const text=(v,empty='—')=>v==null||v===''?empty:String(v)
const number=v=>Number.isFinite(v)&&v>=0?v:null
const list=v=>Array.isArray(v)?v:[]
const count=v=>number(v)==null?'—':v.toLocaleString()
const percent=(done,total)=>number(done)!=null&&number(total)>0&&done<=total?100*done/total:null
const pc=v=>number(v)!=null&&v<=100?v.toLocaleString(undefined,{maximumFractionDigits:2})+'%':'—'
const when=v=>number(v)&&v<1e11?new Date(v*1000).toLocaleString():'No timestamp'
const fresh=(stamp,now)=>number(stamp)>0&&now>=stamp-60&&now-stamp<=240
const psec=v=>number(v)==null?'—':count(v)+' ps'
const state=v=>String(v||'').toLowerCase()
const present=s=>Object.keys(s||{}).length>0
const nameAndId=(name,id)=>name&&String(name)!==id?name+' · '+id:id
const identity=row=>text(row.id||row.key,'')
function validation(dash,now){
  const a=dash.advancement||{},stages=a.stages||{}
  const names={pose:'Pose recovery',assay:'Independent assay',ranking:'Candidate ranking',bound:'Bound models',rbfe:'Relative free energy'}
  const complete=Object.keys(names).every(id=>present(stages[id]))
  const recognized=['passed','complete','active','running','ready','failed','held','waiting','paused','queued']
  const current=fresh(dash.updated,now)&&fresh(a.updated,now)&&complete&&recognized.includes(state(a.status))
  const upstream=current&&['pose','assay'].every(id=>['passed','complete'].includes(state(stages[id].state)))&&
    ['complete','running'].includes(state(a.ranking))&&state(a.status)!=='failed'
  return Object.entries(stages).map(([id,s])=>{
    const valid=state(s.state)
    let result=current&&recognized.includes(valid)?text(s.state):'Unverified'
    if(['ranking','bound','rbfe'].includes(id)&&!upstream&&['passed','active','complete','running','ready','queued'].includes(valid))
      result='Held · validation unresolved'
    const progress=percent(s.done,s.total)!=null?count(s.done)+' / '+count(s.total):'—'
    return [text(s.label,Object.hasOwn(names,id)?names[id]:id),result,progress,text(s.message)]
  })
}
export function monitorRows(queue={},dash=null,now=Date.now()/1000){
  const jobs=[],records=[],gates=[],notes=[],matches=[]
  const history=list(queue.history),backups=list(queue.backups),tasks=[...list(queue.campaign),...list(queue.items)]
  const seen=new Map()
  const lookup=(task,origin,id)=>{
    if(!id)return
    const entries=seen.get(id)||[]
    entries.push({origin,task})
    seen.set(id,entries)
  }
  const reports=new Map()
  for(const [kind,entries] of [['History',history],['Backup / output',backups]])for(const row of entries){
    if(row.event){
      notes.push([text(row.stamp),text(row.title),text(row.detail)])
      continue
    }
    const ref=text(row.sourceId,'')
    if(ref)reports.set(ref,(reports.get(ref)||0)+1)
    records.push([kind,text(row.title),text(ref),text(row.state),text(row.stamp),text(row.detail)])
  }
  for(const r of tasks){
    const id=identity(r),source=r.tracked?'Monitored':r.key!=null?'Legacy':'Scheduler'
    lookup(r,source,id)
    jobs.push([source,nameAndId(r.name,id),text(r.assigned||r.device||r.host),text(r.state),
      pc(r.pct),text(r.checkpoint),text(r.message)])
    for(const step of list(r.steps))gates.push([text(r.name)+' · '+text(step.label),text(step.state),'—',text(step.detail)])
    if(r.hasReport)records.push(['Tracked report',text(r.name),id,text(r.state),text(r.stamp),text(r.message)])
    if(['failed','offline','blocked','error'].includes(state(r.state)))
      notes.push([text(r.stamp),text(r.name),text(r.message,r.state)])
  }
  if(queue.stale)notes.unshift(['—','Scheduler','The queue cache is stale. Last reported values are shown.'])
  if(queue.paused)notes.push(['—','Scheduler','Queue paused. This monitor cannot resume it.'])
  if(dash){
    const workers=new Map()
    for(const [name,w] of Object.entries(dash.workers||{})){
      const id=text(w.job,'')
      if(!id){
        notes.push([when(w.updated),name,text(w.state,'No job assigned')])
        continue
      }
      if(workers.has(id))notes.push([when(w.updated),id,'More than one worker reported this task. Check the coordinator before using its results.'])
      workers.set(id,[name,w])
    }
    const archive=dash.archive||{},analyzed=dash.analyzed||{},progress=dash.progress||{}
    const keys=new Set([...workers.keys(),...Object.keys(progress),...Object.keys(archive),...Object.keys(analyzed)])
    for(const id of keys){
      const [name,w]=workers.get(id)||['—',{}]
      const value=progress[id]??w.ps
      const status=workers.has(id)?fresh(dash.updated,now)&&fresh(w.updated,now)?text(w.state):'Stale snapshot':'Archived record'
      // Archive offsets describe trajectory transfer, not restart checkpoints.
      const saved=number(w.saved_at)>0?'Reported save · '+when(w.saved_at):'Not reported'
      const speed=number(w.rate)>0?' · '+count(w.rate)+' ns/day':''
      jobs.push(['Snapshot',id,name,status,pc(percent(value,w.target)),saved,
        'Reported '+psec(value)+' · '+psec(archive[id])+' archived'+speed+(w.message?' · '+w.message:'')])
      if(analyzed[id]!=null||archive[id]!=null)
        records.push(['Analysis',id,id,psec(analyzed[id])+' analyzed',when(dash.updated),psec(archive[id])+' archived'])
      const match=seen.get(id)||[]
      const checkpoint=archive[id]!=null?psec(archive[id])+' archived':'No archive receipt'
      matches.push([id,match.length===1?'ID match only':match.length?'Ambiguous ID':'No exact ID',
        count(reports.get('job:'+id)??0)+' local records',checkpoint,'No verified hash comparison'])
    }
    for(const [key,title] of [['controls','Controls'],['library','Library'],['ensemble','Ensemble']]){
      const r=dash[key]
      if(present(r))records.push(['Snapshot',title,'—',text(r.state||r.status),when(r.updated||dash.updated),
        [percent(r.done,r.total)!=null?count(r.done)+' / '+count(r.total):'',r.message].filter(Boolean).join(' · ')||'—'])
    }
    gates.push(...validation(dash,now))
    if(!present(dash.advancement?.stages))notes.push([when(dash.updated),'Validation','No independent validation results in this snapshot.'])
    else if(!fresh(dash.advancement.updated,now)||!fresh(dash.updated,now))notes.push([when(dash.updated),'Validation','Stale results are unverified. Load a newer snapshot.'])
    if(dash.advancement?.message)notes.push([when(dash.advancement.updated),'Validation',dash.advancement.message])
    for(const message of list(dash.notes))notes.push([when(dash.updated),'Coordinator',message])
    if(dash.paused)notes.push([when(dash.updated),'Coordinator','The saved snapshot reports a pause.'])
  }
  return {jobs,records,gates,notes,matches}
}
const el=(tag,value='',cls='')=>{
  const node=document.createElement(tag)
  if(cls)node.className=cls
  node.textContent=value
  return node
}
const groups=[
  ['jobs','Run queue',['Source','Job and ID','Device','State','Progress','Checkpoint','Message']],
  ['records','Analyses and reports',['Source','Title','Reference','State','Recorded','Result']],
  ['gates','Validation',['Stage','Reported state','Progress','Detail']],
  ['notes','Messages',['Recorded','Source','Message']],
  ['matches','Reconciliation',['Coordinator ID','Scheduler','Artifacts','Archive','Integrity']]
]
function control(label,click){
  const b=el('button',label,'outline')
  b.type='button'
  b.onclick=click
  return b
}
export async function renderCampaignMonitor(io,host){
  if(!document.getElementById('cpMonitorStyles')){
    const sheet=el('link')
    Object.assign(sheet,{rel:'stylesheet',id:'cpMonitorStyles',href:new URL('./campaign-monitor.css',import.meta.url).href})
    document.head.append(sheet)
  }
  const panel=el('section','','cpMonitor')
  panel.setAttribute('aria-label','Read-only campaign monitor')
  host.append(panel)
  let queue={},dash=null,selected=groups[0],rows=monitorRows(),page=0
  const toolbar=el('div','','cpLine'),nav=el('div','','cpLine'),notice=el('p','','cpNote')
  const error=el('p','','cpError'),summary=el('p','','cpNote'),table=el('div','','cpMonitorScroll'),pager=el('div','','cpLine')
  error.setAttribute('role','alert')
  summary.setAttribute('role','status')
  table.tabIndex=0
  table.setAttribute('role','region')
  const search=el('input')
  search.type='search'
  search.placeholder='Filter this table'
  search.setAttribute('aria-label','Filter monitor rows')
  function draw(){
    const [key,title,head]=selected
    table.setAttribute('aria-label',title)
    const terms=search.value.toLowerCase().trim().split(/\s+/)
    const data=rows[key].filter(row=>terms.every(term=>row.join(' ').toLowerCase().includes(term)))
    const first=page*50
    const next=first+50
    const pretty=el('table'),row=pretty.createTHead().insertRow()
    for(const field of head){
      const th=el('th',field)
      th.scope='col'
      row.append(th)
    }
    const body=pretty.createTBody()
    for(const entry of data.slice(first,next)){
      const tr=body.insertRow()
      for(const value of entry)tr.insertCell().textContent=value
    }
    table.replaceChildren(data.length?pretty:el('p',search.value?'No matching rows.':'No records available for this view.','cpNote'))
    const prev=control('Previous',()=>{page--;draw()}),more=control('Next',()=>{page++;draw()})
    prev.disabled=page===0
    more.disabled=next>=data.length
    pager.replaceChildren()
    if(data.length>50)pager.append(prev,el('span',(first+1)+'–'+Math.min(next,data.length)+' of '+data.length),more)
    for(const [i,node] of [...nav.children].entries()){
      node.setAttribute('aria-pressed',String(groups[i]===selected))
      node.textContent=groups[i][1]+' ('+rows[groups[i][0]].length+')'
    }
    notice.textContent=key==='matches'?'Matches use exact job IDs only. Verify input and artifact hashes, checkpoint compatibility and the original owner before migration. Control transfer is disabled.':
      key==='records'?'Use the matching Scheduler History or Backups record to inspect local output. Snapshot counts are reported progress only.':
      key==='gates'?'A completed task count cannot establish a validation pass. Incomplete or stale checks stay unverified.':
      'Read-only monitoring. Refresh reads the local queue cache. A dashboard is a saved snapshot and never controls devices.'
  }
  for(const group of groups)nav.append(control(group[1],()=>{selected=group;page=0;search.value='';draw()}))
  const refresh=control('Refresh local queue',()=>load('queue'))
  const attach=control('Open dashboard.json…',()=>load('snapshot'))
  const clear=control('Detach snapshot',()=>{dash=null;error.textContent='';update()})
  clear.hidden=true
  toolbar.append(el('h3','Coordinator monitor'),refresh,attach,clear)
  search.oninput=()=>{page=0;draw()}
  panel.append(toolbar,summary,error,nav,search,notice,table,pager)
  function update(){
    rows=monitorRows(queue,dash)
    page=0
    clear.hidden=!dash
    const local=queue.connected?'Local cache · '+text(queue.updated,'timestamp unavailable'):'Local queue unavailable'
    summary.textContent=local+(dash?' · '+text(dash.title,'Dashboard')+' · '+when(dash.updated)+' · '+pc(percent(dash.saved,dash.goal))+
      (fresh(dash.updated,Date.now()/1000)?' · Snapshot':' · Stale snapshot'):'')
    draw()
  }
  async function load(kind){
    refresh.disabled=attach.disabled=clear.disabled=true
    error.textContent=''
    try{
      if(kind==='snapshot'){
        const value=await io.campaignDashboard()
        if(value)dash=value
      }else queue=await io.compute('queue',{readOnly:true})
    }catch(e){
      if(kind==='queue')queue={}
      error.textContent=String(e.message||e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'')
    }finally{refresh.disabled=attach.disabled=clear.disabled=false}
    update()
  }
  await load('queue')
}
