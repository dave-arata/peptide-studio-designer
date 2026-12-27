import {resolveBookmark} from './bookmarks.js'
import {insights} from './insights.js'
import {submitted} from './agent-effects.js'

const site=r=>r.chain+':'+r.number+(r.icode||'')
const fields=['region','partner','fit']
const numeric=['skip','end','every','blocks','cutoff','clusters']

export function selectionChoices(source,docs,ids=[]) {
  const choices=[]
  function index(model) {
    const counts=new Map()
    for(const r of model.residues) if(!r.hetero)counts.set(site(r),(counts.get(site(r))||0)+1)
    return counts
  }
  const counts=index(source)
  const picked=[...new Set(ids.map(i=>site(source.residues[source.atoms[i].ri])))]
  if(picked.length)choices.push({name:'Picked in playback',value:picked.join(',')})
  for(const doc of docs) {
    if(!doc.bookmarks?.selections?.length)continue
    const own=index(doc.model)
    for(const entry of doc.bookmarks.selections) {
      const {sites,missing}=resolveBookmark(doc.model,entry)
      const residues=sites.map(i=>doc.model.residues[i])
      const invalid=missing||!sites.length||residues.some(r=>!r||r.hetero||own.get(site(r))!==1||counts.get(site(r))!==1)
      const value=invalid?'':residues.map(site).join(',')
      const disabled=!!invalid||value.length>4096
      choices.push({name:doc.name+' · '+entry.name+(disabled?' (unavailable)':''),value,disabled})
    }
  }
  return choices
}

// Match the Scheduler's positive decimal replica IDs. Number() alone also
// accepts hex, signs, exponents and fractional spellings it will reject.
export function replicaIds(meta,value) {
  if(value==='all')return meta.replicas
  if(!/^[1-9][0-9]*(,[1-9][0-9]*){0,31}$/.test(value))
    throw Error('Enter all or a comma-separated list of replica numbers.')
  const ids=value.split(',').map(Number)
  if(new Set(ids).size!==ids.length||ids.some(id=>!meta.replicas.includes(id)))
    throw Error('Choose each replica once. Available replicas are '+meta.replicas.join(', ')+'.')
  return ids.sort((a,b)=>a-b)
}

export function samplePlan(meta,{skip,end,every,blocks}) {
  const stop=end||meta.production
  if(![skip,end,every,blocks].every(Number.isSafeInteger)||skip<0||every<1||blocks<2||blocks>10||
    skip>=stop||stop>meta.production||end>1000000||skip>999999||every>1000000)
    throw Error('Check the production interval, frame stride and block count.')
  const first=(Math.floor(skip/meta.stride)+1)*meta.stride
  const step=meta.stride*every
  const count=Math.max(0,1+Math.floor((stop-first)/step))
  if(count<2*blocks)throw Error('Only '+count+' sampled frames per replica. Each block needs at least two.')
  return {count,first,last:first+(count-1)*step,short:Math.floor(count/blocks)<20}
}

export function resultsFor(data,scope='mean') {
  const [rep,block]=scope.split('.').map(Number)
  const run=data.replicas.find(r=>r.replica===rep)
  const part=block?run?.blocks[block-1]:run
  if(scope!=='mean'&&!part)throw Error('Unknown replica or time block.')
  return data.sites.map(({site,residue},i)=>({
    site,residue,index:i,rmsf:part?part.rmsf[i]:data.rmsf.mean[i],
    contact:part?(part.hits?part.hits[i]*100/part.count:null):(data.occupancy?.mean[i]??null),
    hits:part&&part.hits?part.hits[i]+' / '+part.count:null,
    rmsfSD:part?null:(data.rmsf.sd?.[i]??null),contactSD:part?null:(data.occupancy?.sd?.[i]??null)
  }))
}

