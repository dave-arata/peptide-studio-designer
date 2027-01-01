// The CLI owns browser OAuth and its keyring. Never pass CLI logs, profile
// names, URLs or authorization material to the renderer.
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)
const setup='Install the current Antigravity CLI, then check again.'
const signedOut='Sign in to Google in Cancer Hitman settings first.'
const settings=JSON.stringify({
  modelProvider:'',useG1Credits:false,toolPermission:'strict',allowNonWorkspaceAccess:false,
  permissions:{allow:[],deny:['command','read_file','write_file','read_url','execute_url','mcp'].map(k=>k+'(*)')}
})
const flags=['--no-server','--mode','plan','--settings',settings,'--sandbox','--disable-slash-commands',
  '--input-format','stream-json','--output-format','stream-json','--print-timeout','140s']
async function executable(){
  const name=process.platform==='win32'?'agy.exe':'agy'
  const winGet=path.join(process.env.LOCALAPPDATA||'','Microsoft','WinGet')
  const bins=[path.join(winGet,'Packages','Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe'),
    path.join(winGet,'Links'),path.join(os.homedir(),'.local','bin'),...(process.env.PATH||'').split(path.delimiter)]
  for(const dir of bins){
    if(!path.isAbsolute(dir)||dir.startsWith('\\\\')||dir.startsWith('//')||path.resolve(dir)===process.cwd())continue
    const file=path.join(dir,name)
    if(await fs.stat(file).then(s=>s.isFile(),()=>false))return file
  }
  return null
}
function environment(){
  // Permit OS settings needed for the native keyring, browser and networking.
  const allowed=/^(?:systemroot|windir|comspec|programfiles(?:\(x86\))?|programdata|localappdata|appdata|home|homedrive|homepath|userprofile|username|userdomain|path|pathext|temp|tmp|tmpdir|lang|lc_all|display|xdg_runtime_dir|dbus_session_bus_address|wayland_display|ssl_cert_file|ssl_cert_dir|http_proxy|https_proxy|no_proxy)$/i
  return Object.fromEntries(Object.entries(process.env).filter(([key])=>allowed.test(key)))
}
async function invoke(exe,args,signal,input='',timeout=13000){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'studio-agy-'))
  try{
    const exec=run(exe,args,{cwd:dir,env:environment(),shell:false,windowsHide:true,signal,timeout,maxBuffer:3000000})
    exec.child.stdin.on('error',()=>{})
    exec.child.stdin.end(input)
    return (await exec).stdout
  }finally{
    await fs.rmdir(dir).catch(()=>{})
  }
}
function failure(text){
  if(/quota|resource.exhausted|rate limit|(?:^|\D)429\b/i.test(text))
    return Error('Antigravity quota reached. Wait for it to reset or select another provider.')
  if(/sign.in|authentication|unauthenticated|login required|not logged in/i.test(text))return Error(signedOut)
  if(/invalid model|model not found|unknown model|model selection/i.test(text))
    return Error('Antigravity model unavailable. Leave Model ID blank to use the CLI default.')
  if(/unknown flag|unknown command|unrecognized option|flag provided but not defined/i.test(text))return Error(setup)
  return Error('Antigravity did not return a reply. Check sign-in, model, CLI version and network.')
}
function extract(stdout){
  let result
  for(const line of stdout.split(/\r?\n/)){
    if(!line.trim())continue
    let item
    try{item=JSON.parse(line)}catch{throw Error('Unexpected Antigravity response. Check the CLI version.')}
    if(item?.event==='result'){
      if(result)throw Error('Unexpected additional Antigravity turn.')
      result=item.result
    }
  }
  if(result?.status!=='SUCCESS'||typeof result.response!=='string'||!result.response.trim())
    throw failure(result?.error||'')
  return result.response
}
function createAntigravity(find=executable,exec=invoke){
  async function status(signal){
    const file=await find()
    if(!file)return {installed:false,signedIn:false,message:setup}
    try{
      await exec(file,['login','--status'],signal)
      return {installed:true,signedIn:true,message:'Signed in to Antigravity'}
    }catch(error){
      if(error.code===1&&!/unknown flag|unknown command|flag provided but not defined/i.test(error.stderr))
        return {installed:true,signedIn:false,message:'Signed out'}
      throw Error('Cannot check Antigravity sign-in. Update the CLI and try again.')
    }
  }
  async function login(signal){
    const file=await find()
    if(!file)throw Error(setup)
    try{await exec(file,['login'],signal,'',180000)}
    catch{throw Error('Google sign-in did not finish. Check your browser and try again.')}
    const state=await status(signal)
    if(!state.signedIn)throw Error('Sign-in was not confirmed. Check again after completing the browser step.')
    return state
  }
  async function ask(prompt,model,signal,level=''){
    const file=await find()
    if(!file)throw Error(setup)
    if(model&&!/^[a-z0-9][a-z0-9._-]{0,100}$/i.test(model))throw Error('Use an Antigravity model ID without spaces.')
    if(!(await status(signal)).signedIn)throw Error(signedOut)
    if(!['','none','low','medium','high','xhigh','max'].includes(level))throw Error('Invalid Antigravity reasoning level.')
    const args=[...flags,...(model?['--model',model]:[]),...(level?['--effort',level]:[])]
    const input=JSON.stringify({event:'user',message:{content:prompt}})+'\n'
    let output
    try{output=await exec(file,args,signal,input,150000)}
    catch(err){throw failure((err.stderr||'')+'\n'+(err.stdout||''))}
    return extract(output)
  }
  return {status,login,ask}
}
module.exports={createAntigravity,executable,environment,extract}
