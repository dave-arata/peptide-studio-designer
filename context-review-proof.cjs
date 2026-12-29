const fs=require('node:fs/promises')
module.exports=async({win,run,action,choose,idClick,capture,wait,assert,saved})=>{
  const ready=async expr=>{
    for(let i=0;i<130;i++){
      if(await run(expr))return
      await wait(70)
    }
    throw Error(expr+' · '+await run('document.querySelector("dialog[open]")?.innerText.slice(-500)'))
  }
  const loaded='document.querySelectorAll("#crMatrix button").length===15&&!crMain.hidden'
  const close=async()=>{await idClick('crClose');await ready('!document.querySelector("#contextReview")')}
  const key=(id,key)=>run(id+'.querySelector("[aria-pressed=true]").dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(key)+'}))')
  const fit=async()=>{
    const dims=await run('Array.from(document.querySelectorAll("#contextReview,#crPanel,#crCompare,#crMatrix,#crReview,#crSelection,#crRanking,#crMain")).map(x=>[x.id,x.scrollWidth-x.clientWidth])')
    assert.ok(dims.length===8&&dims.every(([,gap])=>gap<=1),JSON.stringify(dims))
  }
  win.setContentSize(1330,820)
  await action('contextReview')
  await ready(loaded)
  assert.equal(await run('crCompare.querySelectorAll("button").length'),6)
  assert.equal(await run('crMetric.value'),'best')
  assert.equal(await run('crMatrix.querySelectorAll(".crHit").length'),3)
  assert.match(await run('crFinding.innerText'),/No variation/)
  await capture('context-review')
  await fit()
  await key('crRanking','ArrowDown')
  assert.match(await run('document.activeElement.getAttribute("aria-label")'),/Inspect rank 2/)
  await key('crCompare','End')
  await key('crMatrix','ArrowDown')
  assert.match(await run('crSelection.innerText'),/3TCT/)
  assert.match(await run('crSelection.innerText'),/First pose changed/)
  assert.match(await run('crControl.innerText'),/Partner-chain control/)
  assert.match(await run('crControl.innerText'),/Either/)
  await run('crReview.scrollTop=crReview.scrollHeight')
  await capture('context-review-partner')
  await fit()
  await choose('crMetric','first')
  assert.equal(await run('crMatrix.querySelectorAll(".crHit").length'),0)
  await choose('crMetric','best')
  await key('crMatrix','Home')
  win.setContentSize(930,580)
  await wait(250)
  await capture('context-review-small')
  await fit()
  await idClick('crExport')
  await ready('crStatus.innerText.includes("saved")')
  const text=await fs.readFile(saved(),'utf8')
  assert.ok(text.includes('3TCT')&&text.includes('5Y0G')&&text.includes('mixed_consensus_rank'))
  await close()
  await action('contextReview',{jobId:'8'.repeat(32)})
  await ready('document.querySelector("#crWaiting")?.innerText.includes("unavailable")')
  assert.ok(await run('crExport.disabled&&crMatrix.innerText===""'))
  await close()
  await run("(async()=>{const {readContext}=await import('./context-api.js');const report=await readContext(window.studio);proof.contextFixtures={jobs:[{id:'a'.repeat(32),name:'Completed',state:'Complete',report},{id:'b'.repeat(32),name:'Pending',state:'Running',progress:26,message:'Fixture run'},{id:'c'.repeat(32),name:'Invalid report',state:'Complete',report:{}}]};return true})()")
  await action('contextReview',{jobId:'b'.repeat(32)})
  await ready('document.querySelector("#crWaiting")?.innerText.includes("26%")')
  assert.ok(await run('crExport.disabled&&!crQueue.hidden&&crMain.hidden'))
  await choose('crJob','a'.repeat(32))
  await ready(loaded)
  assert.ok(await run('!crQueue.hidden&&!crExport.disabled'))
  await choose('crJob','c'.repeat(32))
  await ready('crWaiting.innerText.includes("unavailable")')
  assert.ok(await run('crExport.disabled&&crMain.hidden'))
  await close()
  await run(`(async()=>{
    const {contextReview}=await import('./context-review.js')
    const {readContext}=await import('./context-api.js')
    const ref=structuredClone(await readContext(window.studio))
    const altered=structuredClone(ref)
    altered.trialHash='1'.repeat(64)
    const failed=structuredClone(altered)
    const attempt=failed.rows[0].attempts[0]
    attempt.searches.primary.failure='Example failure'
    attempt.searches.primary.poses=[]
    for(const pool of ['apo','mixed']){
      attempt.pools[pool]=[]
      for(const method of ['vina','vinardo','consensus'])attempt.orders[pool][method]=[]
    }
    proof.contextFixtures.jobs.push({id:'d'.repeat(32),name:'Other prediction',state:'Complete',report:altered},
      {id:'e'.repeat(32),name:'Example failed search',state:'Complete',report:failed})
    proof.overlayRequests=[]
    contextReview({io:window.studio,openOverlay:async(r,code,seed,key)=>{
      proof.overlayRequests.push([code,seed,key])
      if(proof.overlayRequests.length===1)throw Error('Synthetic overlay failure')
    }})
    proof.expectedOverlay=[ref.rows[0].code,ref.rows[0].attempts[1].seed,ref.rows[0].attempts[1].orders.mixed.vina[1]]
    return true
  })()`)
  await ready(loaded)
  assert.ok(await run('!crOpen.hidden'))
  await choose('crJob','d'.repeat(32))
  await ready(loaded)
  assert.ok(await run('crOpen.hidden'))
  await choose('crJob','e'.repeat(32))
  await ready(loaded)
  assert.match(await run('crMatrix.innerText'),/Failed/)
  assert.match(await run('crControl.innerText'),/Example failure/)
  assert.ok(await run('crOpen.hidden&&crRanking.querySelectorAll("button").length===0'))
  await choose('crJob','a'.repeat(32))
  await ready(loaded)
  await key('crMatrix','ArrowRight')
  await key('crRanking','ArrowDown')
  await idClick('crOverlay')
  await ready('crStatus.innerText.includes("Synthetic overlay failure")')
  assert.deepEqual(await run('proof.overlayRequests[0]'),await run('proof.expectedOverlay'))
  await idClick('crOverlay')
  await ready('!document.querySelector("#contextReview")')
  win.setContentSize(1330,820)
  const tabs=await run('proof.docs.length')
  await action('contextReview')
  await ready(loaded)
  assert.ok(await run('!crOpen.hidden'))
  await key('crRanking','ArrowDown')
  await key('crRanking','ArrowDown')
  await idClick('crOverlay')
  await ready('!document.querySelector("#contextReview")&&proof.docs.length==='+String(tabs+2))
  assert.equal(await run('proof.current().model.residues.filter(r=>r.hetero).length'),1)
  assert.match(await run('proof.current().name'),/149 · primary-3/)
  assert.equal(await run('proof.current().layers.entries[0].entryId===proof.docs.at(-2).entryId'),true)
  assert.equal(await run('proof.current().layers.sets[0].id'),'prediction')
  await wait(1500)
  await capture('context-overlay')
  console.log('CONTEXT_REVIEW_OK')
}
