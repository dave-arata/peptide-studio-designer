// Run with electron sketch-motion-proof.cjs. No live profile or campaign.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os')
const fs=require('node:fs'),{pathToFileURL}=require('node:url')
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ps-motion-'))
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
    const {sketchMotionFixture}=await import('./sketch-motion-fixture.js')
    window.testIO=await sketchMotionFixture(doc)
    openPeptideReview({doc,io:testIO,docs:[doc,parent],current:()=>doc,
      visit:(_,indices)=>{window.visited=indices},
      save:async(name,text)=>{if(name.endsWith('.csv'))window.exported=text;else window.saved=JSON.parse(text);return true}})
    prSketchMotion.click()
  })()`)
  const until=async condition=>{
    for(let i=0;i<150;i++){
      if(await run(condition))return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    throw Error(condition+'  '+await run('prBody.innerText.slice(0,500)'))
  }
  await until("!!document.querySelector('#prMotionCompare:enabled')")
  await run('prMotionCompare.click()')
  await until("document.querySelectorAll('#prMotionResults tbody tr').length===6")
  await run('prMotionJSON.click();prMotionCSV.click()')
  assert.ok(await run("saved.sites.length===6&&saved.current.runs.length===2&&saved.start.revision===0&&saved.current.revision===1&&exported.trimEnd().split('\\n').length===25"))
  assert.ok(await run("prMotionResults.querySelector('.prList').scrollWidth<=prMotionResults.clientWidth"))
  await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const capture=path.join(__dirname,'preview','ws39-motion.png')
  fs.mkdirSync(path.dirname(capture),{recursive:true})
  fs.writeFileSync(capture,(await win.webContents.capturePage()).toPNG())
  await run("prMotionStart.dispatchEvent(new Event('change'));testIO.records[1].result.rmsf.mean[0]+=1;prMotionCompare.click()")
  await until("prMotionStatus.innerText.includes('disagree')")
  assert.ok(await run('!prMotionResults.childElementCount'))
  await run("prMotionViewStart.click()")
  await until("document.querySelectorAll('#prMotionResults tbody tr').length===6")
  assert.equal(await run("document.querySelectorAll('#prMotionResults tbody button').length"),0)
  assert.ok(await run("testIO.calls.every(([,p])=>!['submit','pair'].includes(p.action))"))
  await run("testIO.records[1].result.rmsf.mean[0]-=1;prMotionViewCurrent.click()")
  await until("document.querySelectorAll('#prMotionResults tbody button').length===6")
  await run("document.querySelector('#prMotionResults tbody button').click()")
  assert.ok(await run("visited[0]===0"))
  console.log('Motion comparison, exports, inconsistent summaries, revision mapping and 3D navigation passed.',capture)
  win.destroy()
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
