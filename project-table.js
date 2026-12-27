import {csv} from './reports.js'

// Keep the source object with each row. Sorting must never change a target.
export function projectRows(docs,active){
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
      bookmarks:bookmarks.views.length+bookmarks.selections.length,linked:!!observation}
  })
}
const metrics={residues:'Residues',atoms:'Atoms',chains:'Chains',revision:'Revision',bookmarks:'Saved views & sets'}
export function visibleRows(rows,{query='',group='',order='',metric='residues'}={}){
  const terms=query.toLowerCase().trim().split(/\s+/)
  const label=row=>group==='kind'?row.kind:group==='link'?row.linked?'Investigator linked':'No link':''
  return rows.filter(row=>{
    const text=[row.name,row.source,row.components,row.kind,row.linked?'linked':'',row.dirty?'unsaved':''].join(' ').toLowerCase()
    return terms.every(t=>text.includes(t))
  }).map(row=>({...row,group:label(row)})).sort((a,b)=>a.group.localeCompare(b.group)||
    (order==='name'?a.name.localeCompare(b.name,undefined,{numeric:true}):
      order==='asc'?a[metric]-b[metric]:order==='desc'?b[metric]-a[metric]:0)||a.index-b.index)
}
export function projectCSV(rows){
  return csv([['tab','name','type','source','revision','polymer_chains','polymer_residues','atoms','other_components','bookmarks','investigator_link','unsaved'],
    ...rows.map(r=>[r.index,r.name,r.kind,r.source,r.revision,r.chains,r.residues,r.atoms,r.components,r.bookmarks,r.linked,r.dirty])])
}
export function projectTable({docs,current,act,io}){
  const source=current(),rows=projectRows(docs,source)
  const dlg=document.createElement('dialog')
  dlg.id='projectTable'
  dlg.setAttribute('aria-labelledby','ptbHeading')
  dlg.innerHTML=`
    <header><h2 id="ptbHeading">Project table</h2><button type="button" aria-label="Close project table" id="ptbClose">×</button></header>
    <div class="ptbFilters">
      <label>Find an open project<input id="ptbQuery" autocomplete="off" type="search" placeholder="Name, PDB ID or component"></label>
      <label>Group by<select id="ptbGroup"><option value="">None</option><option value="kind">Structure type</option><option value="link">Investigator link</option></select></label>
      <label>Plot<select id="ptbMetric"></select></label>
      <label>Order<select id="ptbOrder"><option value="">Tab order</option><option value="name">Name</option><option value="desc">Highest first</option><option value="asc">Lowest first</option></select></label>
    </div>
    <div class="ptbScroll">
      <table><thead><tr><th scope="col">Project</th><th scope="col">Chains</th><th scope="col">Residues</th><th scope="col">Atoms</th><th scope="col" id="ptbAxis"></th><th scope="col">Actions</th></tr></thead>
      <tbody></tbody></table>
      <p id="ptbEmpty" hidden>No matching tabs. Try a PDB ID or clear your search.</p>
    </div>
    <div class="ptbBottom"><div><strong id="ptbCount" role="status"></strong><p>Compare uses the selected row as the reference for the active tab. Counts reflect the latest applied edit.</p></div>
    <button id="ptbExport" class="outline">Export CSV…</button></div>`
  const get=id=>dlg.querySelector('#ptb'+id)
  const body=dlg.querySelector('tbody')
  const metric=get('Metric'),order=get('Order'),group=get('Group'),query=get('Query'),status=get('Count')
  for(const [value,label] of Object.entries(metrics))metric.add(new Option(label,value))
  const node=(tag,text,cls='')=>{
    const n=document.createElement(tag)
    n.textContent=text
    n.className=cls
    return n
  }
  const actOn=(row,compare)=>{
    const index=docs.indexOf(row.doc)
    if(source!==current()||index<0||row.doc.model!==row.model||row.doc.cursor!==row.revision||source.preview){
      status.textContent='Workspace changed. Reopen the project table.'
      return
    }
    dlg.close()
    const done=compare?act('differences',{referenceTab:index}):act('tab',index)
    done.catch(e=>window.alert(e.message))
  }
  let visible=[]
  function render(){
    body.replaceChildren()
    const key=metric.value
    get('Axis').textContent=metrics[key]+' · relative'
    visible=visibleRows(rows,{query:query.value,group:group.value,metric:key,order:order.value})
    const max=visible.reduce((n,row)=>Math.max(n,row[key]),1)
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
      if(row.active)tr.setAttribute('aria-current','true')
      const project=node('th','')
      project.scope='row'
      const label=node('strong',row.index+' · '+row.name)
      project.append(label,node('small',[row.kind,'r'+row.revision,row.active?'Active':'',row.dirty?'Unsaved':'',row.linked?'Investigator':''].filter(Boolean).join(' · ')))
      if(row.components)project.append(node('small',row.components))
      const plot=node('td','','ptbPlot'),bar=node('span','')
      bar.style.width=(row[key]*100/max)+'%'
      plot.append(node('small',row[key].toLocaleString()),bar)
      const actions=node('td','')
      for(const compare of [false,true]){
        const button=node('button',compare?'Compare':'Switch',compare?'outline':'')
        button.setAttribute('aria-label',(compare?'Compare with project ':'Select project ')+row.index)
        button.disabled=row.active||!!row.doc.preview
        button.onclick=()=>actOn(row,compare)
        actions.append(button)
      }
      tr.append(project,...[row.chains,row.residues,row.atoms].map(n=>node('td',n.toLocaleString())),plot,actions)
      body.append(tr)
    }
    status.textContent=visible.length+' of '+rows.length+' open projects'
    get('Empty').hidden=visible.length>0
    get('Export').disabled=!visible.length
  }
  get('Export').onclick=async()=>{
    try{
      const result=await io.write('csv','Open projects',projectCSV(visible))
      if(result)status.textContent='Exported the filtered table.'
    }catch(e){status.textContent=e.message}
  }
  get('Close').onclick=()=>dlg.close()
  query.oninput=metric.onchange=order.onchange=group.onchange=render
  dlg.onclose=()=>dlg.remove()
  document.body.append(dlg)
  render()
  dlg.showModal()
  query.focus()
}
