import {AA,mutate,substitutionSite} from './model.js'
import {selectedSites} from './bookmarks.js'
import {csv} from './reports.js'
import {deviceLabel} from './pane-state.js'
import {Viewport} from './viewport.js'

const letters=Object.keys(AA).sort()
const code=name=>letters.find(l=>AA[l]===name)
const site=r=>(r.chain||'–')+' · '+r.name+' '+r.number+r.icode
const mutation=(m,v)=>site(m.residues[v.ri])+' → '+v.to
const capacity=384
const volume=n=>n.toLocaleString('en-US')
const plural=(n,word)=>volume(n)+' '+word+(n===1?'':'s')
const isHeavy=a=>!['H','D','T'].includes(a.element.toUpperCase())
const allowed=r=>r&&!r.hetero&&!!code(r.name)
const builders=new WeakMap()

function builder(m,ri){
  if(!builders.has(m))builders.set(m,new Map())
  const cache=builders.get(m)
  if(!cache.has(ri)){
    try {cache.set(ri,substitutionSite(m,ri))}
    catch(e){throw Error(site(m.residues[ri])+' · '+e.message)}
  }
  return cache.get(ri)
}

// A scan is a union of single substitutions. It never builds the Cartesian
// product of sites or mutates the parent serially.
export function planVariants(m,sites,choices,cutoff) {
  const ids=[...new Set(sites)].sort((a,b)=>a-b)
  const targets=[...new Set(choices)].sort()
  if(!ids.length||ids.some(i=>!Number.isInteger(i)||!allowed(m.residues[i])))
    throw Error('Select at least one standard protein site.')
  if(!targets.length||targets.some(a=>!letters.includes(a)))throw Error('Choose replacement amino acids.')
  if(!Number.isFinite(cutoff)||cutoff<2||cutoff>8)throw Error('Choose a contact distance between 2 and 8 Å.')
  const changes=ids.reduce((n,i)=>n+targets.length-Number(targets.includes(code(m.residues[i].name))),0)
  if(!changes)throw Error('All replacements match the parent. Choose another amino acid.')
  if(changes>capacity)throw Error(volume(changes)+' variants exceed the 384 per batch limit. Reduce the sites or replacements.')
  const variants=[]
  let pairs=0
  for(const ri of ids) {
    const r=m.residues[ri]
    if(targets.length===1&&r.name===AA[targets[0]])continue
    const template=builder(m,ri)
    for(const letter of targets){
      if(AA[letter]===r.name)continue
      const {atoms,sideAtoms}=template.build(letter)
      variants.push({ri,to:AA[letter],atoms})
      pairs+=(template.sideAtoms+sideAtoms)*(m.atoms.length-r.atoms.length)
    }
  }
  const changed=new Set(variants.map(v=>v.ri)).size
  return {settings:{cutoff,variants},pairs,changed,protectedCount:m.residues.length-changed}
}

function summary(v){
  let gained=0,lost=0,retained=0
  for(const c of v.contacts){
    if(c.before===null)gained++
    else if(c.dist===null)lost++
    else retained++
  }
  return {gained,lost,retained}
}

