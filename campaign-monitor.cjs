// Only the file explicitly picked by the user is read. This endpoint does
// not resolve any resources, instructions, URLs or paths in the dashboard.
const fs=require('node:fs/promises')
const path=require('node:path')
const MAX=4*1024*1024
const local=s=>path.isAbsolute(s)&&!/^[/\\]{2}/.test(s)&&!s.slice(2).includes(':')
const object=data=>data!==null&&typeof data==='object'&&!Array.isArray(data)
const type=value=>typeof value==='string'?value.slice(0,1500):typeof value==='boolean'||Number.isFinite(value)?value:null
function pick(data,keys){
  return Object.fromEntries(keys.filter(k=>Object.hasOwn(data,k)).map(k=>[k,type(data[k])]))
}
function entries(data,fn){
  if(!object(data))return {}
  const rows=Object.entries(data)
  if(rows.length>5000)throw Error('Too many entries in this snapshot. Open a smaller local dashboard.')
  return Object.fromEntries(rows.filter(([id])=>id.length<=128).map(([id,v])=>[id,fn(v)]))
}
function dashboard(data){
  if(!object(data)||!['workers','progress','archive','analyzed','advancement','controls'].some(k=>object(data[k])))
    throw Error('Choose a coordinator dashboard with workers, analysis, progress or validation records.')
  const known=['state','label','done','total','message','updated','status','ranking']
  const summary=s=>object(s)?pick(s,known):{}
  const count=v=>Number.isFinite(v)&&v>=0?v:null
  const report=object(data.advancement)?data.advancement:{}
  return {
    ...pick(data,['title','updated','paused','saved','goal','free_gb','mirror_gb']),
    workers:entries(data.workers,v=>object(v)?pick(v,['job','ps','target','updated','saved_at','state','rate','message']):{}),
    archive:entries(data.archive,count),progress:entries(data.progress,count),analyzed:entries(data.analyzed,count),
    controls:summary(data.controls),library:summary(data.library),ensemble:summary(data.ensemble),
    notes:Array.isArray(data.notes)?data.notes.filter(n=>typeof n==='string').slice(0,200).map(type):[],
    advancement:{...summary(report),stages:entries(report.stages,summary)}
  }
}
async function chooseDashboard(dialog,win){
  const choice=await dialog.showOpenDialog(win,{properties:['openFile'],title:'Open a local dashboard.json snapshot',
    filters:[{name:'Coordinator dashboard',extensions:['json']}]})
  if(choice.canceled)return null
  const file=choice.filePaths[0]
  if(!local(file)||path.basename(file).toLowerCase()!=='dashboard.json')throw Error('Choose a local copy named dashboard.json.')
  const stat=await fs.lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX||!local(await fs.realpath(file)))
    throw Error('Use a regular dashboard.json file up to 4 MiB.')
  const bytes=await fs.readFile(file)
  let data
  try{
    if(bytes.length>MAX)throw Error()
    data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))
  }catch{throw Error('This snapshot is incomplete or unreadable. Choose a complete local copy.')}
  return dashboard(data)
}
module.exports={chooseDashboard,dashboard}
