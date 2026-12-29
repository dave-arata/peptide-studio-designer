const fs=require('node:fs')
module.exports=async({win,run,idClick,capture,wait,assert})=>{
  win.setContentSize(1200,800)
  const progress=process.env.BOLTZ_TEST_JSON?JSON.parse(fs.readFileSync(process.env.BOLTZ_TEST_JSON,'utf8')).progress:{
    state:'Running',finished:1,total:10,active:'9EHA_potentials',records:{'9EHA_plain':'example'},updated:new Date().toISOString()}
  const show=async options=>{
    await run("import('./boltz-review.js').then(m=>{m.boltzReview("+JSON.stringify(options)+");return true})")
    await wait(370)
  }
  const done=async()=>{await idClick('bzClose');await wait(100)}
  await show({fixture:{progress,host:true,jobs:[],live:true}})
  if(progress.state==='Running'){
    assert.equal(await run("bzBody.querySelector('progress').value"),progress.finished)
    assert.equal(await run("bzBody.querySelectorAll('tbody tr').length"),5)
    assert.ok(await run("bzRun.disabled"))
  }
  assert.ok(await run("bzOptions.hidden && bzContent.scrollWidth<=bzContent.clientWidth"))
  await capture('boltz-review')
  await done()
  const id='a'.repeat(32)
  const report={engine:'Test fixture',rankings:{plain:{name:'Test',chain:'A',fit:0.8,warnings:[],note:'Example',poses:[{overallRank:1,seed:149,rank:4,score:-4.03,agreement:1.23}]}}}
  await show({job:{id,settings:{name:'Example',chains:['A','B']}},fixture:{jobs:[{job:id,id,state:'Complete',name:'Test',platform:'CPU'}],report,cpu:true}})
  assert.ok(await run("!bzCSV.hidden&&!bzOptions.hidden&&bzBody.innerText.includes('1.23')"))
  await run("bzDevice.value='Import Boltz-2 model';bzDevice.dispatchEvent(new Event('change'))")
  assert.ok(await run("bzRun.disabled&&!bzChoose.hidden&&bzBudget.hidden"))
  await done()
}
