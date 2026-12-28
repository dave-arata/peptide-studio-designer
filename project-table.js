import {csv} from './reports.js'
import {standardColumns,propertyPlan,applyProperties} from './entry-properties.js'
import {observationTarget,openObservation} from './workspace.js'

// Keep the source object with each row. Sorting must never change a target.
export function projectRows(docs,active){
  const pins=docs.map(doc=>doc.observation?.reference?.referenceId)
  return docs.map((doc,i)=>{
    const {name,cursor:revision,model,observation,dirty,roles,bookmarks}=doc
    const chains=new Set(),components=new Set()
    let residues=0
    for(const r of model.residues){
      if(!r.hetero){chains.add(r.chain);residues++}
      else if(!/^(HOH|WAT|H2O|DOD)$/.test(r.name))components.add(r.name)
    }
    const tags=Object.values(roles||{}).map(value=>value.role)
    const kind=tags.some(x=>x==='Heavy'||x==='Light')?'Antibody':
      chains.size>1?'Complex':tags.includes('Peptide')?'Peptide':'Protein'
    return {doc,model,index:i+1,name,revision,dirty,kind,source:doc.source||'',chains:chains.size,residues,
      atoms:model.atoms.length,components:[...components].join(', '),active:doc===active,
      bookmarks:bookmarks.views.length+bookmarks.selections.length,linked:!!observation,
      entryId:doc.entryId,properties:doc.properties||{},pin:observation?.reference?.observationId,
      task:observation?.taskId,ambiguous:!!pins[i]&&pins.filter(id=>id===pins[i]).length>1}
  })
}
const metrics={residues:'Residues',atoms:'Atoms',chains:'Chains',revision:'Revision',bookmarks:'Saved views & sets'}
const names=rows=>[...new Set(rows.flatMap(r=>Object.keys(r.properties||{})))].sort((a,b)=>a.localeCompare(b))
const numeric=s=>s!=null&&String(s).trim()!==''&&Number.isFinite(Number(s))?Number(s):null
const value=(row,key)=>key.startsWith('p:')?numeric(row.properties?.[key.slice(2)]):row[key]
function byMetric(a,b,metric,order){
  const x=value(a,metric),y=value(b,metric)
  if(x==null||y==null)return Number(x==null)-Number(y==null)
  return order==='asc'?x-y:y-x
}
export function visibleRows(rows,{query='',group='',order='',metric='residues'}={}){
  const terms=query.toLowerCase().trim().split(/\s+/)
  const label=row=>group==='kind'?row.kind:group==='link'?row.linked?'Investigator linked':'No link':
    group.startsWith('p:')?String(row.properties?.[group.slice(2)]??'Unassigned'):''
  return rows.filter(row=>{
    const text=[row.name,row.entryId,row.pin,row.task,row.source,row.components,row.kind,
      row.linked?'linked':'',row.dirty?'unsaved':'',...Object.entries(row.properties||{}).flat()].join(' ').toLowerCase()
    return terms.every(t=>text.includes(t))
  }).map(row=>({...row,group:label(row)})).sort((a,b)=>a.group.localeCompare(b.group)||
    (order==='name'?a.name.localeCompare(b.name,undefined,{numeric:true}):
      ['asc','desc'].includes(order)?byMetric(a,b,metric,order):0)||a.index-b.index)
}
export function projectCSV(rows){
  const fields=names(rows)
  return csv([[...standardColumns,...fields],
    ...rows.map(r=>[r.index,r.name,r.kind,r.source,r.revision,r.chains,r.residues,r.atoms,r.components,
      r.bookmarks,r.linked,r.dirty,r.entryId,r.pin,r.task,...fields.map(k=>r.properties?.[k])])])
}
export function reordered(docs,visible){
  const subset=new Set(visible.map(r=>r.doc))
  if(subset.size!==visible.length||visible.some(r=>!docs.includes(r.doc)))throw Error('Project list changed. Reopen this table.')
  let index=0
  return docs.map(doc=>subset.has(doc)?visible[index++].doc:doc)
}
export function projectTable({docs,current,act,io}){
  const source=current()
  let rows,visible=[],pending,busy=false
  if(!document.getElementById('ptbSheet')){
    const link=document.createElement('link')
    Object.assign(link,{id:'ptbSheet',rel:'stylesheet',href:new URL('./project-table.css',import.meta.url).href})
    document.head.append(link)
  }
  const dlg=document.createElement('dialog')
  dlg.id='projectTable'
  dlg.setAttribute('aria-labelledby','ptbHeading')
  dlg.innerHTML=`
    <header><h2 id="ptbHeading">Project table</h2><button type="button" aria-label="Close project table" id="ptbClose">×</button></header>
    <div class="ptbTools">
      <button id="ptbOpen" title="Add entries from another workspace">Open workspace…</button>
      <button id="ptbSave" class="outline" title="Save all tabs, edits, properties and layers in one file">Save workspace…</button>
      <button id="ptbLayers">Scene layers</button>
      <button id="ptbImport" aria-expanded="false" aria-controls="ptbImportBox">Import properties…</button>
      <button id="ptbExport">Export CSV…</button>
    </div>
    <div id="ptbImportBox" hidden>
      <p>Match CSV or TSV rows by <b>entry_id</b> or a unique <b>name</b>. Add columns such as Series or Score to an export. Blank cells keep existing values.</p>
      <input id="ptbFile" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" aria-label="Choose CSV or TSV table">
      <span id="ptbPlan" role="status"></span>
      <button id="ptbApply" class="primary" disabled>Apply properties</button>
    </div>
    <div class="ptbFilters">
      <label>Find an entry<input id="ptbQuery" autocomplete="off" type="search" placeholder="Name, component, property or ID"></label>
      <label>Group by<select id="ptbGroup"><option value="">None</option><option value="kind">Structure type</option><option value="link">Investigator link</option></select></label>
      <label>Plot<select id="ptbMetric"></select></label>
      <label>Order<select id="ptbOrder"><option value="">Tab order</option><option value="name">Name</option><option value="desc">Highest first</option><option value="asc">Lowest first</option></select></label>
    </div>
    <div class="ptbScroll">
      <table><thead><tr><th scope="col">Project</th><th scope="col">Chains</th><th scope="col">Residues</th><th scope="col">Atoms</th><th scope="col" id="ptbAxis"></th><th scope="col">Actions</th></tr></thead>
      <tbody></tbody></table>
      <p id="ptbEmpty" hidden>No matching tabs. Try a PDB ID or clear your search.</p>
    </div>
    <div class="ptbBottom"><div><strong id="ptbCount" role="status"></strong><p id="ptbDetails"></p></div>
    <button id="ptbOrderTabs" class="outline" title="Move matching tabs into the displayed order. Other tabs stay in place.">Apply order to tabs</button></div>`
  const get=id=>dlg.querySelector('#ptb'+id)
  const body=dlg.querySelector('tbody')
  const metric=get('Metric'),order=get('Order'),group=get('Group'),query=get('Query'),status=get('Count')
  const node=(tag,text,cls='')=>{
    const n=document.createElement(tag)
    n.textContent=text
    n.className=cls
    return n
  }
  const perform=fn=>async()=>{
    if(busy||!dlg.open)return
    busy=true
    dlg.setAttribute('aria-busy','true')
    try{
      if(source!==current()||source.preview)throw Error('Workspace changed. Reopen the table.')
      await fn()
    }catch(e){
      if(dlg.open)status.textContent=e.message
      else window.alert(e.message)
    }finally{busy=false;dlg.removeAttribute('aria-busy')}
  }
  function refresh(){
    rows=projectRows(docs,source)
    const old=[metric.value,group.value]
    metric.replaceChildren(...Object.entries(metrics).map(([key,label])=>new Option(label,key)))
    while(group.options.length>3)group.remove(3)
    for(const key of names(rows)){
      group.add(new Option(key,'p:'+key))
      if(rows.some(row=>value(row,'p:'+key)!=null))metric.add(new Option(key,'p:'+key))
    }
    if([...metric.options].some(o=>o.value===old[0]))metric.value=old[0]
    if([...group.options].some(o=>o.value===old[1]))group.value=old[1]
    render()
  }
  const actOn=(row,action)=>perform(async()=>{
    const index=docs.indexOf(row.doc)
    if(index<0||row.doc.model!==row.model||row.doc.cursor!==row.revision||row.doc.preview)
      throw Error('Entry changed. Reopen the project table.')
    const target=action==='observation'?await observationTarget(row.doc):null
    if(!dlg.open)return
    dlg.close()
    if(action==='compare')return act('differences',{referenceTab:index})
    if(target){
      await openObservation(target,docs,current,act)
      return act('observation')
    }
    if(!row.active)await act('tab',index)
    if(action!=='switch'&&current()===row.doc)await act(action)
  })

  function render(){
    body.replaceChildren()
    const key=metric.value
    get('Axis').textContent=metric.selectedOptions[0].text+' · relative'
    visible=visibleRows(rows,{query:query.value,group:group.value,metric:key,order:order.value})
    const scores=visible.map(r=>value(r,key)).filter(n=>n!=null)
    const max=Math.max(0,...scores),min=Math.min(0,...scores),scale=max-min||1
    let last=''
    for(const row of visible){
      if(row.group!==last){
        const tr=node('tr','','ptbGroup'),header=node('th',row.group)
        header.colSpan=6
        tr.append(header)
        body.append(tr)
        last=row.group
      }
      const tr=node('tr','','ptbEntry')
      tr.dataset.entry=row.entryId
      if(row.active)tr.setAttribute('aria-current','true')
      const project=node('th','')
      project.scope='row'
      const label=node('strong',row.index+' · '+row.name)
      project.append(label,node('small',[row.kind,'r'+row.revision,row.active?'Active':'',row.dirty?'Unsaved':''].filter(Boolean).join(' · ')))
      if(row.components)project.append(node('small',row.components))
      const fields=Object.entries(row.properties)
      const details=node('details','')
      details.append(node('summary',fields.length?fields.length+' properties':'Entry ID'))
      for(const [k,v] of [['Entry ID',row.entryId],...fields])details.append(node('small',k+' · '+v))
      project.append(details)
      const plot=node('td','','ptbPlot'),bar=node('span',''),n=value(row,key)
      bar.style.width=(Math.abs(n)*100/scale)+'%'
      bar.style.marginLeft=((Math.min(n,0)-min)*100/scale)+'%'
      if(n<0)bar.className='ptbNegative'
      plot.append(node('small',n==null?'—':String(n)),bar)
      const actions=node('td','')
      const add=(text,aria,action,cls='')=>{
        const button=node('button',text,cls)
        button.setAttribute('aria-label',aria+row.index)
        button.disabled=!!row.doc.preview||row.active&&['switch','compare'].includes(action)
        button.onclick=actOn(row,action)
        actions.append(button)
      }
      add(row.active?'Active':'Switch','Select project ','switch')
      add('Compare','Compare with project ','compare','outline')
      add('Tasks','Tasks for project ','scheduler')
      if(row.linked){
        const info=node('div','','ptbLinked')
        actions.append(info)
        const pin=row.doc.observation
        add('Pin · r'+pin.revision,'Open Investigator link for project ','observation')
        if(row.ambiguous)actions.append(node('small','Pin linked to multiple entries','ptbWarn'))
        if(row.task)actions.append(node('small','Inspection '+row.task.slice(0,8)))
      }
      tr.append(project,...[row.chains,row.residues,row.atoms].map(n=>node('td',n.toLocaleString())),plot,actions)
      body.append(tr)
    }
    status.textContent=visible.length+' of '+rows.length+' open projects'
    get('Details').textContent='Compare uses the chosen row as reference for '+source.name+' (r'+source.cursor+'). Save workspace keeps all tabs in their tab order.'
    get('Empty').hidden=visible.length>0
    get('Export').disabled=!visible.length
    get('OrderTabs').disabled=!visible.some((r,i)=>i>0&&r.index<visible[i-1].index)
  }
  get('OrderTabs').onclick=perform(async()=>{
    const list=reordered(docs,visible)
    for(const [to,doc] of list.entries()){
      const from=docs.indexOf(doc)
      if(from!==to)await act('move',{from,to})
    }
    group.value=order.value=''
    refresh()
    status.textContent='Tab order updated. Save the workspace to keep it.'
    query.focus()
  })
  get('Export').onclick=perform(async()=>{
    const result=await io.write('csv','Open projects',projectCSV(visible))
    if(result)status.textContent='Exported the filtered table.'
  })
  get('Save').onclick=perform(async()=>{
    if(await act('saveWorkspace')){
      refresh()
      status.textContent='Saved all '+docs.length+' entries in tab order.'
    }
  })
  get('Open').onclick=perform(async()=>{
    if(await act('openWorkspace'))dlg.close()
  })
  get('Layers').onclick=perform(async()=>{dlg.close();await act('layers')})
  const box=get('ImportBox'),file=get('File'),apply=get('Apply'),plan=get('Plan')
  function resetImport(){
    pending=null
    file.value=''
    plan.textContent=''
    apply.disabled=true
  }
  get('Import').onclick=()=>{
    resetImport()
    box.hidden=!box.hidden
    get('Import').setAttribute('aria-expanded',String(!box.hidden))
    if(!box.hidden)file.focus()
  }
  file.onchange=async()=>{
    const f=file.files[0]
    pending=null
    apply.disabled=true
    if(!f)return
    try{
      if(f.size>2*1024*1024)throw Error('Choose a table under 2 MB.')
      const text=await f.text()
      if(f!==file.files[0]||!dlg.open)return
      pending=propertyPlan(text,docs)
      plan.textContent='Update '+pending.changes+' value(s) in '+pending.updates.length+' entry/entries · '+pending.fields.join(', ')
      apply.disabled=false
    }catch(e){plan.textContent=e.message}
  }
  apply.onclick=perform(async()=>{
    if(!pending)return
    const n=pending.changes
    applyProperties(pending,docs)
    resetImport()
    box.hidden=true
    get('Import').setAttribute('aria-expanded','false')
    await act('refreshWorkspace')
    refresh()
    status.textContent='Imported '+n+' values. Save the workspace to keep them.'
    get('Import').focus()
  })
  get('Close').onclick=()=>dlg.close()
  query.oninput=metric.onchange=order.onchange=group.onchange=render
  dlg.onclose=()=>dlg.remove()
  document.body.append(dlg)
  refresh()
  dlg.showModal()
  query.focus()
}
