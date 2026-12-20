const fs=require('node:fs/promises')
const path=require('node:path')
const {execFile}=require('node:child_process')
const crypto=require('node:crypto')
const sha=text=>crypto.createHash('sha256').update(text).digest('hex')

function run(python,file,data,extra=[]) {
  return new Promise((resolve,reject)=>{
    const child=execFile(python,['-I','-B','-X','utf8',path.join(__dirname,file),...extra],
      {windowsHide:true,timeout:180000,maxBuffer:8*1024*1024,env:{...process.env,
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
  const local=process.env.LOCALAPPDATA||userData
  const engine=folder=>path.join(local,'Peptide Studio Designer',folder,'Scripts','python.exe')
  for(const [id,folder] of [['numbering','tools'],['relax','relax']]){
    handle(id,async data=>{
      const exe=engine(folder)
      await fs.access(exe).catch(()=>{throw Error('Install the optional CPU helper with setup-'+id+'.ps1 in the Designer source folder.')})
      return run(exe,id+'.py',data)
    })
  }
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
  handle('scheduler',async (action,data)=>{
    const folder=await root()
    if(action==='location') return folder
    if(!folder) throw Error('Choose your Compute Scheduler installation folder first.')
    if(!['submit','status'].includes(action)||!data?.pdb||typeof data.pdb!=='string'||data.pdb.length>12000000) throw Error('Invalid Scheduler request.')
    const digest=sha(data.pdb)
    const key=sha(JSON.stringify([1,digest,data.revision,data.positions,data.radius]))
    return run(path.join(folder,...['.venv','Scripts','python.exe']),'handoff.py',
      {...data,action,digest,key},[folder])
  })
}
