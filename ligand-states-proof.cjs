// Isolated UI test. The response comes from an offline synthetic preparation.
module.exports=async({win,run,capture,waitFor,idClick,assert})=>{
  win.setContentSize(1280,840)
  await run(`(async()=>{
    const {default:fixture}=await import('./ligand-states-fixture.js')
    const {toolAPI}=await import('./tool-api.js')
    const {importRecords}=await import('./dock-model.js')
    const {openTool}=await import('./tools.js')
    const doc=proof.current()
    doc.docking=importRecords({library:[],boxes:[]},fixture.mol).data
    const id='a'.repeat(32)
    let saved=false
    const io={compute:async(name,req)=>{
      if(name==='docking'&&req.action==='list')return {jobs:[],devices:[{id:'local',name:'Local CPU'}]}
      if(name!=='docking'||req.mol!==fixture.mol)throw Error('Unexpected Scheduler request')
      if(req.action==='states-submit'&&req.options.states===5&&req.options.conformers===3&&req.options.seed===149){
        saved=true
        return {id,created:true}
      }
      if(req.action==='states-status')return saved&&req.job===id?{id,state:'Complete',report:fixture.report}:{state:'None'}
      throw Error('Unexpected action')
    }}
    const api=toolAPI(doc,io,proof.current,()=>{})
    api.location=async()=>true
    openTool('docking',doc,api)
    return true
  })()`)
  await waitFor('!!document.getElementById("dkStates")')
  assert.equal(await run('dkStates.hidden'),false)
  await run('dkStates.open=true')
  await waitFor('dkStateStatus.textContent!==""&&!dkStateSubmit.disabled')
  assert.match(await run('dkStateStatus.textContent'),/No previous/)
  await idClick('dkStateSubmit')
  await waitFor('!dkStateSubmit.disabled')
  assert.match(await run('dkStateStatus.textContent'),/5 shapes/)
  await run('dkStateList.querySelectorAll("input")[2].click();dkStateList.querySelectorAll("button")[2].click();dkStates.scrollIntoView({block:"start"})')
  assert.match(await run('dkStateInfo.textContent'),/N[H+]/)
  await capture('ligand-states')
  await idClick('dkDockStates')
  assert.equal(await run('dkTab3.getAttribute("aria-pressed")'),"true")
  assert.equal(await run('dkBatchList.querySelectorAll("input:checked").length'),2)
  assert.equal(await run('proof.current().docking.library.length'),3)
  assert.equal(await run('dkReference.disabled&&!dkReference.checked&&dkGeometry.value==="keep"'),true)
}
