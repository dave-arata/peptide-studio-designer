// Run with electron . --proof --plots. The proof process uses its own
// disposable profile, file dialogs and chart database.
const fs=require('node:fs/promises')
module.exports=async({win,run,action,choose,idClick,capture,wait,assert,saved})=>{
  const {plotFixture}=await import('./residue-plots-fixture.js')
  async function until(expression){
    for(let i=0;i<80;i++){
      if(await run(expression))return
      await wait(75)
    }
    throw Error(expression+' · '+await run("document.getElementById('rpNotice')?.textContent||document.body.innerText.slice(-200)"))
  }
  win.setContentSize(1520,1010)
  await idClick('plotToggle')
  await until("!!document.querySelector('#rpSites tr')")
  await capture('residue-plots')
  await run("proof.opened({name:'Shared numbers',ext:'.pdb',text:"+JSON.stringify(plotFixture())+"})")
  const entryId=await run('proof.current().entryId')
  const ensureB=async()=>{
    const result=await run(`(()=>{
      const d=proof.current(),view=proof.view
      const row=rpSites.querySelector('tr[aria-current=true]')
      const r=d.model.residues[d.options.selected]
      return [d.entryId,d.cursor,r.chain,r.number,r.icode,row?.dataset.ri,row?.lastElementChild.textContent,
        document.querySelector('#strip .selected')?.dataset.value,view.options.selected,view.model===d.model,rpSite.textContent]
    })()`)
    assert.deepEqual(result,[entryId,0,'B',42,'A','8','Outlier','8',8,true,'B · ARG 42A'])
  }
  async function pointer(points){
    const rect=await run('rpChart.getBoundingClientRect().toJSON()')
    const height=await run('rpChart.height/2')
    const local=([u,v])=>({x:Math.round(rect.x+u*rect.width/380),y:Math.round(rect.y+v*rect.height/height)})
    win.webContents.focus()
    for(const [type,pos] of [['mouseMove',points[0]],['mouseDown',points[0]],['mouseMove',points.at(-1)],['mouseUp',points.at(-1)]]){
      win.webContents.sendInputEvent({type,...local(pos),button:'left',clickCount:1})
      await wait(55)
    }
  }
  await action('select',3)
  await pointer([[59+275*258/360,12+291*258/360]])
  await ensureB()
  await idClick('rpPlus')
  assert.equal(await run('rpReset.textContent'),'2×')
  await idClick('rpReset')
  await pointer([[105,140],[170,210]])
  assert.ok(await run('proof.current().options.marked.length>=2'))
  await run("document.querySelector('#strip [data-value=\"8\"]').click()")
  await ensureB()
  await action('select',3)
  await run("rpSites.querySelector('tr[data-ri=\"8\"] button').click()")
  await ensureB()
  await action('select',3)
  await run("rpChains.rows[1].cells[4].firstElementChild.click()")
  await ensureB()
  assert.equal(await run('rpSites.rows.length'),1)
  await action('select',3)
  await run("proof.pick(proof.current().model.residues[8].atoms[1]);true")
  await ensureB()
  await choose('rpMetric','hydropathy')
  await action('select',3)
  await pointer([[48+8.5*313/10,12+9.5*171/10]])
  await ensureB()
  await capture('residue-properties')
  await choose('rpMetric','exposed')
  assert.match(await run('rpValue.textContent'),/^—/)
  assert.match(await run('rpMissing.textContent'),/NH2/)
  await idClick('rpCSV')
  await until("rpNotice.textContent.endsWith('.csv')")
  const report=await fs.readFile(saved(),'utf8')
  assert.ok(report.split('\r\n')[9].startsWith('"'+entryId+'","0","true","true","8","9","B","42","A"'))
  assert.match(report.split('\r\n')[9],/"Outlier","","","","-4.5",""/)
  await choose('rpMetric','rama')
  await idClick('rpPNG')
  await until("rpNotice.textContent.endsWith('.png')")
  const png=await fs.readFile(saved())
  assert.equal(png.toString('ascii',1,4),'PNG')
  assert.equal(png.readUInt32BE(16),1520)
  // Exercise the real pin serializer and chart persistence independently of
  // the patient chooser. The clinic proof covers the chooser itself.
  const reopened=await run(`(async()=>{
    const {residuePin}=await import('./residue-plots-model.js')
    const {blank}=await import('./patient-model.js')
    const record=blank('Plot test')
    record.pins.push(await residuePin(proof.current(),'exposed'))
    await studio.patientCharts('save',{id:record.id,rev:0,record})
    return (await studio.patientCharts('read',{id:record.id})).record.pins[0]
  })()`)
  assert.equal(reopened.entryId,entryId)
  assert.deepEqual(reopened.site,{ri:8,chain:'B',number:42,icode:'A',segment:1,name:'ARG'})
  assert.equal(reopened.values.rotatable,null)
  assert.equal(reopened.value,null)
  assert.equal(reopened.values.polar,null)
  assert.equal(reopened.quality,'Outlier')
  await action('tab',1)
  assert.equal(await run('rpSource.title===proof.current().entryId&&rpSource.title!=='+JSON.stringify(entryId)),true)
  await action('tab',3)
  await ensureB()
  await idClick('rpClose')
  console.log('RESIDUE_PLOTS_OK · linked outlier, zoom, region, CSV, PNG, chart pin and absent values')
}