export function checkedVariants(job,m) {
  const {settings,payload:p}=job
  const {cutoff,variants}=settings
  if(!p||p.method!=='fixed-parent-sidechain-v1'||p.units!=='angstrom'||!job.digest||p.digest!==job.digest||p.cutoff!==cutoff||!(cutoff>=2&&cutoff<=8)||
      !variants?.length||variants.length>capacity||!Array.isArray(p.results)||p.results.length!==variants.length)
    throw Error('The batch does not match this revision or contact distance.')
  const seen=new Set()
  return p.results.map((v,i)=>{
    const {ri,to,contacts}=v
    const target=variants[i],r=m.residues[ri]
    if(!Number.isInteger(ri)||!allowed(r)||v.parent!==r.name||to===r.name||!code(to)||target.ri!==ri||target.to!==to||
        seen.has(ri+to)||!Array.isArray(contacts)||![v.clashes,v.beforeClashes].every(n=>Number.isSafeInteger(n)&&n>=0))
      throw Error('Invalid variant identity or clash counts.')
    seen.add(ri+to)
    const atoms=builder(m,ri).build(code(to)).atoms
    if(atoms.length!==target.atoms?.length||atoms.some((a,k)=>Object.keys(a).some(key=>a[key]!==target.atoms[k][key])))
      throw Error('Rebuilt coordinates differ from the submitted variant.')
    const partners=new Set()
    for(const c of contacts){
      if(!Number.isInteger(c.ri)||!m.residues[c.ri]||c.ri===ri||partners.has(c.ri)||
          (c.dist===null&&c.before===null)||
          ![c.before,c.dist].every(d=>d===null||Number.isFinite(d)&&d>=0&&d<=cutoff+.00001))
        throw Error('Invalid contact partner or distance.')
      partners.add(c.ri)
    }
    return {...v,index:i,...summary(v)}
  })
}

export function variantsCSV(job,m,results){
  const rows=[['job','pdb_sha256','revision','cutoff_A','site_index','site','to','parent_clash_pairs','variant_clash_pairs',
    'gained','lost','retained','neighbor_index','neighbor','parent_A','variant_A','change']]
  for(const v of results)for(const c of (v.contacts.length?v.contacts:[null])){
    rows.push([job.id,job.digest,job.revision,job.settings.cutoff,v.ri,site(m.residues[v.ri]),v.to,
      v.beforeClashes,v.clashes,v.gained,v.lost,v.retained,c?.ri,c?site(m.residues[c.ri]):'',c?.before,c?.dist,
      !c?'none':c.before===null?'gained':c.dist===null?'lost':'retained'])
  }
  return csv(rows)
}

function links(model,result) {
  const lines=[]
  for(const c of result.contacts){
    if(c.dist===null||!Array.isArray(c.pair))continue
    const atoms=(ri,name)=>model.residues[ri].atoms.map(i=>model.atoms[i]).filter(a=>a.name===name&&isHeavy(a))
    const a=atoms(result.ri,c.pair[0])[0]
    if(!a)continue
    const b=atoms(c.ri,c.pair[1]).find(b=>Math.abs(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)-c.dist)<.003)
    if(b)lines.push({a,b})
  }
  return lines
}

