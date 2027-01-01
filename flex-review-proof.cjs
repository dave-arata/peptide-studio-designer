const fs=require('node:fs/promises')
module.exports=async({win,action,run,choose,idClick,capture,assert,wait,saved})=>{
  const ready=async expr=>{
    for(let i=0;i<130;i++){
      if(await run(expr))return
      await wait(75)
    }
    throw Error(expr+' · '+await run('document.querySelector("dialog[open]")?.innerText.slice(0,420)'))
  }
  const fit=async()=>{
    await wait(220)
    const sizes=await run('Array.from(document.querySelectorAll("#flexReview,#fvSamples,#fvTable,#fvSummary,#fvLayout,#fvBody,#fvDetail")).map(n=>[n.id,n.scrollWidth-n.clientWidth])')
    assert.ok(sizes.length===7&&sizes.every(([,gap])=>gap<=1),JSON.stringify(sizes))
  }
  const loaded='document.querySelectorAll("#fvTable button").length===12'
  const close=async()=>{await idClick('fvDone');await ready('!document.querySelector("#flexReview")')}
  win.setContentSize(1330,820)
  await action('flexReview')
  await ready(loaded)
  assert.match(await run('fvTotals.innerText'),/0\/12/)
  assert.match(await run('fvBody.innerText'),/2 Å cutoff/)
  assert.equal(await run('fvBody.querySelectorAll(".fvBar>div").length'),4)
  await fit()
  await capture('flex-review')
  const key=async k=>run('fvTable.querySelector("[aria-pressed=true]").dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(k)+'}))')
  await key('ArrowDown')
  assert.equal(await run('document.activeElement.getAttribute("aria-label")'),'9R4G seed 383')
  await key('End')
  await key('ArrowUp')
  assert.match(await run('fvBody.innerText'),/LYS A 199/)
  await fit()
  await capture('flex-review-movement')
  await run('fvBody.querySelector("summary").click()')
  assert.match(await run('fvBody.innerText'),/Trial manifest/)
  await choose('fvSplit','control')
  assert.equal(await run('fvTable.querySelectorAll("button").length'),6)
  assert.match(await run('fvTotals.innerText'),/2\/6/)
  await choose('fvSplit','test')
  win.setContentSize(930,580)
  await wait(340)
  await fit()
  await capture('flex-review-small')
  await idClick('fvExport')
  await ready('fvStatus.innerText.includes("saved")')
  const text=await fs.readFile(saved(),'utf8')
  assert.equal(text.trim().split(/\r?\n/).length,55)
  assert.ok(text.includes('2DRI')&&text.includes('9R4G'))
  await close()
  await action('flexReview',{jobId:'8'.repeat(32)})
  await ready('document.querySelector("#fvTotals")?.innerText.includes("unavailable")')
  assert.ok(await run('fvExport.disabled&&fvTable.innerText===""'))
  await close()
  await run(`(async()=>{
    const {readFlex}=await import('./flex-api.js')
    const report=structuredClone(await readFlex(window.studio))
    report.rows[0].attempts[0]={seed:137,failure:'Failed synthetic search'}
    proof.flexFixtures={jobs:[{id:'a'.repeat(32),name:'Complete fixture',state:'Complete',report},
      {id:'b'.repeat(32),name:'Pending fixture',state:'Running',progress:26,message:'Fixture run'}]}
    return true
  })()`)
  await action('flexReview',{jobId:'b'.repeat(32)})
  await ready('document.querySelector("#fvTotals")?.innerText.includes("26%")')
  assert.ok(await run('fvExport.disabled&&!fvQueue.hidden&&fvTable.innerText===""'))
  await choose('fvJob','a'.repeat(32))
  await ready(loaded)
  assert.match(await run('fvBody.innerText'),/Failed synthetic search/)
  assert.ok(await run('!fvQueue.hidden&&!fvExport.disabled'))
  await close()
  console.log('FLEX_REVIEW_OK')
}
