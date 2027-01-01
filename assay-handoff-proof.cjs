// Run with the main application's --proof profile. Never load a real project or contact a provider.
const path=require('node:path')
const fs=require('node:fs/promises')
const {dialog}=require('electron')

module.exports=async({win,run,idClick,capture,wait,assert,recovery,saved})=>{
  assert.equal(process.env.PEPTIDE_STUDIO_OFFLINE,'1')
  win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  win.setContentSize(1366,768)
  const until=async query=>{
    for(let i=0;i<90;i++){
      if(await run('!!('+query+')'))return
      await wait(80)
    }
    await capture('ws47-handoff-error')
    throw Error(query+' '+await run('document.body.innerText.slice(-570)'))
  }
  const press=selector=>run("document.querySelector("+JSON.stringify(selector)+").click()")
  const folder=path.join(__dirname,'examples','assay-review')
  const json=(await fs.readdir(folder)).filter(name=>name.endsWith('.json'))
  const inputs=[]
  for(const file of json){
    const full=path.join(folder,file)
    const {payload}=JSON.parse(await fs.readFile(full,'utf8'))
    if(payload?.synthetic)inputs.push({file:full,split:!!payload.splitPlan})
  }
  assert.equal(inputs.length,2)
  let filename
  dialog.showOpenDialog=async()=>({filePaths:[filename],canceled:false})
  // A toolbar refit deliberately dismisses open menus. Wait for the resize
  // observer and its animation frame before opening Compare.
  await until('innerWidth===1366&&innerHeight===768')
  await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))')
  await press('[data-suite-menu=file]')
  await until('suiteActions.querySelector("[data-suite-action=roadmap]")')
  await press('[data-suite-action=roadmap]')
  await until("document.querySelector('#suiteRoadmap:modal #suiteTour')")
  await run("suiteSearch.value='K50';suiteSearch.dispatchEvent(new Event('input'));suiteTour.click()")
  await until("suiteItems.innerText.includes('Compare two antibodies')&&suiteItems.innerText.includes('Open offline example')")
  assert.equal(await run("document.querySelector('.suiteControls').offsetWidth"),0)
  await capture('ws42-tour')
  await idClick('suiteTour')
  await until("suiteItems.innerText.includes('K50')&&suiteSearch.value==='K50'")
  await idClick('suiteClose')
  await press('[data-suite-menu=compare]')
  await until('suiteActions.querySelector("[data-suite-action=assaySeries]")')
  await press('[data-help-command=assaySeries]')
  await until("suiteActions.innerText.includes('Grouped split')")
  await press('[data-suite-action=assaySeries]')
  await until("document.querySelector('#assaySeries:modal [data-context-help=assaySeries]')")
  await press('[data-context-help=assaySeries]')
  await until("document.getElementById('contextGuide')?.innerText.includes('Grouped split')")
  await press('#contextGuide button')
  const tab=name=>run("[...document.querySelectorAll('.asTabs button')].find(b=>b.textContent==='"+name+"').click()")
  await idClick('asOfflineExample')
  await until("asStatus.textContent.includes('Checksum verified')&&asSummary.textContent.includes('6 structures')")
  await capture('ws42-saved-example')
  for(const item of inputs.sort((a,b)=>a.split-b.split)){
    filename=item.file
    await run("asStatus.textContent='';asOpen.click()")
    await until("asStatus.innerText.includes('Checksum verified')")
    if(!item.split){
      await until("assaySeries.innerText.includes('Ambiguous ID')&&assaySeries.innerText.includes('Qualified value')")
      await tab('Properties')
      assert.equal(await run("assaySeries.querySelectorAll('circle').length"),6)
    }
    await tab('Screening')
    await until("assaySeries.innerText.includes('"+(item.split?'0.875':'0.94444')+"')")
    if(item.split){
      await press('#asSplitAudit summary')
      await capture('ws47-handoff')
    }
    await tab('Share')
    await until("document.querySelector('#asReviewInventory')?.innerText.includes('Fingerprint check')")
    await idClick('asPreview')
    await until("!asSave.hidden&&document.querySelector('#asPreviewInventory')")
    await idClick('asSave')
    let output
    for(let i=0;i<50;i++){
      if(saved()&&path.dirname(saved())===path.dirname(recovery)){
        try{output=JSON.parse(await fs.readFile(saved(),'utf8'))}catch{}
        if(!!output?.payload?.splitPlan===item.split&&output)break
      }
      await wait(90)
    }
    assert.equal(!!output?.payload?.splitPlan,item.split)
    assert.equal(output?.payload.review.metrics.auc,item.split ? .875 : 17/18)
    assert.ok(output.payload.molecules.every(m=>!m.sdf))
  }
  await idClick('asClose')
  await until("!document.getElementById('assaySeries')")
  await idClick('hmToggle')
  await idClick('hmAgent')
  await run("hmInput.value='Open assay series';hmInput.dispatchEvent(new Event('input'));hmSend.click();true")
  await until("!hmSend.hidden&&hmLog.querySelector('button[data-command=assaySeries]')")
  assert.equal(await run("!!document.getElementById('assaySeries')"),false)
  await press("#hmLog button[data-command=assaySeries]")
  await until("document.querySelector('#assaySeries:modal')")
  assert.ok(await run("!document.querySelector('#asSummary')"))
  await idClick('asClose')
  console.log('ASSAY_HANDOFF_OK Compare menu and inline help, two bundled reports offline, plots, checksums, save with coordinates omitted and agent review.')
}