export function variantBatch({body,actions,doc,api,run,apply,dialog,cancel,fail,clearError}) {
  body.innerHTML=[
    '<section id="vbStage"><div id="vbHeader"><b id="vbLabel"></b><span id="vbRevision"></span></div>',
    '<div id="vbCanvas" class="dkViewport" aria-label="Variant structure and contact partners"></div>',
    '<div class="vbBar"><button class="outline" id="vbFit">Fit site</button><label><input type="checkbox" id="vbParent" checked> Overlay parent</label>',
    '<button id="vbImage">Save PNG</button></div><div id="vbLegend"></div></section>',
    '<section id="vbSide"><div class="vbBar"><select id="vbJobs" aria-label="Batches for this revision"><option value="">New batch</option></select>',
    '<button id="vbRefresh" class="outline">Refresh</button></div>',
    '<div id="vbDesign"><div class="vbBar"><b>Mutable residues</b><button id="vbSelection">Use selection</button><button id="vbClear">Clear</button></div>',
    '<div class="vbBar"><select id="vbChain" aria-label="Chain"><option value="">All chains</option></select>',
    '<input id="vbFilter" type="search" aria-label="Find residues" placeholder="Find a site or number">',
    '<label><input type="checkbox" id="vbChosen"> Selected</label></div>',
    '<div id="vbSites"></div><div class="vbBar vbNote"><span id="vbCount"></span><button id="vbPrev">Previous</button><button id="vbNext">Next</button></div>',
    '<div class="vbBar"><b>Replacement amino acids</b><button id="vbAlanine">Ala scan</button><button id="vbAll">All 20</button><button id="vbNone">None</button></div>',
    '<div id="vbCodes" role="group" aria-label="Amino acid codes"></div>',
    '<div class="vbBar vbFields"><label class="toolField">Contacts (Å)<input id="vbCutoff" type="number" min="2" max="8" step="0.1" value="4" required></label>',
    '<label class="toolField">CPU source<select id="vbDevice"></select></label></div>',
    '<div id="vbEstimate" role="status"></div></div>',
    '<p id="vbState" role="status"></p>',
    '<div id="vbPending" hidden></div>',
    '<section id="vbReport" hidden><div class="vbBar"><b id="vbTotal"></b>',
    '<select id="vbSort" aria-label="Row order"><option value="index">Site order</option><option value="clashes">Most clashes</option>',
    '<option value="gained">Most gained</option><option value="lost">Most lost</option></select></div>',
    '<div class="vbScroll"><table id="vbRows"><thead><tr><th>Mutation</th><th>Gained</th><th>Lost</th><th>Clashes</th></tr></thead><tbody></tbody></table></div>',
    '<p id="vbDetail"></p><div class="vbScroll"><table id="vbContacts"><thead><tr><th>Neighbor</th><th>Parent Å</th><th>Variant Å</th><th>Change</th></tr></thead><tbody></tbody></table></div>',
    '<p class="vbNote">A dash means no side-chain contact within the cutoff. Glycine has no side-chain heavy atoms. Clashes count atom pairs below 2 Å.</p></section>',
    '<details><summary>Method and limitations</summary><p>Each variant changes one site on the same parent. All other residues stay fixed. Identical replacements are skipped. The first template orientation is used without relaxation. These models describe geometry only.</p>',
    '<p>Scheduler measures the shortest distances between the edited side chain and other residues, including ligands. Water, hydrogen and unoccupied atoms are excluded. Other sites use one alternate per residue. Coordinates are rounded to PDB precision.</p>',
    '<p>The estimate counts possible side-chain atom pairs in the parent and each variant before excluding distant atoms. Actual runtime depends on local density and CPU speed.</p></details></section>'
  ].join('')
  actions.innerHTML='<button id="vbConnect">Connect Scheduler…</button><button id="vbOpen" hidden>Show in Scheduler</button><button id="vbCSV" hidden>Export CSV</button><button class="primary" id="vbFork" hidden>Open variant in new tab</button><button class="primary" id="vbSubmit" disabled>Queue held batch</button>'
  cancel.textContent='Close'
  const io=window.studio,m=doc.model
  const get=id=>dialog.querySelector('#vb'+id)
  const safe=fn=>()=>{try{fn()}catch(e){fail(e.message)}}
  const eligible=m.residues.flatMap((r,i)=>allowed(r)?[i]:[])
  const original=selectedSites(doc.options).filter(i=>allowed(m.residues[i]))
  const sites=new Set(original),targets=new Set('ASV')
  const pageSize=48
  let page=0,plan=null,view,preview,active=null,current=null,rows=[],history=[],timer
  get('Revision').textContent='Parent · r'+doc.cursor
  for(const chain of new Set(eligible.map(i=>m.residues[i].chain)))
    get('Chain').add(new Option('Chain '+(chain||'–'),'#'+chain))
  function draw(v,result=false,reset=false){
    const sameSite=preview?.ri===v.ri&&preview.result===result
    const camera=!reset&&sameSite?view.getCamera():null
    if(preview?.ri!==v.ri||preview?.to!==v.to||preview.result!==result)
      preview={...v,result,model:mutate(m,v.ri,code(v.to),0)}
    const changed=preview.model
    const isolate=[v.ri,...(result?v.contacts.map(c=>c.ri):[v.ri-1,v.ri+1].filter(i=>m.residues[i]?.chain===m.residues[v.ri].chain))]
    view.setModel(changed,{style:'sticks',color:'element',selected:v.ri,ligands:true,isolate,
      ghost:get('Parent').checked?m:null})
    view.dockOverlay({lines:result?links(changed,v):[]})
    if(camera)view.setCamera(camera)
    get('Label').textContent=mutation(m,v)
    get('Legend').textContent=result?'Orange marks the edited site. Dashed lines show variant contacts. Click a neighbor to highlight it in cyan.':'First variant with adjacent sequence positions. Contact partners appear after the batch runs.'
    get('Fit').disabled=get('Parent').disabled=get('Image').disabled=false
  }
  function clearView(){
    if(!preview&&view.model)return
    preview=null
    view.setModel(m,{style:'cartoon'})
    view.dockOverlay({})
    get('Label').textContent='Parent structure'
    get('Legend').textContent='Select sites and replacements to preview one change.'
    get('Fit').disabled=get('Parent').disabled=get('Image').disabled=true
  }
  function estimate(){
    clearError()
    plan=null
    const node=get('Estimate')
    try{
      if(!get('Cutoff').validity.valid)throw Error('Choose a distance from 2 to 8 Å in 0.1 Å increments.')
      const next=planVariants(m,sites,targets,+get('Cutoff').value)
      const first=next.settings.variants[0]
      if(preview?.ri!==first.ri||preview?.to!==first.to||preview.result)draw(first)
      plan=next
      node.textContent=plural(next.settings.variants.length,'single substitution')+' · '+plural(next.changed,'mutable site')+' · '+volume(next.protectedCount)+' fixed residues and components. One CPU job, up to '+volume(next.pairs)+' atom pairs to check.'
    }catch(e){node.textContent=e.message;clearView()}
    node.classList.toggle('vbWarning',!plan)
    get('Submit').disabled=!plan||!get('Device').value
  }
  function list(){
    const q=get('Filter').value.trim().toUpperCase(),chain=get('Chain').value
    const matches=eligible.filter(i=>(!chain||'#'+m.residues[i].chain===chain)&&
      (!q||site(m.residues[i]).toUpperCase().includes(q))&&(!get('Chosen').checked||sites.has(i)))
    page=Math.min(page,Math.max(0,Math.ceil(matches.length/pageSize)-1))
    const start=page*pageSize,container=get('Sites')
    container.replaceChildren()
    const count=()=>{get('Count').textContent=sites.size+' selected · '+(matches.length?(start+1)+'–'+Math.min(start+pageSize,matches.length)+' of '+matches.length:'No matches')}
    count()
    for(const ri of matches.slice(start,start+pageSize)){
      const label=document.createElement('label'),input=document.createElement('input')
      input.type='checkbox'
      input.value=ri
      input.checked=sites.has(ri)
      input.onchange=()=>{
        if(input.checked)sites.add(ri)
        else sites.delete(ri)
        if(get('Chosen').checked)list()
        else count()
        estimate()
      }
      label.append(input,site(m.residues[ri]))
      container.append(label)
    }
    get('Prev').disabled=!page
    get('Next').disabled=start+pageSize>=matches.length
  }
  function select(ids){
    sites.clear()
    for(const i of ids)sites.add(i)
    get('Chosen').checked=sites.size>0
    get('Chain').value=get('Filter').value=''
    page=0
    list()
    estimate()
  }
  function replacements(codes){
    targets.clear()
    for(const l of codes)targets.add(l)
    for(const b of get('Codes').children)b.setAttribute('aria-pressed',targets.has(b.textContent))
    estimate()
  }
  for(const l of letters){
    const b=document.createElement('button')
    b.title=AA[l]
    b.textContent=l
    b.setAttribute('aria-label',AA[l])
    b.setAttribute('aria-pressed',targets.has(l))
    b.onclick=()=>replacements(targets.has(l)?[...targets].filter(a=>a!==l):[...targets,l])
    get('Codes').append(b)
  }

  function inspect(row){
    current=row
    draw(row,true)
    for(const tr of get('Rows').tBodies[0].rows){
      const b=tr.querySelector('button')
      b.setAttribute('aria-pressed',+b.value===row.index)
      tr.classList.toggle('chosen',+b.value===row.index)
    }
    get('Detail').textContent=mutation(m,row)+' · '+plural(row.retained,'contact')+' retained · '+row.beforeClashes+' → '+row.clashes+' clash pairs'
    const body=get('Contacts').tBodies[0]
    body.replaceChildren()
    for(const c of row.contacts){
      const tr=body.insertRow(),b=document.createElement('button')
      b.textContent=site(m.residues[c.ri])
      b.onclick=()=>view.update({marked:[row.ri,c.ri]})
      b.title='Highlight this neighbor in cyan'
      tr.insertCell().append(b)
      tr.insertCell().textContent=c.before===null?'—':c.before.toFixed(2)
      tr.insertCell().textContent=c.dist===null?'—':c.dist.toFixed(2)
      tr.insertCell().textContent=c.dist===null?'Lost':c.before===null?'Gained':'Kept'
    }
    if(!row.contacts.length){
      const cell=body.insertRow().insertCell()
      cell.colSpan=4
      cell.textContent='No side-chain contacts in either structure.'
    }
  }
  function report(){
    const body=get('Rows').tBodies[0],field=get('Sort').value
    body.replaceChildren()
    const ordered=[...rows].sort((a,b)=>field==='index'?a.index-b.index:b[field]-a[field]||a.index-b.index)
    for(const row of ordered){
      const tr=body.insertRow(),b=document.createElement('button')
      b.textContent=mutation(m,row)
      b.value=row.index
      b.onclick=safe(()=>inspect(row))
      tr.onclick=e=>{if(!e.target.closest('button'))b.click()}
      tr.insertCell().append(b)
      for(const n of [row.gained,row.lost,row.clashes])tr.insertCell().textContent=n
      if(row.clashes)tr.lastChild.className='vbWarning'
    }
    inspect(ordered[0])
    body.closest('.vbScroll').scrollTop=0
  }
  function reset(){
    clearTimeout(timer)
    clearError()
    active=current=null
    rows=[]
    get('Report').hidden=get('Pending').hidden=get('Open').hidden=get('CSV').hidden=get('Fork').hidden=true
    get('Design').hidden=get('Submit').hidden=false
    get('State').textContent=get('Device').value?'Release the held batch in Scheduler when ready.':'Connect an updated Compute Scheduler to queue this batch.'
    get('Jobs').value=''
    estimate()
  }
  const caption=job=>plural(job.settings.variants.length,'variant')+' · '+job.settings.cutoff+' Å · '+job.state+' · '+job.id.slice(0,8)
  function present(job){
    clearTimeout(timer)
    active=job
    let option=[...get('Jobs').options].find(o=>o.value===job.id||o.dataset.key===job.key)
    if(!option){option=new Option();get('Jobs').add(option)}
    option.value=job.id
    option.textContent=caption(job)
    option.dataset.key=job.key
    get('Jobs').value=job.id
    get('Open').hidden=false
    get('Design').hidden=get('Submit').hidden=true
    get('Report').hidden=get('CSV').hidden=get('Fork').hidden=true
    get('State').textContent=job.state+' · '+(job.state==='Held'?'Release this batch in Scheduler to begin.':job.message||'Single-site comparison')
    get('Pending').hidden=true
    if(job.state==='Complete'){
      rows=checkedVariants(job,m)
      get('Report').hidden=false
      get('Total').textContent=plural(rows.length,'variant')+' · '+job.settings.cutoff+' Å'
      report()
      get('CSV').hidden=get('Fork').hidden=false
    } else {
      const v=job.settings.variants
      get('Pending').hidden=false
      get('Pending').textContent=v.map(row=>mutation(m,row)).join('   /   ')
      draw(v[0])
      if(!['Cancelled','Failed','Interrupted'].includes(job.state)){
        timer=setTimeout(()=>{if(dialog.open&&active===job)refresh(job.id)},12000)
      }else {
        get('Submit').hidden=false
        get('Submit').disabled=!get('Device').value
        get('Submit').textContent='Retry held batch'
      }
    }
  }
  function refresh(id=get('Jobs').value,connect=false){
    clearTimeout(timer)
    const old=get('Device').value
    return run('Checking Scheduler…',async()=>{
      if(connect)await api.connect()
      if(!await api.location())return null
      const devices=(await api.devices()).filter(d=>d.kinds?.includes('analysis_variants')&&d.id!=='colab')
      const jobs=(await api.history()).filter(j=>j.kind==='variants')
      const match=jobs.find(j=>j.id===id)
      const job=match?await api.job('variants','status',match.settings):null
      return {devices,jobs,job}
    },r=>{
      history=r?.jobs||[]
      get('Device').replaceChildren()
      get('Jobs').replaceChildren(new Option('New batch',''))
      const seen=new Set()
      for(const j of history){
        if(seen.has(j.key))continue
        seen.add(j.key)
        const option=new Option(caption(j),j.id)
        option.dataset.key=j.key
        get('Jobs').add(option)
      }
      for(const d of r?.devices||[])get('Device').add(new Option(deviceLabel(d,'cpu'),d.id))
      if(r?.devices.some(d=>d.id===old))get('Device').value=old
      else if(r?.devices.some(d=>d.id==='auto'))get('Device').value='auto'
      get('Submit').textContent='Queue held batch'
      if(r?.job)present(r.job)
      else reset()
    })
  }
  get('Fit').onclick=()=>view.fit()
  get('Parent').onchange=()=>view.update({ghost:get('Parent').checked?m:null})
  get('Image').onclick=()=>run('Exporting image…',()=>io.write('png',doc.name+' variant r'+doc.cursor,view.snapshot(),null),()=>{})
  get('Filter').oninput=get('Chain').onchange=get('Chosen').onchange=()=>{page=0;list()}
  get('Selection').onclick=()=>select(original)
  get('Clear').onclick=()=>select([])
  get('Next').onclick=()=>{page++;list()}
  get('Prev').onclick=()=>{page--;list()}
  get('All').onclick=()=>replacements(letters)
  get('None').onclick=()=>replacements([])
  get('Alanine').onclick=()=>replacements(['A'])
  get('Cutoff').oninput=estimate
  get('Jobs').onchange=()=>refresh()
  get('Refresh').onclick=()=>refresh()
  get('Connect').onclick=()=>refresh(get('Jobs').value,true)
  get('Submit').onclick=()=>{
    const settings=active?.settings||plan?.settings
    if(!settings||!get('Device').value)return
    api.route(get('Device').value)
    run('Saving the frozen parent and variants…',()=>api.job('variants','submit',settings),job=>{
      present(job)
      io.pane('refresh').catch(e=>fail(e.message))
    },true)
  }
  get('Open').onclick=()=>apply('Opening Scheduler…',()=>io.pane('show',{id:active.id}))
  get('Sort').onchange=safe(report)
  get('CSV').onclick=()=>run('Saving results…',()=>io.write('csv',doc.name+' variants r'+doc.cursor,variantsCSV(active,m,rows),null),()=>{})
  get('Fork').onclick=()=>apply('Opening variant…',()=>api.forkVariant(current.ri,code(current.to),mutation(m,current)))
  dialog.addEventListener('close',()=>{clearTimeout(timer);view?.dispose()},{once:true})
  return safe(()=>{
    view=new Viewport(get('Canvas'))
    page=Math.max(0,Math.floor(eligible.indexOf(original[0])/pageSize))
    list()
    get('Sites').querySelector('input:checked')?.scrollIntoView({block:'nearest'})
    reset()
    refresh()
  })
}
