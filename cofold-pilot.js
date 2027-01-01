import {verifyState} from './state-api.js'

// Retrospective only. The retrieved rank uses the answer and cannot score new ligands.
export function rankingLimits(report,pool='baseline',metric='symmetry'){
  verifyState(report)
  if(!['baseline','diverse','prepared'].includes(pool)||!['symmetry','local'].includes(metric))throw Error('Unknown comparison')
  const counts={first:0,later:0,absent:0,failed:0}
  const rows=report.rows.map(c=>({
    code:c.code,title:c.title,
    trials:c.attempts.map(t=>{
      const poses=new Map(Object.values(t.searches).flatMap(s=>s.poses.map(p=>[p.key,p])))
      const ranked=t.orders[pool].map(id=>poses.get(id))
      const index=ranked.findIndex(p=>p[metric]<=2)
      const group=!ranked.length?'failed':index<0?'absent':index===0?'first':'later'
      counts[group]++
      const i=index>=0?index:ranked.reduce((best,p,i)=>p[metric]<ranked[best][metric]?i:best,0)
      return {seed:t.seed,rank:index+1,group,inspect:i,pose:ranked[i]?.key,error:ranked[i]?.[metric]}
    })
  }))
  return {counts,rows,n:Object.values(counts).reduce((a,b)=>a+b)}
}
export function queuePilot(io){
  if(globalThis.location?.search==='?proof=1'&&globalThis.proof)throw Error('Queue disabled during an isolated check.')
  return io.compute('request',{action:'submit',kind:'analysis_cofold_pilot',
    params:{protocol:'Public cofold smoke test'},target:'local',receipt:true})
}

const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
export function cofoldPilot({report,io,owner,onInspect,standalone=false}){
  const dlg=el('dialog')
  dlg.id='cofoldPilot'
  dlg.setAttribute('aria-labelledby','cfTitle')
  dlg.innerHTML=`
    <header><h2 id="cfTitle">Cofolding pilot</h2><span>Ligand pose recovery</span>
      <button id="cfDone">Done</button></header>
    <section class="cfBody">
      <div class="cfOptions"><label>Vina pool <select id="cfPool"><option value="baseline">Original × 2</option><option value="diverse">Original + alternative</option><option value="prepared">Site screen</option></select></label>
        <label>Receptor fit <select id="cfFit"><option value="symmetry">Whole protein</option><option value="local">Local site</option></select></label></div>
      <h3 id="cfLimit" aria-live="polite"></h3>
      <div id="cfStrip" aria-hidden="true"></div>
      <div id="cfKey"></div>
      <table aria-label="First recovered pose rank by seed"><thead><tr><th scope="col">Structure</th><th scope="col">Protein · ligand</th></tr></thead><tbody></tbody></table>
      <p id="cfGuide">Ranks show the first pose within 2 Å of the experimental ligand. Choose a seed to inspect that pose or the closest miss.</p>
      <div class="cfPair">
        <div><h4>Test additional poses</h4><p>Compare the predicted complex directly with the experiment. Fit the receptor and carry the ligand with it. Check the protein state separately.</p></div>
        <div><h4>Test a change in ranking</h4><p>Pick the existing pose closest to the prediction before reading the answer. Compare Boltz-2 with and without potentials at the same seed.</p></div>
      </div>
      <p class="cfNote">These are earlier Vina results. The export prepares public inputs for Chai-1 and Boltz-2. It runs neither model. The 6L8B receptor lacks residues 265–273. Review that gap before inference.</p>
    </section>
    <footer><span id="cfStatus" role="status">Local CPU · four public complexes · no project data</span><button id="cfOpen" hidden>Show in Scheduler</button><button id="cfSubmit" class="primary">Queue input export</button></footer>`
  const get=id=>dlg.querySelector('#cf'+id)
  const table=dlg.querySelector('table')
  const status=get('Status'),submit=get('Submit'),open=get('Open')
  if(standalone){
    get('Done').remove()
    submit.remove()
    status.textContent='Offline report · export available in the Peptide Studio preview'
  }
  function update(){
    const {counts,rows,n}=rankingLimits(report,get('Pool').value,get('Fit').value)
    const possible=counts.first+counts.later
    get('Limit').textContent='Reranking alone could recover at most '+possible+' of '+n+' trials'
    const strip=get('Strip'),key=get('Key')
    strip.replaceChildren()
    key.replaceChildren()
    for(const [k,name] of Object.entries({first:'ranked first',later:'ranked lower',absent:'missing from pool',failed:'failed searches'})){
      if(!counts[k])continue
      const seg=el('div','',k)
      seg.style.flex=counts[k]
      strip.append(seg)
      key.append(el('span',counts[k]+' '+name,k))
    }
    const tr=table.tHead.rows[0]
    while(tr.cells.length>2)tr.deleteCell(-1)
    for(const t of rows[0].trials)tr.append(Object.assign(el('th','Seed '+t.seed),{scope:'col'}))
    const body=table.tBodies[0]
    body.replaceChildren()
    for(const row of rows){
      const line=body.insertRow()
      line.append(Object.assign(el('th',row.code),{scope:'row'}))
      line.insertCell().textContent=row.title
      for(const t of row.trials){
        const label=t.rank?'Rank '+t.rank:t.pose?'Miss':'Failed'
        const b=el('button',label,t.group)
        b.disabled=!t.pose
        b.title=row.code+' · '+t.seed+' · '+label+(t.pose?' · '+t.error.toFixed(3)+' Å':'')
        b.setAttribute('aria-label',b.title)
        b.onclick=()=>{
          if(standalone){
            get('Guide').textContent=b.title+' · '+(t.rank?'First recovered pose':'Closest pose in the pool')+' · '+t.pose
          }else{
            dlg.close()
            onInspect(row.code,t,get('Pool').value,get('Fit').value)
          }
        }
        line.insertCell().append(b)
      }
    }
    get('Guide').textContent='Ranks show the first pose within 2 Å of the experimental ligand. Choose a seed to inspect that pose or the closest miss.'
  }
  get('Pool').onchange=get('Fit').onchange=update
  let id=''
  submit.onclick=async()=>{
    if(submit.disabled)return
    submit.disabled=true
    status.textContent='Submitting the public input export…'
    try{
      const job=await queuePilot(io)
      if(!job?.id)throw Error('No receipt. Check the Scheduler before retrying.')
      id=job.id
      status.textContent='Export submitted. Open the completed task’s output folder for the inputs and README.'
      open.hidden=false
      submit.hidden=true
    }catch(e){status.textContent=e.message;submit.disabled=false}
  }
  open.onclick=async()=>{
    try{await io.pane('show',{id});dlg.close();owner?.close()}
    catch(e){status.textContent=e.message}
  }
  if(!standalone)get('Done').onclick=()=>dlg.close()
  const dismiss=()=>dlg.close()
  owner?.addEventListener('close',dismiss,{once:true})
  dlg.addEventListener('close',()=>{owner?.removeEventListener('close',dismiss);dlg.remove()},{once:true})
  update()
  document.body.append(dlg)
  if(standalone){dlg.oncancel=e=>e.preventDefault();dlg.show()}else dlg.showModal()
}
