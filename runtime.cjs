const fs=require('node:fs/promises')
const path=require('node:path')
const {execFile}=require('node:child_process')
const crypto=require('node:crypto')
const sha=text=>crypto.createHash('sha256').update(text).digest('hex')

function run(python,file,data,extra=[]) {
  // A Scheduler command can start a long-lived dispatcher. Pass on the user's
  // GPU visibility so its CUDA workers can see the same devices as the desktop app.
  const method=data.version===3&&data.action==='request'?data.data.action:null
  const timeout=method==='deviceAdd'?1260000:method==='colabConnect'?480000:
    data.action==='campaign'?300000:180000
  return new Promise((resolve,reject)=>{
    const child=execFile(python,['-I','-B','-X','utf8',path.join(__dirname,file),...extra],
      {windowsHide:true,timeout,maxBuffer:32*1024*1024,env:{...process.env,
        OPENMM_CPU_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1'}},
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
  if(!root||!path.isAbsolute(root)||root.startsWith('\\\\')) throw Error('Choose a trusted local compute workspace.')
  for(const file of required) await fs.access(path.join(root,file)).catch(()=>{throw Error('The folder must contain the compute engine and .venv runtime.')})
  return root
}
module.exports=function register({handle,dialog,window,userData,writeSafe}) {
  const settings=path.join(userData,'scheduler-location.json')
  // One probe per configured SSH host, shared across both windows. Device
  // results go into the same Scheduler cache that the dispatcher reads.
  const probes=new Map()
  function refreshSSH(folder,rows,force){
    for(const device of rows||[]){
      if(device.source!=='SSH'||device.active)continue
      const key=folder+'|'+device.id
      const previous=probes.get(key)
      if(previous?.running||Date.now()-(previous?.time||0)<(force?10000:150000))continue
      const check={running:true,time:Date.now()}
      probes.set(key,check)
      run(path.join(folder,'.venv','Scripts','python.exe'),'handoff.py',
        {version:3,action:'request',data:{action:'deviceProbe',id:device.id}},[folder])
        .catch(()=>{}).finally(()=>{check.running=false})
    }
  }
  async function root(){
    // Prefer an existing queue. Never silently replace a missing custom drive with an empty queue.
    let configured
    try{configured=JSON.parse(await fs.readFile(settings,'utf8')).root}
    catch(error){
      if(error.code!=='ENOENT'||!process.env.LOCALAPPDATA||!path.isAbsolute(process.env.LOCALAPPDATA))return null
      if(path.basename(userData)!=='Peptide Studio Designer')return null // isolated test profile
      configured=path.join(process.env.LOCALAPPDATA,'Peptide Studio','Compute')
    }
    try{return await checkRoot(configured)}catch{return null}
  }
  handle('connect-scheduler',async mode=>{
    if(mode==='managed'){
      if(!process.env.LOCALAPPDATA||!path.isAbsolute(process.env.LOCALAPPDATA))throw Error('No suite engine directory is configured.')
      const folder=await checkRoot(path.join(process.env.LOCALAPPDATA,'Peptide Studio','Compute'))
      if(!/^(?:0|1)\.\d+\.\d+$/.test((await fs.readFile(path.join(folder,'suite-engine.version'),'utf8').catch(()=>'' )).trim()))
        throw Error('Re-run the Peptide Studio installer to finish setting up the suite compute engine.')
      await writeSafe(settings,JSON.stringify({root:folder}))
      return folder
    }
    const choice=await dialog.showOpenDialog(window(),{title:'Choose a trusted compute workspace. Its Python environment and code will run locally.',properties:['openDirectory']})
    if(choice.canceled) return null
    const folder=await checkRoot(choice.filePaths[0])
    await writeSafe(settings,JSON.stringify({root:folder}))
    return folder
  })
  handle('cached-protein',async filename=>{
    const folder=await root()
    if(!folder||typeof filename!=='string')throw Error('Choose a cached structure first.')
    const cache=path.join(folder,'runs','studio-queue','structures')
    const file=path.resolve(filename)
    const name=path.basename(file)
    const match=/^(.+)-([a-f0-9]{12})\.pdb$/i.exec(name)
    if(!match||path.dirname(file)!==cache)throw Error('Choose a PDB from the connected structure cache.')
    const stat=await fs.lstat(file)
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>12000000)throw Error('Choose a PDB up to 12 MB for the Designer viewport.')
    const raw=await fs.readFile(file)
    if(sha(raw).slice(0,12)!==match[2])throw Error('Cached coordinates changed. Download a fresh copy.')
    return {name:match[1],ext:'.pdb',text:raw.toString('utf8')}
  })
  handle('campaign-file',async (action,plan)=>{
    const filters=[{name:'Research campaign plan',extensions:['pscampaign']}]
    if(action==='import'){
      const choice=await dialog.showOpenDialog(window(),{filters,properties:['openFile']})
      if(choice.canceled)return null
      const file=choice.filePaths[0]
      if(path.extname(file).toLowerCase()!=='.pscampaign'||(await fs.stat(file)).size>2000000)
        throw Error('Choose a campaign file under 2 MB.')
      return JSON.parse(await fs.readFile(file,'utf8'))
    }
    if(action!=='export'||plan?.version!==1)throw Error('Unsupported campaign file.')
    const data=JSON.stringify(plan,null,2)
    if(Buffer.byteLength(data)>2000000)throw Error('This campaign file is too large.')
    const choice=await dialog.showSaveDialog(window(),{filters,defaultPath:'Research plan.pscampaign'})
    if(choice.canceled)return false
    if(path.extname(choice.filePath).toLowerCase()!=='.pscampaign')throw Error('Use the .pscampaign extension.')
    await writeSafe(choice.filePath,data)
    return true
  })
  handle('compute',async (action,data={})=>{
    if(!['queue','move','change','playback','ensemble','docking','partner','pick','request','campaign','open','scaffoldInput','combinationExample'].includes(action)||!data||typeof data!=='object'||Array.isArray(data))
      throw Error('Unknown compute operation.')
    const folder=await root()
    if(!folder&&action==='queue')return {connected:false,paused:false,items:[],devices:[],campaign:[]}
    if(!folder&&action!=='pick')throw Error('The compute engine is unavailable. Check Scheduler settings.')
    if(action==='combinationExample'){
      const {exampleCSV}=await import('./combination-review-model.js')
      const dir=path.join(userData,'chemistry-examples')
      await fs.mkdir(dir,{recursive:true})
      const file=path.join(dir,'fragments-'+sha(exampleCSV).slice(0,12)+'.csv')
      try{await fs.writeFile(file,exampleCSV,{flag:'wx',mode:0o600})}
      catch(e){if(e.code!=='EEXIST')throw e}
      const stat=await fs.lstat(file)
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==Buffer.byteLength(exampleCSV)||await fs.readFile(file,'utf8')!==exampleCSV)
        throw Error('The local combination example was modified. Choose a reviewed CSV instead.')
      return file
    }
    if(action==='scaffoldInput'){
      const {pdb}=data
      if(typeof pdb!=='string'||pdb.length>1000000||!pdb.startsWith('REMARK 950 PSK1 ')||
          !/^ATOM  /m.test(pdb)||!/\nEND\n$/.test(pdb)||/[^\x20-\x7e\n]/.test(pdb))
        throw Error('Choose a valid sketch inspection input.')
      const dir=path.join(userData,'scaffold-inputs')
      await fs.mkdir(dir,{recursive:true})
      const sum=sha(pdb),file=path.join(dir,'draft-'+sum+'.pdb')
      try{await fs.writeFile(file,pdb,{flag:'wx',mode:0o600})}
      catch(e){if(e.code!=='EEXIST')throw e}
      const stat=await fs.lstat(file)
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==pdb.length||sha(await fs.readFile(file))!==sum)
        throw Error('Stored sketch input changed. Check the campaign input folder.')
      return {file,sha256:sum}
    }
    if(action==='pick'){
      if(!['folder','file','key','pdb'].includes(data.kind))throw Error('Choose a file or directory.')
      const dir=data.kind==='folder',key=data.kind==='key'
      const ext=data.kind==='pdb'?['pdb','ent']:Array.isArray(data.extensions)?
        data.extensions.filter(s=>typeof s==='string'&&/^[a-zA-Z0-9]{1,12}$/.test(s)).slice(0,16):[]
      const options={properties:[dir?'openDirectory':'openFile'],
        title:key?'Select a local SSH key file':String(data.title||(dir?'Select folder':'Select input file')).slice(0,96)}
      if(key)options.defaultPath=path.join(require('node:os').homedir(),'.ssh')
      if(!dir&&ext.length)options.filters=[{name:'Supported files',extensions:ext},{name:'All files',extensions:['*']}]
      const result=await dialog.showOpenDialog(window(),options)
      return result.canceled?null:result.filePaths[0]||null
    }
    const reply=await run(path.join(folder,'.venv','Scripts','python.exe'),'handoff.py',
      {version:3,action,data},[folder])
    if(action==='queue'&&!data.readOnly&&process.env.PEPTIDE_STUDIO_OFFLINE!=='1')refreshSSH(folder,reply.fleet,data.refreshDevices===true)
    return reply
  })
  handle('scheduler',async (action,data)=>{
    const folder=await root()
    if(action==='location') return folder
    if(!folder) throw Error('Check the compute workspace in Scheduler settings.')
    if(!['submit','status','history'].includes(action)||!data?.pdb||typeof data.pdb!=='string'||data.pdb.length>12000000) throw Error('Invalid Scheduler request.')
    const digest=sha(data.pdb)
    if(!/^[0-9a-f]{64}$/.test(data.lineage)) throw Error('Unknown revision identity.')
    const identity=sha(JSON.stringify([digest,data.lineage]))
    const title=String(data.title||'Project').replace(/[^a-zA-Z0-9 _().-]/g,' ').trim().slice(0,40)||'Project'
    return run(path.join(folder,'.venv','Scripts','python.exe'),'handoff.py',
      {...data,action,digest,identity,title,version:2},[folder])
  })
}
