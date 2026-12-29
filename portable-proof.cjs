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
  await ready('!document.getElementById("portableCheck")')
  // Exercise the selected rank handoff using a local synthetic result.
  const mol=(await fs.readFile(require('node:path').join(__dirname,'compute-engine','ethanol-test.sdf'),'utf8')).split('$$$$')[0]
  await run(String.raw`(async mol=>{
    const doc=proof.current()
    const {openPortable}=await import('./portable-check.js')
    const {measuredPose}=await import('./portable-pose.js')
    const {receptorPDB}=await import('./dock-model.js')
    const {parseSDF}=await import('./ligand.js')
    const {clashPairs}=measuredPose(receptorPDB(doc.model,['A']),parseSDF(mol)[0],[])
    const {openTool}=await import('./tools.js')
    const {toolAPI}=await import('./tool-api.js')
    const {importRecords}=await import('./dock-model.js')
    doc.docking=importRecords(doc.docking,mol).data
    const rescore='vinardo-fixed-v1'
    const id='8'.repeat(32),job={id,state:'Complete',settings:{seeds:[49],geometry:'keep',reference:false,
      rescore,modes:2,exhaustiveness:3,energy_range:4,center:[0,0,0],size:[22,22,22],
      name:'Ethanol · synthetic',ligand:mol,chains:['A']},engine:{rescore,score_method:'vina',clash_cutoff_A:2,
      geometry:'keep',conformer_seed:null,meeko:'0.9.0',rdkit:'2026.09.3',vina_sha256:'2'.repeat(64)},
      poses:[{seed:49,rank:1,score:-5.6789,mol,clashPairs,pdbqtSha256:'3'.repeat(64),vinardoScore:-2.1,vinardoRank:2,notes:'PRIVATE'},
        {seed:49,rank:2,score:-3.145,mol,clashPairs,pdbqtSha256:'4'.repeat(64),vinardoScore:-2.9,vinardoRank:1}]}
    const translated=mol.replace(/^(.{10})(.{20} [CO] )/gm,(_,x,rest)=>String((+x+5).toFixed(4)).padStart(10)+rest)
    const alt={...job,id:'9'.repeat(32),
      settings:{...job.settings,rescore:undefined,scoring:'vinardo',geometry:'generate',seeds:[426]},
      engine:{...job.engine,rescore:undefined,score_method:'vinardo',geometry:'generate',conformer_seed:734},
      poses:[{seed:426,rank:1,score:-2.304,mol:translated,notes:'PRIVATE',
        clashPairs:measuredPose(receptorPDB(doc.model,['A']),parseSDF(translated)[0],[]).clashPairs}]}
    const io={write:studio.write,open:studio.open,compute:async(name,req)=>{
      if(name==='docking'&&req.action==='result'&&req.job===id&&req.revision===doc.cursor)return job
      if(name==='docking'&&req.action==='result'&&req.job===alt.id&&req.revision===doc.cursor)return alt
      if(name==='docking'&&req.action==='list')return {jobs:[job,alt],devices:[{id:'local',name:'Local CPU'}]}
      throw Error('Unexpected Scheduler request')
    }}
    const api=toolAPI(doc,io,proof.current,()=>{})
    api.location=async()=>true
    api.showTool=(name,payload)=>{
      if(name!=='portableCheck')throw Error('Unexpected dialog')
      return openPortable({io,current:proof.current,add:copy=>window.posed=copy,...payload})
    }
    openTool('docking',doc,api)
    return true
  })(`+JSON.stringify(mol)+')')
  await ready('!!document.getElementById("dkTab4")')
  await idClick('dkTab4')
  await ready('!!document.querySelector("#dkPoses button")')
  assert.match(await run('dkPoses.innerText'),/Vinardo/)
  assert.match(await run('dkPoses.innerText'),/2 → 1/)
  await idClick('dkReuse')
  await ready('dkRescore.checked&&!dkRescore.disabled')
  await run('dkScoring.value="vinardo";dkScoring.dispatchEvent(new Event("change"))')
  await ready('!dkRescore.checked&&dkRescore.disabled')
  await idClick('dkTab4')
  await ready('!!document.querySelector("#dkPoses button")')
  await run('document.querySelectorAll("#dkPoses button")[1].click()')
  await idClick('dkPortablePose')
  await ready('!!document.querySelector("#portableRank")&&!portableSave.disabled&&portableRank.selectedIndex===1')
  await idClick('portableSource')
  await idClick('portableSite')
  await idClick('portableObservation')
  assert.match(await run('portableDetails.innerText'),/to the nearest ligand atom/)
  await key('s',{altKey:true})
  await ready('portableStatus.textContent.startsWith("Saved.")')
  const pose=await fs.readFile(saved(),'utf8')
  assert.equal(JSON.parse(pose).archive.result.rank,2)
  assert.equal(JSON.parse(pose).archive.result.vinardoRank,1)
  await idClick('portableAddPose')
  await ready('!portableTray.hidden&&!portableRank.disabled&&!portableSave.disabled')
  await run('portableDockJob.selectedIndex=1;portableDockJob.dispatchEvent(new Event("change",{bubbles:true}))')
  await ready('!portableAddPose.disabled&&!portableSave.disabled')
  await idClick('portableAddPose')
  await ready('!portableCSV.hidden&&!portableSave.disabled')
  assert.match(await run('portableDetails.innerText'),/Lost/)
  assert.match(await run('portableDetails.innerText'),/Preparation and search differences/)
  await fit()
  await capture('portable-comparison-large')
  win.setContentSize(1240,850)
  win.webContents.setZoomFactor(1)
  await wait(350)
  await fit()
  await capture('portable-comparison')
  await idClick('portableCSV')
  await ready('portableStatus.textContent.startsWith("Contact and")')
  const csv=await fs.readFile(saved(),'utf8')
  assert.match(csv,/Fixed Vinardo rank/)
  assert.match(csv,/Lost/)
  assert.match(csv,/Ligand atom \(heavy order\)/)
  assert.doesNotMatch(csv,/PRIVATE|ACDKFGH|SYN-1/)
  // Compare spatial moments. Electron may switch rasterizers between reads.
  const canvases=`Array.from(document.querySelectorAll(".pcLane canvas"),el=>{
    const pixels=el.getContext('2d').getImageData(0,0,el.width,el.height).data
    let n=0,x=0,y=0
    for(let i=0;i<pixels.length;i+=4){
      const alpha=pixels[i+3]/255
      x+=((i/4)%el.width)*alpha
      y+=Math.floor(i/4/el.width)*alpha
      n+=alpha
    }
    return [n,x/n,y/n]
  })`
  const distances=(a,b)=>a.map(([,x,y],i)=>Math.hypot(x-b[i][1],y-b[i][2]))
  const initial=await run(canvases)
  assert.equal(initial.length,2)
  assert.ok(initial.every(([n])=>n>1000))
  await run('document.querySelector(".pcLane canvas").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight"}))')
  assert.ok(distances(await run(canvases),initial).every(d=>d>.5))
  await run('document.querySelector(".pcAtoms button").click()')
  assert.match(await run('document.querySelector(".pcOverlayHint").innerText'),/Å/)
  await run('document.querySelector(".pcOverlayTools button[title^=Reset]").click()')
  assert.ok(distances(await run(canvases),initial).every(d=>d<2))
  await run('document.querySelector(".pcPoseStudy tbody button.pcLost").click()')
  assert.equal(await run('document.activeElement===document.querySelectorAll(".pcLane canvas")[1]'),true)
  const selectedSite=await run('pcSite.value')
  await run('pcReference.value="1";pcReference.dispatchEvent(new Event("change"))')
  await ready('!portableSave.disabled&&pcReference.value==="1"')
  assert.equal(await run('pcSite.value'),selectedSite)
  assert.match(await run('portableDetails.innerText'),/Change vs B/)
  assert.match(await run('portableStatus.textContent'),/same observation/)
  await fit()
  await key('s',{altKey:true})
  await ready('portableStatus.textContent.startsWith("Saved.")')
  const paired=await fs.readFile(saved(),'utf8')
  assert.equal(JSON.parse(paired).comparison.length,1)
  assert.equal(JSON.parse(paired).referencePose,JSON.parse(paired).comparison[0].reportSha256)
  assert.deepEqual(JSON.parse(paired).observation,JSON.parse(pose).observation)
  assert.deepEqual(JSON.parse(paired).witness,JSON.parse(pose).witness)
  assert.doesNotMatch(paired,/PRIVATE|5\.6789/)
  await idClick('portableReset')
  await key('o',{altKey:true})
  await ready('!portableCSV.hidden&&portableOptions.disabled&&!portableSave.disabled')
  assert.equal(await run('pcReference.value'),'1')
  await run('portableSelections.querySelector("button:nth-of-type(2)").click()')
  await ready('portableCSV.hidden&&portableSave.textContent.includes("(1)")&&!portableSave.disabled')
  await key('s',{altKey:true})
  await ready('portableStatus.textContent.startsWith("Saved.")')
  const reduced=await fs.readFile(saved(),'utf8')
  assert.equal(JSON.parse(reduced).comparison,undefined)
  assert.equal(JSON.parse(reduced).archive.id,'9'.repeat(32))
  assert.doesNotMatch(reduced,/PRIVATE|3\.145|5\.6789/)
  await idClick('portableReset')
  await key('o',{altKey:true})
  await ready('!portableAnother.hidden&&!portableAnother.disabled')
  await fs.writeFile(saved(),pose,'utf8')
  await idClick('portableAnother')
  await ready('!portableCSV.hidden&&!portableSave.disabled')
  assert.match(await run('portableDetails.innerText'),/Gained/)
  await idClick('portableReset')
  win.setContentSize(1320,830)
  win.webContents.setZoomFactor(1.5)
  await wait(250)

  assert.doesNotMatch(pose,/PRIVATE|5\.6789/)
  await key('o',{altKey:true})
  await ready('!portableRestore.hidden&&!portableView.hidden')
  assert.match(await run('portableDetails.innerText'),/Vinardo/)
  assert.match(await run('portableDetails.innerText'),/Site distance/)
  await fit()
  await capture('portable-pose-large')
  win.webContents.setZoomFactor(1)
  await wait(300)
  await fit()
  await capture('portable-pose')
  await idClick('portableView')
  await ready('window.posed?.history.at(-1)?.search?.rank===2')
  console.log('PORTABLE_PROJECT_OK')
}
