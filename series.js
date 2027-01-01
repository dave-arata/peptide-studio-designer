import {modes,metrics,pickers,fingerprintNames,importSeries,previewLimit,sample,standardPanel,sortedRows,sourceRows,
  matrixRows,groupRows,exportSeries,queueSettings,loadRecipes,saveRecipe,contributionRequest,mappingPairs,exportMapping} from './series-model.js'

const shell='<header><h2 id="seriesTitle">Compound series</h2><span id="ssSource"></span>'+
  '<button id="ssProject">Project</button><button id="ssLoad" class="outline">Open collection…</button>'+
  '<button id="seriesSample">Examples</button><button id="seriesAssays">Assay series</button><button id="seriesClose">Close</button></header>'+
  '<div class="ssDesk"><section id="ssSetup" aria-label="Search setup"><div id="ssOptions"></div>'+
  '<div id="ssActions"><button id="seriesRun" class="primary" aria-keyshortcuts="Control+Enter">Search</button>'+
  '<button class="outline" id="seriesQueue">Queue search…</button></div></section>'+
  '<section class="ssCenter" aria-label="Search results"><div class="ssStrip" id="ssTabs"></div>'+
  '<div id="ssTools" class="ssLine"><input id="ssFind" type="search" aria-label="Filter displayed hits" placeholder="Filter hits">'+
  '<select id="ssSort" aria-label="Sort results"></select><button id="ssDirection" title="Reverse sort"></button>'+
  '<label><input id="ssOnly" type="checkbox">Checked</label></div>'+
  '<div id="seriesResults" tabindex="0" aria-label="Compound results"></div>'+
  '<div id="ssNav" class="ssLine"><button id="ssPrev">Previous</button><span id="ssPage"></span><button id="ssNext">Next</button></div></section>'+
  '<section id="ssDetail" aria-label="Compound details"></section></div>'+
  '<div id="ssFoot"><div id="seriesStatus" role="status" aria-live="polite"></div><div class="ssLine" id="ssBatch">'+
  '<span id="ssCount"></span><button id="ssCommon">Compare pair</button><button id="ssGroups">R-groups</button><button id="ssShapes">Conformers</button><button id="ssExport" class="outline">Export CSV</button>'+
  '<button id="seriesAgent">Pin to Agent</button><button id="seriesCampaign" class="primary">Send to Campaigns</button></div></div>'

const el=(tag,text='',attrs={})=>Object.assign(document.createElement(tag),{textContent:text},attrs)
function wrap(cls,...contents){const box=el('div','',{className:cls});box.append(...contents);return box}
const line=(...contents)=>wrap('ssLine',...contents)
function options(select,list){select.replaceChildren(...list.map(v=>Array.isArray(v)?new Option(v[1],v[0]):new Option(v,v)))}
function chooser(list,title,value){
  const input=el('select')
  input.setAttribute('aria-label',title)
  options(input,list)
  if(value!=null)input.value=value
  return input
}
function label(text,input,stack=false){
  const l=el('label','',{className:stack?'ssStack':''})
  if(input.type==='checkbox')l.append(input,text)
  else l.append(el('span',text),input)
  return l
}
function textInput(hint,props={}){
  const input=el('input','',{type:'text',placeholder:hint,...props})
  input.setAttribute('aria-label',hint)
  return input
}
function shot(r){
  if(typeof r.svg!=='string'||!r.svg.includes('<svg'))return el('small','No drawing')
  return el('img','',{src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(r.svg),alt:r.name+' · '+r.smiles})
}
const fmt=n=>n==null?'—':typeof n==='number'?Number.isFinite(n)?String(+n.toPrecision(5)):'—':String(n)
const score=n=>Number.isFinite(n)?n.toFixed(3):'—'
const sourceName=row=>[row.name||row.id,row.source].filter(Boolean).join(' · ')
function details(title,...content){
  const node=el('details')
  node.append(el('summary',title),...content)
  return node
}
function table(columns,rows){
  const grid=el('table')
  const head=grid.createTHead().insertRow()
  for(const col of columns)head.append(el('th',col,{scope:'col'}))
  const body=grid.createTBody()
  for(const values of rows){
    const row=body.insertRow()
    for(const value of values){
      const td=row.insertCell()
      if(value instanceof Node)td.append(value)
      else td.textContent=fmt(value)
    }
  }
  return grid
}

