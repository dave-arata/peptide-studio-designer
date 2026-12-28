// Charts live outside design workspaces. Never load them into agent copies.
const path=require('node:path')
const fs=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
const ok=(value,msg='Invalid patient record.')=>{if(!value)throw Error(msg)}
function inspectScan(scan){
  const shape=scan?.dims
  ok(Array.isArray(shape)&&shape.length===3&&shape.every(n=>Number.isInteger(n)&&n>=2&&n<=2048)&&
    Array.isArray(scan.spacing)&&scan.spacing.length===3&&scan.spacing.every(n=>Number.isFinite(n)&&n>0)&&
    scan.data instanceof Uint8Array&&scan.data.length<=128*1024*1024&&scan.data.length===shape.reduce((a,b)=>a*b),
    'Use a 3D preview with matching dimensions and at most 128 MiB.')
}
function patientStore(folder,base,library){
  let db,catalog
  function open(){
    if(!db){
      db=new DatabaseSync(path.join(folder,'research-charts.sqlite'))
      db.exec('PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS charts(id TEXT PRIMARY KEY,rev INTEGER,body TEXT,shape TEXT,volume BLOB)')
    }
    return db
  }
  function studies(){
    if(!catalog){
      catalog=[]
      for(const part of ['omics','mri']){
        const file=path.join(library,part,'catalog.json')
        if(fs.existsSync(file))catalog.push(...JSON.parse(fs.readFileSync(file,'utf8')))
      }
    }
    return catalog
  }
  function legacy(id){
    const file=path.join(base,'Peptide Studio Investigator','projects.sqlite')
    if(!fs.existsSync(file))return []
    const src=new DatabaseSync(file,{readOnly:true})
    try{
      const rows=id?src.prepare('SELECT body FROM projects WHERE archived=0 AND id=?').all(id):
        src.prepare('SELECT id,title,samples FROM projects WHERE archived=0 ORDER BY updated DESC').all()
      if(!id)return rows
      const p=JSON.parse(rows[0]?.body||'null')?.project
      ok(p&&Array.isArray(p.samples),'The previous Investigator project is unavailable.')
      return p.samples.map(({code,label,source,cohort,rna,variants})=>({code,label,source,cohort,rna,variants}))
    }finally{src.close()}
  }
  return {close(){db?.close();db=null},request(op,{id,record,rev,scan}={}){
    if(op==='list'){
      const records=open().prepare("SELECT id,json_extract(body,'$.code') code FROM charts ORDER BY code").all()
      let projects=[],warning=''
      try{projects=legacy()}catch{warning='Previous projects are unavailable. Import a table instead.'}
      return {records,studies:studies(),projects,warning}
    }
    if(op==='legacy'){ok(typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id));return legacy(id)}
    if(op==='example'){
      const image=studies().find(s=>s.id===id)?.mri
      ok(image&&/^[\w.-]+\.bin$/.test(image.file))
      const scan={dims:image.dims,spacing:image.spacing,data:fs.readFileSync(path.join(library,'mri',image.file))}
      inspectScan(scan)
      return scan
    }
    ok(typeof id==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(id))
    if(op==='read'){
      const row=open().prepare('SELECT * FROM charts WHERE id=?').get(id)
      return row?{record:JSON.parse(row.body),rev:row.rev,scan:row.volume?{...JSON.parse(row.shape),data:row.volume}:null}:null
    }
    ok(op==='save'&&Number.isSafeInteger(rev)&&rev>=0&&record?.id===id&&typeof record.code==='string'&&
      record.code.trim().length&&record.code.length<=100&&['sites','labs','pins'].every(k=>Array.isArray(record[k])))
    const body=JSON.stringify(record)
    ok(Buffer.byteLength(body)<24_000_000,'Chart exceeds 24 MB before scan data.')
    let shape=null,data=null
    if(scan){
      inspectScan(scan)
      shape=JSON.stringify({dims:scan.dims,spacing:scan.spacing,axisLabels:scan.axisLabels})
      data=scan.data
    }
    const changed=!rev?
      open().prepare('INSERT OR IGNORE INTO charts VALUES(?,1,?,?,?)').run(id,body,shape,data):
      scan===undefined?
        open().prepare('UPDATE charts SET body=?,rev=rev+1 WHERE id=? AND rev=?').run(body,id,rev):
        open().prepare('UPDATE charts SET body=?,rev=rev+1,shape=?,volume=? WHERE id=? AND rev=?').run(body,shape,data,id,rev)
    ok(changed.changes===1,'Chart changed elsewhere. Reopen the patient before saving.')
    return rev+1
  }}
}
module.exports={patientStore}
