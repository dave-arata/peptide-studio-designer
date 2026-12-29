import {csv} from './reports.js'

const kind='analysis_boltz'
const linux='Linux CPU via SSH',gpu='Linux GPU via SSH',colab='Export Colab notebook',zip='Import Colab results'
const external=['Import Boltz-2 model','Import Chai-1 model']
const choices=['CPU','CUDA',linux,gpu,colab,zip,...external]
const settings=['With and without potentials','With potentials','Without potentials']
const study=['Five-protein comparison','Rank saved Vina poses']
const name=k=>({plain:'Standard',potentials:'Physics potentials',imported:'Imported model'})[k]
const df=n=>Number.isFinite(n)?n.toFixed(2):'—'
const num=n=>n==null?'—':n<=2?'✓ '+df(n):n<2.005?'>2.00':df(n)
const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
const read=(io,p)=>io.compute('request',{kind,action:'evaluation',...p})
const proof=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
export function parameters({job,chain='',platform,physics=settings[0],seed=149,samples=1,prediction=''}){
  if(!choices.includes(platform)||(!job&&external.includes(platform)))throw Error('Choose a supported source.')
  const p={study:study[+!!job],platform}
  if(job){
    if(!/^[a-f0-9]{32}$/.test(job)||!settings.includes(physics)||!Number.isInteger(seed)||seed<1||seed>2147483647||
        !Number.isInteger(samples)||samples<1||samples>5)throw Error('Choose 1–5 samples and a valid seed.')
    Object.assign(p,{job,chain,physics,seed,samples})
  }
  if(platform===zip||external.includes(platform)){
    if(!prediction)throw Error('Choose a result file.')
    p.prediction=prediction
  }
  return p
}
export function exportRows(report){
  if(report.validation)return csv([['Structure','Group','Setting','State','RMSD_A','Recovered','Protein_fit_A','Bond_flags','SHA256'],
    ...report.validation.rows.flatMap(r=>Object.entries(r.arms).map(([a,v])=>[r.code,r.group,a,v.status,v.rmsd,v.hit,v.fit,v.bondFlags,v.sha256]))])
  return csv([['Docking_job','Chain','Setting','Agreement_rank','Original_seed','Original_rank','Original_score','Agreement_A','Protein_fit_A','Prediction_SHA256'],
    ...Object.entries(report.rankings).flatMap(([a,r])=>r.poses.map(p=>[r.id,r.chain,a,p.overallRank,p.seed,p.rank,p.score,p.agreement,r.fit,r.predictionSha256]))])
}