export function openSeries({records=[],query='',request,save,highlight,visit,campaign,queue,load,draw,notify,alerts,fragments,conformers,assays}){
  const existing=document.getElementById('seriesBrowser')
  if(existing?.open)return existing
  existing?.remove()
  const dlg=el('dialog','',{id:'seriesBrowser'})
  dlg.setAttribute('aria-labelledby','seriesTitle')
  dlg.innerHTML=shell
  document.body.append(dlg)
  const $=id=>dlg.querySelector('#'+id)
  const setup=$('ssOptions'),results=$('seriesResults'),detail=$('ssDetail')
  let source=records,origin='Project',data=null,active=null,chosen=new Set(),tab='Structures',page=0,descending=true
  let cache=null,revision=0,busy=false,stale=false,settings=null,registry=[],panel=new Set(standardPanel),filters=[]
  const controls={},perPage=12
  const error=e=>report(e?.message||String(e),true)
  function guard(fn){
    return async event=>{try{await fn(event)}catch(e){
      if(dlg.open)error(e)
      else if(notify)notify(e?.message||String(e),true)
    }}
  }
  const click=(id,fn)=>$(id).onclick=guard(fn)
  const button=(title,fn,props={})=>el('button',title,{type:'button',onclick:guard(fn),...props})
  function report(msg,bad=false){
    $('seriesStatus').textContent=msg
    $('seriesStatus').classList.toggle('ssError',bad)
  }
  const release=()=>{if(highlight)Promise.resolve(highlight(null,[])).catch(()=>{})}
  dlg.onclose=()=>{revision++;release();dlg.remove()}
  click('seriesClose',()=>dlg.close())
  $('seriesAssays').hidden=!assays
  click('seriesAssays',()=>assays(source,origin==='Project',dlg))
  $('seriesAgent').title='Pin one to eight checked structures and the query to Agent, without chart data'
  click('seriesAgent',()=>{
    if(!chosen.size||chosen.size>8||stale||busy||!settings)return
    document.dispatchEvent(new CustomEvent('ps-agent-pin',{detail:{
      records:source.filter(r=>chosen.has(r.id)).map(r=>({position:source.indexOf(r)+1,text:r.text||r.sdf||r.smiles})),
      query:settings.query||'',method:settings.mode
    }}))
    dlg.close()
  })
  const input=(key,input)=>{
    input.id='series'+key[0].toUpperCase()+key.slice(1)
    controls[key]=input
    return input
  }
  const choices=(key,title,list,value)=>label(title,input(key,chooser(list,title,value)))
  const check=(key,title,checked=false)=>label(title,input(key,el('input','',{type:'checkbox',checked})))
  const number=(key,title,min,max,value,step=1)=>label(title,input(key,el('input','',{type:'number',min,max,value,step})))
  const mode=choices('mode','Match',Object.entries(modes),query?'similarity':'all')
  const target=input('query',el('textarea','',{placeholder:'SMILES, SMARTS or MOL/SDF',value:query,rows:3,spellcheck:false}))
  const queryLabel=label('Query structure',target,true)
  const exclude=input('exclude',textInput('Exclude SMARTS'))
  const core=input('core',textInput('Required alignment SMARTS'))
  const hint=el('small')
  const limit=number('threshold','Minimum score',0,1,.3,.01)
  const use=button('Use active',()=>{setQuery(active.smiles,'similarity')})
  const sketch=button('Draw…',()=>handoff(()=>draw(target.value)),{hidden:!draw})
  const sourceQuery=button('Original',()=>setQuery(query,'similarity'),{hidden:!query})
  const reset=button('Clear',()=>setQuery('','all'))
  const atoms=chooser([['*','Any atom'],['#6','Carbon'],['#7','Nitrogen'],['#8','Oxygen'],['#7,#8','N or O'],['#9,#17,#35,#53','Halogen'],['a','Aromatic'],['!#6;!#1','Heteroatom']],'SMARTS atom')
  const ring=chooser([['','Any ring state'],[';R','In a ring'],[';!R','Outside rings'],[';r5','5-membered ring'],[';r6','6-membered ring']],'SMARTS ring')
  const bond=chooser([['','Implicit bond'],['-','Single bond'],['=','Double bond'],[':','Aromatic bond'],['~','Any bond'],['@','Ring bond'],['!@','Non-ring bond']],'SMARTS bond')
  const insert=button('Insert atom',()=>{
    if(target.value.includes('M  END'))throw Error('Clear the MOL block before building a SMARTS query.')
    const token=(target.selectionStart?bond.value:'')+'['+atoms.value+ring.value+']'
    target.setRangeText(token,target.selectionStart,target.selectionEnd,'end')
    controls.mode.value='substructure'
    changed()
    target.focus()
  })
  const build=details('Build SMARTS',label('Atom',atoms),label('Ring',ring),label('Previous bond',bond),insert,
    el('small','Insert at the cursor or replace a selection. Use Draw for a molecular fragment.'))
  const rules=details('Match rules',build,label('Exclude SMARTS',exclude,true),
    check('chirality','Respect chirality',true),check('tautomer','Tautomer-aware matching'),
    check('generic','Generic groups'),check('indexed','Use index if eligible',true),label('Require and align to core',core,true),
    number('timeout','Time limit (s)',1,15,5),
    el('small','Use SMARTS for ring and atom constraints. Example [N,O;R] matches a nitrogen or oxygen in a ring. Use a molecule for tautomer matching.'))
  const radius=number('radius','Morgan radius',0,5,2),bits=number('bits','Fingerprint length',128,4096,2048)
  const alpha=number('alpha','Tversky α',.01,1,.5,.01),beta=number('beta','Tversky β',.01,1,.5,.01)
  const counts=check('counts','Count repeated features')
  const fingerprints=details('Fingerprints & similarity',choices('fingerprint','Family',fingerprintNames,'Morgan'),
    choices('metric','Metric',metrics,'Tanimoto'),radius,bits,counts,alpha,beta,
    el('small','Compare only scores calculated with the same encoding and metric. A high similarity is not a binding prediction.'))
  const size=number('size','Subset size',1,64,5),seed=number('seed','Seed',0,2147483647,42)
  const cutoff=number('cutoff','Distance cutoff',0,1,.5,.01)
  const diversity=details('Diversity & common core',choices('pick','Pick',pickers,'None'),size,cutoff,seed,
    el('small','A search checks the picked compounds automatically. Check exactly two records for a common-core comparison.'),
    check('ringOnly','Ring matches ring only',true),check('completeRings','Keep whole rings',true),check('bondOrder','Match bond orders',true),check('connected','Largest RASCAL fragment only'))
  const registryBox=el('div','',{className:'ssRegistry'}),filterBox=el('div')
  const propQuery=textInput('Find a descriptor',{type:'search'})
  const panelTitle=el('small'),panelFields=el('div','',{className:'ssLine'})
  const propDetails=details('Properties & filters',propQuery,panelTitle,panelFields,registryBox,
    line(button('Defaults',()=>setPanel(standardPanel)),button('Clear panel',()=>setPanel([])),button('Add filter',()=>addFilter())))
  propDetails.append(filterBox)
  const descriptorName=d=>d.name+(d.unit?' ('+d.unit+')':'')
  const descriptorByName=name=>registry.find(d=>d.name===name)||{name}
  const filterData=()=>filters.map(({name,min,max})=>({name:name.value,...(min.value?{min:Number(min.value)}:{}),...(max.value?{max:Number(max.value)}:{})}))
  function addFilter(value={}){
    if(filters.length>=6)throw Error('Use up to six simultaneous filters.')
    const fields=registry.filter(d=>d.name!=='Formula')
    if(!fields.length)throw Error('The local descriptor catalog is unavailable.')
    const name=chooser(fields.map(d=>[d.name,descriptorName(d)]),'Filter property',value.name||'MolWt')
    const min=textInput('Minimum',{type:'number',step:'any',value:value.min??''})
    const max=textInput('Maximum',{type:'number',step:'any',value:value.max??''})
    const f={name,min,max}
    const row=wrap('ssFilter',name,line(min,max,button('Remove',()=>{row.remove();filters=filters.filter(t=>t!==f);changed()})))
    filterBox.append(row)
    filters.push(f)
    changed()
  }
  function setPanel(names){
    panel=new Set(names)
    renderProperties()
    changed()
  }
  function renderProperties(){
    const search=propQuery.value.trim().toLowerCase()
    panelTitle.textContent=panel.size+' of 32 chosen · '+registry.length+' available'
    panelFields.replaceChildren(...[...panel].map(name=>button(name+' ×',()=>setPanel([...panel].filter(n=>n!==name)),{title:'Remove '+name})))
    const rendered=[]
    for(const d of registry){
      if(!descriptorName(d).toLowerCase().includes(search))continue
      const box=el('input','',{type:'checkbox',checked:panel.has(d.name)})
      const entry=label(descriptorName(d),box)
      entry.title=d.name+' · '+(d.version||'Version unavailable')
      box.onchange=()=>{
        if(box.checked&&panel.size>=32){box.checked=false;report('Choose up to 32 descriptors.',true);return}
        if(box.checked)panel.add(d.name)
        else panel.delete(d.name)
        renderProperties()
        registryBox.querySelectorAll('input')[rendered.indexOf(entry)]?.focus({preventScroll:true})
        changed()
      }
      rendered.push(entry)
    }
    registryBox.replaceChildren(...(rendered.length?rendered:[el('small',registry.length?'No matching descriptors.':'Waiting for RDKit…')]))
  }
  propQuery.oninput=renderProperties
  const names=textInput('Name this query or panel',{maxLength:60})
  const kind=chooser([['query','Search settings'],['panel','Property panel']],'Preset type','query')
  const presets=chooser([],'Saved preset')
  function listPresets(selected=''){
    const items=loadRecipes(localStorage,kind.value)
    options(presets,[['','Choose saved…'],...items.map(i=>i.label)])
    presets.value=selected
  }
  kind.onchange=()=>listPresets()
  presets.onchange=()=>{
    const item=loadRecipes(localStorage,kind.value).find(i=>i.label===presets.value)
    if(!item)return
    names.value=item.label
    if(kind.value==='query'){
      for(const [k,c] of Object.entries(controls)){
        if(!Object.hasOwn(item.data,k))continue
        if(c.type==='checkbox')c.checked=item.data[k]===true
        else c.value=item.data[k]
      }
      filterBox.replaceChildren();filters=[]
      for(const f of item.data.filters||[])addFilter(f)
    }
    setPanel(item.data.descriptors)
    report('Loaded '+item.label+'. Review the inputs and search again.')
  }
  const recipes=details('Saved queries & panels',kind,presets,names,line(button('Save locally',()=>{
    const label=names.value.trim()
    if(loadRecipes(localStorage,kind.value).some(i=>i.label===label)&&!confirm('Replace “'+label+'”?'))return
    saveRecipe(localStorage,kind.value,label,kind.value==='panel'?{descriptors:[...panel]}:getSettings())
    listPresets(label)
    report('Saved '+label+' on this computer.')
  }),button('Delete',()=>{
    if(!presets.value||!confirm('Delete “'+presets.value+'”?'))return
    localStorage.setItem('series.v1.'+kind.value,JSON.stringify(loadRecipes(localStorage,kind.value).filter(i=>i.label!==presets.value)))
    listPresets()
  })),el('small','Saved searches contain the query structure and settings. No collection or chart is saved here.'))
  setup.append(mode,queryLabel,line(use,sketch,sourceQuery,reset),hint,limit,rules,fingerprints,propDetails,diversity,recipes)
  function setQuery(value,mode){
    target.value=value||''
    controls.mode.value=mode
    changed()
    setup.scrollTop=0
    target.focus()
  }
  function changed(){
    revision++
    stale=!!data
    if(stale)report('Settings changed. Search again to update the results.')
    const m=controls.mode.value,fp=controls.fingerprint.value
    hint.textContent=({all:'Compare every record. The query field is ignored.',exact:'Match the same molecular graph.',substructure:'Enter SMARTS or a structure present in a hit.',superstructure:'Find smaller structures in the query molecule.',similarity:'Rank by fingerprint similarity to the query.'})[m]||''
    limit.hidden=m!=='similarity'
    radius.hidden=!fp.includes('Morgan')
    bits.hidden=['EState','MACCS'].includes(fp)
    counts.hidden=['EState','Pattern','Layered','MACCS'].includes(fp)
    alpha.hidden=beta.hidden=controls.metric.value!=='Tversky'
    size.hidden=controls.pick.value==='None'
    cutoff.hidden=!['Butina','Leader','Hierarchical'].includes(controls.pick.value)
    seed.hidden=controls.pick.value!=='MaxMin'
    actions()
  }
  setup.addEventListener('input',e=>{
    if(e.target===target&&controls.mode.value==='all'&&target.value.trim())controls.mode.value='substructure'
    if(![names,kind,presets,propQuery,atoms,ring,bond].includes(e.target))changed()
  })
  setup.addEventListener('change',e=>{
    if(![names,kind,presets,propQuery,atoms,ring,bond].includes(e.target))changed()
  })
  function getSettings(){
    const config={}
    for(const [key,c] of Object.entries(controls)){
      if(!c.closest('label')?.hidden&&!c.checkValidity()){c.reportValidity();throw Error('Check '+key+'.')}
      config[key]=c.type==='checkbox'?c.checked:c.type==='number'?c.valueAsNumber:c.value
      if(c.type==='number'&&!Number.isFinite(config[key]))throw Error('Fill in '+key+'.')
    }
    if(config.mode==='all')config.query=''
    if(config.mode!=='all'&&!config.query.trim())throw Error('Enter a query, use the active hit or choose Compare all.')
    if(counts.hidden)config.counts=false
    if(config.mode!=='substructure')config.tautomer=config.generic=false
    config.descriptors=[...panel]
    config.filters=filterData()
    for(const filter of config.filters){
      if(!filter.name||filter.max==null&&filter.min==null)throw Error('Choose a property and set a minimum or maximum.')
      if(filter.max<filter.min)throw Error('Minimum must be at or below maximum.')
    }
    return config
  }

  const pages=['Structures','Table','Similarity','Scaffolds','Review']
  const defaultMessage=()=>data.limited?'Partial results. A limit was reached. Review warnings.':
    data.rows.length+' of '+source.length+' matched'+(data.issues?.length?' · '+data.issues.length+' input issues':'')+
    ' · '+settings.fingerprint+' / '+settings.metric+' · RDKit '+data.rdkit
  function changeTab(name){
    tab=name;page=0;render()
  }
  const tabButtons=pages.map(name=>button(name,()=>changeTab(name)))
  $('ssTabs').append(...tabButtons)
  const selected=()=>sourceRows(source,data.rows,chosen)
  function actions(){
    const safe=!!data&&!stale&&!busy
    $('ssCount').textContent=chosen.size+' checked'
    $('seriesRun').disabled=busy||!source.length||source.length>previewLimit
    $('seriesRun').textContent=busy?'Searching…':'Search'
    $('seriesQueue').disabled=busy||!queue
    $('ssCommon').disabled=!safe||chosen.size!==2
    $('ssShapes').hidden=!conformers
    $('ssShapes').disabled=!safe||!chosen.size||chosen.size>16
    $('ssShapes').title='Check 1–16 compounds to review states and generate conformers'
    $('ssGroups').hidden=!fragments
    $('ssGroups').disabled=!safe||!data.rows.length
    $('ssGroups').title='Compare one or more cores across checked compounds, or all hits if none are checked'
    $('ssCommon').title='Check two compounds to compare their common atoms and bonds'
    $('ssExport').disabled=!safe||!data.rows.length||!save
    $('ssExport').textContent=chosen.size?'Export checked CSV':'Export hits CSV'
    $('seriesCampaign').disabled=!safe||!campaign||!chosen.size
    $('seriesAgent').disabled=!safe||!chosen.size||chosen.size>8
    $('seriesAssays').disabled=busy
    $('seriesCampaign').title=stale?'Search again with these settings':'Send only checked records to a new draft'
    $('ssTabs').hidden=!data
    $('ssTools').hidden=!data||tab==='Review'
    $('ssNav').hidden=!data||tab==='Review'
    use.disabled=!active||busy
    $('ssLoad').disabled=!load||busy
    $('ssProject').disabled=!records.length||busy
    $('seriesSample').disabled=busy
    for(const el of [setup,results,detail])el.inert=busy
  }
  async function handoff(fn){
    release()
    dlg.close()
    await fn()
  }
  function initial(list,title){
    if(list.length>previewLimit&&title!=='Project')throw Error('Preview up to 64 records. Queue a larger search.')
    release()
    source=list;origin=title;revision++
    data=active=cache=settings=null
    page=0;chosen.clear();stale=false
    $('ssSource').textContent=title+' · '+source.length+' records'
    $('ssFind').value='';$('ssOnly').checked=false
    results.replaceChildren(el('h3','Search the local collection'),el('p',
      source.length?'Choose a match type and click Search to compare these structures.':
        'Add ligands to a project, open a small SDF, SMILES or CSV file or try the example collection.'))
    detail.replaceChildren(el('h3','Preview and queue'),el('p','Use up to 64 compounds for interactive comparisons. Queue a larger CSV or SDF in Compute Scheduler to save reusable local indexes.'),
      el('p','Select a result to inspect the matched atoms, descriptor values and nearest compounds.'),
      el('p','Check compounds to start a Campaigns draft, or compare a pair. The active structure and its library stay unchanged.'))
    if(!list.length)results.append(button('Try example compounds',examples,{className:'outline'}))
    else{
      const names=list.slice(0,previewLimit).map(r=>[button(r.name||r.id,()=>setQuery(r.text,'similarity'),{title:'Use as a similarity query'}),r.source])
      results.append(el('small','Click a compound name to use it as a query.'),table(['Compound','Source'],names))
    }
    report(list.length>previewLimit?'Project exceeds 64 records. Choose a smaller collection or queue a search.':'Local preview only · Ctrl+Enter to search')
    actions()
  }
  function examples(){
    initial(sample(),'Examples')
    setQuery('c1ccccc1','substructure')
  }
  click('seriesSample',examples)
  click('ssLoad',async()=>{
    const file=await load()
    if(file&&dlg.open)initial(importSeries(file),file.name)
  })
  click('ssProject',()=>initial(records,'Project'))
  click('seriesQueue',async()=>{
    const s=getSettings()
    await handoff(()=>queue(queueSettings(s)))
  })
  click('seriesCampaign',async()=>{
    const items=selected()
    if(!items.length||stale)return
    await handoff(()=>campaign(items,settings))
  })
  click('ssExport',async()=>{
    const rows=chosen.size?data.rows.filter(r=>chosen.has(r.id)):data.rows
    const saved=await save(chosen.size?'selected-compounds.csv':'series.csv',exportSeries(rows,chosen,settings,data.rdkit))
    if(saved!==false&&saved!==null)report('Exported '+rows.length+' records.')
  })
  async function search(){
    if(busy||!dlg.open||$('seriesRun').disabled)return
    const params=getSettings()
    const token=++revision
    busy=true;actions();report('Searching '+source.length+' local structures…')
    try{
      const response=await request({op:'search',records:source,...params})
      if(!dlg.open||token!==revision)return
      if(!Array.isArray(response.rows))throw Error('Unexpected result from RDKit.')
      cache=null;data=response;settings=params;stale=false
      if(data.rows.length)settings.descriptors=Object.keys(data.rows[0].properties||{})
      active=data.rows[0]||null
      chosen=new Set(data.selected||data.rows.filter(r=>r.selected).map(r=>r.id))
      page=0;descending=true;tab=data.rows.length?'Structures':((data.issues?.length||data.limited)?'Review':'Structures')
      $('ssFind').value='';$('ssOnly').checked=false
      options($('ssSort'),[['score','Score'],['name','Name'],['index','Input row'],['cluster','Cluster'],...settings.descriptors])
      showActive()
      render()
      report(defaultMessage(),data.limited)
    }finally{busy=false;actions()}
  }
  click('seriesRun',search)
  dlg.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();$('seriesRun').click()}
  })
  async function focusMatch(row,index=0){
    if(!row||source!==records||!highlight)return
    const indices=row.matches?.[index]||row.match||[]
    try{await highlight(row.id,indices)}
    catch(e){if(dlg.open&&active===row)error(e)}
  }
  function choose(r,on){
    if(on)chosen.add(r.id)
    else chosen.delete(r.id)
    if(cache){cache=null;if(tab==='Review')render()}
    actions()
    if($('ssOnly').checked&&!on)render()
  }
  function checkbox(r){
    const input=el('input','',{type:'checkbox',checked:chosen.has(r.id)})
    input.setAttribute('aria-label','Include '+(r.name||r.id))
    input.onchange=()=>choose(r,input.checked)
    return input
  }
  function activate(row){
    active=row;showActive()
    for(const b of results.querySelectorAll('[data-record]'))b.setAttribute('aria-pressed',String(b.dataset.record===String(row.id)))
    actions()
  }
  function selector(row,draw=false){
    const b=button(row.name||String(row.id),()=>activate(row),{title:sourceName(row)})
    b.dataset.record=row.id
    b.setAttribute('aria-pressed',String(row===active))
    if(draw)b.prepend(shot(row))
    return b
  }
  function visible(){
    return sortedRows(data.rows,{find:$('ssFind').value,column:$('ssSort').value,desc:descending,chosen:$('ssOnly').checked?chosen:null})
  }
  function card(row){
    const meta=line(checkbox(row),el('span',Number.isFinite(row.score)?'Score '+score(row.score):'Row '+row.index),
      el('small',row.cluster!=null?'Group '+row.cluster:''))
    const source=el('small',row.source||row.id,{title:sourceName(row)})
    return wrap('ssCard',selector(row,true),meta,source)
  }
  function alignmentControls(result){
    const {mappings,mapping,mappingsLimited}=result.common
    const alignments=mappings.map(item=>mappingPairs(item).map(([l,r])=>l+'→'+r).join('  '))
    const applied=alignments.indexOf(mappingPairs(mapping).map(([l,r])=>l+'→'+r).join('  '))
    if(applied<0)throw Error('The alignment is missing from the returned atom mappings.')
    const select=chooser(alignments.map((text,i)=>[String(i),'Mapping '+(i+1)+' · '+text]),'FMCS atom mapping',String(applied))
    select.id='ssPairMapping'
    const status=el('small','',{role:'status'})
    const links=el('code')
    const pin=button('Pin alignment',()=>comparePair(mappings[+select.value]),{id:'ssPin',className:'outline'})
    const reset=button('Reset',()=>comparePair(),{hidden:!result.pinned})
    const download=button('Export mapping CSV',async()=>{
      const saved=await save('common-atom-mapping.csv',exportMapping(result,settings))
      if(saved!==false&&saved!==null)report('Exported atom pairs in input order, numbered from 1.')
    },{id:'ssMappingCSV',hidden:!save})
    function update(){
      const n=+select.value
      links.textContent=alignments[n]
      const pending=n!==applied
      download.disabled=pending
      pin.disabled=result.pinned&&!pending
      status.textContent=(result.pinned?'Pinned':'Showing')+' mapping '+(applied+1)+' of '+mappings.length+
        (mappingsLimited?' shown (additional matches possible).':'.')+(pending?' Pin to redraw with mapping '+(n+1)+'.':'')
    }
    select.onchange=update
    update()
    return wrap('ssAlignment',label('Common atoms · left → right',select,true),links,
      el('small','Atom numbers start at 1 in each input. Pin to keep this alignment until you change the pair or run a new search.'),
      line(pin,reset,download),status)
  }
  function commonReview(){
    if(!cache?.common)return
    const box=wrap('ssComparison',el('h3','Common structure'))
    box.append(line(...cache.rows.map(r=>wrap('ssMini',shot(r),el('small',r.name||r.id)))))
    if(cache.common.mapping&&cache.common.mappings?.length)box.append(alignmentControls(cache))
    else box.append(el('small','No shared FMCS mapping available for alignment.'))
    for(const [key,label] of [['fmcs','FMCS · common substructure'],['rascal','RASCAL · common edges']]){
      const part=cache.common[key]
      if(!part)continue
      box.append(el('b',label),el('p',part.error||[fmt(part.atoms)+' atoms',fmt(part.bonds)+' bonds',part.limited?'Incomplete':''].filter(Boolean).join(' · ')))
      if(part.smarts){
        box.append(el('code',part.smarts))
        const useCore=button('Require this core',()=>{
          controls.core.value=part.smarts;rules.open=true;changed();controls.core.focus()
        })
        box.append(line(useCore,button('Search collection',()=>setQuery(part.smarts,'substructure'))))
      }
    }
    for(const warning of cache.warnings||[])box.append(el('small',warning))
    results.append(box)
  }
  function review(){
    commonReview()
    const problems=[...(data.warnings||[])]
    if(data.limited)problems.unshift('The search reached a limit. Results may be incomplete.')
    results.append(el('h3','Search checks'),...problems.map(t=>el('p',t)))
    if(data.issues?.length)results.append(table(['Record','Problem'],data.issues.map(i=>[i.id||i.index,i.reason])))
    else if(!problems.length)results.append(el('p','No input errors reported.'))
    results.append(el('h3','Calculation settings'),el('p','RDKit '+data.rdkit+' · '+source.length+' source records'),
      el('p',data.indexed?'Indexed substructure scan':'Exhaustive scan'),
      el('pre',JSON.stringify(settings,null,2)),details('Property versions',table(['Property','Unit','Version'],(data.descriptors||[]).map(d=>[d.name,d.unit||'—',d.version]))))
  }
  function render(){
    if(!data)return
    tabButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(pages[i]===tab)))
    $('ssTools').hidden=tab==='Review'
    $('ssNav').hidden=tab==='Review'
    $('ssDirection').textContent=descending?'↓':'↑'
    $('ssDirection').setAttribute('aria-label',descending?'Descending. Sort ascending':'Ascending. Sort descending')
    results.replaceChildren()
    results.scrollTop=0
    if(tab==='Review'){review();return}
    const list=visible()
    const n=Math.max(1,Math.ceil(list.length/perPage))
    page=Math.min(page,n-1)
    const rows=list.slice(page*perPage,(page+1)*perPage)
    $('ssPrev').disabled=!page
    $('ssNext').disabled=page>=n-1
    $('ssPage').textContent=list.length+' hits · '+(page+1)+' / '+n
    if(!rows.length){
      results.append(el('h3',data.limited?'No hits returned before the limit':data.rows.length?'No visible hits':'No matching structures'),
        el('p',data.rows.length?'Clear the display filter or uncheck Checked.':'Review the search rules, input issues and limits before drawing conclusions.'))
      return
    }
    const toggle=button('Check filtered ('+list.length+')',()=>{list.forEach(r=>chosen.add(r.id));cache=null;actions();render()})
    const clear=button('Clear checks',()=>{chosen.clear();cache=null;actions();render()})
    const picks=button('Restore picks',()=>{chosen=new Set(data.selected||[]);cache=null;actions();render()},{hidden:settings.pick==='None'})
    results.append(line(toggle,clear,picks))
    if(tab==='Structures')results.append(wrap('ssCards',...rows.map(card)))
    if(tab==='Table'){
      results.append(table(['Use','Compound','Source','Score','Cluster',...settings.descriptors.map(k=>descriptorName(descriptorByName(k)))],
        rows.map(r=>[checkbox(r),selector(r),r.source,score(r.score),r.cluster,...settings.descriptors.map(k=>r.properties?.[k])])))
      results.append(el('small','A dash means unavailable. Sort or filter using the controls above.'))
    }
    if(tab==='Similarity'){
      const matrix=matrixRows(data,rows)
      const values=matrix.map((row,i)=>[i+1,selector(rows[i]),...row.map((v,j)=>{
        const cell=el('span',score(v),{title:rows[i].name+' / '+rows[j].name})
        if(Number.isFinite(v))cell.style.backgroundColor='rgba(10,149,129,'+Math.max(0,Math.min(v*.35,.35))+')'
        return cell
      })])
      results.append(el('p',settings.fingerprint+' · '+settings.metric+' · visible page only. Row numbers match the column headings.'),
        table(['#','Compound',...rows.map((_,i)=>String(i+1))],values))
    }
    if(tab==='Scaffolds'){
      const network=data.network
      if(network?.edges?.length){
        const rows=network.edges.map(([a,b])=>[network.nodes[a],network.nodes[b]])
        results.append(details('Scaffold network · '+rows.length+' edges',table(['From','To'],rows)))
      }
      const generic=el('input','',{type:'checkbox',checked:results.dataset.generic==='yes'})
      generic.onchange=()=>{results.dataset.generic=generic.checked?'yes':'no';render()}
      results.append(label('Group by generic framework on this page',generic))
      for(const [key,group] of groupRows(rows,generic.checked?'generic':'scaffold')){
        results.append(line(el('b',String(group.length)),el('code',key)))
        results.append(wrap('ssCards',...group.map(card)))
      }
    }
  }

  function atomMap(hit,linked){
    if(!settings.fingerprint.includes('Morgan'))return el('small','Choose Morgan or Feature Morgan to map atom contributions.')
    const refs=data.rows.filter(row=>row!==hit).map(row=>({id:row.id,name:(row.name||row.id)+' · row '+row.index}))
    if(settings.query&&Number.isFinite(hit.score))refs.unshift({name:'Search query',query:settings.query})
    if(!refs.length)return el('small','Use a molecular similarity query or compare two hits to map atom contributions.')
    const select=chooser(refs.map((ref,i)=>[String(i),ref.name]),'Reference molecule')
    select.id='ssMapReference'
    const body=wrap('ssMapBody')
    const state=el('small','',{role:'status'})
    const map=button('Map atom contributions',async()=>{
      if(stale)throw Error('Search again to map the latest settings.')
      const ref=refs[+select.value]
      const query=ref.query||source.find(t=>t.id===ref.id)?.text
      const req=contributionRequest(settings,source.find(t=>t.id===hit.id),query)
      const token=revision
      select.disabled=map.disabled=true
      body.replaceChildren()
      state.textContent='Masking atom environments…'
      try{
        const result=await request(req)
        if(!dlg.open||!body.isConnected||active!==hit||token!==revision)return
        const rows=[...result.contributions].sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||a.atom-b.atom)
        const drawing=shot({...hit,svg:result.svg})
        drawing.alt='Similarity contribution map for '+(hit.name||hit.id)+' versus '+ref.name+'. Values are in the atom table.'
        const values=table(['Atom','Δ score','Masked'],rows.map(({atom,symbol,delta,masked})=>{
          const label=symbol+' '+(atom+1)
          const name=linked&&highlight?button(label,()=>highlight(hit.id,[atom]),{title:'Highlight source atom '+(atom+1)}):label
          const change=el('span',(delta>0?'+':'')+fmt(delta),{className:delta>0?'ssGain':delta<0?'ssLoss':''})
          return [name,change,fmt(masked)]
        }))
        state.textContent=settings.fingerprint+' · radius '+settings.radius+' · '+settings.bits+(settings.counts?' bins (counts)':' bits')+' · '+settings.metric+' '+score(result.score)
        body.append(drawing,line(el('b','+ Green',{className:'ssGain'}),el('b','− Purple',{className:'ssLoss'})),
          el('small','Δ = original score − masked score. Maximum |Δ| '+fmt(result.scale)+'.'),
          ...(result.warnings||[]).map(t=>el('small',t)),
          details('Changes by atom · '+rows.length,el('small','Input order starts at 1. Largest absolute changes first.'),values))
      }finally{
        if(!body.childElementCount)state.textContent=''
        select.disabled=map.disabled=false
      }
    },{id:'ssContributionMap',className:'outline',title:'Mask one atom’s fingerprint environments at a time. Up to 128 atoms per structure.'})
    select.onchange=()=>{body.replaceChildren();state.textContent=''}
    return wrap('ssMap',label('Compare with',select,true),map,state,body)
  }
  function showActive(){
    detail.replaceChildren()
    if(!active){release();detail.append(el('p','Select a result for atom and property details.'));return}
    const r=active
    const mapping=chooser((r.matches||[]).map((m,i)=>[String(i),'Match '+(i+1)+' · '+m.map(v=>v+1).join(', ')]),'Matching atoms in source order')
    mapping.onchange=()=>focusMatch(r,+mapping.value)
    const linked=source===records&&visit
    detail.append(el('h3',r.name||r.id),el('small',r.source),shot(r),el('code',r.smiles),
      line(button('Use as query',()=>setQuery(r.smiles,'similarity')),
        button('Fragments',()=>fragments(sourceRows(source,[r],new Set([r.id])),'fragments',toEditor),{hidden:!fragments}),
        button('Alerts',()=>alerts(r.sdf||r.smiles,r.name||r.id),{hidden:!alerts}),
        button('Open source',()=>handoff(()=>visit(r.id)),{hidden:!linked})))
    if(r.sameVector)detail.append(el('p','Another hit has the same fingerprint. Check the structures before treating them as duplicates.'))
    if(r.outlier)detail.append(el('p','Isolated among these hits. Nearest symmetric distance '+score(r.neighborDistance)+' exceeds '+settings.cutoff+'.'))
    if(settings.pick!=='None')detail.append(el('p','Group '+r.cluster+' · '+r.clusterSize+' members · '+(r.id===r.representative?'representative':('distance '+score(r.distance)+' to '+r.representative))))
    if(mapping.options.length)detail.append(label('Mappings · atom numbers',mapping,true),
      el('small','The drawing uses the first mapping. '+(r.matchesLimited?'Only the first 16 are listed. ':'')+(linked?'Choose a mapping to highlight it on the linked molecule.':'')))
    detail.append(atomMap(r,linked))
    const positions=data.rows.indexOf(r)
    const near=data.rows.map((row,i)=>({row,value:data.matrix?.[positions]?.[i]}))
      .filter(v=>v.row!==r&&Number.isFinite(v.value)).sort((a,b)=>b.value-a.value).slice(0,4)
    if(near.length)detail.append(el('h4','Nearest hits · '+settings.metric),
      ...near.map(({row,value})=>button(score(value)+'   '+(row.name||row.id),()=>activate(row),{className:'ssNear'})))
    const fingerprint=details('Fingerprint · '+r.bits.length+' active features',
      el('small',settings.fingerprint+' · '+r.shared.length+' shared features'),
      el('p',r.bitInfo),details('Feature numbers and values',el('pre',JSON.stringify(r.vector,null,2))))
    if(r.bits.length){
      const bit=chooser(r.bits.map(n=>[String(n),n+(r.shared.includes(n)?' · shared':'')]),'Feature number',String(r.bit))
      const bitResult=wrap('ssBit')
      const show=button('Inspect bit',async()=>{
        show.disabled=true
        bitResult.replaceChildren(el('small','Checking environment…'))
        try{
          const original=source.find(t=>t.id===r.id)
          const result=await request({op:'search',records:[original],mode:'all',fingerprint:settings.fingerprint,
            radius:settings.radius,bits:settings.bits,chirality:settings.chirality,counts:settings.counts,bit:Number(bit.value)})
          if(active!==r||!dlg.open)return
          const row=result.rows[0]
          if(!row)throw Error('This fingerprint could not be inspected.')
          bitResult.replaceChildren(shot(row),el('p',row.bitInfo))
          if(linked&&highlight)await highlight(r.id,row.bitAtoms||[])
        }finally{show.disabled=false}
      })
      fingerprint.append(line(bit,show),bitResult)
    }
    detail.append(fingerprint,el('h4','Properties'),
      table(['Name','Value'],settings.descriptors.map(k=>[descriptorName(descriptorByName(k)),r.properties?.[k]])))
    if(r.scaffold)detail.append(el('h4','Murcko scaffold'),el('code',r.scaffold),
      button('Use scaffold as query',()=>setQuery(r.scaffold,'substructure')))
    detail.scrollTop=0
    focusMatch(r)
  }
  async function comparePair(mapping){
    const pair=selected()
    if(stale||pair.length!==2)throw Error('Run the search and check two compounds to align them.')
    const token=++revision
    busy=true;actions();report(mapping?'Aligning the selected atoms…':'Comparing the two selected records…')
    try{
      const response=await request({...settings,op:'common',records:pair,mode:'all',query:'',core:'',exclude:'',filters:[],pick:'None',mapping})
      if(!dlg.open||token!==revision)return
      if(mapping&&JSON.stringify(mappingPairs(response.common?.mapping))!==JSON.stringify(mappingPairs(mapping)))throw Error('This alignment could not be reproduced.')
      cache={...response,pinned:!!mapping};changeTab('Review')
      report(response.limited?'Incomplete common-core search. Check limits.':'Pair comparison in Review.',response.limited)
    }finally{busy=false;actions()}
    if(mapping)$('ssPairMapping')?.focus({preventScroll:true})
  }
  const toEditor=draw?text=>handoff(()=>draw(text)):null
  click('ssShapes',()=>{
    const records=selected()
    return handoff(()=>conformers(records))
  })
  click('ssGroups',()=>{
    const rows=chosen.size?selected():sourceRows(source,data.rows,new Set(data.rows.map(r=>r.id)))
    if(rows.length>32)throw Error('Check up to 32 compounds for a local R-group comparison.')
    return fragments(rows,'rgroups',toEditor)
  })
  click('ssCommon',()=>cache?.pinned?changeTab('Review'):comparePair())
  click('ssPrev',()=>{page--;render()})
  click('ssNext',()=>{page++;render()})
  click('ssDirection',()=>{descending=!descending;page=0;render()})
  $('ssSort').onchange=()=>{page=0;descending=$('ssSort').value==='score';render()}
  $('ssFind').oninput=$('ssOnly').onchange=()=>{page=0;render()}
  renderProperties()
  initial(records,'Project')
  changed()
  listPresets()
  Promise.resolve().then(()=>request({op:'registry'})).then(d=>{
    if(!dlg.open)return
    registry=d.descriptors
    renderProperties()
  }).catch(e=>{if(dlg.open)error(e)})
  dlg.showModal()
  target.focus()
  return dlg
}
