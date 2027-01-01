const fs=require('node:fs/promises')
const path=require('node:path')
module.exports=async({win,run,action,choose,idClick,capture,wait,waitFor,assert,saved})=>{
  // 1FDL, global search on the unmodified example with the annotated CDR mask.
  const row=JSON.parse(await fs.readFile(path.join(__dirname,'test-fixtures','partner-global.json'),'utf8'))
  const fixture={...row,id:'a'.repeat(32),state:'Complete'}
  const check=async expr=>{
    for(let k=0;k<90;k++){
      if(await run(expr))return
      const err=await run('document.querySelector("#toolError")?.textContent')
      if(err)throw Error(err)
      await wait(80)
    }
    throw Error(expr+' '+await run('document.body.innerText.slice(-450)'))
  }
  const fit=async()=>{
    const sizes=await run('Array.from(document.querySelectorAll("#toolDialog,#toolBody,#ptScroll,#ptTable,#ptMembers")).map(n=>[n.id,n.scrollWidth-n.clientWidth])')
    assert.ok(sizes.every(([,x])=>x<=1),JSON.stringify(sizes))
  }
  await run('proof.partnerFixture='+JSON.stringify(fixture)+';true')
  win.setContentSize(1330,820)
  await action('example','antibody')
  await action('partner')
  await check('document.getElementById("ptDevice")?.value==="local"')
  await choose('ptMode','global')
  await idClick('ptLoadCdr')
  assert.equal(await run('ptMask.value'),'cdr')
  assert.ok(await run('ptFixed.value.includes("H:100")&&ptFixed.value.includes("L:32")'))
  await fit()
  await capture('partner-global')
  await idClick('ptHistory')
  await check('document.querySelectorAll("#ptTable button").length===6&&!ptResults.hidden')
  assert.ok(await run('!!ptViolations.querySelector("td.dkClash")'))
  await fit()
  await capture('partner-clusters')
  await choose('ptTrial',row.result.clustering.unassigned[0])
  assert.ok(await run('ptOpen.disabled&&ptInfo.textContent.includes("preview only")'))
  await choose('ptTrial',row.result.poses[0].representative)
  assert.ok(await run('!ptOpen.disabled'))
  await idClick('ptTrials')
  await wait(330)
  assert.equal((await fs.readFile(saved(),'utf8')).trim().split(/\r?\n/).length,65)
  win.setContentSize(930,580)
  await wait(300)
  await fit()
  await capture('partner-clusters-small')
  await idClick('ptReuse')
  await check('document.querySelector("#ptMask")?.value==="cdr"')
  await choose('ptMode','c3')
  assert.ok(await run('ptSubmit.disabled'))
  await choose('ptTemplate','Y')
  await idClick('ptCopies')
  await check('document.querySelector("#ptMode")?.value==="c3"&&!ptSubmit.disabled')
  await fit()
  await capture('partner-cyclic-small')
  await idClick('toolClose')
  console.log('PARTNER_GLOBAL_OK')
}