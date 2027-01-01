// Run with electron assay-series-proof.cjs. Temporary profile and synthetic rows only.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os')
const fs=require('node:fs'),{pathToFileURL}=require('node:url')
const {execFileSync}=require('node:child_process')
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ps-assay-'))
app.setPath('userData',profile)
app.disableHardwareAcceleration()
const worker=`import sys,json,importlib
sys.path.insert(0,sys.argv[1])
print(json.dumps(importlib.import_module(sys.argv[2]).handle(json.load(sys.stdin))))`
const python=process.env.PS_ASSAY_PYTHON||path.join(__dirname,'..','.dockenv','Scripts','python.exe')
function chemistry(module,request){
  return JSON.parse(execFileSync(python,['-I','-B','-X','utf8','-c',worker,path.join(__dirname,'compute-engine'),module],{
    input:JSON.stringify(request),windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:12000000}))
}
function scheduler(query='c1ccccc1'){
  const script=[
    "import sys,json,tempfile,io,contextlib",
    "from pathlib import Path",
    "sys.path.insert(0,sys.argv[1])",
    "import studio_series as s",
    "with tempfile.TemporaryDirectory() as t:",
    " d=Path(t)",
    " f=d/'input.csv'",
    " f.write_text('id,smiles\\nX,Cc1ccccc1\\nY,CCO\\nZ,CCC\\n')",
    " with contextlib.redirect_stdout(io.StringIO()):",
    "  s.run(s.KIND,dict(file=str(f),mode='substructure',query=sys.argv[2]),d/'out')",
    " print(json.dumps([dict(text=(d/'out'/name).read_bytes().decode('utf8'),ext=Path(name).suffix) for name in ['summary.json','results.csv']]))"
  ].join('\n')
  return JSON.parse(execFileSync(python,['-I','-B','-X','utf8','-c',script,path.join(__dirname,'compute-engine'),query],{
    windowsHide:true,encoding:'utf8',timeout:60000}))
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1280,height:810,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
  win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  const file=path.join(profile,'sample.html')
  fs.writeFileSync(file,'<!doctype html><html><head><meta charset="utf-8"><base href="'+pathToFileURL(__dirname+path.sep).href+'"><link rel="stylesheet" href="ui.css"><link rel="stylesheet" href="series.css"><link rel="stylesheet" href="menu-help.css"><link rel="stylesheet" href="contextual-help.css"></head><body></body></html>')
  const run=script=>win.webContents.executeJavaScript(script)
  await win.loadFile(file)
  await run("import('./contextual-help.js').then(mod=>{mod.mountContextualHelp(document)})")
  const until=async cond=>{
    for(let i=0;i<90;i++){
      if(await run(cond))return
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    throw Error(cond+' '+await run('document.body.innerText.slice(-920)'))
  }
  await run("(async()=>{const {openAssaySeries}=await import('./assay-series.js');window.saves={};window.params=null;window.call=data=>new Promise(done=>{window.params=data;window.resume=done});window.panel=openAssaySeries({request:call,groups:call,load:async()=>window.files?.shift()||({ext:'.json',text:saves['assay-review.json']}),save:async(f,s)=>{saves[f]=s}});window.tab=name=>[...document.querySelectorAll('.asTabs button')].find(b=>b.textContent===name).click();asSplitExample.click()})()")
  async function supply(module){
    await until('!!params')
    const p=await run('params')
    assert.ok(p.records.every(r=>!Object.hasOwn(r,'target')&&!Object.hasOwn(r,'score')&&!Object.hasOwn(r,'source')))
    await run('params=null;resume('+JSON.stringify(chemistry(module,p))+')')
  }
  const capture=async name=>{
    await run("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
    await new Promise(resolve=>setTimeout(resolve,180))
    assert.ok(await run("panel.clientWidth===panel.scrollWidth&&panel.clientHeight===panel.scrollHeight"))
    if(process.env.PS_ASSAY_CAPTURE){
      const directory=path.resolve(process.env.PS_ASSAY_CAPTURE)
      fs.mkdirSync(directory,{recursive:true})
      fs.writeFileSync(path.join(directory,'assay-'+name+'.png'),(await win.webContents.capturePage()).toPNG())
    }
  }
  await supply('studio_series')
  await until("document.querySelector('#asSplitApply')&&!asSplitApply.disabled")
  assert.ok(await run("asSplitPreview.innerText.includes('4 of 16')&&!panel.innerText.includes('BEDROC')&&!panel.innerText.includes('0.91')&&!panel.querySelector('.asDetail img')"))
  const legend=async()=>assert.equal(await run("['train','test','omitted'].every(k=>{const q='[data-split='+k+']',color=getComputedStyle(document.querySelector('.asSplitBar>i'+q)).backgroundColor;return color!=='rgba(0, 0, 0, 0)'&&color===getComputedStyle(document.querySelector('.asSplitCounts>span'+q),'::before').backgroundColor})"),true)
  await legend()
  await capture('plan')
  win.setContentSize(780,700)
  await capture('plan-compact')
  await legend()
  win.setContentSize(1280,810)
  await run("asSplitSeed.value='-2';asSplitSeed.dispatchEvent(new Event('input'))")
  assert.ok(await run("asSplitApply.disabled"))
  await run("asSplitSeed.value=9;asSplitSeed.dispatchEvent(new Event('input'));asSplitApply.click()")
  await until("panel.innerText.includes('0.875')&&!!document.getElementById('asSplitCSV')")
  await capture('grouped')
  await run("asSplitCSV.click();tab('Share');asPreview.click()")
  await until("!asSave.hidden&&document.getElementById('asPreviewInventory')")
  await run("asSave.click()")
  const assigned=await run("JSON.parse(saves['assay-review.json']).payload")
  assert.equal(assigned.splitPlan.seed,9)
  assert.equal(assigned.review.metrics.auc,.875)
  assert.ok(assigned.molecules.every(m=>m.bits.length>0))
  assert.equal(assigned.review.rows.filter(r=>r.ranked).length,4)
  assert.equal(await run("saves['assay-split.csv'].trim().split('\\n').length"),17)
  await run("asOpen.click()")
  await until("asStatus.innerText.includes('Checksum verified')")
  await run("tab('Share')")
  await until("!!document.getElementById('asReviewInventory')")
  await capture('inventory')
  await run("tab('Screening');asSplitUndo.click()")
  await until("!document.getElementById('asSplitUndo')&&asStatus.innerText.includes('restored')")
  await run("asExample.click()")
  await supply('studio_series')
  await until("asSummary.textContent.includes('6 structures')")
  assert.ok(await run("document.body.innerText.includes('Ambiguous ID')&&document.body.innerText.includes('Qualified value')"))
  await run("tab('Screening');asSplitToggle.click()")
  assert.ok(await run("asSplitApply.disabled&&asSplitPreview.innerText.includes('connected')"))
  await legend()
  assert.ok(await run("document.querySelector('.asSplitBar>i[data-split=omitted]').offsetWidth>0"))
  await run("asSplitCancel.click();tab('Measurements')")
  await capture('data')
  await run("tab('Properties');document.querySelector('.asPlot button:last-child').click()")
  await until("saves['assay-property.png']?.startsWith('data:image/png;base64,iVBOR')")
  await run("tab('Similarity');document.querySelector('.asCell').focus();document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
  assert.ok(await run("document.activeElement===document.querySelectorAll('.asCell')[1]"))
  await run("document.activeElement.click()")
  await supply('studio_series')
  await until("document.body.innerText.includes('nonadditive')")
  await run("document.querySelector('.asDetail .asPlot button:last-child').click()")
  await until("saves['atom-contributions.png']?.startsWith('data:image/png;base64,iVBOR')")
  await capture('atoms')
  await run("tab('Matched pairs');asCompare.click()")
  await supply('studio_rgroups')
  await until("document.querySelectorAll('.asMember img').length===2")
  await capture('groups')
  await run("tab('Screening')")
  assert.ok(await run("document.body.innerText.includes('BEDROC')"))
  await capture('ranking')
  await run("window.files="+JSON.stringify(scheduler())+";tab('Share');window.press=t=>[...panel.querySelectorAll('button')].find(b=>b.textContent===t).click();press('Choose summary.json…')")
  await until("[...panel.querySelectorAll('button')].some(b=>!b.hidden&&b.textContent==='Choose results.csv…')")
  await run("press('Choose results.csv…')")
  await until("asStatus.textContent.includes('Verified results checksum')")
  await run("asPatterns.click();asPreview.click()")
  await until("!asSave.hidden")
  const other=scheduler('Cc')
  const attachOther=async()=>{
    await run("window.files="+JSON.stringify(other)+";asSearchSummary.click()")
    await until("!asSearchResults.hidden&&!asSearchResults.disabled")
    await run('asSearchResults.click()')
  }
  await attachOther()
  await until("document.querySelectorAll('.asSearchItem').length===2")
  assert.ok(await run("asSave.hidden&&!asPatterns.checked&&!document.getElementById('asPreviewInventory')"))
  await run("document.querySelector('.asSearchReport[data-search-index=\"2\"]>summary').click();asSearchHistory.scrollIntoView()")
  await capture('search-history')
  win.setSize(780,700)
  await capture('search-compact')
  win.setSize(1280,810)
  await attachOther()
  await until("asStatus.textContent.includes('already linked')")
  assert.equal(await run("document.querySelectorAll('.asSearchItem').length"),2)
  await run("asCoordinates.click();asPreview.click()")
  await until("!asSave.hidden")
  await run("asSave.click();asCSV.click();[...panel.querySelectorAll('button')].find(b=>b.textContent==='Included structures SDF').click()")
  await until("!!saves['assay-structures.sdf']&&saves['assay-measurements.csv'].includes('Ambiguous ID')")
  const reviewer=new BrowserWindow({width:1024,height:760,show:false,webPreferences:{
    sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'assay-independent-reviewer'
  }})
  reviewer.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  await reviewer.loadFile(file)
  const portable=await run("saves['assay-review.json']")
  assert.doesNotMatch(portable,/plate 4|buffer X|private|XYZ|T1-R/)
  const {payload}=JSON.parse(portable)
  assert.equal(payload.review.history.length,2)
  assert.equal(payload.search.settings.query,undefined)
  assert.equal(payload.additionalSearches[0].settings.query,undefined)
  assert.notEqual(payload.review.history[0].summary,payload.review.history[1].summary)
  const second=await reviewer.webContents.executeJavaScript(`(async()=>{
    const {openAssaySeries}=await import('./assay-series.js')
    const panel=openAssaySeries({load:async()=>({ext:'.json',text:${JSON.stringify(portable)}})})
    await asOpen.onclick()
    const status=asStatus.innerText
    const rows=panel.innerText
    const tab=name=>[...panel.querySelectorAll('.asTabs button')].find(b=>b.textContent===name).click()
    tab('Properties')
    const points=panel.querySelectorAll('circle').length
    tab('Screening')
    const screen=panel.innerText
    tab('Share')
    const searches=panel.querySelectorAll('.asSearchItem').length
    panel.querySelector('.asRemoveSearch').click()
    await asPreview.onclick()
    return {status,rows,points,screen,searches,remaining:panel.querySelectorAll('.asSearchItem').length,
      preview:asPreviewInventory.innerText}
  })()`)
  assert.match(second.status,/Checksum verified/)
  assert.match(second.rows,/Ambiguous ID/)
  assert.match(second.rows,/Qualified value/)
  assert.equal(second.points,6)
  assert.equal(second.searches,2)
  assert.equal(second.remaining,1)
  assert.match(second.preview,/Linked search parameters/)
  assert.match(second.screen,/0\.94444/)
  reviewer.destroy()
  await run("asOpen.click()")
  await until("asStatus.textContent.includes('Checksum verified')")
  assert.ok(await run("document.body.innerText.includes('Ambiguous ID')&&asSummary.textContent.includes('6 structures')"))
  await run("tab('Share');asVerify.click()")
  await supply('studio_series')
  await until("asStatus.textContent.includes('All structures and calculated values match')") 
  await run("tab('Measurements')")
  win.setSize(780,700)
  await capture('compact')
  await run("asClose.click()")
  await until("!document.getElementById('assaySeries')")
  await run(`(async()=>{
    const {makeProject,change}=await import('./project.js')
    const {parseSDF}=await import('./ligand.js')
    const {seriesWorkspace,seriesSources}=await import('./series-workspace.js')
    const doc=makeProject({kind:'sequence',sequence:'PEPTIDE',shape:'extended'},{name:'Probe'})
    const records=parseSDF(saves['assay-structures.sdf']).slice(0,2)
    for(const r of records)change(doc,{action:'ligand',mol:r.mol,fields:r.fields,name:'Probe'})
    const links=seriesSources([doc],doc)
    const rows=['id,target,endpoint,value,unit,condition',...links.records.map((r,i)=>r.id+',T,Ki,'+(i+1)+',nM,buffer')]
    window.want=doc.model.residues[links.targets.get(links.records[0].id).site].atoms[1]
    const act=(key,p)=>{if(key==='options'&&Number.isInteger(p.atom))window.found=p.atom}
    const io={open:async()=>({ext:'.csv',text:rows.join('\\n')}),compute:(_,job)=>call(job.params)}
    await seriesWorkspace({docs:[doc],current:()=>doc,act,io,render:()=>{},host:document.body,view:{release:()=>{}},initial:{assays:true}})
    asLink.click()
    asPlanFirst.click()
    asOpen.click()
  })()`)
  await supply('studio_series')
  await until("document.getElementById('asSplitCancel')&&asSplitApply.disabled")
  await run("asSplitCancel.click();tab('Measurements')")
  await until("document.body.innerText.includes('Locate in Designer')")
  await run("tab('Similarity');document.querySelectorAll('.asCell')[1].click()")
  await supply('studio_series')
  await until("document.querySelectorAll('[title=\"Select this atom in Designer\"]').length>=2")
  await run("document.querySelectorAll('[title=\"Select this atom in Designer\"]')[1].click()")
  await until("window.found===want")
  console.log('Passed synthetic assay series, RDKit, contribution map, matched pairs, two Scheduler tasks, duplicate rejection, selective removal, PNG, SDF, atom navigation and offline replay.')
  win.destroy()
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
