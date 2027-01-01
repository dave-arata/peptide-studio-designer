// Public 1UBQ Cα modes and two explicitly synthetic replica series only.
const fs=require('node:fs/promises')
const path=require('node:path')
const modeId='d'.repeat(32),helixId='e'.repeat(32),parent='a'.repeat(32),token='b'.repeat(64)
function synthetic(){
  const sites=Array.from({length:20},(_,k)=>({chain:'A',position:String(k+1),name:['ALA','LYS','SER','LEU','GLN'][k%5]}))
  const ratio=text=>{
    const observed=text.replaceAll('-','')
    return observed.length?observed.replaceAll('0','').length/observed.length:null
  }
  const stats=all=>{
    const a=all.filter(Number.isFinite),n=a.length
    if(!n)return {n:0,mean:null,sd:null}
    const mean=a.reduce((x,y)=>x+y,0)/n
    return {n,mean,sd:n===1?null:Math.sqrt(a.reduce((x,y)=>x+(y-mean)**2,0)/(n-1))}
  }
  const runs=[1,2].map(replica=>{
    const times=[],states=[]
    for(let k=1;k<=40;k++){
      if(replica===2&&[8,9].includes(k))continue
      times.push(5*k)
      states.push(sites.map((_,i)=>{
        if(!i||i===19)return '-'
        if(i>=2&&i<=7+Math.floor(Math.cos(k*.4)*2)&&k%13>1)return '1'
        if(i>=11&&i<=(replica===2?15:17)&&k>3&&k%9>replica)return '1'
        return '0'
      }).join(''))
    }
    return {replica,times,states,fraction:ratio(states.join('')),perSite:sites.map((_,i)=>ratio(states.map(s=>s[i]).join(''))),
      missing:replica===1?[]:[{startPs:40,endPs:45}]}
  })
  return {version:1,name:'Synthetic peptide example',digest:'c'.repeat(64),kind:'helicity',parent,token,startPs:0,endPs:200,every:1,stride:5,sites,runs,
    ...stats(runs.map(x=>x.fraction)),perSite:sites.map((_,i)=>stats(runs.map(x=>x.perSite[i]))),warnings:['Synthetic observations for interface verification.']}
}
module.exports=async({win,run,action,choose,idClick,capture,wait,assert,saved})=>{
  const modes=JSON.parse(await fs.readFile(path.join(__dirname,'test-fixtures','modes.json'),'utf8'))
  const dynamics=[{id:parent,token,replicas:[1,2],production:200,stride:5,name:'Example trajectory'}]
  const job=(id,name,report)=>({id,name,report,kind:report.kind,state:'Complete',progress:100,message:'Completed'})
  const jobs=[job(modeId,'Ubiquitin · 1UBQ',modes),job(helixId,'Synthetic peptide example',synthetic())]
  const ready=async()=>{
    for(let i=0;i<180;i++){
      const state=await run('(()=>{const d=document.querySelector("#motionStudio[open]");if(!d||d.getAttribute("aria-busy")!=="false")return null;return {error:document.querySelector("#msStatus.msError")?.innerText}})()')
      if(state?.error)throw Error(state.error)
      if(state)return
      await wait(50)
    }
    throw Error('The motion dialog did not become available.')
  }
  const select=async(k,v)=>{await choose('ms'+k,v);await ready()}
  const click=async k=>{await idClick('ms'+k);await ready()}
  const layout=async()=>{
    const sizes=await run('Array.from(document.querySelectorAll("#motionStudio,#msBar,#msWork,#msStage,#msHelix,#msGrid,#msHeatPane,.msTransport")).map(n=>[n.id,n.scrollWidth-n.clientWidth,n.scrollHeight-n.clientHeight])')
    assert.ok(sizes.every(([,x,y])=>x<=1&&y<=1),JSON.stringify(sizes))
  }
  await run('proof.motionFixtures='+JSON.stringify({jobs,dynamics})+';true')
  win.setContentSize(1330,820)
  await action('motionStudio')
  await ready()
  assert.equal(await run('msCount.value+"/"+msCutoff.value'),'6/12')
  await capture('motion-setup')
  await select('Job',modeId)
  assert.ok(await run('!!msModel.querySelector("canvas")'))
  await run('msList.children[1].click()')
  await select('Residue','43')
  assert.equal(await run('msResidue.value'),'43')
  const initial=await run('msLength.value')
  await click('Play')
  await select('Speed','4')
  for(let i=0;i<80&&await run('msSeek.value==="90"');i++)await wait(50)
  await click('Play')
  assert.notEqual(await run('msSeek.value'),'90')
  assert.equal(await run('msLength.value'),initial)
  await run('msSeek.value=90;msSeek.oninput()')
  await layout()
  await capture('motion-modes')
  await click('Export')
  await click('New')
  await click('Import')
  assert.match(await run('msTag.textContent'),/Mode 2/)
  await click('Csv')
  const text=await fs.readFile(saved(),'utf8')
  assert.match(text,/eigenvalue/)
  await click('Helicity')
  assert.equal(await run('msRuns.querySelectorAll("input:checked").length'),2)
  await select('Job',helixId)
  await run('msReplicaBar.children[1].click();msResidues.tBodies[0].rows[5].querySelector("button").click();msSeek.value=17;msSeek.oninput()')
  const summary=await run('msMean.innerText+"/"+msSD.innerText+"/"+msSite.innerText')
  assert.match(await run('msMissing.textContent'),/40–45/)
  await layout()
  await capture('motion-helicity')
  await click('Play')
  await select('Speed','4')
  await wait(340)
  await click('Play')
  assert.equal(await run('msMean.innerText+"/"+msSD.innerText+"/"+msSite.innerText'),summary)
  const time=await run('msTime.innerText')
  await click('Export')
  await click('New')
  await click('Import')
  assert.equal(await run('msTime.innerText'),time)
  assert.equal(await run('msReplicaBar.querySelector("[aria-pressed=true]").value'),'2')
  assert.equal(await run('msResidues.tBodies[0].rows.length'),20)
  win.setContentSize(960,650)
  await wait(290)
  await layout()
  await capture('motion-helicity-small')
  await click('Modes')
  await select('Job',modeId)
  await layout()
  await capture('motion-modes-small')
  await idClick('msDone')
  await wait(170)
  await action('motionStudio',{tab:'helicity',id:parent,token,startPs:20,endPs:65,replica:2})
  await ready()
  assert.equal(await run('msStart.value+"/"+msEnd.value+"/"+msRuns.querySelector("input:checked").value'),'20/65/2')
  await idClick('msDone')
  for(const [id,tab,where] of [[modeId,'modes','dock'],[helixId,'helicity','detach']]){
    await run('studio.pane('+JSON.stringify(where)+')')
    const sender=where==='dock'?win:require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/pane.html'))
    assert.ok(sender)
    await sender.webContents.executeJavaScript('studio.pane("motionReview",'+JSON.stringify({id,tab})+')')
    await ready()
    assert.equal(await run('msJob.value'),id)
    await idClick('msDone')
    await wait(150)
  }
  await run('studio.pane("hide")')
  console.log('MOTION_STUDIO_OK · animated modes, measured frames, speed invariance, linked intervals, offline replay and docked/detached Scheduler review')
}
