// One isolated Designer renderer per automatic request. It receives a frozen
// in-memory workspace, never the foreground file grants or recovery writer.
const path=require('node:path')
// New Scheduler operations must be classified explicitly. Never treat an
// unrecognized docking action as a read, even in a full-access session.
function pinnedPreview(data,pin){
  if(!Array.isArray(pin?.records)||pin.records.length<1||pin.records.length>8)return false
  if(!pin.records.every((r,i)=>r?.id==='C'+(i+1)&&typeof r.text==='string'&&r.text.length<=131072&&Object.keys(r).length===2))return false
  const params={op:'search',mode:'all',records:pin.records,fingerprint:'Morgan',metric:'Tanimoto',
    timeout:5,radius:2,bits:2048,chirality:true,counts:false,cache:false}
  return require('node:util').isDeepStrictEqual(data,{action:'chemistry',op:'series',params})
}
function acceptsCompute(full,op,data,pin){
  const action=data?.action,write=full===true
  if(op==='queue'||op==='playback')return action===undefined
  if(op==='change')return write&&action==='release'&&!data.confirm
  if(op==='request')return action==='catalog'||(write&&action==='submit')||action==='chemistry'&&pinnedPreview(data,pin)
  if(op==='docking')return ['list','result','states-status'].includes(action)||
    (write&&['submit','states-submit'].includes(action))
  if(op==='partner')return ['list','result'].includes(action)||(write&&action==='submit')
  if(op==='ensemble')return action===undefined||['list','match','result'].includes(action)||
    (write&&['submit','pair'].includes(action))
  return false
}
module.exports=function({handle,owner,cancel}){
  const {BrowserWindow}=require('electron')
  let task=null
  function finish(result,error){
    const t=task
    if(!t)return
    task=null
    clearTimeout(t.timer)
    if(!t.child.isDestroyed())t.child.destroy()
    if(error){cancel();t.reject(Error(error))}
    else t.resolve(result)
  }
  function stop(){
    if(!task)return
    cancel()
    task.stopped=true
    task.child.webContents.send('agent-stop')
    clearTimeout(task.timer)
    task.timer=setTimeout(()=>finish(null,'Stopped by user.'),10000)
  }
  handle('agent-start',data=>{
    if(task)throw Error('Finish the current background request first.')
    if(!Array.isArray(data?.workspace?.docs)||!data.workspace.docs[data.workspace.active])throw Error('Missing background workspace.')
    const child=new BrowserWindow({show:false,width:1440,height:925,skipTaskbar:true,focusable:false,
      webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,
        sandbox:true,webSecurity:true,backgroundThrottling:false}})
    child.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    child.webContents.on('will-navigate',e=>e.preventDefault())
    const fail=()=>{if(task?.child===child)finish(null,'Background Designer closed. Your workspace is unchanged.')}
    child.on('closed',fail)
    child.webContents.on('render-process-gone',fail)
    return new Promise((resolve,reject)=>{
      task={child,data,resolve,reject,timer:setTimeout(()=>finish(null,'Background request timed out.'),40*60000)}
      child.loadFile('index.html',{query:{agent:'1'}}).catch(fail)
    })
  })
  handle('agent-stop',stop)
  handle('agent-copy',()=>task?.stopped?null:task?.data)
  handle('agent-reply',(kind,data)=>{
    if(!task)return
    if(kind==='progress')owner()?.webContents.send('agent-progress',String(data).slice(0,300))
    else setImmediate(()=>{if(task)finish(data,kind==='failed'?String(data).slice(0,320):null)})
  })
  return {
    close:()=>finish(null,'Designer closed.'),
    accepts(sender,channel,args){
      if(!task||task.child.isDestroyed()||sender!==task.child.webContents)return false
      const [op,data]=args
      if(channel==='agent-copy'||channel==='agent-reply')return true
      if(task.stopped)return false
      if(channel==='assistant')return ['ask','settings','cancel'].includes(op)
      if(channel==='scheduler')return ['location','history','status'].includes(op)||task.data.full===true&&op==='submit'
      if(channel==='compute')return acceptsCompute(task.data.full,op,data,task.data.pin)
      return ['example','suite-roadmap','pdb-archive','cached-protein','fetch-id'].includes(channel)
    }
  }
}
module.exports.acceptsCompute=acceptsCompute