// A fixed range across the entire result makes a block comparable to another
// block. Unmeasured residues stay gray, distinct from a measured zero.
export function mapResults(model,data,scope,metric) {
  if(!['rmsf','contact'].includes(metric)||metric==='contact'&&!data.occupancy)
    throw Error('No measurements for this map.')
  let peak=0
  if(metric==='rmsf') {
    for(const run of data.replicas)for(const part of [run,...run.blocks])
      for(const value of part.rmsf)peak=Math.max(peak,value)
  }
  const max=metric==='contact'?100:Math.max(0.01,Math.ceil(peak*100)/100)
  const values=new Map(resultsFor(data,scope).map(r=>[r.site,r[metric]]))
  const samples=model.residues.map(r=>values.get(site(r))??null)
  const colors=samples.map(value=>{
    if(value===null)return 0xb5c0c7
    const t=Math.max(0,Math.min(1,value/max))
    const from=[255,231,146],to=[104,42,126]
    return from.reduce((rgb,c,i)=>rgb*256+Math.round(c+(to[i]-c)*t),0)
  })
  const [rep,block]=scope.split('.')
  const source=scope==='mean'?'Mean of '+data.replicas.length+' runs':'R'+rep+(block?' · block '+block:'')
  const label=metric==='rmsf'?'Cα RMSF':'Contact'
  return {max,colors,samples,source,label,unit:metric==='rmsf'?'Å':'%'}
}

function layout() {
  const dialog=document.createElement('dialog')
  dialog.id='ensemble'
  dialog.setAttribute('aria-labelledby','ensTitle')
  dialog.innerHTML=`
    <header><h2 id="ensTitle">Replica comparison</h2><span id="ensSource"></span>
      <button id="ensClose" aria-label="Close comparison">✕</button></header>
    <div class="ensNav">
      <button id="ensNew" aria-pressed="true">New analysis</button>
      <select id="ensHistory" aria-label="Saved analyses" disabled></select>
      <button id="ensRefresh">Refresh</button>
    </div>
    <section id="ensSetup">
      <p>Measure how far each Cα moves around its average position after alignment. Add contact partners to count the percentage of frames in contact.</p>
      <div id="ensMasks"></div>
      <p class="hint">Use chain and residue number, including any insertion code. Saved selections match by position across open tabs. All measured sites exclude the partners.</p>
      <div class="ensSampling">
        <label>Replicas<input id="ensRuns" value="all" placeholder="all or 1,3"></label>
        <label>Cutoff (Å)<input id="ensCutoff" type="number" min="1" max="12" step="any" value="4"></label>
        <label>Discard (ps)<input id="ensSkip" type="number" min="0" value="0"></label>
        <label>End (ps)<input id="ensEnd" type="number" min="0" placeholder="Full run"></label>
        <label>Every Nth frame<input id="ensEvery" type="number" min="1" value="1"></label>
        <label>Time blocks<input id="ensBlocks" type="number" min="2" max="10" value="2"></label>
        <label title="Group aligned measured Cα sites. Zero skips clustering.">Clusters<input id="ensClusters" type="number" min="0" max="12" value="0"></label>
      </div>
      <p id="ensSample"></p>
      <p class="hint" id="ensExplanation"></p>
      <label class="ensTarget">Run on <select id="ensDevice" disabled></select></label>
    </section>
    <section id="ensReport" hidden>
      <p id="ensSummary"></p>
      <div id="ensResults" hidden>
        <div id="ensInsights"></div>
        <div class="ensSwitch">
          <select id="ensScope" aria-label="Replica or block"></select>
          <label>Order by <select id="ensSort"><option value="index">Residue</option>
            <option value="rmsf">Highest RMSF</option><option value="contact">Highest contact</option></select></label>
          <input type="search" id="ensFilter" placeholder="Find a residue" aria-label="Filter results">
        </div>
        <div id="ensTable"><table><thead></thead><tbody></tbody></table></div>
        <p id="ensCaption" class="hint"></p>
        <details><summary>Sampling and interpretation</summary><div id="ensWarnings"></div></details>
      </div>
    </section>
    <div class="dialogButtons">
      <span id="ensStatus" role="status"></span>
      <button id="ensMapRmsf" hidden>Map RMSF</button>
      <button id="ensMapContact" hidden>Map contacts</button>
      <button id="ensReuse" hidden>Reuse settings</button>
      <button id="ensFiles" hidden>Open CSV folder</button>
      <button id="ensQueue" class="primary" disabled>Queue analysis</button>
    </div>`
  document.body.append(dialog)
  return dialog
}

