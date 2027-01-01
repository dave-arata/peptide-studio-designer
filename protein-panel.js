import {antibodyPair,panelCSV} from './protein-panel-model.js'

const fmt=(v,n=1)=>Number.isFinite(v)?v.toFixed(n):'—'
const pct=v=>Number.isFinite(v)?fmt(100*v)+'%':'—'
const text=(tag,s,cls='')=>Object.assign(document.createElement(tag),{textContent:s,className:cls})
const note=s=>text('p',s,'note')
function tree(tag,cls,...children){
  const node=text(tag,'',cls)
  node.append(...children)
  return node
}
const line=(...c)=>tree('div','ppLine',...c)
const label=(caption,input)=>tree('label','',caption,input)
const title=e=>e.title+' · r'+e.revision
const ch=id=>id||'–'
const labelDoc=d=>d.name+' · r'+d.cursor
const rowMap=e=>new Map(e.chains.flatMap(c=>c.items.map(s=>[s.ri,s])))
const tabs={Alignment:'Sequence alignment',Variants:'Variant comparison',Antibody:'Antibody pair',Flags:'Developability'}
function choice(items,now,fn,id=''){
  const select=text('select','')
  if(id)select.id='pp'+id
  items.forEach(([key,caption])=>select.add(new Option(caption,key)))
  select.value=now
  select.onchange=()=>fn(select.value)
  return select
}
function table(headers,rows,caption){
  const head=tree('tr','',...headers.map(h=>tree('th','',h)))
  const tbody=tree('tbody','')
  for(const row of rows){
    const tr=tree('tr',row.className||'')
    row.forEach(v=>tr.append(tree('td','',v??'—')))
    tbody.append(tr)
  }
  const t=tree('table','',tree('thead','',head),tbody)
  t.setAttribute('aria-label',caption)
  return tree('div','ppScroll',t)
}
function trace(e,chains,caption){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 360 148')
  svg.setAttribute('role','img')
  svg.setAttribute('aria-label',caption+'. Cα trace, orange marks observed CDR positions. Exact positions are in the loop table.')
  const data=chains.flatMap(c=>c.items).filter(a=>a.ca)
  if(!data.length)return note('No unambiguous Cα coordinates.')
  const pts=data.map(({ca:[x,y,z]})=>[.87*x-.5*z,.2*x+.915*y+.346*z])
  const range=i=>{const values=pts.map(p=>p[i]);return [Math.min(...values),Math.max(...values)]}
  const [x0,x1]=range(0),[y0,y1]=range(1)
  const scale=Math.min(340/Math.max(x1-x0,1),132/Math.max(y1-y0,1))
  const project=([x,y])=>(180+(x-(x1+x0)/2)*scale).toFixed(2)+' '+(74-(y-(y1+y0)/2)*scale).toFixed(2)
  const path=(d,color,width)=>{
    const p=document.createElementNS(ns,'path')
    for(const [k,v] of Object.entries({d,fill:'none',stroke:color,'stroke-width':width,'stroke-linejoin':'round','stroke-linecap':'round'}))p.setAttribute(k,v)
    svg.append(p)
  }
  let index=0,loops=''
  for(const c of chains){
    let previous='',d=''
    for(const item of c.items){
      if(!item.ca){previous='';continue}
      const p=project(pts[index++])
      d+=(previous&&item.connected?'L':'M')+p
      if(previous&&item.connected&&item.region?.startsWith('CDR'))loops+='M'+previous+'L'+p
      previous=p
    }
    path(d,c.role==='Light'?'#127b6f':'#3b617e',1.65)
  }
  if(loops)path(loops,'#b74f11',2.5)
  return tree('figure','ppTrace',text('figcaption',caption),svg,note(title(e)))
}
const settingsKey='peptide.proteinPanel.filters.v1'
function readFilters(){
  try{return JSON.parse(localStorage.getItem(settingsKey))||{}}catch{return {}}
}
function preferences(p){
  try{localStorage.setItem(settingsKey,JSON.stringify(p))}catch{}
}

