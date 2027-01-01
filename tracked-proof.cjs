const fs=require('node:fs/promises')
const path=require('node:path')
module.exports=async({run,action,idClick,capture,wait,assert,recovery,writeSafe,win})=>{
  const source=path.join(__dirname,'..','scheduler-public')
  const copy=path.join(path.dirname(recovery),'proof-scheduler')
  const python=process.env.DESIGNER_TEST_PYTHON||path.join(source,'.venv','Scripts','python.exe')
  const exec=require('node:util').promisify(require('node:child_process').execFile)
  await exec(python,['-I','-B','-X','utf8',path.join(__dirname,'proof_queue.py'),copy,'create',source],{windowsHide:true,timeout:90000,cwd:source})
  await fs.access(path.join(copy,'test-copy'))
  await writeSafe(path.join(path.dirname(recovery),'scheduler-location.json'),JSON.stringify({root:copy}))
  const dir=path.join(copy,'runs','studio-queue','tracked')
  await fs.mkdir(dir,{recursive:true})
  const id='c'.repeat(32),dest=path.join(dir,id+'.json')
  const row={version:1,id,name:'Complex ranking',title:'Pose ranking',kind:'analysis_boltz',host:'local',device:'cpu',
    updated:Date.now()/1000,pct:40,completed:'2 of 5 inputs',message:'2 of 5 inputs · fitting the receptor',state:'Running',
    steps:[{label:'Part 1',state:'Complete',detail:'Saved'},{label:'Part 2',state:'Complete',detail:'Saved'},{label:'Part 3',state:'Running',detail:'Fitting'}]}
  await fs.writeFile(dest,JSON.stringify(row))
  const until=async expr=>{
    for(let i=0;i<160;i++){if(await run(expr))return;await wait(90)}
    throw Error(expr+' :: '+await run("document.getElementById('queuePane').innerText.slice(-600)"))
  }
  win.setContentSize(1280,820)
  assert.equal(await run("studio.pane('dock')"),'docked')
  await until("document.getElementById('queueProgress')?.value===40")
  assert.ok(await run('queueStudy.textContent==="Complex ranking"&&queueSteps.hidden===false&&!document.getElementById("queueCancel")'))
  await run("queueSteps.open=true")
  await wait(200)
  await capture('tracked-tasks')
  await idClick('queueTab')
  await until("queueList.innerText.includes('Complex ranking')")
  assert.ok(await run("!document.getElementById('queueCopy')&&!document.getElementById('queueCancel')"))
  const report={name:row.name,comparison:{orders:'hash',summary:[{seed:31,group:'all',n:1,vina:0,reranked:1,gains:1,losses:0}],
    rows:[{seed:31,code:'Test',kinase:false,vinaError:4,selectedError:1.32,originalRank:3,usable:true}]}}
  await fs.writeFile(dest,JSON.stringify({...row,state:'Complete',report,pct:100,completed:'5 of 5',message:'Complete'}))
  await idClick('queueRefresh')
  await until("queueRefresh.getAttribute('aria-busy')!=='true'")
  await idClick('historyTab')
  await until("!!document.getElementById('queueBoltzReview')")
  assert.ok(await run("!document.getElementById('queueRepeat')&&!document.getElementById('queueTemplate')"))
  await idClick('queueBoltzReview')
  await until('document.getElementById("bzBody")?.innerText.includes("1.32")')
  await idClick('bzClose')
  console.log('Monitored job visible under Tasks, Queue and History, results verified.')
}
