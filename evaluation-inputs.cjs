// The panel contains text, never filenames. Only Electron chooses the source
// file and cache root. Chemistry and coordinate checks belong to Scheduler.
const fs=require('node:fs/promises')
const {constants}=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {TextDecoder}=require('node:util')
const MAX_BYTES=32*1024*1024
const sha=data=>createHash('sha256').update(data).digest('hex')
const check=(ok,message)=>{if(!ok)throw Error(message)}
const fields=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const line=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\x00-\x1f\x7f-\x9f\u2028\u2029\p{Cs}]/u.test(s)
const id=s=>line(s,40)&&/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(s)
const contents=(s,n)=>typeof s==='string'&&Buffer.byteLength(s)<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\p{Cs}]/u.test(s)
const active=['code','role','reason','family','series','training','chain','sequence','smiles']
const exposure=['Unknown','Possible','No overlap identified','Known overlap']

function parsePanel(bytes){
  let panel
  try{panel=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
  catch{throw Error('Select a UTF-8 JSON reference panel.')}
  check(fields(panel,['format','scope','rows'])&&panel.format==='peptide-studio-reference-panel/1',
    'Expected a version 1 reference panel with only format, scope and rows.')
  check(line(panel.scope,240)&&panel.scope.trim().length>=8,'Describe the panel scope in 8–240 characters.')
  check(Array.isArray(panel.rows)&&panel.rows.length>=1&&panel.rows.length<=32,'Use 1–32 reference rows.')
  const codes=new Set()
  for(const [i,r] of panel.rows.entries()){
    const prefix='Reference row '+(i+1)+'. '
    check(id(r?.code)&&!codes.has(r.code.toUpperCase()),prefix+'Choose a unique, short case ID.')
    codes.add(r.code.toUpperCase())
    check(line(r.reason,180),prefix+'Use a one-line reason up to 180 characters.')
    if(r.role==='Excluded'){
      check(fields(r,['code','role','reason'])&&r.reason.trim(),prefix+'Excluded rows need only an ID, role and reason.')
      continue
    }
    const paired=fields(r,[...active,'proteinPdb','ligandSdf'])
    check((r.role==='Development'||r.role==='Held out')&&(paired||r.role==='Development'&&fields(r,active)),
      prefix+'Check the fields. Include both reference texts for held-out cases. File paths are not accepted.')
    check(id(r.family)&&id(r.series),prefix+'Choose a short family and chemical series ID.')
    check(exposure.includes(r.training)&&(r.training==='Unknown'||r.reason.trim())&&
      (r.training!=='Known overlap'||r.role==='Development'),prefix+'Review the training overlap and reason.')
    check(line(r.chain,32)&&/^[A-Za-z0-9_.-]*$/.test(r.chain)&&!['.','..'].includes(r.chain),prefix+'Use one source chain label.')
    check(typeof r.sequence==='string'&&r.sequence.length<=10000&&/^[ACDEFGHIKLMNPQRSTVWY \r\n\t]+$/i.test(r.sequence)&&
      /^[ACDEFGHIKLMNPQRSTVWY]{4,5000}$/.test(r.sequence.replace(/\s/g,'').toUpperCase()),
      prefix+'Supply one sequence with 4–5,000 standard amino acids.')
    check(line(r.smiles,4096)&&/^[\x21-\x7e]+$/.test(r.smiles)&&!/[|]|^(?:[\\/]|[a-z]:[\\/])|\.\.[\\/]/i.test(r.smiles),
      prefix+'Supply a single SMILES string.')
    if(paired)check(contents(r.proteinPdb,12_000_000)&&/^ATOM  /m.test(r.proteinPdb)&&
      contents(r.ligandSdf,1_000_000)&&/^M  END[ \t]*\r?$/m.test(r.ligandSdf),
      prefix+'Embed a PDB (up to 12 MB) and a bound ligand SDF (up to 1 MB).')
  }
  return panel
}

function local(p){
  return typeof p==='string'&&path.isAbsolute(p)&&!/^[/\\]{2}/.test(p)&&
    !p.slice(path.parse(p).root.length).includes(':')&&!/[\x00-\x1f]|(?:^|[/\\])\.\.?(?:[/\\]|$)/.test(p)
}
// Reject links and junctions in every component, including parent directories.
async function directory(dir,create=false){
  check(local(dir),'Choose an ordinary local reference directory.')
  dir=path.normalize(dir)
  const root=path.parse(dir).root
  let dest=root
  for(const segment of dir.slice(root.length).split(path.sep).filter(Boolean)){
    dest=path.join(dest,segment)
    let st
    try{st=await fs.lstat(dest)}
    catch(error){
      if(!create||error.code!=='ENOENT')throw error
      await fs.mkdir(dest,{mode:0o700})
      st=await fs.lstat(dest)
    }
    check(!st.isSymbolicLink()&&st.isDirectory(),'A reference directory is redirected or unavailable.')
  }
}
async function readFile(file,max){
  const before=await fs.lstat(file,{bigint:true})
  check(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1n,'Use ordinary local reference files without links.')
  check(before.size>0n&&before.size<=max,'Empty or oversized reference file. Panels are limited to 32 MiB.')
  const f=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
  try{
    const current=await f.stat({bigint:true})
    check(current.isFile()&&before.dev===current.dev&&before.ino===current.ino&&current.nlink===1n,
      'The reference file changed during import.')
    const data=Buffer.alloc(Number(before.size)+1)
    let n=0
    while(n<data.length){
      const {bytesRead}=await f.read(data,n,data.length-n,null)
      if(!bytesRead)break
      n+=bytesRead
    }
    const after=await f.stat({bigint:true})
    check(n===Number(before.size)&&before.mtimeNs===after.mtimeNs&&after.size===before.size,
      'The reference file changed during import.')
    return data.subarray(0,n)
  }finally{await f.close()}
}

async function store(dir,name,bytes){
  const file=path.join(dir,name)
  try{await fs.writeFile(file,bytes,{flag:'wx',mode:0o400})}
  catch(error){if(error.code!=='EEXIST')throw error}
  check((await readFile(file,bytes.length)).equals(bytes),'Cached reference data changed. Import stopped without replacing it.')
  return file
}
async function load(file,userData){
  check(local(file)&&path.extname(file).toLowerCase()==='.pspanel','Choose a local .pspanel file.')
  check(local(userData),'Invalid reference cache location.')
  await directory(path.dirname(file))
  const data=await readFile(file,MAX_BYTES)
  const {scope,rows}=parsePanel(data)
  const results=[]
  for(const row of rows){
    if(row.role==='Excluded'){results.push(row);continue}
    const {sequence,smiles,chain,proteinPdb,ligandSdf,...labels}=row
    const checked={sequence,smiles,chain,referenceProtein:'',referenceLigand:''}
    if(proteinPdb){
      const protein=Buffer.from(proteinPdb),ligand=Buffer.from(ligandSdf)
      const key=sha(sha(protein)+sha(ligand))
      const dir=path.join(userData,'evaluation-inputs',key)
      await directory(dir,true)
      checked.referenceProtein=await store(dir,'reference.pdb',protein)
      checked.referenceLigand=await store(dir,'reference.sdf',ligand)
    }
    results.push({...labels,checked})
  }
  return {name:path.basename(file),sha256:sha(data),scope,rows:results}
}
// Avoid concurrent dialogs trying to reuse a cache entry mid-write.
let pending=Promise.resolve()
function readPanel(file,userData){
  const next=pending.then(()=>load(file,userData)).catch(error=>{
    if(error.code)throw Error('Cannot read the reference panel or its local cache. Check the location and permissions.')
    throw error
  })
  pending=next.then(()=>{},()=>{})
  return next
}
module.exports={readPanel}
