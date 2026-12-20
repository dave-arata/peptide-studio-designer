const {app, BrowserWindow, dialog, ipcMain, Menu, session} = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const proof = !app.isPackaged && process.argv.includes('--proof')
const examples = {antibody:'1FDL',protein:'1UBQ',peptide:'1L2Y'}
const formats = {
  psdesign:'Designer project', pdb:'Protein Data Bank coordinates',
  png:'Viewport image', csv:'Data table'
}
const userDir = path.join(app.getPath('appData'),'Peptide Studio Designer')
app.setPath('userData', proof ? path.join(app.getPath('temp'),'designer-test-'+process.pid) : userDir)
app.setAppUserModelId('PeptideStudio.Designer')
if (proof) app.commandLine.appendSwitch('enable-unsafe-swiftshader')
const recovery = path.join(app.getPath('userData'),'workspace.json')
const grants = new Map()
let win, closing = false, saved = false, writing = Promise.resolve()
function grant(file) {
  const key = crypto.randomUUID()
  grants.set(key,file)
  return key
}
async function writeSafe(file,bytes) {
  const tmp = file+'.'+crypto.randomUUID()+'.tmp'
  try {
    await fs.writeFile(tmp,bytes,{flag:'wx',flush:true})
    await fs.rename(tmp,file)
  } finally { await fs.unlink(tmp).catch(()=>{}) }
}
function log(message) {
  const line = new Date().toISOString()+' '+String(message).slice(0,3500)+'\n'
  fs.appendFile(path.join(app.getPath('userData'),'designer.log'),line).catch(()=>{})
  if (proof) process.stderr.write(line)
}
function handle(channel,fn) {
  ipcMain.handle(channel,(event,...args)=>{
    if (event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame)
      throw Error('This request is outside the Designer window.')
    return fn(...args)
  })
}
require('./runtime.cjs')({handle,dialog,window:()=>win,userData:app.getPath('userData'),writeSafe})
handle('example',async kind=>{
  if (!Object.hasOwn(examples,kind)) throw Error('Unknown example.')
  return fs.readFile(path.join(__dirname,'examples',examples[kind]+'.pdb'),'utf8')
})
handle('fetch-id',async id=>{
  if (typeof id!=='string'||!/^[0-9][a-zA-Z0-9]{3}$/.test(id)) throw Error('Enter a four-character PDB ID.')
  const response = await fetch('https://files.rcsb.org/download/'+id.toUpperCase()+'.pdb',
    {redirect:'error',signal:AbortSignal.timeout(20000)})
  if (!response.ok) throw Error('PDB coordinates unavailable. Check the ID and legacy PDB availability.')
  let text=''
  const decoder = new TextDecoder()
  for await (const bytes of response.body) {
    text+=decoder.decode(bytes,{stream:true})
    if (text.length>12000000) throw Error('Choose a smaller PDB structure (12 MB limit).')
  }
  return text+decoder.decode()
})
handle('open',async()=>{
  const choice = await dialog.showOpenDialog(win,{properties:['openFile'],filters:[
    {name:'Structures and projects',extensions:['psdesign','pdb','ent','cif','mmcif','fasta','fa','faa']},
    {name:formats.psdesign,extensions:['psdesign']},
    {name:'Coordinates',extensions:['pdb','ent','cif','mmcif']},{name:'FASTA',extensions:['fa','fasta','faa']}
  ]})
  if(choice.canceled) return null
  const file=choice.filePaths[0],ext=path.extname(file).toLowerCase()
  if ((await fs.stat(file)).size>(ext==='.psdesign'?96000000:12000000)) throw Error('File too large for this release.')
  return {ext,name:path.basename(file,path.extname(file)),text:await fs.readFile(file,'utf8'),
    token:ext==='.psdesign'?grant(file):null}
})
handle('write',async (ext,name,data,token)=>{
  if (!Object.hasOwn(formats,ext)||typeof data!=='string') throw Error('Unsupported format.')
  if (Buffer.byteLength(data)>96000000) throw Error('Export exceeds the 96 MB limit.')
  let file=ext==='psdesign'?grants.get(token):null
  if (!file) {
    const safe = String(name).replace(/[<>:"/\\|?*\x00-\x1F]/g,'_').slice(0,90)
    const choice=await dialog.showSaveDialog(win,{defaultPath:safe+'.'+ext,
      filters:[{name:formats[ext],extensions:[ext]}]})
    if (choice.canceled) return null
    file=choice.filePath
    if (path.extname(file).toLowerCase()!=='.'+ext) throw Error('Use the .'+ext+' extension.')
  }
  if (ext==='png') {
    if (!data.startsWith('data:image/png;base64,iVBOR')) throw Error('PNG capture failed.')
    data=Buffer.from(data.split(',')[1],'base64')
  }
  await writeSafe(file,data)
  return {name:path.basename(file),token:ext==='psdesign'?(grants.has(token)?token:grant(file)):null}
})
handle('confirm-close',async name=>{
  const answer=await dialog.showMessageBox(win,{type:'question',buttons:['Save','Discard','Cancel'],defaultId:0,cancelId:2,
      message:'Save changes to '+name+' before closing the tab?'})
  return ['save','discard','cancel'][answer.response]
})
handle('restore',async()=>{
  try {return await fs.readFile(recovery,'utf8')} catch(err) {if(err.code!=='ENOENT') throw err;return null}
})
handle('recover',async text=>{
  if (typeof text!=='string'||Buffer.byteLength(text)>240000000) throw Error('Workspace too large for recovery. Save open projects individually.')
  writing=writing.catch(()=>{}).then(()=>writeSafe(recovery,text))
  return writing
})
handle('done',async ok=>{
  if (!closing) return
  if (!ok) {
    const choice=await dialog.showMessageBox(win,{buttons:['Keep editing','Close anyway'],defaultId:0,cancelId:0,
      message:'Designer could not preserve the workspace. Save your projects individually before quitting.'})
    if(!choice.response){closing=false;return}
  }
  saved=true
  win.close()
})
async function start() {
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_,__,reply)=>reply(false))
  win=new BrowserWindow({
    title:'Peptide Studio – Designer',width:1366,height:850,minWidth:930,minHeight:580,
    show:false,backgroundColor:'#f6f9fb',icon:path.join(__dirname,'peptide.ico'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,
      sandbox:true,webSecurity:true,backgroundThrottling:!proof}
  })
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('console-message',(_,details)=>{
    if(details.level==='error'||proof) log(details.message+' at '+details.sourceId+':'+details.lineNumber)
  })
  win.webContents.on('render-process-gone',(_,details)=>log('Renderer closed: '+details.reason))
  win.on('close',event=>{
    if(proof||saved||win.webContents.isCrashed()) return
    event.preventDefault()
    if(!closing) {closing=true;win.webContents.send('leaving')}
  })
  if(!proof) win.once('ready-to-show',()=>{win.maximize();win.show()})
  await win.loadFile('index.html',{query:proof?{proof:'1'}:{}})
  if(proof) {
    await require('./proof.cjs')(win, {writeSafe, recovery})
    app.exit(0)
  }
}
if (!proof&&!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',()=>{if(win){win.restore();win.show();win.focus()}})
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(start).catch(error=>{log(error.stack);app.exit(1)})
}
