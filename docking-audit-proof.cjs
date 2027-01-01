const fs=require('node:fs/promises')
module.exports=async({win,run,action,choose,idClick,capture,wait,assert,saved})=>{
  const ready=async expr=>{
    for(let i=0;i<140;i++){
      if(await run(expr))return
      await wait(80)
    }
    throw Error(expr+' · '+await run('document.querySelector("dialog[open]")?.innerText.slice(0,540)'))
  }
  const fit=async()=>{
    await wait(150)
    const dimensions=await run('Array.from(document.querySelectorAll("#dockingAudit,#daList,#daLayout,#daDetail,#daScope,#daTabs,#daBody")).map(n=>[n.id,n.scrollWidth-n.clientWidth])')
    assert.ok(dimensions.length>=6&&dimensions.every(([,gap])=>gap<=1),JSON.stringify(dimensions))
  }
  const loaded='document.querySelectorAll("#daList tbody button").length===12'
  const switchView=key=>run('document.querySelector("#daTabs [data-section='+key+']").click()')
  const active='document.querySelector("#daHeading")?.innerText'
  win.setContentSize(1330,820)
  await action('dockingAudit')
  await ready(loaded)
  assert.match(await run('daTotal.innerText'),/0\/12/)
  assert.match(await run('daBody.innerText'),/First-ranked pose/)
  assert.ok(await run('daList.querySelector("button[aria-pressed=true]").textContent==="1WEJ"'))
  await fit()
  await capture('docking-audit')
  await run('daList.querySelector("tbody button").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown"}))')
  assert.match(await run('daHeading.innerText'),/1WEJ.*331/)
  await run('daList.querySelectorAll("tbody button")[7].click()')
  await ready(active+'?.includes("1STP")')
  assert.match(await run('daHeading.innerText'),/331/)
  await switchView('inputs')
  assert.ok(await run('daBody.innerText.includes("pocket search")'))
  const reference=JSON.parse(await fs.readFile(require('node:path').join(__dirname,'docking-audit-reference.json'),'utf8'))
  const control=reference.rows.find(c=>c.code==='1STP').pocket.control
  assert.ok(control)
  assert.ok(await run('daControl.innerText.includes("control only")&&daControl.innerText.includes("2.2 Å")'))
  assert.equal(await run('daControl.querySelector(".daCurrent").textContent'),String(control.ranks[1]))
  assert.equal(await run('daControl.querySelector(".daCurrent").cellIndex'),2)
  assert.deepEqual(await run('Array.from(daControl.querySelectorAll("table:last-of-type tbody td"),cell=>cell.textContent)'),
    [control.anchorShift.toFixed(2)+' Å',control.minDistance.toFixed(2)+' Å',String(control.clashes),control.referenceScore.toFixed(2)])
  await fit()
  await capture('docking-audit-inputs')
  await switchView('picks')
  assert.ok(await run('daBody.innerText.includes("closest sampled endpoint")'))
  await fit()
  await choose('daSplit','all')
  assert.equal(await run('daList.querySelectorAll("tbody button").length'),21)
  await choose('daSplit','development')
  assert.equal(await run('daList.querySelectorAll("tbody button").length'),9)
  await choose('daSplit','test')
  await run('daList.querySelectorAll("tbody button")[10].click()')
  win.setContentSize(930,580)
  await wait(320)
  await fit()
  await switchView('inputs')
  await fit()
  assert.ok(await run('daControl.scrollWidth<=daControl.clientWidth+1'))
  await switchView('stages')
  await fit()
  await capture('docking-audit-small')
  await idClick('daExport')
  await ready('daStatus.innerText.includes("saved")')
  const text=await fs.readFile(saved(),'utf8')
  for(const id of ['1AHW','1WEJ','3MXW','3PTB','1STP','3HS4','2DRI'])assert.ok(text.includes(id),id)
  await idClick('daRecovery')
  await ready('document.querySelector("#rrHeading")?.innerText.includes("2DRI")')
  assert.match(await run('rrSeeds.querySelector("[aria-pressed=true]").innerText'),/331/)
  await run('rrSeeds.children[0].click()')
  await idClick('rrAudit')
  await ready(loaded)
  assert.match(await run('daHeading.innerText'),/2DRI.*127/)
  await idClick('daClose')
  await ready('!document.querySelector("#dockingAudit")')
  await action('dockingAudit',{jobId:'8'.repeat(32)})
  await ready('document.querySelector("#daTotal")?.innerText.includes("unavailable")')
  assert.ok(await run('daExport.disabled&&daList.innerText===""'))
  await idClick('daClose')
  await ready('!document.querySelector("#dockingAudit")')
  await run(`(async()=>{
    const {readAudit}=await import('./docking-audit-api.js')
    const report=await readAudit(window.studio)
    proof.auditFixtures={jobs:[
      {id:'a'.repeat(32),name:'Independent replay',state:'Complete',progress:100,report},
      {id:'b'.repeat(32),name:'Pending replay',state:'Running',progress:16,message:'Fixture run'}
    ],report}
    return true
  })()`)
  await action('dockingAudit',{jobId:'b'.repeat(32)})
  await ready('document.querySelector("#daTotal")?.innerText.includes("16%")')
  assert.ok(await run('daExport.disabled&&!daQueue.hidden&&daList.innerText===""'))
  await choose('daJob','a'.repeat(32))
  await ready(loaded)
  assert.ok(await run('!daQueue.hidden&&!daExport.disabled'))
  await idClick('daClose')
  await ready('!document.querySelector("#dockingAudit")')
  console.log('DOCKING_AUDIT_OK')
}
