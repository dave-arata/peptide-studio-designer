// Run with electron sketch-comparison-proof.cjs. No live profile or campaign.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os')
const fs=require('node:fs'),{pathToFileURL}=require('node:url')
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ps-compare-'))
app.setPath('userData',profile)
app.disableHardwareAcceleration()
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1280,height:830,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
  win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  const folder=pathToFileURL(__dirname+path.sep).href
  const file=path.join(profile,'sample.html')
  fs.writeFileSync(file,'<!doctype html><html><head><meta charset="utf-8"><base href="'+folder+'"><link rel="stylesheet" href="ui.css"><link rel="stylesheet" href="peptide-review.css"></head><body></body></html>')
  const run=script=>win.webContents.executeJavaScript(script)
  await win.loadFile(file)
  await run(`(async()=>{
    const {makeProject,change}=await import('./project.js')
    const {identity}=await import('./scaffold-model.js')
    const {buildPeptide,toPDB}=await import('./model.js')
    const {openPeptideReview}=await import('./peptide-review.js')
    const parent=makeProject({kind:'sequence',sequence:'STY'})
    const key=await identity(parent.model)
    const doc=makeProject({kind:'pdb',text:toPDB(buildPeptide('AYFKGS'))},{name:'Example scaffold'})
    doc.layers={entries:[{entryId:parent.entryId}]}
    doc.sketch={[key]:{grid:.5,seed:23,regions:[
      {kind:'flexible',min:[0,0,0],size:[2,2,2]},
      {kind:'avoid',min:[-2,-2,-2],size:[1,1,1]},
      {kind:'donor',min:[0,2,3],size:[3,2,5]}
    ]}}
    doc.properties={'Scaffold reference SHA256':key,'Scaffold peptide SHA256':await identity(doc.model),'Draft sequence':'AYFKGS'}
    change(doc,{action:'torsion',ri:2,kind:'phi',degrees:-80})
    window.clicks=0
    openPeptideReview({doc,docs:[doc,parent],current:()=>doc,
      campaign:()=>{window.clicks++;return new Promise(resolve=>window.finish=resolve)},
      save:async(_,text)=>{window.saved=JSON.parse(text);return true}})
    prGeometry.click()
  })()`)
  for(let i=0;i<100&&!await run('!!document.getElementById("prCompareSave")');i++)await new Promise(resolve=>setTimeout(resolve,20))
  assert.ok(await run("document.getElementById('prCompareSave')!==null"),await run('prBody.innerText.slice(0,500)'))
  await run("prCompareSave.click()")
  assert.ok(await run("saved.referenceMatched&&saved.startVerified&&saved.sites.length===6&&saved.rms>0"))
  await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const capture=path.join(profile,'review.png')
  fs.writeFileSync(capture,(await win.webContents.capturePage()).toPNG())
  await run('prTopology.click();prCampaign.click();prCampaign.click()')
  assert.equal(await run('clicks'),1)
  await run('finish(false)')
  assert.ok(await run('peptideReview.open&&!prCampaign.disabled'))
  await run('prCampaign.click();finish(true)')
  assert.ok(await run('!document.getElementById("peptideReview")?.open&&clicks===2'))
  console.log('Comparison, JSON, synthetic callback and double-click protection passed.',capture)
  win.destroy()
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
