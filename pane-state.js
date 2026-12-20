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
  if(!job||job.campaign)return []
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
    ...item,campaign:true,id:'campaign-'+(item.id??(item.device+'-'+item.name+'-'+i))
  }))
  for(const item of campaign) (finished(item)?history:queue).push(item)
  return {queue,history}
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
