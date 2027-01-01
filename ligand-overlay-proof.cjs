// Run with electron ligand-overlay-proof.cjs. No profile, scheduler or network needed.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os')
const fs=require('node:fs'),{pathToFileURL}=require('node:url')
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ps-overlay-'))
app.setPath('userData',profile)
app.disableHardwareAcceleration()
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1280,height:830,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
  win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  const folder=pathToFileURL(__dirname+path.sep).href
  const file=path.join(profile,'sample.html')
  fs.writeFileSync(file,'<!doctype html><html><head><meta charset="utf-8"><base href="'+folder+'"><link rel="stylesheet" href="ui.css"><link rel="stylesheet" href="chem-editor.css"></head><body></body></html>')
  const run=script=>win.webContents.executeJavaScript(script)
  await win.loadFile(file)
  await run(`(async()=>{
    const {openChemEditor}=await import('./chem-editor.js')
    const {serializeScaffold}=await import('./scaffold-model.js')
    const sketch=JSON.parse(serializeScaffold({grid:.5,seed:22,regions:[
      {kind:'anchor',min:[-1,-1,-1],size:[2,2,2],tolerance:1,direction:'+Y'},
      {kind:'avoid',min:[1,-1,-1],size:[1,2,2]}
    ]},'reference'))
    const atoms=[[-1.5,0,0],[0,.75,0],[1.5,0,.5]].map(([x,y,z],i)=>({x,y,z,name:'A'+(i+1),element:i===2?'O':'C'}))
    const source3d={digest:'reference',ligand:'ligand',site:1,atoms,sketch,bonds:[[0,1],[1,2]]}
    openChemEditor({text:'CCO',title:'Overlay review',source3d,request:async()=>({
      atoms:atoms.map(({x,y,element})=>({x,y,symbol:element})),bonds:source3d.bonds.map(([begin,end])=>({begin,end,order:1})),
      molblock:'fixture',smiles:'CCO',formats:{smiles:'CCO'},is3D:true
    }),save:async(_,text)=>{window.saved=text;return true},load:async()=>({text:window.saved})})
  })()`)
  assert.ok(await run("!!ce3DGraph.querySelector('[data-region]')&&!!ceGraph.querySelector('[data-in-region]')"))
  await run("ceRegion.value='0';ceRegion.dispatchEvent(new Event('change'));ceNearest.click();ceMarks.open=true;ceCore.click()")
  assert.ok(await run("ceMarkSummary.textContent.includes('Source 2 · core')"))
  await run("ce3DGraph.dispatchEvent(new KeyboardEvent('keydown',{key:']',bubbles:true}));ceExit.click();ceSaveMarks.click()")
  assert.equal(await run("JSON.parse(saved).marks.length"),2)
  assert.ok(await run("!!ceGraph.querySelector('path')&&ceRegionDetail.textContent.includes('outside')"))
  const initial=await run("ce3DGraph.querySelector('path').getAttribute('d')")
  await run("ce3DGraph.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
  assert.notEqual(await run("ce3DGraph.querySelector('path').getAttribute('d')"),initial)
  await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  const capture=path.join(profile,'review.png')
  fs.writeFileSync(capture,(await win.webContents.capturePage()).toPNG())
  await run("ceRegion.value='all';ceRegion.dispatchEvent(new Event('change'));void 0")
  assert.equal(await run("ce3DGraph.querySelectorAll('[data-region]').length"),2)
  await run("ceRegion.value='';ceRegion.dispatchEvent(new Event('change'));ceUnmark.click()")
  assert.equal(await run("ce3DGraph.querySelectorAll('[data-region]').length"),0)
  await run("ceReadMarks.click()")
  assert.ok(await run("ceMarkSummary.textContent.includes('2 labels')&&ce3DGraph.querySelector('[data-region]')!==null"))
  assert.ok(await run("ce3D.scrollWidth<=ce3D.clientWidth&&ceGraph.getBoundingClientRect().right<=ce3D.getBoundingClientRect().left"))
  console.log('Linked source, region selection, keyboard rotation, saved notes and overlay layout passed.',capture)
  win.destroy()
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
