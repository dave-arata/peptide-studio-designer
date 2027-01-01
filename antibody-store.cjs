// Local-only, append-only library snapshots. Chart and workspace files are separate.
const fs=require('node:fs/promises')
const path=require('node:path')
const {createHash}=require('node:crypto')
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex')
const kinds={version:256*1024,review:4*1024*1024,source:18*1024*1024}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const valid=(kind,id)=>typeof id==='string'&&(kind==='source'?/^[a-f0-9]{64}$/:uuid).test(id)
function summary(kind,d){
  if(kind==='source')return
  const title=kind==='version'?d.label:d.name
  if(!title||typeof title!=='string'||title.length>80||typeof d.date!=='string'||!Number.isFinite(Date.parse(d.date)))
    throw Error('Invalid local reference description.')
  const common={date:d.date,id:d.id}
  if(kind==='version'&&Array.isArray(d.records)&&d.records.length>0&&d.records.length<=48)
    return {...common,label:title,count:d.records.length}
  if(kind==='review'&&(d.version==='v1'||valid('version',d.version)))return {...common,name:title,version:d.version}
  throw Error('Invalid local antibody record.')
}
function createVaultStore(root,writeSafe){
  const base=path.join(root,'antibody-library')
  let writes=Promise.resolve()
  async function execute(op,kind,id,value){
    if(!Object.hasOwn(kinds,kind))throw Error('Unknown reference type.')
    const dir=path.join(base,kind)
    const file=key=>path.join(dir,key+'.json')
    async function get(key){
      if(!valid(kind,key))throw Error('Invalid library key.')
      try{
        if((await fs.stat(file(key))).size>kinds[kind]+256)throw Error()
        const row=JSON.parse(await fs.readFile(file(key),'utf8'))
        const digest=sha(JSON.stringify(row.value))
        if(digest!==row.digest||(kind==='source'?key!==digest:row.value.id!==key))throw Error()
        summary(kind,row.value)
        return row.value
      }catch{
        throw Error('The saved '+kind+' is unavailable or has changed. Restore the original reference files.')
      }
    }
    if(op==='list'&&kind!=='source'){
      let names
      try{names=await fs.readdir(dir)}catch(e){if(e.code==='ENOENT')return [];throw e}
      // A version with lost coordinates must not appear usable in chart selectors.
      const contents=kind==='version'?new Set(await fs.readdir(path.join(base,'source')).catch(()=>[])):null
      const rows=[]
      for(const name of names){
        const key=name.slice(0,-5)
        if(!name.endsWith('.json')||!valid(kind,key))continue
        try{
          const data=await get(key)
          const item=summary(kind,data)
          if(contents&&data.records.some(r=>valid('version',r.id)&&!contents.has(r.hash+'.json')))item.unavailable=true
          rows.push(item)
        }
        catch{rows.push({id:key,date:'',name:'Unavailable comparison',label:'Unavailable version',unavailable:true,count:0})}
      }
      return rows.sort((a,b)=>b.date.localeCompare(a.date))
    }
    if(!valid(kind,id))throw Error('Invalid library key.')
    if(op==='read')return get(id)
    if(op==='delete'&&kind==='review')return fs.unlink(file(id))
    if(op!=='create'||!value||typeof value!=='object')throw Error('Unknown library request.')
    const raw=JSON.stringify(value),digest=sha(raw)
    if(kind==='source'?digest!==id:value.id!==id)throw Error('Reference ID mismatch.')
    if(Buffer.byteLength(raw)>kinds[kind])throw Error('This reference exceeds the local size limit.')
    const result=summary(kind,value)
    await fs.mkdir(dir,{recursive:true})
    const exists=await fs.stat(file(id)).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e})
    if(exists){
      if(kind!=='source')throw Error('Library versions and saved comparisons are immutable.')
      await get(id)
    }else await writeSafe(file(id),JSON.stringify({digest,value}))
    return result
  }
  return (op,...args)=>{
    const run=()=>execute(op,...args)
    if(op==='list'||op==='read')return writes.then(run)
    const pending=writes.then(run)
    writes=pending.catch(()=>{})
    return pending
  }
}
module.exports={createVaultStore}
