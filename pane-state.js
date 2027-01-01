export const engineNames={
  dynamics:'md_dynamics',prepare:'md_prepare',inspect:'inspect',
  numbering:'design_numbering',relax:'design_relax'
}
const terminal=new Set(['Complete','Failed','Cancelled','Interrupted'])
export const finished=item=>terminal.has(item.state)
export const cudaDynamics=item=>item.kind==='md_dynamics'&&item.device==='gpu'
export const fastOption=(item,target)=>cudaDynamics(item)&&item.canFastest!==false&&['auto','colab'].includes(target)
export const fastLabel=target=>target==='colab'?'Allow a faster GPU to take over from Colab':'Switch to a faster GPU when available'
export const canPlay=item=>item.playable===true
export const percentage=pct=>Math.min(100,Math.max(0,Number(pct)||0))
export function deviceLabel(device,resource) {
  if(device.id==='auto')return 'Automatic · local or SSH'
  if(device.id==='colab')return device.name || 'Free Colab T4'
  const gpu=resource!=='cpu'&&device.gpu&&!(device.name||'').includes(device.gpu)?' · '+device.gpu:''
  return (device.name||device.id)+gpu+(device.available===false?' · unavailable':'')
}
export function destinations(devices,type,{platform,replicas,interval,production_ns}={}){
  return devices.filter(d=>{
    if(!d.kinds?.includes(engineNames[type]))return false
    if(type==='numbering')return d.id==='local'
    if(d.id==='colab')return type==='dynamics'&&platform==='CUDA'&&replicas===1&&interval===20&&production_ns<=25
    return true
  })
}
export function jobActions(job, history=false) {
  if(!job||job.tracked)return []
  if(job.campaign)return (job.actions||[]).filter(x=>['resume','pause','cancel'].includes(x))
  if(history||finished(job)) return canPlay(job)?['play']:[]
  switch(job.state){
    case 'Queued': return ['hold','up','down','cancel']
    case 'Held': return ['release','up','down','cancel']
    case 'Paused': return ['release','up','down','cancel']
    case 'Running': return job.pausable?['pause','cancel']:['cancel']
    case 'Pausing': return ['cancel']
    default: return []
  }
}
export function queueGroups(data){
  const queue=[], history=[]
  for(const item of data.items||[]) (finished(item)?history:queue).push(item)
  history.reverse()
  const campaign=(data.campaign||[]).map((item,i)=>({
    ...item,campaign:true,id:item.id??('campaign-'+item.device+'-'+item.name+'-'+i)
  }))
  for(const item of campaign) (finished(item)?history:queue).push(item)
  return {queue,history}
}
export const reorderable=job=>!job.tracked&&['Held','Paused','Queued'].includes(job.state)
// A suspended local worker retains its Running state until the dispatcher
// resumes it. Count it as waiting and prefer genuinely live work in Tasks.
const waiting=job=>job.idle||job.state==='Paused'||job.state==='Offline'||job.state==='Waiting'||['Queued','Resuming','Waiting for GPU'].includes(job.state)
export function queueCounts(items) {
  const counts={active:0,waiting:0,held:0}
  for(const job of items) {
    if(finished(job))continue
    if(job.state==='Held'||job.state==='Paused')counts.held++
    else if(waiting(job))counts.waiting++
    else counts.active++
  }
  return counts
}
export function queueRows(items,showFinished) {
  const unfinished=items.filter(i=>!finished(i))
  const ready=unfinished.filter(reorderable)
  const rows=unfinished.filter(i=>!reorderable(i))
  ready.forEach((job,i)=>rows.push({...job,up:i>0,down:i+1<ready.length}))
  if(showFinished) rows.push(...items.filter(finished).reverse().sort((a,b)=>(b.updated||0)-(a.updated||0)))
  return rows
}
export function recordRows(records,search='',includeEvents=false) {
  const tokens=search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return records.filter(record=>{
    if(record.event&&!includeEvents)return false
    if(!tokens.length)return true
    const text=[record.title,record.taskType,record.state,record.detail,record.stamp].join(' ').toLowerCase()
    return tokens.every(t=>text.includes(t))
  })
}
export function taskDevices(data){
  const machines=data.fleet??(data.devices||[]).filter(d=>d.id!=='auto')
  const jobs=[...(data.campaign||[]).map(j=>({...j,campaign:true})),...(data.items||[])]
  return machines.map(machine=>{
    const linked=new Set(machine.jobIds||[])
    const tasks=jobs.filter(j=>linked.has(j.id)||(j.campaign?j.host===machine.id:
      !finished(j)&&!reorderable(j)&&(j.assigned||j.target)===machine.id))
    const live=tasks.filter(j=>!finished(j)&&!reorderable(j)&&!waiting(j))
    const active=machine.active??live.length>0
    const rate=active&&Number(machine.rate)>0?Number(machine.rate):null
    const lastRate=Number(machine.lastRate)>0?Number(machine.lastRate):null
    return {...machine,tasks:[...live,...tasks.filter(j=>!live.includes(j))],active,rate,lastRate}
  })
}
export function sourceNote(item,target,fastest){
  if(!target)return ''
  const notes=[]
  if(target==='colab'){
    notes.push('Confirm a free T4 session before launch. After a verified Colab interruption, Scheduler automatically resumes from the local checkpoint on this PC or SSH.')
  }else if(target==='auto'&&!fastest)notes.push('Assign an available local or SSH device.')
  else if(target!=='local'&&target!=='auto')notes.push('Structure and required inputs will be copied to this SSH computer.')
  if(fastest)notes.push('Rank free local and SSH GPUs by observed speed for this system. A shared benchmark can estimate missing rates when available. Mid-run transfers require an expected gain of at least 20%.')
  if(item?.kind==='md_dynamics'&&(fastest||target==='colab'||item.state==='Running'||item.state==='Paused'||item.checkpoint)){
    notes.push('Switching devices uses a portable state and restarts random streams.')
  }
  return notes.join(' ')
}