export function boltzReview({io,job=null,inspect=null,open=null,jobId='',fixture=null}){
  if(document.getElementById('boltzReview'))return
  if(!document.getElementById('bzStyle'))document.head.append(Object.assign(el('link'),{
    id:'bzStyle',rel:'stylesheet',href:new URL('./boltz-review.css',import.meta.url).href}))
  const d=el('dialog')
  d.id='boltzReview'
  d.setAttribute('aria-labelledby','bzTitle')
  d.innerHTML=`<header><h2 id="bzTitle">Boltz-2</h2><span id="bzSubtitle"></span><button id="bzRefresh">Refresh</button><button id="bzClose">Done</button></header>
    <div id="bzContent"><section id="bzSetup" aria-label="Prediction setup">
    <h3 id="bzHead"></h3><p id="bzScope"></p>
    <label>Prediction source<select id="bzDevice"></select></label>
    <div id="bzOptions"><label>Receptor chain<select id="bzChain"></select></label>
    <div id="bzBudget"><label>Physics potentials<select id="bzArm"></select></label>
    <div class="bzLine"><label>Seed<input type="number" id="bzSeed" min="1" max="2147483647" value="149"></label>
    <label>Samples<input type="number" id="bzN" min="1" max="5" value="1"></label></div></div></div>
    <button id="bzChoose" hidden>Choose file…</button><small id="bzFile"></small>
    <p id="bzHelp"></p><button class="primary" id="bzRun">Queue prediction</button>
    <p class="bzFine" id="bzLimits"></p></section>
    <section id="bzResults" aria-label="Prediction results"><label>Results<select id="bzJobs"></select></label>
    <div id="bzBody" aria-live="polite"></div></section></div>
    <footer><span id="bzStatus" role="status"></span><button id="bzCSV" hidden>Save CSV</button><button id="bzQueue" hidden>Show in Scheduler</button></footer>`
  const get=n=>d.querySelector('#bz'+n)
  const body=get('Body'),jobs=get('Jobs'),dev=get('Device')
  let timer,epoch=0,catalog={},selected='',report,submitting=false,liveRunning=false
  const status=(text,error=false)=>{get('Status').textContent=text;get('Status').classList.toggle('bzWarn',error)}
  const guard=fn=>async()=>{try{await fn()}catch(e){status(e.message,true)}}
  const button=(title,action)=>Object.assign(el('button',title,'outline'),{onclick:guard(action)})
  get('Subtitle').textContent=job?'Pose ranking':'Prediction review'
  get('Head').textContent=job?job.settings.name:'Paired validation'
  get('Scope').textContent=job?'Predict a complex using the selected chain and ligand. Rank the saved poses by agreement after fitting only the protein.':'Five public complexes · ten predictions. Each pair uses seed 149, three recycles and 200 steps, with one sample per setting.'
  get('Limits').textContent=job?'Agreement is a distance, not a binding affinity. Side chains and other receptor chains can differ. Original scores are preserved.':'Single sequences, no templates or external alignments. A 2 Å ligand cutoff is used after fitting the receptor. Unmapped predictions count as misses.'
  get('Options').hidden=!job
  for(const chain of job?.settings.chains??[])get('Chain').add(new Option(chain||'Blank chain',chain))
  for(const a of settings)get('Arm').add(new Option(a,a))
  for(const v of choices)if(job||!external.includes(v))dev.add(new Option(v==='CPU'?'Local CPU':v==='CUDA'?'Local NVIDIA GPU':v,v))
  function setup(){
    const v=dev.value,remote=v===linux||v===gpu
    const file=v===zip||external.includes(v)
    get('Budget').hidden=external.includes(v)
    get('Choose').hidden=!file
    get('File').textContent=selected.split(/[\\/]/).at(-1)||''
    const ready=file?!!selected:remote?catalog.host:v==='CPU'?catalog.cpu:v==='CUDA'?catalog.gpu:true
    get('Help').textContent=remote?(catalog.host?'Sends the sequence and ligand to your configured Linux host. The laptop stays connected during new jobs.':'No Linux host configured. See the Boltz setup guide.'):
      file?v===zip?'Match the exported settings and choose boltz-results.zip.':'Select an already ranked model in mmCIF. Atom mapping and geometry must pass.':
      v===colab?'Creates a notebook with these inputs. Review the data before uploading it to Colab. No automatic upload.':
      !ready?'Local runtime missing. Use setup-boltz.ps1 in the compute engine to install this device.':'Uses the optional local runtime. First use may download model files. CPU predictions can take several minutes each.'
    get('Run').textContent=v===colab?'Prepare notebook':file?'Queue analysis':job?'Predict and rank':'Queue paired study'
    const duplicate=!job&&liveRunning&&remote
    if(duplicate){
      get('Help').textContent='The Linux host is already running this comparison. It will finish independently even if you close Peptide Studio.'
      get('Run').textContent='Validation running'
    }
    get('Run').disabled=submitting||!ready||duplicate
  }
  dev.onchange=()=>{selected='';setup()}
  get('Choose').onclick=guard(async()=>{selected=await io.boltzFile(dev.value===zip?'zip':'cif')||'';setup()})
  function table(head){
    const t=el('table'),tr=t.createTHead().insertRow()
    head.forEach(h=>tr.append(Object.assign(el('th',h),{scope:'col'})))
    const b=t.createTBody()
    body.append(t)
    return (...cells)=>{
      const line=b.insertRow()
      cells.forEach(v=>line.insertCell().append(v instanceof Node?v:String(v)))
    }
  }
  function progress(total,finished,active){
    const text=el('h3',finished+' of '+total+' finished')
    const bar=Object.assign(el('progress'),{max:total,value:finished})
    bar.setAttribute('aria-label','Predictions completed')
    body.append(text,bar,el('p',active.replace('_potentials',' · physics potentials').replace('_plain',' · standard')))
  }
  function result(r){
    report=r
    body.replaceChildren()
    const v=r.validation
    get('CSV').hidden=!v&&!r.rankings
    if(r.notebook){
      body.append(el('h3','Notebook ready'),el('p','Open the task output in Scheduler. Review boltz.ipynb, then run it in a GPU Colab runtime. Return here to import the downloaded ZIP with the same inputs and sampling settings.'))
    }else if(v){
      body.append(el('h3','Recovered within 2 Å'))
      const add=table(['Setting','Recovered','Failed','Mean Å'])
      for(const a of ['plain','potentials']){
        const g=v.summary[a]
        add(name(a),g.hits+' / '+g.n,g.failed,df(g.mean))
      }
      body.append(el('p','With potentials · '+v.paired.gained+' gained, '+v.paired.lost+' lost. Both settings recovered '+v.paired.both+'.'))
      const row=table(['Protein and ligand','Standard Å','Potentials Å'])
      for(const x of v.rows){
        const cells=['plain','potentials'].map(a=>{
          const o=x.arms[a],tag=x.code+'_'+a
          const label=o.status==='ok'?num(o.rmsd)+(o.bondFlags?' ⚠':''):'Failed'
          const canOpen=open&&o.status==='ok'
          const b=canOpen?button(label,async()=>{
            const res=await read(io,{id:jobs.value,live:jobs.value==='live',model:tag})
            if(res.sha256!==o.sha256)throw Error('Model identity changed.')
            open(res.model,x.code+' · '+name(a));d.close()
          }):el('span',label)
          b.title=o.error||'Cα fit '+df(o.fit)+' Å · '+o.bondFlags+' bond length flags'
          return b
        })
        row(x.code+' · '+x.title,...cells)
      }
      body.append(el('p','Two new target families and three related targets. This panel tests ligand placement. It contains no kinase or peptide test.','bzFine'))
    }else if(r.rankings){
      const options=el('select')
      options.setAttribute('aria-label','Ranking to inspect')
      for(const a of Object.keys(r.rankings))options.add(new Option(name(a),a))
      function draw(){
        const which=options.value,data=r.rankings[which]
        body.replaceChildren(el('h3','Poses nearest the prediction'),options)
        body.append(el('p',data.name+' · chain '+(data.chain||'blank')+' · Cα fit '+df(data.fit)+' Å · '+r.engine))
        for(const msg of data.warnings)body.append(el('p',msg,'bzWarn'))
        const row=table(['New rank','Seed','Vina rank','Score','Distance Å'])
        for(const p of data.poses){
          const canInspect=inspect&&job?.id===data.id&&job.poses.some(q=>q.rank===p.rank&&q.seed===p.seed)
          row(canInspect?button('View '+p.overallRank,()=>{inspect(p);d.close()}):p.overallRank,p.seed,p.rank,df(p.score),df(p.agreement))
        }
        if(!inspect)body.append(el('p','Open Docking → Poses on the source search to inspect the coordinates.','bzFine'))
        body.append(el('p',data.note,'bzFine'))
      }
      options.onchange=draw
      draw()
    }
    for(const [label,msg] of Object.entries(r.issues||{}))body.append(el('p',label+' · '+msg,'bzWarn'))
  }
  function refreshSoon(){clearTimeout(timer);timer=setTimeout(()=>reload(jobs.value,false).catch(e=>status(e.message,true)),30000)}
  async function reload(id,manual=true){
    const current=++epoch
    clearTimeout(timer)
    if(manual){body.replaceChildren(el('p','Checking Scheduler…'));status('Loading…')}
    get('CSV').hidden=get('Queue').hidden=true
    const valid=()=>current===epoch&&d.open
    try{
      catalog=fixture??await read(io,{})
      if(!valid())return
      const list=catalog.jobs.filter(j=>!job||j.job===job.id)
      if(!dev.dataset.set){
        dev.dataset.set='1'
        if(!catalog.cpu)dev.value=catalog.host?linux:catalog.gpu?'CUDA':colab
      }
      setup()
      jobs.replaceChildren()
      if(catalog.live&&!job)jobs.add(new Option('Linux · unattended validation','live'))
      for(const j of list)jobs.add(new Option(j.state+' · '+j.name+' · '+j.id.slice(0,7),j.id))
      if(Array.from(jobs.options).some(o=>o.value===id))jobs.value=id
      const val=jobs.value
      if(!val){
        jobs.add(new Option('No runs yet',''))
        body.replaceChildren(el('h3',job?'Compare the model with Vina':'No previous predictions'),el('p',job?'Choose the prediction source and receptor chain. Each setting keeps its own ordered list.':'Use the paired study here, or open Docking → Poses to rank a specific search.'))
        status('Ready')
      }else if(val==='live'){
        const {progress:p}=fixture||await read(io,{live:true})
        if(!valid())return
        liveRunning=p.state==='Running'
        setup()
        if(p.state==='Complete')result({validation:p.validation})
        else{
          body.replaceChildren()
          progress(p.total,p.finished,p.active||p.state)
          const row=table(['Structure','Standard','Physics potentials'])
          const phase=tag=>Object.hasOwn(p.records,tag)?p.records[tag]?'Saved':'Failed':p.active===tag?'Running':'Waiting'
          for(const key of ['9EHA','8Z3J','9ZU4','8ZCI','9KH4'])row(key,phase(key+'_plain'),phase(key+'_potentials'))
          body.append(el('p',p.detail||'The Linux host will score the paired study after all ten predictions finish. You can close this window.','bzFine'))
          if(p.state!=='Stopped')refreshSoon()
        }
        status('Linux · '+p.state+' · updated '+new Date(p.updated).toLocaleString())
      }else{
        const j=list.find(v=>v.id===val)
        get('Queue').hidden=false
        if(j.state==='Complete'){
          const info=fixture||await read(io,{id:val})
          if(!valid())return
          result(info.report)
          status(j.name+' · '+j.platform)
        }else{
          body.replaceChildren()
          progress(100,Math.floor(j.progress||0),j.message||j.state)
          status(j.state)
          if(!['Failed','Interrupted','Cancelled'].includes(j.state))refreshSoon()
        }
      }
    }catch(e){
      if(valid()){
        body.replaceChildren(el('p','Unable to refresh results. Check the selected Scheduler and the host connection.','bzWarn'))
        status(e.message,true)
        if(jobs.value==='live')refreshSoon()
      }
    }
  }
  jobs.onchange=get('Refresh').onclick=guard(()=>reload(jobs.value))
  get('Close').onclick=()=>d.close()
  get('CSV').onclick=guard(()=>io.write('csv','Boltz comparison',exportRows(report),null))
  get('Queue').onclick=guard(async()=>{await io.pane('show',{id:jobs.value});d.close()})
  get('Run').onclick=guard(async()=>{
    if(proof()||fixture)throw Error('Submission disabled during isolated checks.')
    if(submitting)return
    const params=parameters({job:job?.id,chain:get('Chain').value,platform:dev.value,physics:get('Arm').value,
      seed:get('Seed').valueAsNumber,samples:get('N').valueAsNumber,prediction:selected})
    submitting=true;setup()
    try{
      const ticket=await io.compute('request',{kind,action:'submit',params,target:'local',receipt:true})
      await reload(ticket.id)
    }finally{submitting=false;setup()}
  })
  d.addEventListener('close',()=>{clearTimeout(timer);epoch++;d.remove()},{once:true})
  document.body.append(d)
  d.showModal()
  setup()
  reload(jobId)
}
