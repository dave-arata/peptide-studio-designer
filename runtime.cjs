const fs=require('node:fs/promises')
const path=require('node:path')
const {execFile}=require('node:child_process')
const crypto=require('node:crypto')
const sha=text=>crypto.createHash('sha256').update(text).digest('hex')

function run(python,file,data,extra=[]) {
  return new Promise((resolve,reject)=>{
    const child=execFile(python,['-I','-B','-X','utf8',path.join(__dirname,file),...extra],
      {windowsHide:true,timeout:180000,maxBuffer:32*1024*1024,env:{...process.env,
        CUDA_VISIBLE_DEVICES:'',OPENMM_CPU_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1'}},
      (error,stdout,stderr)=>{
        try{
          const result=JSON.parse(stdout.trim().split('\n').at(-1))
          if(result.error||error) return reject(Error(result.error||'The calculation failed.'))
          resolve(result)
        }catch{
          reject(Error(error?.killed?'Local calculation timed out.':stderr.trim().split('\n').at(-1)?.slice(0,250)||'The local Python helper did not return a result.'))
        }
      })
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify(data))
  })
}
const required=['studio_queue.py','studio_structure.py',path.join('.venv','Scripts','python.exe')]
async function checkRoot(root) {
  if(!root||!path.isAbsolute(root)||root.startsWith('\\\\')) throw Error('Select the trusted local Scheduler folder first.')
  for(const file of required) await fs.access(path.join(root,file)).catch(()=>{throw Error('The folder must contain the configured Scheduler and .venv runtime.')})
  return root
}
module.exports=function register({handle,dialog,window,userData,writeSafe}) {
  const settings=path.join(userData,'scheduler-location.json')
  async function root(){
    try{return await checkRoot(JSON.parse(await fs.readFile(settings,'utf8')).root)}
    catch{return null}
  }
  handle('connect-scheduler',async()=>{
    const choice=await dialog.showOpenDialog(window(),{title:'Select a trusted Compute Scheduler installation. Its Python runtime and code will run locally.',properties:['openDirectory']})
    if(choice.canceled) return null
    const folder=await checkRoot(choice.filePaths[0])
    await writeSafe(settings,JSON.stringify({root:folder}))
    return folder
  })
  handle('compute',async (action,data={})=>{
    if(!['queue','move','change','playback'].includes(action)||!data||typeof data!=='object'||Array.isArray(data))
      throw Error('Unknown compute operation.')
    const folder=await root()
    if(!folder&&action==='queue')return {connected:false,paused:false,items:[],devices:[],campaign:[]}
    if(!folder)throw Error('Connect to Compute Scheduler first.')
    return run(path.join(folder,'.venv','Scripts','python.exe'),'handoff.py',
      {version:3,action,data},[folder])
  })
  handle('scheduler',async (action,data)=>{
    const folder=await root()
    if(action==='location') return folder
    if(!folder) throw Error('Choose your Compute Scheduler installation folder first.')
    if(!['submit','status','history'].includes(action)||!data?.pdb||typeof data.pdb!=='string'||data.pdb.length>12000000) throw Error('Invalid Scheduler request.')
    const digest=sha(data.pdb)
    if(!/^[0-9a-f]{64}$/.test(data.lineage)) throw Error('Unknown revision identity.')
    const identity=sha(JSON.stringify([digest,data.lineage]))
    const title=String(data.title||'Project').replace(/[^a-zA-Z0-9 _().-]/g,' ').trim().slice(0,40)||'Project'
    return run(path.join(folder,'.venv','Scripts','python.exe'),'handoff.py',
      {...data,action,digest,identity,title,version:2},[folder])
  })
}
