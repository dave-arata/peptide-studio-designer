// A .psbundle holds a manifest and optional data, never commands or destination paths.
// Imported bytes stay in memory until the user chooses to open the reviewed draft.
const fs=require('node:fs/promises')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const MAX_DATA=32*1024*1024, MAX_MANIFEST=2_000_000, MAX_BUNDLE=48*1024*1024
const sha=data=>createHash('sha256').update(data).digest('hex')
const check=(ok,message)=>{if(!ok)throw Error(message)}
const object=x=>x&&typeof x==='object'&&!Array.isArray(x)
const extension=file=>/\.(?:pdb|ent|cif|mmcif|mol2?|sdf|smi|smiles|csv|tsv|fasta|fa|gro|pdbqt|xyz|dcd|xtc|sdf\.gz|csv\.gz)$/i.exec(file)?.[0]?.toLowerCase()
const local=file=>typeof file==='string'&&path.isAbsolute(file)&&!/^[/\\]{2}/.test(file)&&
  !file.slice(2).includes(':')&&!/[\x00-\x1f]/.test(file)
const slot=id=>typeof id==='string'&&/^i[1-9]\d{0,3}$/.test(id)
const allowed=(obj,fields)=>object(obj)&&Object.keys(obj).every(k=>fields.includes(k))
function header(plan,slots){
  check(allowed(plan,['name','version','targets','stages','computeHours','storageMB','maxParallel','retryLimit'])&&
    plan.version===1&&Array.isArray(plan.stages)&&plan.stages.length>0&&plan.stages.length<=100&&
    plan.stages.every(s=>allowed(s,['id','name','target','kind','params','computeHours','storageMB','depends','gate','condition'])&&object(s.params)),
    'Use an unlinked version 1 plan without run history.')
  check(Array.isArray(slots)&&slots.length<=500&&new Set(slots.map(s=>s?.id)).size===slots.length&&
    slots.every(s=>allowed(s,['id','name','uses'])&&slot(s.id)&&typeof s.name==='string'&&s.name.length<=80&&
      Array.isArray(s.uses)&&s.uses.length>0&&s.uses.length<=100&&s.uses.every(u=>allowed(u,['stage','field'])&&
        typeof u.stage==='string'&&typeof u.field==='string')),'Invalid named inputs.')
}
async function readLocal(file,max,what){
  check(local(file),'Choose a local file. Network paths cannot be included.')
  const before=await fs.lstat(file)
  check(before.isFile()&&!before.isSymbolicLink()&&local(await fs.realpath(file)),what+' must be an ordinary local file.')
  check(before.size<=max,what+' exceeds the size limit. Use a template without attached files.')
  const bytes=await fs.readFile(file)
  check(bytes.length===before.size&&bytes.length<=max,'An input changed during review. Reopen it.')
  return bytes
}
function sources(files,slots){
  check(Array.isArray(files)&&files.length<=slots.length&&new Set(files.map(f=>f.id)).size===files.length,'Duplicate file selection.')
  for(const f of files){
    check(slots.some(s=>s.id===f.id)&&local(f.path)&&extension(f.path)&&
      !/(?:^|[\\/])(?:\.ssh|\.aws|\.config|\.gnupg|\.codex)(?:[\\/]|$)|(?:private[-_ ]?key|credentials?|passwords?|secrets?|access[-_ ]?token|patient|medical[-_ ]?record|case[-_ ]?notes?)/i.test(f.path),
      'Only local research data files may be attached. Leave private data and credentials out of this bundle.')
  }
}
async function encode({plan,slots,files=[]}){
  header(plan,slots)
  sources(files,slots)
  const records=[],payload={}
  let remaining=MAX_DATA
  for(const f of files){
    const bytes=await readLocal(f.path,remaining,'Combined research data (32 MiB maximum)')
    check(bytes.length>0,'An attached file is empty. Remove it or choose another input.')
    if(/-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|(?:^|\n)(?:password|api[_-]?key|access[_-]?token)\s*[:=]/i.test(bytes.toString('utf8',0,8192)))
      throw Error('A selected file appears to contain a credential.')
    remaining-=bytes.length
    records.push({id:f.id,ext:extension(f.path),size:bytes.length,sha256:sha(bytes)})
    payload[f.id]=bytes.toString('base64')
  }
  const manifest={format:'psbundle',version:1,plan,slots,files:records}
  const body=JSON.stringify(manifest)
  check(Buffer.byteLength(body)<=MAX_MANIFEST,'The campaign manifest is too large.')
  return JSON.stringify({manifest,sha256:sha(body),payload})
}
function decode(data){
  check(allowed(data,['manifest','sha256','payload'])&&object(data.payload)&&object(data.manifest),'Invalid portable campaign.')
  const {manifest,payload}=data,body=JSON.stringify(manifest)
  check(Buffer.byteLength(body)<=MAX_MANIFEST&&data.sha256===sha(body),'The campaign manifest failed its SHA-256 check.')
  check(allowed(manifest,['format','version','plan','slots','files'])&&manifest.format==='psbundle'&&manifest.version===1,
    'Unsupported portable campaign version.')
  header(manifest.plan,manifest.slots)
  const files=manifest.files
  check(Array.isArray(files)&&files.length===Object.keys(payload).length&&
    new Set(files.map(f=>f?.id)).size===files.length,'The bundle is missing data or contains duplicate entries.')
  const buffers=new Map()
  let total=0
  for(const record of files){
    check(allowed(record,['id','ext','size','sha256'])&&manifest.slots.some(s=>s.id===record.id)&&
      typeof record.ext==='string'&&extension('a'+record.ext)===record.ext&&record.ext.startsWith('.')&&
      typeof payload[record.id]==='string','Invalid bundled file. No inputs were written.')
    const bytes=Buffer.from(payload[record.id],'base64')
    total+=bytes.length
    check(total<=MAX_DATA&&bytes.length>0&&record.size===bytes.length&&bytes.toString('base64')===payload[record.id]&&sha(bytes)===record.sha256,
      'An attached file failed its SHA-256 or size check. Re-export the original bundle.')
    buffers.set(record.id,bytes)
  }
  return {manifest,buffers}
}
async function materialize(root,session,ids){
  check(Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.every(id=>session.buffers.has(id)),'Unknown bundle attachment.')
  const output={}
  if(!ids.length)return output
  const base=path.join(root,'Campaign inputs')
  await fs.mkdir(base,{recursive:true})
  const dir=await fs.mkdtemp(path.join(base,'copy-'))
  const written=[]
  try{
    for(const id of ids){
      const record=session.manifest.files.find(f=>f.id===id)
      const file=path.join(dir,id+record.ext)
      await fs.writeFile(file,session.buffers.get(id),{flag:'wx',mode:0o600})
      written.push(file)
      check(sha(await fs.readFile(file))===record.sha256,'Input verification failed after copying.')
      output[id]=file
    }
    return output
  }catch(error){
    for(const f of written)await fs.unlink(f).catch(()=>{})
    await fs.rmdir(dir).catch(()=>{})
    throw error
  }
}
function createPortable({dialog,window,userData,writeSafe}){
  let session
  const filter={name:'Portable campaign',extensions:['psbundle']}
  return async (action,data={})=>{
    if(action==='save'){
      const {plan,slots,files=[]}=data
      header(plan,slots)
      sources(files,slots)
      if(files.length){
        const answer=await dialog.showMessageBox(window(),{type:'question',buttons:['Cancel','Include reviewed files'],
          defaultId:0,cancelId:0,message:'These files will be readable by anyone who receives the bundle.',
          detail:'Only include public or de-identified research files. Check file contents and headers.\n\n'+files.map(f=>f.path).join('\n')})
        if(answer.response!==1)return false
      }
      const choice=await dialog.showSaveDialog(window(),{filters:[filter],defaultPath:'Research template.psbundle'})
      if(choice.canceled)return false
      check(local(choice.filePath)&&path.extname(choice.filePath).toLowerCase()==='.psbundle','Save a local .psbundle file.')
      await writeSafe(choice.filePath,await encode(data))
      return true
    }
    if(action==='open'){
      session=null
      const choice=await dialog.showOpenDialog(window(),{properties:['openFile'],
        filters:[{name:'Templates, bundles and plans',extensions:['psbundle','pscampaign']}]})
      if(choice.canceled)return null
      const file=choice.filePaths[0],ext=path.extname(file).toLowerCase()
      check(['.pscampaign','.psbundle'].includes(ext),'Open a .pscampaign or .psbundle file.')
      const bytes=await readLocal(file,ext==='.psbundle'?MAX_BUNDLE:MAX_MANIFEST,'This campaign file')
      let value
      try{value=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))}catch{throw Error('This file is not valid campaign JSON.')}
      if(ext==='.pscampaign')return {legacy:true,plan:value}
      const verified=decode(value)
      session={...verified,token:randomUUID()}
      return {token:session.token,...verified.manifest}
    }
    if(action==='release'){
      if(session&&session.token===data.token)session=null
      return
    }
    if(action==='restore'&&session&&session.token===data.token&&!session.restoring){
      const reviewed=session
      reviewed.restoring=true
      try{
        const restored=await materialize(userData,reviewed,data.ids)
        if(session===reviewed)session=null
        return restored
      }finally{reviewed.restoring=false}
    }
    throw Error('The portable campaign review has expired. Open the file again.')
  }
}
module.exports={createPortable,encode,decode,materialize}
