// Opt in with --proof --live-agent. Uses the signed-in Antigravity CLI.
module.exports=async({run,action,waitFor,idClick,assert})=>{
  const ask=async(text)=>{
    await run("hmInput.value="+JSON.stringify(text)+";hmInput.dispatchEvent(new Event('input'));hmSend.click();true")
    await waitFor('!hmSend.hidden && !!hmLog.querySelector("article.assistant, .hmError")')
    const log=await run("hmLog.innerText.slice(-1350)")
    console.log(log)
    assert.ok(!await run('!!hmLog.querySelector(".hmError,.hmReceipt.failed")'))
    return log
  }
  await action('tab',1)
  await action('clearSelection')
  await idClick('hmToggle')
  await waitFor('hmSource.innerText.includes("Antigravity")')
  await idClick('hmRemote')
  const text=await ask('Give me a short overview of this current model. What does it do physiologically?')
  await idClick('hmAgent')
  assert.ok(await run('hmBackground.checked&&hmAuto.checked'))
  await ask('Select residues A:12, A:15 and A:23 together in this model and focus on the selection. Tell me which residues you selected.')
  console.log('Selection',await run('proof.current().options.marked.map(i=>proof.current().model.residues[i].number)'))
  assert.match(text,/1UBQ/i)
  assert.ok(await run('hmLog.innerText.includes("Done") && hmLog.innerText.includes("A:15 LEU")'))
  assert.deepEqual(await run('proof.current().options.marked.map(i=>Number(proof.current().model.residues[i].number)).sort((a,b)=>a-b)'),[12,15,23])
  console.log('LIVE_ANTIGRAVITY_OK')
}
