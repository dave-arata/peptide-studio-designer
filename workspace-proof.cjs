// Run in the disposable Electron test profile. Save and Open use proof.cjs's
// file dialogs. A linked inspection is a local fixture with no queue write.
module.exports=async({win,run,action,choose,idClick,capture,wait,assert})=>{
  const until=async expression=>{
    for(let n=0;n<100;n++){
      if(await run(expression))return
      await wait(100)
    }
    throw Error(expression+' · '+await run("document.querySelector('#ptbCount')?.textContent||document.querySelector('#layersStatus')?.textContent||document.body.innerText.slice(-250)"))
  }
  const key=async(keyCode,modifiers=[])=>{
    win.webContents.focus()
    for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode,modifiers})
    await wait(130)
  }
  const enter=async id=>{
    await run('document.getElementById('+JSON.stringify(id)+').focus()')
    await key('Space')
  }
  win.setContentSize(1410,902)
  await action('tab',1)
  await action('select',2)
  assert.equal(await run('proof.docs.length'),3)
  const original=await run(`(async()=>{
    const {createLink,attachInspection}=await import('./observation-link.js')
    const {candidates}=await import('./reference-map.js')
    const doc=proof.current()
    const sequence=doc.model.residues.filter(r=>!r.hetero).map(r=>r.letter).join('')
    const ref={version:1,projectId:crypto.randomUUID(),observationId:crypto.randomUUID(),referenceId:crypto.randomUUID(),
      accession:'TEST_1.2',isoform:'iso-1',sequence,position:3,residue:sequence[2]}
    const link=await createLink(doc,ref,candidates(doc.model,ref)[0])
    const {chain,number,icode}=link.site
    doc.observation=await attachInspection(doc,link,{id:'a'.repeat(32),digest:link.structureHash,kind:'inspect',revision:doc.cursor,
      settings:{site:[chain,number,icode].join(':'),radius:4}},4)
    return {ids:proof.docs.map(d=>d.entryId),checksum:doc.observation.checksum,
      coords:proof.docs.map(d=>d.model.atoms.map(a=>[a.x,a.y,a.z]))}
  })()`)
  const open=action('scaffold')
  await until("!!document.getElementById('scWorld')")
  await idClick('scExample')
  await choose('scPriority','optional')
  await choose('scTolerance','2')
  await choose('scDirection','+Y')
  await idClick('scDone')
  await open
  await idClick('projectTableButton')
  await until('!!document.getElementById("ptbImport")')
  await idClick('ptbImport')
  await run(`(()=>{
    const file=document.getElementById('ptbFile'),source=new DataTransfer()
    source.items.add(new File(['entry_id,Series,Score\\n'+proof.current().entryId+',Example,8.5'], 'fixture.csv',{type:'text/csv'}))
    file.files=source.files
    file.dispatchEvent(new Event('change'))
  })()`)
  await until('!ptbApply.disabled')
  await enter('ptbApply')
  await until("ptbCount.textContent.startsWith('Imported')")
  await choose('ptbOrder','asc')
  await enter('ptbOrderTabs')
  await until("ptbCount.textContent.startsWith('Tab order')")
  assert.deepEqual(await run('proof.docs.map(d=>d.entryId)'),original.ids.slice().reverse())
  await enter('ptbClose')
  await key('Y',['control','shift'])
  await until('!sceneLayers.hidden')
  await choose('layersEntry',original.ids[2])
  await enter('layersAdd')
  await until('proof.current().layers.entries.length===1')
  await enter('layersVisible')
  await choose('layersEntry',original.ids[0])
  await enter('layersAdd')
  await choose('layersStyle','backbone')
  await choose('layersColor','#3178a6')
  await idClick('layersLabel')
  await run("layersName.value='Contact site'; layersNear.value=7; layersNear.dispatchEvent(new Event('input')); true")
  await enter('layersSave')
  await until("proof.current().layers.sets.length===1")
  await until('!proof.view.resizeFrame&&!proof.view.frame')
  const scene=await capture('workspace-layers')
  const rect=await run('proof.view.canvas.getBoundingClientRect().toJSON()')
  const crop=scene.crop({x:Math.round(rect.x)+30,y:Math.round(rect.y)+60,
    width:Math.floor(rect.width)-60,height:Math.floor(rect.height)-120}).toBitmap()
  let teal=0,blue=0
  for(let i=0;i<crop.length;i+=4){
    const b=crop[i],g=crop[i+1],r=crop[i+2]
    if(g>r+38&&g>b-8)teal++
    if(b>r+45&&b>g+20)blue++
  }
  assert.ok(blue>350&&teal>350,'Expected visible structure and overlay. Blue '+blue+', teal '+teal)
  const before=await run('proof.current().layers')
  assert.equal(before.entries[0].visible,false)
  assert.equal(before.entries[1].style,'backbone')
  await enter('projectTableButton')
  await until('!!document.getElementById("ptbSave")')
  await enter('ptbSave')
  await until("ptbCount.textContent.startsWith('Saved all')")
  await enter('ptbOpen')
  await until("proof.docs.length===6")
  assert.equal(await run('proof.current()===proof.docs[4]'),true)
  const after=await run(`(async()=>{
    const d=proof.current()
    await (await import('./observation-link.js')).verifyLink(d,d.observation)
    return {coords:proof.docs.slice(3).map(doc=>doc.model.atoms.map(a=>[a.x,a.y,a.z])),
      selected:d.options.selected,layers:d.layers,property:d.properties.Series,link:d.observation.checksum,
      ids:proof.docs.map(doc=>doc.entryId),region:Object.values(d.sketch)[0].regions[1],
      overlays:proof.view.overlays.children.length,labels:proof.view.layerLabels.children.length}
  })()`)
  assert.deepEqual(after.coords,original.coords.slice().reverse())
  assert.equal(new Set(after.ids).size,6)
  assert.equal(after.property,'Example')
  assert.equal(after.link,original.checksum)
  assert.equal(after.region.direction,'+Y')
  assert.equal(after.region.priority,'optional')
  assert.equal(after.region.tolerance,2)
  assert.equal(after.selected,2)
  assert.ok(after.overlays&&after.labels)
  before.entries[0].entryId=after.ids[3]
  before.entries[1].entryId=after.ids[5]
  assert.deepEqual(after.layers,before)
  await enter('projectTableButton')
  await until("!!document.querySelector('.ptbWarn')")
  await capture('workspace-entries')
  await run(`document.querySelector('button[aria-label="Open Investigator link for project 5"]').focus()`)
  await key('Space')
  await until("!!document.querySelector('#obsDialog[open]')")
  assert.equal(await run('proof.current()===proof.docs[4]&&proof.current().options.selected===2'),true)
  console.log('WORKSPACE_OK')
}
