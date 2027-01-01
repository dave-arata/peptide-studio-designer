const fs=require('node:fs/promises')
module.exports=async({win,run,action,choose,idClick,capture,assert,wait,saved})=>{
  const ready=async expression=>{
    for(let i=0;i<125;i++){
      if(await run(expression))return
      await wait(90)
    }
    throw Error(expression+' · '+await run('document.querySelector("dialog[open]")?.innerText.slice(0,520)'))
  }
  const fit=async()=>{
    await wait(220)
    const dims=await run('Array.from(document.querySelectorAll("#geometryReview,#gvStrip,#gvSamples,#gvLayout,#gvTable,#gvDetail,#gvBody,#gvHeading")).map(x=>[x.id,x.scrollWidth-x.clientWidth])')
    assert.ok(dims.length===8&&dims.every(([,gap])=>gap<=1),JSON.stringify(dims))
  }
  const key=async key=>run('gvTable.querySelector("button[aria-pressed=true]").dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(key)+'}))')
  const loaded='document.querySelectorAll("#gvTable tbody button").length===15'
  const close=async()=>{await idClick('gvDone');await ready('!document.querySelector("#geometryReview")')}
  win.setContentSize(1330,820)
  await action('geometryReview')
  await ready(loaded)
  assert.equal(await run('gvMetric.value'),'symmetry')
  assert.equal(await run('gvTable.querySelectorAll("thead td").length'),12)
  assert.equal(await run('gvBody.querySelectorAll(".gvLine:not(.gvAxis)").length'),6)
  assert.match(await run('gvBody.innerText'),/Unconverged/)
  assert.match(await run('gvBody.innerText'),/8 of 32/)
  assert.match(await run('gvTable.querySelector("thead").innerText'),/5\/15/)
  await fit()
  await capture('geometry-review')
  await key('ArrowDown')
  assert.equal(await run('document.activeElement.getAttribute("aria-label")'),'1UDU seed 401')
  await key('ArrowDown')
  await key('ArrowDown')
  await run('gvBody.querySelectorAll("summary")[1].click();gvDetail.scrollTop=gvDetail.scrollHeight')
  assert.match(await run('gvBody.innerText'),/PHE 36/)
  assert.match(await run('gvBody.innerText'),/After scoring/)
  await fit()
  await capture('geometry-review-control')
  await key('End')
  assert.match(await run('gvHeading.innerText'),/1FKG/)
  await key('ArrowUp')
  await choose('gvMetric','named')
  await choose('gvMode','best')
  assert.match(await run('gvHeading.innerText'),/1FKG/)
  assert.equal(await run('gvTable.querySelector("thead .gvActive th").innerText'),'Best 5')
  await run('gvBody.querySelector("summary").click();gvDetail.scrollTop=gvDetail.scrollHeight')
  assert.match(await run('gvBody.innerText'),/Negative change/)
  await fit()
  await capture('geometry-review-paired')
  await key('Home')
  await choose('gvMetric','symmetry')
  await choose('gvMode','first')
  win.setContentSize(930,580)
  await wait(300)
  await fit()
  await capture('geometry-review-small')
  await idClick('gvExport')
  await ready('gvStatus.innerText.includes("saved")')
  const text=await fs.readFile(saved(),'utf8')
  assert.ok(text.includes('1UDU')&&text.includes('1FKG')&&text.includes('consensus'))
  assert.ok(text.trim().split(/\r?\n/).length>=91)
  await close()
  await action('geometryReview',{jobId:'8'.repeat(32)})
  await ready('document.querySelector("#gvTotals")?.innerText.includes("unavailable")')
  assert.ok(await run('gvExport.disabled&&gvTable.innerText===""'))
  await close()
  await run(`(async()=>{
    const {readGeometry}=await import('./geometry-api.js')
    const report=structuredClone(await readGeometry(window.studio))
    const c=report.rows[0]
    c.attempts[0].arms.smooth={poses:[],failure:'Failed synthetic test',warnings:[],reasons:{},attempted:null,converged:null}
    proof.geometryFixtures={jobs:[{id:'a'.repeat(32),name:'Complete',state:'Complete',report},
      {id:'b'.repeat(32),name:'Pending',state:'Running',progress:26,message:'Fixture run'}]}
    return true
  })()`)
  await action('geometryReview',{jobId:'b'.repeat(32)})
  await ready('document.querySelector("#gvTotals")?.innerText.includes("26%")')
  assert.ok(await run('gvExport.disabled&&!gvQueue.hidden&&gvTable.innerText===""'))
  await choose('gvJob','a'.repeat(32))
  await ready(loaded)
  assert.match(await run('gvBody.innerText'),/Failed synthetic test/)
  assert.match(await run('gvTotals.innerText'),/1 failed/)
  assert.match(await run('gvTable.innerText'),/Failed/)
  assert.ok(await run('!gvQueue.hidden&&!gvExport.disabled'))
  await fit()
  await close()
  console.log('GEOMETRY_REVIEW_OK')
}
