import {deviceLabel} from './pane-state.js'
import {csv} from './reports.js'
import {surfaceSettings} from './surface.js'

export function checkedAreas(job,model) {
  const p=job.payload
  if (!p || p.method!=='heavy-atom-sr-v1' || p.units!=='angstrom^2' || p.digest!==job.digest ||
      p.settings?.probe!==job.settings.probe || p.settings?.points!==job.settings.points || !p.rows?.length)
    throw Error('The area report does not match this calculation.')
  let last=-1
  for (const row of p.rows) {
    const site=model.residues[row.ri]
    if (!Number.isInteger(row.ri)||row.ri<=last||!site||
        ['name','chain','number','icode','hetero'].some(k=>site[k]!==row[k])||
        !Number.isInteger(row.atoms)||row.atoms<1||row.atoms>site.atoms.length||
        Math.abs(row.isolated_A2-row.buried_A2-row.area_A2)>.00001)
      throw Error('Surface sites do not match the current revision.')
    last=row.ri
  }
  for (const k of ['area_A2','isolated_A2','buried_A2','atoms']){
    if (!Number.isFinite(p[k])||p.rows.some(row=>!Number.isFinite(row[k])||row[k]<0)||
        Math.abs(p.rows.reduce((s,r)=>s+r[k],0)-p[k])>.00001)throw Error('Invalid surface area totals.')
  }
  return p
}
export function areaCSV(p) {
  return csv([['chain','residue','insertion','name','heterogen','alternate','heavy_atoms','exposed_A2','isolated_chain_A2','buried_A2','probe_A','samples','pdb_sha256'],
    ...p.rows.map(r=>[r.chain,r.number,r.icode,r.name,r.hetero,r.altloc,r.atoms,r.area_A2,r.isolated_A2,r.buried_A2,p.settings.probe,p.settings.points,p.digest])])
}
const fmt=n=>n.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})
export function surfaceArea({body,actions,doc,api,run,apply,dialog,cancel,fail,clearError,preset,locate,markSite}){
  const io=window.studio
  body.innerHTML=[
    '<details class="panelSetup" id="saSetup" open><summary>Measurement settings</summary>',
    '<div class="saHeading"><b id="saScope"></b><span>All chains, including hidden chains and ligands. Water and hydrogen excluded.</span></div>',
    '<div class="saSettings">',
    '<label class="toolField">Probe (Å)<input id="saProbe" type="number" min="0" max="3" step="any" required></label>',
    '<label class="toolField">Points per atom<input id="saPoints" type="number" value="960" min="96" max="4096" required></label>',
    '<label class="toolField">CPU source<select id="saDevice"></select></label></div>',
    '</details><div class="saHistory"><select id="saJobs" aria-label="Surface results for this revision"></select><button id="saRefresh" class="outline">Refresh</button></div>',
    '<p id="saState" role="status"></p>',
    '<section id="saResult" hidden><div class="saStats"><div>Exposed area<b id="saTotal"></b></div><div>Buried by other chains<b id="saLoss"></b></div><div>Heavy atoms<b id="saAtoms"></b></div></div>',
    '<div class="saHistory"><select id="saOrder" aria-label="Order residues"><option value="area_A2">Most exposed</option><option value="buried_A2">Most buried by other chains</option><option value="ri">Sequence order</option></select>',
    '<button id="saInterface" class="outline">Select buried sites</button><button id="saCSV" class="outline">Export CSV</button></div>',
    '<div class="saHistory saPager"><button id="saPrevious">Previous</button><span id="saPage"></span><button id="saNext">Next</button></div>',
    '<div id="saRows" tabindex="0" aria-label="Surface area by residue"><table><thead><tr><th>Residue</th><th>Exposed Å²</th><th>Chain alone Å²</th><th>Buried Å²</th></tr></thead><tbody id="saSites"></tbody></table></div>',
    '<p id="saNotes"></p></section>',
    '<details><summary>How area is measured</summary><p>Shrake–Rupley sampling estimates the exposed portion of each heavy-atom sphere expanded by the probe. Use 1.4 Å for a water-sized probe or 0 for van der Waals area. Enclosed cavities can contribute. Estimates change with sampling density.</p>',
    '<p>Burial is the area lost relative to each chain alone in the same coordinates. Both sides of an interface count. Ligands share their PDB chain, so a ligand with the same chain ID as a protein will not count as a separate partner.</p>',
    '<p>Only occupied atoms in the first model are used. Shared atoms and the highest mean occupancy alternate are retained per residue. Coordinates are rounded to PDB precision.</p></details>'
  ].join('')
  actions.innerHTML='<button id="saConnect">Connect Scheduler…</button><button id="saOpen" hidden>Show in Scheduler</button><button id="saSubmit" class="primary" disabled>Queue held task</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#sa'+id)
  get('Scope').textContent=doc.model.residues.length.toLocaleString()+' residues and components · revision '+doc.cursor
  get('Probe').value=surfaceSettings({...doc.options.surface,probe:preset?.probe??doc.options.surface?.probe}).probe
  let history=[],active=null,data=null,page=0,ordered=[],timer
  const size=50
  function reset() {
    clearTimeout(timer)
    active=data=null
    clearError()
    get('Jobs').value=''
    get('Setup').open=true
    get('Open').hidden=get('Result').hidden=true
    get('State').textContent='New calculations start held. Release the task in Scheduler.'
    get('Submit').disabled=!get('Device').value
  }
  function table() {
    const nodes=get('Sites')
    nodes.replaceChildren()
    get('Rows').scrollTop=0
    for(const r of ordered.slice(page*size,(page+1)*size)){
      const tr=nodes.insertRow()
      const b=document.createElement('button')
      b.textContent=(r.chain||'–')+' · '+r.name+' '+r.number+r.icode
      tr.dataset.residue=r.ri
      b.onclick=()=>locate(r.ri)
      tr.insertCell().append(b)
      for(const k of ['area_A2','isolated_A2','buried_A2'])tr.insertCell().textContent=fmt(r[k])
    }
    markSite()
    get('Previous').disabled=!page
    get('Next').disabled=(page+1)*size>=ordered.length
    get('Page').textContent=(page*size+1)+'–'+Math.min(ordered.length,(page+1)*size)+' of '+ordered.length
  }
  function order(){
    page=0
    const k=get('Order').value
    ordered=[...data.rows].sort((a,b)=>k==='ri'?a.ri-b.ri:b[k]-a[k]||a.ri-b.ri)
    table()
  }
  function present(job) {
    reset()
    active=job
    get('Jobs').value=job.id
    get('Probe').value=job.settings.probe
    get('Points').value=job.settings.points
    get('Open').hidden=false
    get('Submit').disabled=!['Failed','Cancelled','Interrupted'].includes(job.state)||!get('Device').value
    get('State').textContent=job.state+' · '+(job.state==='Held'?'Release in Scheduler to start.':job.message||'Surface area calculation')+' · '+job.digest.slice(0,12)
    if(job.state==='Complete'){
      const p=checkedAreas(job,doc.model)
      data=p
      get('Result').hidden=false
      if(dialog.closest('#inspector'))get('Setup').open=false
      get('Total').textContent=fmt(p.area_A2)+' Å²'
      get('Loss').textContent=fmt(p.buried_A2)+' Å²'
      get('Atoms').textContent=p.atoms.toLocaleString()
      const summary=d=>Object.entries(d).map(([k,v])=>v+' '+k).join(', ')||'none'
      get('Notes').textContent='Excluded atom records · '+summary(p.excluded)+'. Elements using 1.70 Å fallback · '+summary(p.fallback)+'.'
      get('Interface').disabled=!p.rows.some(r=>r.buried_A2>=1)
      get('Interface').title='Select sites losing at least 1 Å² to other chains'
      order()
    }else if(!['Failed','Cancelled','Interrupted'].includes(job.state)){
      timer=setTimeout(()=>{if(dialog.open&&active===job)refresh(job.id)},12000)
    }
  }
  function refresh(id=get('Jobs').value,connect=false){
    const old=get('Device').value
    clearTimeout(timer)
    return run('Checking Scheduler…',async()=>{
      if(connect)await api.connect()
      if(!await api.location())return null
      const devices=(await api.devices()).filter(d=>d.kinds?.includes('analysis_surface')&&d.id!=='colab')
      const jobs=(await api.history()).filter(j=>j.kind==='surface')
      const match=jobs.find(j=>j.id===id)
      const job=match?await api.job('surface','status',match.settings):null
      return {devices,jobs,job}
    },result=>{
      reset()
      get('Device').replaceChildren()
      get('Jobs').replaceChildren(new Option('New measurement',''))
      if(!result){get('Submit').disabled=true;get('State').textContent='Connect to a trusted Compute Scheduler installation first.';return}
      const {devices,jobs,job}=result
      history=jobs
      const seen=new Set()
      for(const j of history){
        if(seen.has(j.key))continue
        seen.add(j.key)
        get('Jobs').add(new Option(j.settings.probe+' Å · '+j.settings.points+' points · '+j.state+' · '+j.id.slice(0,8),j.id))
      }
      for(const d of devices)get('Device').add(new Option(deviceLabel(d,'cpu'),d.id))
      if(devices.some(d=>d.id===old))get('Device').value=old
      else if(devices.some(d=>d.id==='auto'))get('Device').value='auto'
      get('Submit').disabled=!devices.length
      if(!devices.length)get('State').textContent='Update Compute Scheduler to the Designer 0.10 release for surface calculations.'
      if(job)present(job)
    })
  }
  for(const id of ['Probe','Points'])get(id).oninput=reset
  get('Jobs').onchange=()=>{const id=get('Jobs').value;reset();if(id)refresh(id)}
  get('Refresh').onclick=()=>refresh()
  get('Connect').onclick=()=>refresh('',true)
  get('Submit').onclick=()=>{
    const probe=get('Probe'),points=get('Points')
    if(!probe.validity.valid||!points.validity.valid)get('Setup').open=true
    if(!probe.reportValidity()||!points.reportValidity()||!get('Device').value)return
    api.route(get('Device').value)
    run('Saving the frozen revision…',()=>api.job('surface','submit',{probe:+probe.value,points:+points.value}),job=>{
      if(![...get('Jobs').options].some(o=>o.value===job.id))
        get('Jobs').add(new Option(job.settings.probe+' Å · '+job.settings.points+' points · '+job.state+' · '+job.id.slice(0,8),job.id))
      present(job)
      io.pane('refresh').catch(e=>fail(e.message))
    },true)
  }
  get('Open').onclick=()=>apply('Opening Scheduler…',()=>io.pane('show',{id:active.id}))
  get('Order').onchange=order
  function movePage(delta){
    page+=delta
    table()
    if(dialog.closest('#inspector'))get('Page').parentElement.scrollIntoView({block:'start'})
  }
  get('Previous').onclick=()=>movePage(-1)
  get('Next').onclick=()=>movePage(1)
  get('CSV').onclick=()=>run('Exporting residue areas…',()=>io.write('csv',doc.name+' surface r'+doc.cursor,areaCSV(data),null),()=>{})
  get('Interface').onclick=()=>apply('Selecting interface residues…',()=>api.highlightSites(data.rows.filter(r=>r.buried_A2>=1).map(r=>r.ri)))
  dialog.addEventListener('close',()=>clearTimeout(timer),{once:true})
  return ()=>refresh()
}
