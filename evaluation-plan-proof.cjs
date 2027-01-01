// Run with electron evaluation-plan-proof.cjs. No live profile or campaign.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os')
const fs=require('node:fs'),{pathToFileURL}=require('node:url')
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ps-eval-'))
app.setPath('userData',profile)
app.disableHardwareAcceleration()
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1280,height:830,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
  win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  const folder=pathToFileURL(__dirname+path.sep).href
  const file=path.join(profile,'sample.html')
  fs.writeFileSync(file,'<!doctype html><html><head><meta charset="utf-8"><base href="'+folder+'"><link rel="stylesheet" href="ui.css"><link rel="stylesheet" href="boltz-review.css"><link rel="stylesheet" href="evaluation-review.css"></head><body></body></html>')
  const run=script=>win.webContents.executeJavaScript(script)
  await win.loadFile(file)
  const until=async cond=>{
    for(let i=0;i<140;i++){
      if(await run(cond))return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    throw Error(cond+' '+await run('document.body.innerText.slice(-860)'))
  }
  await run(`(async()=>{
    const {boltzReview}=await import('./boltz-review.js')
    const hash=n=>Number(n).toString(16).padStart(64,'0')
    const jobs=[]
    window.mock={jobs,submitted:0,async compute(action,p){
      if(action!=='request')throw Error('unexpected request')
      if(p.action==='submit'){
        this.submitted++
        if(!p.hold||p.target!=='local'||p.params.physics!=='With and without potentials'||p.params.seed!==149)throw Error('incorrect settings')
        const saved={id:'a'.repeat(32),created:Date.now()/1000,state:'Held',key:p.params.planKey}
        jobs.push(saved)
        return saved
      }
      if(p.action!=='evaluation')throw Error('unexpected action')
      if(p.plan)return {jobs}
      if(p.preview){
        const {sequence,smiles}=p.preview,n=sequence.length*10
        return {sequence,smiles,heavyAtoms:7,charge:0,warnings:[],scaffoldSha256:hash(n+1),sequenceSha256:hash(n+2),smilesSha256:hash(n+3),
          evaluation:{release:'2.16.2',runner:hash(900),weights:hash(901),inputSha256:hash(n+4)},rdkit:'2026.09.3',
          referenceInputs:p.preview.referenceProtein?{proteinSha256:hash(n+5),ligandSha256:hash(n+6)}:null}
      }
      return {jobs:[],docking:[],cpu:true}
    },async write(ext,name,text){this[ext]=text;return true},async open(){return {text:this.psplan}},async pane(){}}
    boltzReview({io:window.mock})
  })()`)
  await until("!!document.querySelector('#bzPlan')&&!bzRefresh.disabled")
  const edit=async(sequence,smiles)=>{
    await run("bzSequence.value='"+sequence+"';bzSequence.dispatchEvent(new Event('input'));bzSmiles.value='"+smiles+"';bzSmiles.dispatchEvent(new Event('input'));bzCheck.click()")
    await until("bzSummaryTitle.innerText.includes('Inputs checked')")
    await run('bzPlan.click()')
    await until("!!document.querySelector('#evalPlan[open]')")
  }
  await edit('AAAA','Cc1ccccc1')
  await run("epScope.value='Offline interface check with synthetic inputs and matched reference files';epScope.dispatchEvent(new Event('input'));epCode.value='Development-A';epFamily.value='Family-1';epSeries.value='Series-1';epAdd.click()")
  await until("epRows.innerText.includes('Development-A')")
  await run('epClose.click()')
  await until("!document.querySelector('#evalPlan')")
  await run("mock.boltzFile=async kind=>kind==='reference'?'chain.pdb':'bound.sdf';true")
  await run("bzReference.open=true;bzRefProtein.click()")
  await until("bzRefProtein.textContent==='chain.pdb'")
  await run("bzRefLigand.click()")
  await until("bzRefLigand.textContent==='bound.sdf'")
  await edit('MAGGL','C1CCCCC1')
  await run("epCode.value='Target-B';epFamily.value='Family-1';epSeries.value='Series-2';epRole.value='Held out';epAdd.click()")
  await until("epStatus.innerText.includes('overlaps')")
  await run("epFamily.value='Family-2';epAdd.click()")
  await until("epRows.innerText.includes('Target-B')")
  await run("epFreeze.click()")
  await until("!!document.querySelector('#epStats button:enabled')")
  await run("epStats.querySelector('button').click()")
  await until("epStats.innerText.includes('Held')")
  assert.equal(await run('mock.submitted'),1)
  await run("epNew.click()")
  await until("!epOpen.disabled&&!epDraft.hidden")
  await run("epOpen.click()")
  await until("epStats.innerText.includes('Held')&&!epCSV.disabled")
  await run("epReview.click()")
  await until("!!document.querySelector('#pairedReview[open]')&&!prSave.disabled&&prRows.innerText.includes('Held')")
  await run("prSave.click()")
  await until("!!mock.psaudit&&!prSave.disabled")
  assert.ok(await run("!mock.psaudit.includes('chain.pdb')&&!mock.psaudit.includes('MAGGL')&&mock.psaudit.includes('Target-B')"))
  await run("prClose.click()")
  await until("!document.querySelector('#pairedReview')")
  await run("epCSV.click()")
  await until("!!mock.csv&&!epCSV.disabled")
  assert.ok(await run("mock.csv.includes('potentials')&&mock.csv.includes('Held')&&!mock.psplan.includes('chain.pdb')&&!mock.psplan.includes('MAGGL')"))
  await run("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
  const capture=path.join(__dirname,'preview','ws40-evaluation.png')
  fs.mkdirSync(path.dirname(capture),{recursive:true})
  fs.writeFileSync(capture,(await win.webContents.capturePage()).toPNG())
  console.log('Passed paired plan · overlap, freeze, held handoff, reopen, CSV.',capture)
  win.destroy()
  app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
