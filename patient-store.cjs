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
function scanShape(scan){
  inspectScan(scan)
  const {dims,spacing,axisLabels,frame}=scan
  let metadata
  if(frame?.issue){
    ok(typeof frame.issue==='string'&&frame.issue.length<160)
    metadata={issue:frame.issue}
  }else if(frame){
    ok(['qform','sform','sform + qform'].includes(frame.form)&&Number.isInteger(frame.code)&&frame.code>=1&&frame.code<=5&&
      Array.isArray(frame.mm)&&frame.mm.length===12&&frame.mm.every(Number.isFinite),'Invalid NIfTI frame.')
    metadata={form:frame.form,code:frame.code,mm:frame.mm}
  }
  return JSON.stringify({dims,spacing,axisLabels,frame:metadata})
}
function patientStore(folder,base,library){
  let db,catalog
  function open(){
    if(!db){
      db=new DatabaseSync(path.join(folder,'research-charts.sqlite'))
      db.exec('PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS charts(id TEXT PRIMARY KEY,rev INTEGER,body TEXT,shape TEXT,volume BLOB)')
      db.exec('CREATE TABLE IF NOT EXISTS scan_series (chart TEXT,series TEXT,label TEXT,shape TEXT,volume BLOB,PRIMARY KEY(chart,series))')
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
  return {close(){db?.close();db=null},request(op,{id,record,rev,scan,series,label}={}){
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
      if(!row)return null
      const images=open().prepare('SELECT series,label FROM scan_series WHERE chart=? ORDER BY rowid').all(id)
      return {record:JSON.parse(row.body),rev:row.rev,scan:row.volume?{...JSON.parse(row.shape),data:row.volume}:null,images}
    }
    if(op==='series'){
      ok(typeof series==='string')
      const row=open().prepare('SELECT shape,volume FROM scan_series WHERE chart=? AND series=?').get(id,series)
      ok(row,'Scan is unavailable for this chart.')
      return {...JSON.parse(row.shape),data:row.volume}
    }
    if(op==='addSeries'){
      const shape=scanShape(scan)
      ok(Number.isSafeInteger(rev)&&rev>0&&typeof label==='string'&&label.trim()&&label.length<=48,'Enter a short series label.')
      const key=require('node:crypto').randomUUID()
      const db=open()
      db.exec('BEGIN IMMEDIATE')
      try{
        const changed=db.prepare('UPDATE charts SET rev=rev+1 WHERE id=? AND rev=? AND volume IS NOT NULL').run(id,rev)
        ok(changed.changes===1,'Reference missing or chart changed. Reopen the patient.')
        const rows=db.prepare('SELECT label FROM scan_series WHERE chart=?').all(id)
        ok(rows.length<7,'Use up to eight scans per chart.')
        const name=label.trim().toLowerCase()
        ok(name!=='reference'&&!rows.some(r=>r.label.toLowerCase()===name),'Use a unique label for each series.')
        db.prepare('INSERT INTO scan_series VALUES(?,?,?,?,?)').run(id,key,label.trim(),shape,scan.data)
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      return {rev:rev+1,series:key,label:label.trim()}
    }
    ok(op==='save'&&Number.isSafeInteger(rev)&&rev>=0&&record?.id===id&&typeof record.code==='string'&&
      record.code.trim().length&&record.code.length<=100&&['sites','labs','pins'].every(k=>Array.isArray(record[k])))
    const body=JSON.stringify(record)
    ok(Buffer.byteLength(body)<24_000_000,'Chart exceeds 24 MB before scan data.')
    let shape=null,data=null
    if(scan){
      shape=scanShape(scan)
      data=scan.data
    }
    if(rev&&scan!==undefined)ok(!open().prepare('SELECT 1 FROM charts WHERE id=? AND volume IS NOT NULL').get(id),
      'The original reference scan is preserved. Add a comparison series instead.')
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