export function openProteinPanel({docs,current,act,save,visit,review,pin}){
  const prior=document.getElementById('proteinPanel')
  if(prior?.open)return prior
  prior?.remove()
  const initial=current()
  if(initial.preview)throw Error('Finish the current preview before comparing protein entries.')
  const list=[initial,...docs.filter(d=>d!==initial&&!d.preview&&d.model.residues.some(r=>!r.hetero))]
  const dialog=text('dialog','')
  dialog.id='proteinPanel'
  dialog.setAttribute('aria-labelledby','ppTitle')
  dialog.innerHTML='<div class="ppHead"><h2 id="ppTitle">Protein &amp; antibody review</h2><span id="ppCaption"></span><button id="ppClose" class="outline">Done</button></div>'+
    '<div id="ppControls"></div><div id="ppTabs" role="group" aria-label="Protein tools"></div>'+
    '<div id="ppBody" aria-label="Review results"></div>'+
    '<div class="ppFoot"><span id="ppStatus" role="status"></span><button id="ppPin" class="outline">Pin in Investigator</button><button id="ppCSV">Alignment CSV</button><button id="ppExport" class="primary">Export report</button></div>'
  const get=id=>dialog.querySelector('#pp'+id),body=get('Body'),tabsRow=get('Tabs'),controls=get('Controls')
  const prefs=readFilters()
  let ref=initial.entryId,moving='',section='Alignment',worker,data,generation=0,cache,scheme='imgt'
  let filter=['All','Differences','Uncertain'].includes(prefs.filter)?prefs.filter:'Differences'
  let sort='coverage',asc=false,metric='',flag='All',changeOnly=!!prefs.changeOnly,page=0,chain='',pairChoice={}
  let n=0
  const enabled=new Set()
  for(const d of list){
    if(enabled.size===16||d.model.atoms.length>55000||n+d.model.atoms.length>105000)continue
    n+=d.model.atoms.length
    enabled.add(d.entryId)
  }
  enabled.add(ref)
  const selectedDocs=()=>list.filter(d=>enabled.has(d.entryId))
  const refEntry=()=>data.entries.find(e=>e.entryId===ref)
  const mobileEntry=()=>data.entries.find(e=>e.entryId===moving)
  const matching=()=>data.rows.find(r=>r.entryId===moving)
  const status=(s,warning=false)=>{get('Status').textContent=s;get('Status').className=warning?'ppWarn':''}
  function guard(fn){
    return async()=>{
      try{await fn()}catch(e){
        if(dialog.open)status(e.message,true)
        else window.alert(e.message||'The linked view is unavailable.')
      }
    }
  }
  const button=(s,fn,id='',cls='')=>{
    const b=text('button',s,cls);b.type='button';b.onclick=guard(fn)
    if(id)b.id='pp'+id
    return b
  }
  const stamps=new Map()
  function check(entry){
    const d=list.find(d=>d.entryId===entry.entryId)
    if(!d||!docs.includes(d)||d.preview||d.model!==stamps.get(entry.entryId)?.model||d.roles!==stamps.get(entry.entryId)?.roles||
      d.properties!==stamps.get(entry.entryId)?.properties||entry.revision!==d.cursor)throw Error('An entry changed. Refresh the review before continuing.')
    return d
  }
  function verify(){for(const e of data.entries)check(e)}
  const jump=async(e,ids)=>{
    const d=check(e)
    if(!ids.length)throw Error('No observed residues to show.')
    dialog.close()
    await visit(d,ids)
  }
  const site=(e,s)=>s?button(s.label,()=>jump(e,[s.ri])):'—'
  const tool=(caption,id)=>button(caption,async()=>{
    const d=check(refEntry())
    dialog.close()
    if(current()!==d)await act('tab',docs.indexOf(d))
    if(current()!==d)throw Error('Reopen the reference entry.')
    await act(id)
  })
  const message=()=>status(data.entries.length+' of '+docs.length+' entries · '+refEntry().residues+' reference residues · local review')
  const controlsFor=(ready)=>{
    for(const id of ['Pin','CSV','Export'])get(id).disabled=!ready
    get('Pin').disabled=!ready||!pin
    tabsRow.querySelectorAll('button').forEach(b=>b.disabled=!ready)
  }
  function rebuildControls(){
    const choices=selectedDocs().map(d=>[d.entryId,labelDoc(d)])
    const a=label('Reference',choice(choices,ref,id=>{ref=id;moving='';pairChoice={};chain='';page=0;analyze()},'Reference'))
    a.className='ppChoice'
    const b=label('Compare with',choice(choices,moving||ref,id=>{moving=id;page=0;chain='';draw()},'Mobile'))
    b.className='ppChoice'
    b.lastElementChild.disabled=!data
    controls.replaceChildren(a,b,button('Entries · '+choices.length,selectEntries,'Choose'),button('Refresh',analyze,'Refresh'))
  }
  function selectEntries(){
    const popup=text('dialog','','ppChooser')
    popup.id='ppChooser'
    popup.setAttribute('aria-label','Choose entries for review')
    popup.append(text('h2','Choose entries'),note('Up to 16 entries or 105,000 atoms. Maximum 55,000 atoms per entry.'))
    const picks=list.map(d=>{
      const input=Object.assign(text('input',''),{type:'checkbox',checked:enabled.has(d.entryId)})
      popup.append(label(labelDoc(d)+' · '+d.model.atoms.length+' atoms',input))
      return input
    })
    const err=note('')
    popup.append(err,line(button('Cancel',()=>popup.close()),button('Review selected',()=>{
      const group=list.filter((_,i)=>picks[i].checked)
      if(!group.length||group.length>16||group.some(d=>d.model.atoms.length>55000)||group.reduce((n,d)=>n+d.model.atoms.length,0)>105000){
        err.textContent='Choose a set within the limits above.';return
      }
      enabled.clear()
      for(const d of group)enabled.add(d.entryId)
      if(!enabled.has(ref))ref=group[0].entryId
      pairChoice={};chain='';moving='';page=0
      popup.close()
      analyze()
    },'ApplyEntries','primary')))
    dialog.append(popup);popup.onclose=()=>popup.remove();popup.showModal()
  }
  async function analyze(){
    const token=++generation
    worker?.terminate();data=null;controlsFor(false)
    rebuildControls()
    body.replaceChildren(note('Aligning observed chains and measuring solvent exposure on this computer…'))
    status('Preparing the comparison…')
    const error=msg=>{
      if(token!==generation)return
      worker?.terminate()
      status(msg,true)
      body.replaceChildren(note('Choose fewer entries or use smaller structures, then refresh.'))
    }
    try{
      const group=selectedDocs()
      if(group.length>16||group.some(d=>d.model.atoms.length>55000)||group.reduce((n,d)=>n+d.model.atoms.length,0)>105000)throw Error('Review up to 16 entries and 105,000 atoms, with at most 55,000 atoms per entry.')
      stamps.clear()
      const payload=group.map(d=>{
        stamps.set(d.entryId,{model:d.model,roles:d.roles,properties:d.properties})
        const {entryId,name,cursor,roles,model,source,properties}=d
        return {entryId,name,cursor,roles,model,source,properties,history:d.history.slice(0,cursor).map(({action,summary})=>({action,summary}))}
      })
      if(!cache)cache=Object.assign({},...await Promise.all(['fab-domains','1JHL-domains','1BVK-domains'].map(async key=>{
        try{return JSON.parse(await window.studio.example(key))}catch{return {}}
      })))
      if(!dialog.open||token!==generation)return
      worker=new Worker(new URL('./protein-panel-worker.js',import.meta.url),{type:'module'})
      worker.onerror=e=>error(e.message||'Unable to start local protein review.')
      worker.onmessage=({data:reply})=>{
        if(token!==generation||!dialog.open)return
        worker.terminate()
        try{
          if(reply.error)throw Error(reply.error)
          data=reply.report
          verify()
          if(!mobileEntry()){
            const best=data.rows.filter(r=>r.entryId!==ref&&r.paired).sort((a,b)=>b.coverage-a.coverage||b.identity-a.identity)[0]
            moving=best?.entryId||ref
          }
          rebuildControls();controlsFor(true);draw()
          get('Caption').textContent=title(refEntry())+' · model '+refEntry().modelId+' · '+refEntry().source
          message()
        }catch(e){error(e.message)}
      }
      worker.postMessage({docs:payload,id:ref,cache,scheme})
    }catch(e){error(e.message)}
  }
  function sequenceView(){
    const e=refEntry(),m=mobileEntry(),comparison=matching()
    const pairs=comparison.mapped
    const unavailable=comparison.excluded.map(s=>s.side+' '+ch(s.chain)+' · '+s.reason)
    const lines=[]
    const available=pairs.map((p,i)=>[String(i),ch(p.reference)+' → '+ch(p.moving)])
    if(!chain){
      const doc=list.find(d=>d.entryId===ref),site=doc.model.residues[doc.options.selected]
      chain=String(Math.max(0,pairs.findIndex(p=>p.reference===site?.chain)))
    }
    const variants=choice(available,chain,v=>{chain=v;page=0;draw()},'Chain')
    body.append(line(text('h3','Observed chain alignment'),label('Chain pair',variants),tool('3D alignment','correspondence'),tool('Choose a template','templates')))
    if(unavailable.length)body.append(text('p',unavailable.join('   /   '),'ppWarn'))
    if(!pairs.length)return body.append(note('No unambiguous matching chains. Change the comparison entry or inspect the structures separately.'))
    if(ref===moving)body.append(note('The reference is shown against itself. Open or choose a related structure to compare changes. Consensus uses all unambiguous matches in this panel.'))
    const p=pairs[+chain]||pairs[0],x=rowMap(e),y=rowMap(m),cons=new Map(data.consensus.map(s=>[s.ri,s]))
    body.append(note('Coverage '+pct(p.coverage)+' · identity '+pct(p.identity)+' · '+p.gaps+' gap columns · '+p.ambiguous+' uncertain · '+p.changes+' substitutions'))
    const seq=tree('div','ppSequence')
    seq.tabIndex=0
    seq.setAttribute('aria-label','Aligned observed sequence. Scroll horizontally to follow the chains.')
    for(const [caption,letter] of [
      ['Ref '+ch(p.reference),c=>x.get(c.ref)?.letter??'-'],['Match '+ch(p.moving),c=>y.get(c.mobile)?.letter??'-'],
      ['Consensus',c=>cons.get(c.ref)?.letter??'-'],['Region',c=>x.get(c.ref)?.region?.replace('CDR','').replace(/FR\d/,'·')??' ']]){
      const pre=tree('pre','',text('span',caption))
      for(const c of p.columns)pre.append(c.kind==='Match'?letter(c):text(['Ambiguous','Unknown'].includes(c.kind)?'em':'mark',letter(c)))
      seq.append(pre)
    }
    body.append(seq,note('Rows use observed order. A dash is a gap, ? marks unresolved voting and digits mark CDRs. Amber shows differences and violet shows uncertain assignments.'))
    const active=ref===moving&&filter==='Differences'?'All':filter
    const filterOptions=choice([['All','All positions'],...(ref!==moving?[['Differences','Changes and gaps']]:[]),['Uncertain','Uncertain only']],active,v=>{filter=v;page=0;preferences({filter,changeOnly});draw()},'Filter')
    filterOptions.setAttribute('aria-label','Position filter')
    const filtered=p.columns.filter(c=>active==='All'||(active==='Differences'?c.kind!=='Match':['Ambiguous','Unknown'].includes(c.kind)))
    const prev=button('Previous',()=>{page--;draw()}),next=button('Next',()=>{page++;draw()})
    if(page*60>=filtered.length)page=0
    prev.disabled=page===0;next.disabled=(page+1)*60>=filtered.length
    body.append(line(filterOptions,note(filtered.length+' positions · page '+(page+1)+' of '+Math.max(1,Math.ceil(filtered.length/60))),prev,next))
    for(const c of filtered.slice(page*60,page*60+60)){
      const a=x.get(c.ref),b=y.get(c.mobile),vote=cons.get(c.ref)
      const row=[site(e,a),site(m,b),c.kind,a?.region||'—',vote?.support?vote.letter+' · '+vote.top+'/'+vote.support:'—',a?.quality,b?.quality,fmt(a?.exposed),fmt(b?.exposed)]
      row.className=c.kind==='Match'?'':['Unknown','Ambiguous'].includes(c.kind)?'ppUncertain':'ppDiff'
      lines.push(row)
    }
    if(!lines.length)body.append(note('No positions match this filter. Choose All positions for the complete mapping.'))
    else body.append(table(['Reference','Comparison','Status','Region','Vote','Ref φ/ψ','Match φ/ψ','Ref Å²','Match Å²'],lines,'Aligned residues'))
    body.append(note('Choose a site to locate the exact entry. A single vote is provisional. '+m.source+' · '+title(m)))
  }
  function variants(){
    const fields=[...new Set(data.entries.flatMap(e=>Object.keys(e.properties).filter(k=>Number.isFinite(e.properties[k]))))]
    if(!fields.includes(metric))metric=fields[0]||''
    const check=Object.assign(text('input',''),{type:'checkbox',checked:changeOnly,id:'ppChanged'})
    check.onchange=()=>{changeOnly=check.checked;preferences({filter,changeOnly});draw()}
    const metricBox=choice(fields.length?fields.map(f=>[f,f]):[['','No numeric properties']],metric,k=>{metric=k;draw()},'Measurement')
    body.append(line(text('h3','Open models'),label('Changes only',check),label('Measurement',metricBox)),
      note('Compare single or combined changes against the selected reference. Measurements come from numeric entry properties. Confirm units and assay conditions before comparing values.'))
    const map=new Map(data.entries.map(e=>[e.entryId,e]))
    const read=(r,k)=>{
      if(k!=='metric')return r[k]
      const value=map.get(r.entryId).properties[metric]
      return Number.isFinite(value)?value:null
    }
    const sorted=data.rows.filter(r=>!changeOnly||r.changes>0||r.gaps>0).sort((a,b)=>{
      const x=read(a,sort),y=read(b,sort)
      if(x==null||y==null)return Number(x==null)-Number(y==null)
      return (typeof x==='string'?x.localeCompare(y):x-y)*(asc?1:-1)
    })
    const headers=[['Entry','title'],['Coverage','coverage'],['Identity','identity'],['Changes','changes'],['Gaps','gaps'],['Outliers','outliers'],['Unknown φ/ψ','unclassified'],['Flags','flags'],['Measurement','metric']]
    const choose=(id,where)=>{moving=id;page=0;chain='';section=where;draw()}
    const rows=sorted.map(r=>{
      const row=[button(title(r),()=>choose(r.entryId,'Alignment')),pct(r.coverage),pct(r.identity),r.changes,r.gaps,r.outliers,r.unclassified,button(String(r.flags),()=>choose(r.entryId,'Flags')),read(r,'metric')]
      row.className=r.entryId===moving?'ppSelected':''
      return row
    })
    body.append(table(headers.map(([caption,key])=>button(caption+(sort===key?(asc?' ↑':' ↓'):''),()=>{asc=key===sort?!asc:key==='title';sort=key;draw()})),rows,'Sortable variant comparisons'))
    if(!rows.length)body.append(note('No aligned variants meet this filter. Open a related entry or clear Changes only.'))
    const m=mobileEntry()
    body.append(line(text('h3',title(m)),button('Disulfide review',()=>{flag='Sulfur';section='Flags';draw()})))
    if(m.edits.length)body.append(table(['Revision','Operation','Recorded change'],m.edits.map(x=>[x.revision,x.action,x.summary]),'Edit record'))
    else body.append(note('No recorded project edits. The source may already contain changes.'))
    body.append(line(tool('Edit sequence','workbench'),tool('Focused library','variantBatch'),tool('Review batch','variantReview'),tool('Entry properties','project-table')))
  }
  function antibody(){
    const e=refEntry(),m=mobileEntry()
    const roleSelect=(role,key)=>{
      const available=e.chains.filter(c=>c.role===role)
      const items=available.map(c=>[c.chain,ch(c.chain)+' · '+c.items.length+' residues'])
      if(available.length!==1)items.unshift(['~',items.length?'Choose a chain':'No assigned chain'])
      return label(role,choice(items,pairChoice[key]??items[0][0],id=>{pairChoice[key]=id==='~'?null:id;draw()},role))
    }
    const pair=antibodyPair(e,pairChoice)
    body.append(line(text('h3','1 · Check the reference pair'),roleSelect('Heavy','heavy'),roleSelect('Light','light'),
      label('Definition',choice([['imgt','IMGT'],['kabat','Kabat'],['chothia','Chothia'],['author','Project intervals']],scheme,s=>{scheme=s;analyze()},'Scheme'))))
    if(pair.reason)body.append(text('p',pair.reason,'ppWarn'))
    if(!pair.valid){
      body.append(note('Assign chain roles and numbering first. A chain letter alone cannot establish an antibody assignment.'),line(tool('Number chains','numbering'),tool('Pairing review','pairReview')))
      return
    }
    const chains=[pair.heavy,pair.light].map(id=>e.chains.find(c=>c.chain===id))
    const second=antibodyPair(m)
    const controls=line(note(chains.map(c=>ch(c.chain)+' · '+c.scheme.toUpperCase()+' · '+c.origin+' '+c.version).join('   /   ')))
    if(pair.sites.length)controls.append(button(pair.contacts+' Cα contacts',()=>jump(e,pair.sites)))
    body.append(controls)
    const show=second.valid&&ref!==moving
    const traces=tree('div','ppPair',trace(e,chains,'Reference · heavy blue, light green'))
    if(show)traces.append(trace(m,[second.heavy,second.light].map(id=>m.chains.find(c=>c.chain===id)),'Comparison · observed pair'))
    else traces.append(tree('div','',text('h3','2 · Check loop coverage'),note('Orange segments mark observed CDRs. Select a related paired entry above to compare frameworks. Only exact reference sequences can reuse bundled numbering.')))
    body.append(traces)
    if(show)body.append(note('Independent projections of the source coordinates. Use 3D alignment to compare structures in one frame. Orange marks CDRs.'))
    const index=rowMap(e),donor=rowMap(m)
    const values=pair.cdrs.map(c=>{
      const other=show?second.cdrs.find(r=>r.chain===(c.chain===pair.heavy?second.heavy:second.light)&&r.name===c.name):null
      const item=c.chain+' · '+c.name
      return [c.sites.length?button(item,()=>jump(e,c.sites)):item,c.start?c.start+'–'+c.end:'—',c.sites.length||'—',
        c.sites.map(i=>index.get(i).letter).join('')||'—',c.complete?'Observed':c.reason,
        other?.sites.length?button(other.sites.map(i=>donor.get(i).letter).join(''),()=>jump(m,other.sites)):'—']
    })
    body.append(table(['Loop','Author sites','Length','Reference sequence','Coordinate review','Comparison'],values,'Loop review'))
    if(show){
      const framework=matching().mapped.filter(x=>chains.some(c=>c.chain===x.reference)).map(p=>{
        const mapped=p.columns.filter(c=>index.get(c.ref)?.region?.startsWith('FR')&&index.get(c.ref).region===donor.get(c.mobile)?.region&&['Match','Change'].includes(c.kind))
        return 'Chain '+ch(p.reference)+' · '+(mapped.length?mapped.filter(x=>x.kind==='Match').length+'/'+mapped.length+' aligned framework positions identical':'No comparable framework assignment')
      })
      body.append(note(framework.join('   /   ')||'No unique sequence alignment for these chains.'))
    }
    const loops=button('Loop & interface review',async()=>{const d=check(e);dialog.close();await review(d,pair)},'OpenLoops','primary')
    loops.disabled=!review
    body.append(line(text('h3','3 · Review models and edits'),loops,tool('Fab graft review','fab'),tool('Number chains','numbering'),tool('Pairing','pairReview')))
  }
  function flags(){
    const e=mobileEntry(),types=[...new Set(e.findings.map(f=>f.type))].sort()
    if(!['All','Sulfur',...types].includes(flag))flag='All'
    const rows=e.findings.filter(f=>flag==='All'||(flag==='Sulfur'?/Sulfur|Cysteine|Disulfide/.test(f.type):flag===f.type))
    body.append(line(text('h3',title(e)),label('Flag',choice([['All','All categories'],['Sulfur','Cysteines & disulfides'],...types.map(k=>[k,k])],flag,key=>{flag=key;draw()},'Flag'))),
      note(rows.length+' findings. The table shows exposed area summed over listed residues. Counts can overlap. A dash indicates missing values. No aggregate risk score is assigned.'))
    if(e.notes.length)body.append(text('p',e.notes.join(' '),'ppWarn'))
    if(rows.length)body.append(table(['Finding','Go to sites','Area Å²','Interpretation'],rows.slice(0,250).map(r=>[r.type,button(r.labels,()=>jump(e,r.sites)),fmt(r.area),r.detail]),'Developability indicators'))
    else body.append(note('No matching flags among the observed sites. Missing coordinates can limit this screen.'))
    if(rows.length>250)body.append(note('Showing 250 findings. Narrow by category or export the complete report.'))
    for(const s of data.methods.slice(2,6))body.append(note(s))
  }
  function draw(){
    if(!data)return
    for(const key of Object.keys(tabs))get(key).setAttribute('aria-pressed',String(key===section))
    get('Mobile').value=moving
    body.replaceChildren()
    ;({Alignment:sequenceView,Variants:variants,Antibody:antibody,Flags:flags})[section]()
    const details=tree('details','',text('summary','Methods and limits'),...data.methods.map(note))
    body.append(details)
    body.scrollTop=0
  }
  for(const [key,caption] of Object.entries(tabs))tabsRow.append(button(caption,()=>{section=key;page=0;draw()},key))
  get('Close').onclick=()=>dialog.close()
  get('CSV').onclick=guard(async()=>{verify();if(await save('protein-alignment.csv',panelCSV(data)))status('Saved the alignment table.')})
  get('Export').onclick=guard(async()=>{
    verify()
    if(!confirm('This report includes sequences, coordinates, entry names, numerical properties and edit history. Save a local JSON copy?'))return
    const entries=data.entries.map(e=>({...e,properties:Object.fromEntries(Object.entries(e.properties).filter(([,v])=>Number.isFinite(v)))}))
    const report={...data,entries,pair:antibodyPair(refEntry(),pairChoice),comparisonId:moving,scheme}
    if(await save('protein-review.json',JSON.stringify(report,null,2)))status('Saved the complete review.')
  })
  get('Pin').onclick=guard(async()=>{
    verify()
    const e=section==='Flags'?mobileEntry():refEntry(),p=antibodyPair(e,e.entryId===ref?pairChoice:{}),r=matching()
    const diff=r.mapped.flatMap(q=>q.columns.filter(x=>x.kind==='Change').map(x=>x.ref))
    const sites=section==='Flags'?e.findings.filter(f=>flag==='All'||(flag==='Sulfur'?/Sulfur|Cysteine|Disulfide/.test(f.type):flag===f.type)).flatMap(f=>f.sites):
      section==='Antibody'&&p.valid?p.cdrs.flatMap(c=>c.sites):diff
    const packet={format:'ps-protein-review/1',title:e.title,entryId:e.entryId,revision:e.revision,modelId:e.modelId,
      sites:[...new Set(sites)].slice(0,100),focus:section,summary:e.residues+' residues · '+data.entries.length+' entries · '+e.findings.length+' flags'+(section==='Flags'?' · '+flag:'')+(new Set(sites).size>100?' · first 100 sites':''),
      rows:data.rows.map(({entryId,title,revision,changes,coverage,flags})=>({entryId,title,revision,changes,coverage,flags})),
      pair:p.valid?{heavy:p.heavy,light:p.light}:null}
    dialog.close()
    await pin(packet)
  })
  document.body.append(dialog)
  dialog.onclose=()=>{generation++;worker?.terminate();dialog.remove()}
  dialog.showModal()
  analyze()
  return dialog
}