export function openEnsemble(io,s,docs,pick,applyMap,analysis,jump) {
  const dialog=layout()
  const get=id=>dialog.querySelector('#ens'+id)
  const field=k=>get(k[0].toUpperCase()+k.slice(1))
  const {meta,source}=s
  const call=(action,data={})=>io.compute('ensemble',{id:s.id,token:meta.token,action,...data})
  const status=(message='',error=false)=>{
    get('Status').textContent=message
    get('Status').classList.toggle('ensError',error)
  }
  const fail=e=>status(e.message||String(e),true)
  const choices=selectionChoices(source,docs,s.ids)
  get('Source').textContent=meta.name
  get('Source').title=meta.name
  get('Close').onclick=()=>dialog.close()
  dialog.onclose=()=>dialog.remove()
  let current=null,result=null,history=[],busy=false,variants=[],devices=[]
  for(const [key,label,all] of [['region','Measure','All residues'],['partner','Contact with','No contacts'],['fit','Align on','All Cα sites']]) {
    const line=document.createElement('div')
    line.innerHTML='<label></label><select></select><input maxlength="4096" placeholder="A:12,B:17A">'
    const [title,select,input]=line.children
    title.textContent=label
    title.htmlFor=input.id='ens'+key[0].toUpperCase()+key.slice(1)
    select.id=input.id+'Select'
    select.setAttribute('aria-label',label+' selection')
    select.add(new Option(all,key==='partner'?'':'all'))
    select.add(new Option('Enter sites…','manual'))
    for(const [i,c] of choices.entries()) {
      const option=new Option(c.name,String(i))
      option.disabled=c.disabled
      select.add(option)
    }
    const apply=()=>{
      const manual=select.value==='manual'
      input.readOnly=!manual
      input.value=manual?'':select.selectedIndex<2?select.value:choices[+select.value].value
      input.placeholder=manual?'A:12,B:17A':(key==='partner'?'Optional':'All')
      input.title=input.value
      if(manual)input.focus()
    }
    apply()
    select.onchange=()=>{apply();preview()}
    get('Masks').append(line)
  }
  function read() {
    const p={runs:get('Runs').value.trim().replace(/\s*,\s*/g,',')}
    for(const k of fields)p[k]=field(k).value.trim()
    for(const k of numeric)p[k]=k==='end'&&!field(k).value?0:field(k).valueAsNumber
    if(!p.partner)p.cutoff=4
    return p
  }
  function preview() {
    const p=read()
    get('Cutoff').disabled=!p.partner
    const sample=get('Sample')
    let valid=false
    try {
      const plan=samplePlan(meta,p)
      const runs=replicaIds(meta,p.runs)
      if(!p.region||!p.fit)throw Error('Select sites for measurement and alignment.')
      if(!Number.isInteger(p.clusters)||p.clusters<0||p.clusters>Math.min(12,runs.length*plan.count))
        throw Error('Choose 0 to 12 clusters, up to the total number of sampled frames.')
      if(p.partner&&(!Number.isFinite(p.cutoff)||p.cutoff<1||p.cutoff>12))throw Error('Choose a cutoff from 1 to 12 Å.')
      sample.textContent=plan.count.toLocaleString()+' frames × '+runs.length+' replica'+(runs.length>1?'s':'')+' · '+plan.first+'–'+plan.last+' ps of production'+(plan.short?' · Short blocks':'')
      valid=true
    } catch(e) {sample.textContent=e.message}
    sample.classList.toggle('ensError',!valid)
    get('Explanation').textContent='Equilibration excluded. Production lasts '+meta.production+' ps with frames every '+meta.stride+' ps. '+
      (p.partner?'A contact counts once per frame if any matched heavy atom is within the cutoff of any partner. No periodic wrapping.':'Only protein atoms matched to the input are included.')
    get('Queue').disabled=busy||(!current&&(!valid||!get('Device').value))
  }
  get('Setup').oninput=preview
  function reuse() {
    const p=current.settings
    for(const k of fields) {
      const input=field(k),select=get(input.id.slice(3)+'Select')
      select.value=p[k]===select.options[0].value?p[k]:'manual'
      input.value=p[k]
      input.title=p[k]
      input.readOnly=select.value!=='manual'
    }
    for(const k of [...numeric,'runs'])field(k).value=k==='end'&&!p[k]?'':(p[k]??0)
    show()
  }
  function renderTable() {
    const scope=get('Scope').value
    const order=get('Sort').value
    const search=get('Filter').value.toLowerCase().trim()
    const table=get('Table').querySelector('table')
    const data=resultsFor(result,scope)
    const contacts=!!result.occupancy
    const mean=scope==='mean'
    const sd=mean&&!!result.rmsf.sd
    const max=data.reduce((total,r)=>Math.max(total,r.rmsf),1e-10)
    if(order!=='index')data.sort((a,b)=>b[order]-a[order]||a.index-b.index)
    const header=table.tHead
    const body=table.tBodies[0]
    header.replaceChildren()
    body.replaceChildren()
    const titles=['Residue','Cα RMSF (Å)']
    if(sd)titles.push('SD (Å)')
    if(contacts)titles.push('In contact',...(sd?['SD (pp)']:mean?[]:['Frames']))
    const tr=header.insertRow()
    for(const title of titles) {
      const th=document.createElement('th')
      th.textContent=title
      tr.append(th)
    }
    function measure(row,value,scale,unit) {
      const cell=row.insertCell()
      const bar=document.createElement('meter')
      bar.max=scale
      bar.value=value
      bar.setAttribute('aria-hidden','true')
      cell.append(bar,value.toFixed(unit?1:3)+unit)
    }
    for(const r of data) {
      if(search&&!(r.site+' '+r.residue).toLowerCase().includes(search))continue
      const row=body.insertRow()
      const button=document.createElement('button')
      button.textContent=r.site+'  '+r.residue
      button.title='Select Cα in playback'
      button.onclick=()=>{
        const id=source.atoms.findIndex(a=>a.name==='CA'&&site(source.residues[a.ri])===r.site)
        if(id>=0){dialog.close();pick(id)}
      }
      row.insertCell().append(button)
      measure(row,r.rmsf,max,'')
      if(sd)row.insertCell().textContent=r.rmsfSD.toFixed(3)
      if(contacts) {
        measure(row,r.contact,100,'%')
        if(sd)row.insertCell().textContent=r.contactSD.toFixed(1)
        else if(!mean)row.insertCell().textContent=r.hits
      }
    }
    if(!body.rows.length) {
      const cell=body.insertRow().insertCell()
      cell.colSpan=titles.length
      cell.textContent='No matching residues'
    }
    get('Table').scrollTop=0
    get('Caption').textContent=(sd?'SD shows variation between replicas'+(contacts?' (pp = percentage points)':'')+'. ':
      mean?'One replica. Between-run SD is unavailable. ':'Each block has its own mean coordinates. ')+
      'RMSF bars scale to the largest value in this view. Select a residue to locate it in playback.'
  }
  function display() {
    insights({host:get('Insights'),io,data:result,variants,devices,job:current,call,jump,close:()=>dialog.close()})
    const {replicas,sites,params}=result
    const run=replicas[0]
    get('Results').hidden=get('Files').hidden=false
    get('MapRmsf').hidden=false
    get('MapContact').hidden=!result.occupancy
    get('Summary').textContent=sites.length+' residues · '+replicas.length+' replica'+(replicas.length===1?'':'s')+
      ' · '+run.count.toLocaleString()+' frames each · '+run.first+'–'+run.last+' ps · '+result.fitCount+' Cα fit sites'+
      (params.partner?' · '+params.cutoff+' Å from '+(params.partner.length>25?params.partner.split(',').length+' partner sites':params.partner):'')
    const scope=get('Scope')
    scope.replaceChildren(new Option('Replica mean','mean'))
    for(const r of replicas) {
      scope.add(new Option('Replica '+r.replica,String(r.replica)))
      r.blocks.forEach((b,i)=>scope.add(new Option('R'+r.replica+' · Block '+(i+1)+'   '+b.first+'–'+b.last+' ps',r.replica+'.'+(i+1))))
    }
    get('Sort').value='index'
    get('Sort').options[2].disabled=!result.occupancy
    get('Filter').value=''
    get('Warnings').replaceChildren()
    for(const line of ['Measured sites · '+params.region,'Fit sites · '+params.fit,
        ...(params.partner?['Contact partners · '+params.partner]:[]),...result.warnings,'Trajectory SHA-256 · '+result.trajectory]) {
      const p=document.createElement('p')
      p.textContent=line
      get('Warnings').append(p)
    }
    renderTable()
  }
  function lock(value) {
    busy=value
    dialog.setAttribute('aria-busy',String(value))
    get('Refresh').disabled=get('New').disabled=get('Reuse').disabled=value
    get('History').disabled=value||!history.length
    preview()
  }
  async function show(job=null) {
    status()
    current=job
    result=null
    get('Insights').replaceChildren()
    get('Table').querySelector('tbody')?.replaceChildren()
    get('History').value=job?.id||''
    get('New').setAttribute('aria-pressed',String(!job))
    get('Setup').hidden=!!job
    get('Report').hidden=get('Reuse').hidden=!job
    get('Results').hidden=get('Files').hidden=true
    get('MapRmsf').hidden=get('MapContact').hidden=true
    get('Queue').textContent=job?'Show in Scheduler':'Queue analysis'
    get('Queue').dataset.agentJob=job?'':'new'
    preview()
    if(!job)return
    const p=job.settings
    get('Summary').textContent=job.state+' · '+(p.partner?'Contacts and RMSF':'RMSF')+' · '+p.blocks+' blocks · Replicas '+p.runs
    if(job.state!=='Complete') {
      status(job.state==='Held'?'Release this held task in Scheduler to start.':job.message,job.state==='Failed')
      return
    }
    lock(true)
    try {
      status('Checking results…')
      result=await call('result',{job:job.id})
      display()
      status()
    } catch(e) {fail(e)} finally {lock(false)}
  }
  async function refresh(selectId=current?.id) {
    lock(true)
    try {
      const data=await call('list')
      variants=data.variants||[]
      devices=data.devices
      const target=get('Device')
      const prior=target.value||'local'
      target.replaceChildren(...data.devices.map(d=>new Option(d.name+(d.id==='auto'?' · CPU':' · CPU'+(d.available===false?' (offline)':'')),d.id)))
      if(data.devices.some(d=>d.id===prior))target.value=prior
      target.disabled=false
      history=data.jobs
      get('History').replaceChildren(new Option('Saved analyses ('+history.length+')',''),
        ...history.map(j=>new Option(j.state+' · '+(j.settings.partner?'Contacts and RMSF':'RMSF')+' · '+j.id.slice(0,8),j.id)))
      await show(history.find(j=>j.id===selectId))
    } catch(e) {fail(e)} finally {lock(false)}
  }
  get('New').onclick=()=>show()
  get('Refresh').onclick=()=>refresh()
  get('Reuse').onclick=reuse
  for(const [id,metric] of [['MapRmsf','rmsf'],['MapContact','contact']]) {
    get(id).onclick=()=>{
      try {
        applyMap(mapResults(source,result,get('Scope').value,metric))
        dialog.close()
      } catch(e) {fail(e)}
    }
  }
  get('History').onchange=e=>show(history.find(j=>j.id===e.target.value))
  get('Filter').oninput=get('Scope').onchange=get('Sort').onchange=renderTable
  get('Files').onclick=()=>io.compute('open',{id:current.id,what:'output'}).catch(fail)
  get('Queue').onclick=async()=>{
    try {
      if(current) {
        await io.pane('show',{id:current.id})
        dialog.close()
        return
      }
      lock(true)
      status('Checking sites and trajectory…')
      const target=get('Device').value
      const job=await submitted(call('submit',{settings:read(),target}),target)
      await refresh(job.id)
    } catch(e) {fail(e)} finally {lock(false)}
  }
  dialog.showModal()
  refresh(analysis)
}
