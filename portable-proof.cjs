const fs=require('node:fs/promises')

module.exports=async({win,run,action,idClick,capture,wait,assert,saved,deliver})=>{
  const ready=async expression=>{
    for(let i=0;i<140;i++){
      if(await run(expression))return
      await wait(80)
    }
    throw Error(expression+' · '+await run('document.querySelector("#portableStatus")?.innerText||document.body.innerText.slice(-350)'))
  }
  const fit=async()=>{
    await wait(140)
    const sizes=await run('[portableCheck,portableMain,portableChoices,portableReview,portableInfo,portableActions].map(n=>[n.id,n.scrollWidth-n.clientWidth])')
    assert.ok(sizes.every(([,gap])=>gap<=1),JSON.stringify(sizes))
  }
  const key=async(key,mods={})=>{
    for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:key.toUpperCase().length===1?key.toUpperCase():key,modifiers:mods.altKey?['alt']:[]})
    await wait(110)
  }
  win.setContentSize(1320,830)
  await action('new',{name:'Synthetic helix',sequence:'ACDEFGH',shape:'helix'})
  await run(String.raw`(async()=>{
    const doc=proof.current()
    const {change}=await import('./project.js')
    const {exampleRegions,voxels,identity}=await import('./scaffold-model.js')
    const {createLink}=await import('./observation-link.js')
    const {candidates}=await import('./reference-map.js')
    change(doc,{action:'mutate',ri:3,letter:'K',rotamer:0})
    doc.options.selected=1
    const ref={version:1,projectId:crypto.randomUUID(),observationId:crypto.randomUUID(),referenceId:crypto.randomUUID(),
      accession:'SYN-1',isoform:'synthetic',sequence:'ACDKFGH',position:2,residue:'C'}
    doc.observation=await createLink(doc,ref,candidates(doc.model,ref)[0])
    doc.sketch={[await identity(doc.model)]:{grid:1,regions:exampleRegions(voxels(doc.model,1)),seed:17}}
    return true
  })()`)
  if(deliver){
    await deliver(['--investigator'])
    await ready("!!document.getElementById('pcPortable')&&!pcBody.inert")
    await idClick('pcData')
    await idClick('pcPortable')
  }else await action('portableCheck')
  await ready("!!document.querySelector('#portableCheck[open]')&&!portableSave.disabled")
  assert.equal(await run('document.activeElement.id'),'portableOpen')
  assert.equal(await run('portableOptions.querySelectorAll("input:checked").length'),0)
  const privacy=await run("import('./agent-controls.js').then(m=>m.createAgentControls(document,()=>true).snapshot())")
  assert.deepEqual(privacy.controls,[])
  for(const k of ['Source','Sketch','Site','Observation']){
    await key('Tab')
    assert.equal(await run('document.activeElement.id'),'portable'+k)
    await key('Space')
    assert.equal(await run('document.activeElement.checked'),true)
  }
  await fit()
  await key('s',{altKey:true})
  await ready('portableStatus.textContent.startsWith("Saved.")')
  assert.match(saved(),/\.pscheck$/)
  const bytes=await fs.readFile(saved(),'utf8'),data=JSON.parse(bytes)
  assert.ok(!bytes.includes('Synthetic helix'))
  assert.equal(data.report.results.length,12)
  await key('o',{altKey:true})
  await ready('!portableRestore.hidden&&document.activeElement===portableRestore')
  await fit()
  assert.match(await run('portableDetails.innerText'),/12 reproduced/)
  await capture('portable-check')
  win.webContents.setZoomFactor(1.5)
  await wait(260)
  await fit()
  await key('o',{altKey:true})
  await ready('!portableRestore.hidden&&document.activeElement===portableRestore')
  await fit()
  await capture('portable-check-large')
  const n=await run('proof.docs.length')
  await key('Space')
  await ready('!document.querySelector("#portableCheck")&&proof.docs.length==='+String(n+1))
  assert.equal(await run('proof.current().cursor'),1)
  assert.equal(await run('proof.current().options.selected'),1)
  assert.ok(await run('proof.current().dirty&&!proof.current().token'))
  assert.ok(await run("import('./observation-link.js').then(async m=>!!(await m.verifyLink(proof.current(),proof.current().observation)))"))
  await action('portableCheck')
  await ready('!!document.querySelector("#portableCheck[open]")&&!portableSave.disabled')
  data.report.results[0].blocks++
  await fs.writeFile(saved(),JSON.stringify(data),'utf8')
  await key('o',{altKey:true})
  await ready('portableStatus.classList.contains("portableError")')
  assert.ok(await run('portableRestore.hidden'))
  assert.equal(await run('proof.docs.length'),n+1)
  await fs.writeFile(saved(),bytes,'utf8')
  await idClick('portableDone')
  await ready('!document.getElementById("portableCheck")')
  // The fixture is from a separate CPU run on this synthetic revision.
  // The scheduler lookup is local to the proof and never reads the live queue.
  await run(String.raw`(async()=>{
    const doc=proof.current()
    const {openPortable}=await import('./portable-check.js')
    const job={kind:'relax',settings:{ri:1},revision:1,state:'Complete',id:'3'.repeat(32),message:'PRIVATE',
      payload:{engine:'OpenMM',version:'8.6.1',before:644.2593857877883,after:639.8423951137811,
        positions:{CB:[-0.39874849096763637,4.333363929131662,-2.0642876107761925],
          SG:[-0.344109232159454,3.346162854402218,-3.594232048772754]}}}
    const {toPDB}=await import('./model.js')
    const {hashText}=await import('./observation-link.js')
    job.digest=await hashText(toPDB(doc.model))
    const io={open:studio.open,write:studio.write,scheduler:async(action,params)=>{
      if(action==='history')return [{...job,settings:{ri:0},id:'4'.repeat(32)},job]
      if(action==='status'&&params.taskId===job.id&&params.settings.ri===1)return job
      throw Error('Unexpected Scheduler operation')
    }}
    await openPortable({io,current:proof.current,add:()=>{throw Error('Unexpected restore')}})
    return true
  })()`)
  await ready('!!document.querySelector("#portableCheck[open]")&&!portableSave.disabled')
  await key('Tab')
  await key('Space')
  for(let i=0;i<4;i++)await key('Tab')
  assert.equal(await run('document.activeElement.id'),'portableArchive')
  await key('Space')
  await ready('document.activeElement===portableJob&&portableJob.options.length===1')
  await key('s',{altKey:true})
  await ready('portableStatus.textContent.startsWith("Saved.")')
  const archive=await fs.readFile(saved(),'utf8')
  assert.equal(JSON.parse(archive).archive.kind,'relax')
  assert.ok(!archive.includes('PRIVATE'))
  await key('o',{altKey:true})
  await ready('!portableRestore.hidden&&document.activeElement===portableRestore')
  await fit()
  assert.match(await run('portableDetails.innerText'),/639\.84 kJ\/mol/)
  await wait(1250)
  await capture('portable-relaxation')
  await key('Escape')
  win.webContents.setZoomFactor(1)
  console.log('PORTABLE_PROJECT_OK')
}
