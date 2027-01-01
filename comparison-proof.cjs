const fs=require('node:fs/promises')
module.exports=async({win,run,idClick,action,capture,wait,assert,saved,deliver,choose})=>{
  const ready=async expression=>{
    for(let i=0;i<110;i++){
      if(await run(expression))return
      await wait(70)
    }
    throw Error(expression+' · '+await run('document.body.innerText.slice(-560)'))
  }
  const fit=async()=>{
    const sizes=await run('[comparisonStudio,cvMain,cvRows,cvSide,cvDetail,cvBar].map(n=>[n.id,n.scrollWidth-n.clientWidth])')
    assert.ok(sizes.every(([,x])=>x<=1),JSON.stringify(sizes))
  }
  win.setContentSize(1330,820)
  await deliver(['--investigator'])
  await ready("!!document.getElementById('pcPredictions')&&!pcBody.inert")
  await idClick('pcData')
  await idClick('pcPredictions')
  await ready("!!document.querySelector('#comparisonStudio[open] #cvRows button')")
  await ready("getComputedStyle(cvLayout).display==='grid'")
  await fit()
  const n=await run('cvPanel.options.length')
  assert.equal(n,7)
  await idClick('cvInventory')
  await ready("!cvInventoryView.hidden&&cvInventoryRows.querySelectorAll('tbody tr').length===7")
  assert.match(await run("cvInventoryRows.querySelector('[data-kind=binding]').innerText"),/6 non-binders .*1 SPR unavailable/)
  assert.ok(await run("cvInventoryRows.innerText.includes('2 / 12 poses recovered')&&cvInventoryRows.innerText.includes('10 / 12 correct forecasts')"))
  await capture('ws40-evidence-inventory')
  await idClick('cvExport')
  await ready("!cvExport.disabled&&cvStatus.innerText.includes('CSV saved')")
  assert.match(await fs.readFile(saved(),'utf8'),/panel_alias/)
  await idClick('cvInspect3')
  assert.ok(await run("cvPanel.value==='3'&&cvReview.getAttribute('aria-pressed')==='true'&&cvInventoryView.hidden"))
  await choose('cvFilter','held')
  assert.equal(await run("cvRows.innerText.split('Non-binder').length-1"),6)
  assert.equal(await run("cvRows.innerText.split('SPR unavailable').length-1"),1)
  await capture('ws40-assay-limits')
  await choose('cvFilter','all')

  let recoveryChecked=false
  for(let i=0;i<n;i++){
    await choose('cvPanel',i)
    await ready("!!cvRows.querySelector('button')")
    await fit()
    await idClick('cvFamilies')
    await fit()
    await idClick('cvCalibration')
    await fit()
    if(await run('cvCaption.innerText.includes("1 = recovered")')){
      assert.ok(await run('cvDetail.innerText.includes("poses recovered")&&cvDetail.innerText.includes("correct forecasts")'))
      await capture('comparison-recovery')
      recoveryChecked=true
    }
    await idClick('cvReview')
    assert.ok(await run('cvConfirm.disabled'))
    await fit()
  }
  assert.ok(recoveryChecked,'Missing pose calibration')
  await choose('cvPanel',0)
  const privacy=await run("import('./agent-controls.js').then(m=>m.createAgentControls(document,()=>true).snapshot())")
  assert.deepEqual(privacy.controls,[])
  await capture('comparison-study')
  win.setContentSize(930,580)
  await wait(400)
  for(let i=0;i<n;i++){
    await choose('cvPanel',i)
    await fit()
    for(const id of ['cvFamilies','cvCalibration','cvReview']){await idClick(id);await fit()}
  }
  await capture('comparison-study-small')
  await idClick('cvImport')
  await run("import('./comparison-model.js').then(({templates:t})=>{proof.comparisonFixtures={results:t.predictions.replaceAll('A1','PRIVATE_CASE'),assay:t.observations.replaceAll('A1','PRIVATE_CASE')};return true})")
  await idClick('cvFreeze')
  await ready('!cvLoad.disabled')
  await idClick('cvLoad')
  await ready('cvInputs.hidden&&cvRows.innerText.includes("PRIVATE_CASE")')
  assert.ok(await run('cvPlot.innerText.includes("1 false positive")&&cvRows.innerText.includes("prediction failed")'))
  await fit()
  await choose('cvFilter','miss')
  assert.equal(await run('cvRows.querySelectorAll("tbody tr").length'),1)
  await idClick('cvExport')
  await ready('cvStatus.innerText.includes("saved")')
  const text=await fs.readFile(saved(),'utf8')
  assert.ok(!text.includes('PRIVATE_CASE')&&!text.includes('Family A')&&text.includes('prediction failed')&&text.includes('False match'))
  const results=['case,family,endpoint,kind,unit,split,predicted,baseline,tolerance,confidence,parameters,convergence,status']
  const assay=['case,endpoint,unit,replicate,observed,status']
  for(let i=0;i<8;i++){
    results.push('A'+i+',F'+i+',Test,stability,kcal/mol,test,1|1,20,1,'+(i===0?'0.1':'0.9')+',pass,pass,ok')
    for(const repeat of [1,2])assay.push('A'+i+',Test,kcal/mol,'+repeat+','+(i===0?3:1)+',ok')
  }
  await run('proof.comparisonFixtures='+JSON.stringify({results:results.join('\n'),assay:assay.join('\n')})+';true')
  await idClick('cvImport')
  await idClick('cvFreeze')
  await ready('!cvLoad.disabled&&cvHash.textContent.startsWith("8 cases")')
  await idClick('cvLoad')
  await ready('cvInputs.hidden&&cvGate.innerText==="Review required"')
  await idClick('cvReview')
  assert.ok(await run('cvConfirm.disabled'))
  await run('cvDetail.querySelectorAll("input").forEach(el=>el.click())')
  assert.ok(await run('!cvConfirm.disabled'))
  await idClick('cvConfirm')
  assert.ok(await run('cvGate.innerText==="Review recorded"'))
  await choose('cvPanel',0)
  assert.ok(await run('cvGate.innerText==="Evidence held"'))
  await idClick('cvDone')
  await ready('!document.querySelector("#comparisonStudio")')
  await action('comparisonStudio')
  await ready('document.querySelector("#comparisonStudio")?.open')
  assert.equal(await run('cvPanel.options.length'),n)
  await idClick('cvDone')
  await ready('!document.querySelector("#comparisonStudio")')
  await action('docking')
  await ready('!!document.querySelector("#toolDialog[open] #dkEvidence")')
  // Exercise the hold's click route without creating a ligand job.
  await idClick('dkEvidence')
  await ready('document.querySelector("#comparisonStudio")?.open')
  assert.match(await run('cvPanel.selectedOptions[0].text'),/binding/i)
  assert.ok(await run('cvReview.getAttribute("aria-pressed")==="true"&&cvConfirm.disabled'))
  await idClick('cvDone')
  await ready('!document.querySelector("#comparisonStudio")&&toolDialog.open')
  await idClick('toolCancel')
  console.log('PREDICTION_COMPARISON_OK')
}
