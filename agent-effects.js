// A receipt is attached only to the command that submitted the job. Older
// Scheduler versions and duplicate matches never grant launch/cancel rights.
let collector
export function collectJobs(list){
  collector=list
  return ()=>{if(collector===list)collector=null}
}
export async function submitted(promise,target,hold=false){
  const owner=collector
  const result=await promise
  if(owner&&/^[a-f0-9]{32}$/.test(result?.id)&&!owner.some(j=>j.id===result.id))
    owner.push({id:result.id,created:result.created===true,state:result.state||'Submitted',hold:hold||target==='colab'})
  return result
}
export async function startJobs(io,jobs,active){
  for(const job of jobs){
    if(!job.created||job.hold||job.state!=='Held'||!active())continue
    try{
      await io.compute('change',{id:job.id,action:'release'})
      job.state='Queued'
    }catch{job.state='Check Scheduler'}
  }
  if(jobs.length)await io.pane('refresh')
}
export function canUndo(doc,edit){
  return !!edit&&doc.cursor===edit.to&&doc.history[edit.to-1]===edit.last&&!doc.preview
}
