const fs=require('node:fs/promises')
const {dialog}=require('electron')
module.exports=async({win,run,action,choose,idClick,capture,wait,assert})=>{
  const original=dialog.showSaveDialog
  let saved
  dialog.showSaveDialog=async(...args)=>{
    const result=await original(...args)
    saved=result.filePath
    return result
  }
  async function exported(id){
    saved=null
    await run("irStatus.textContent=''")
    await idClick(id)
    for(let n=0;n<120;n++){
      const status=await run('irStatus.textContent')
      if(status.startsWith('Saved '))return fs.readFile(saved)
      if(status)throw Error(status)
      await wait(100)
    }
    throw Error('Missing inspection export')
  }
  try{
    win.setContentSize(1366,850)
    await action('tab',1)
    await action('select',47)
    const before=await run('JSON.stringify({...proof.serialize(proof.current()),camera:null})')
    await action('inspectStructure')
    assert.ok((await run("irRows.children.length"))>0,await run('irStatus.textContent'))
    await idClick('irExplicit')
    assert.equal(await run("irRows.children.length"),0)
    await choose('irMode','crystal')
    await choose('irRadius','6')
    assert.ok((await run("irRows.children.length"))>0,await run('irStatus.textContent'))
    await run("irRows.firstChild.click()")
    await choose('irStyle','tube')
    await choose('irLabel','b')
    await idClick('irAxes')
    await idClick('irRock')
    await wait(230)
    assert.equal(await run('irRock.getAttribute("aria-pressed")'),'true')
    await idClick('irRock')
    await capture('inspection')
    const png=await exported('irPng')
    assert.equal(Math.max(png.readUInt32BE(16),png.readUInt32BE(20)),2048)
    const contacts=JSON.parse(await exported('irReport'))
    assert.ok(contacts.rows.length&&contacts.rows[0].operation.startsWith('Crystal'))
    assert.equal(contacts.site.number,48)
    assert.equal(contacts.site.chain,'A')
    await idClick('irClose')
    await action('prepareCopy')
    await idClick('irWaters')
    await choose('irIon','47')
    await choose('irState','Positive')
    const review=JSON.parse(await exported('irReport'))
    assert.equal(review.watersRemoved,58)
    assert.equal(review.sideChainProposals.find(r=>r.ri===47).state,'Positive')
    assert.ok(review.unresolved.length)
    await capture('preparation')
    await idClick('irCopy')
    assert.equal(await run('proof.docs.length'),4)
    assert.equal(await run('JSON.stringify({...proof.serialize(proof.docs[1]),camera:null})'),before)
    assert.equal(await run('proof.current().model.atoms.length'),review.atomsAfter)
    await action('undo')
    assert.equal(await run('proof.current().model.atoms.length'),review.atomsBefore)
    await action('redo')
    assert.equal(await run('proof.restore(proof.serialize(proof.current())).model.atoms.length'),review.atomsAfter)
    console.log('INSPECTION_OK')
  }finally{dialog.showSaveDialog=original}
}
