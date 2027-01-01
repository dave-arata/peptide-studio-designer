import {groupOf,visibleValues,valuesFor,eligibleOutputs,structureOptions,repairModel,routes,destinationFor,supportsFastest,submission} from './task-fields.js'
import {projectTerms,relatedTerms,localExamples,coordinateTrace} from './pdb-context.js'
import {states,describeHit,explorerGuide,entryConversation} from './explorer.js'
import {submitted} from './agent-effects.js'
import {localPresets,presetInput} from './task-presets.js'
import {compatibleOutputs} from './campaign-flow.js'

function node(tag,text='',props={}) {
  return Object.assign(document.createElement(tag),{textContent:text},props)
}
function box(style,...children) {
  const wrap=node('div','',{className:style})
  wrap.append(...children)
  return wrap
}
function button(label,onclick,id='',className='outline') {
  return node('button',label,{id,onclick,type:'button',className})
}
function select(id,items=[],initial) {
  const el=node('select','',{id})
  for(const [value,label] of items)el.add(new Option(label,value))
  if(initial!==undefined)el.value=initial
  return el
}
function row(label,input,help='',extra=[]) {
  const group=box('teValue',input,...extra)
  if(help) {
    const description=node('p',help,{id:input.id+'Hint'})
    group.append(description)
    input.setAttribute('aria-describedby',description.id)
  }
  return box('teRow',node('label',label,{htmlFor:input.id}),group)
}
function check(id,text,checked=false) {
  const label=node('label','',{className:'teCheck'})
  const input=node('input','',{type:'checkbox',id,checked})
  label.append(input,text)
  return {label,input}
}
function modal(id,title) {
  const dialog=node('dialog','',{id,className:'teModal'})
  dialog.setAttribute('aria-labelledby',id+'Title')
  const heading=node('h2',title,{id:id+'Title'})
  const body=box('teBody')
  const foot=box('teFooter')
  const feedback=node('p')
  feedback.setAttribute('role','status')
  const report=(text,failed=false)=>{
    feedback.textContent=text||''
    feedback.className=failed?'teError':''
    feedback.hidden=!text
  }
  const actions=box('teActions')
  const cancel=button('Cancel',()=>dialog.close(),id==='taskEditor'?'taskCancel':id+'Cancel')
  actions.append(cancel)
  foot.append(feedback,actions)
  dialog.append(box('teHeader',heading),body,foot)
  document.body.append(dialog)
  const closed=new Promise(resolve=>dialog.onclose=()=>{dialog.remove();resolve()})
  return {dialog,heading,body,foot,actions,cancel,report,closed}
}

async function askRepair(model) {
  const m=modal('taskRepair','Use a prepared model?')
  m.body.append(node('p','The internal gap exceeds the repair limit. Use '+model+' instead?'))
  m.actions.append(button('Use prepared model',()=>m.dialog.close('yes'),'','primary'))
  m.report('')
  m.dialog.showModal()
  await m.closed
  return m.dialog.returnValue==='yes'
}

const tracePalette=['#00746a','#a84f24','#5a5da2','#2c658d','#8e3c65','#717322']
function drawTrace(canvas,data,angle) {
  const {points,legend}=data
  const ctx=canvas.getContext('2d')
  const w=canvas.width,h=canvas.height
  const [sin,cos]=[Math.sin(angle),Math.cos(angle)]
  const projected=points.map(([x,y,z,chain,join])=>[
    x*cos-z*sin,-y, x*sin+z*cos,chain,join
  ])
  const bounds=[0,1,2].map(i=>{
    const v=projected.map(point=>point[i])
    const a=Math.min(...v),b=Math.max(...v)
    return [(a+b)/2,Math.max(b-a,1)]
  })
  const scale=Math.min((w-58)/bounds[0][1],(h-58)/bounds[1][1])
  for(const point of projected){
    point[0]=(point[0]-bounds[0][0])*scale+w/2
    point[1]=(point[1]-bounds[1][0])*scale+h/2
  }
  const strokes=projected.map((b,i)=>{
    const a=b[4]?projected[i-1]:b
    return {a,b,depth:((a[2]+b[2])/2-bounds[2][0])/bounds[2][1]}
  }).sort((a,b)=>a.depth-b.depth)
  ctx.clearRect(0,0,w,h)
  ctx.lineCap='round'
  const base=Math.max(2.9,Math.min(13,150/Math.sqrt(points.length)))
  for(const {a,b,depth} of strokes) {
    const color=tracePalette[b[3]%tracePalette.length]
    const size=base*(1+.36*depth)
    ctx.beginPath()
    ctx.moveTo(a[0],a[1])
    ctx.lineTo(b[0]+.01,b[1])
    ctx.globalAlpha=1
    ctx.strokeStyle='#f6f9fa'
    ctx.lineWidth=size+2.4
    ctx.stroke()
    ctx.globalAlpha=.8+depth*.4
    ctx.strokeStyle=color
    ctx.lineWidth=size
    ctx.stroke()
  }
  ctx.globalAlpha=1
  canvas.setAttribute('aria-label',points.length+' alpha carbons in model 1. Chains '+legend.slice(0,20).join(', ')+'.')
}

async function previewFile(file){
  const model=file.ext==='.cif'?(await import('./cif.js')).parseCIF(file.text):(await import('./model.js')).parsePDB(file.text)
  return coordinateTrace(model)
}

// Fetch from PDB and the project browser share this path. Only Scheduler tasks
// require an immutable cached path. Opening the archive works independently.
export async function browseProject(io,doc,options={}) {
  let connected=false
  try{connected=!!await io.scheduler('location')}catch{}
  const bundled=async hit=>({name:hit.code,ext:'.pdb',source:'PDB '+hit.code,text:await io.example(hit.example)})
  const local=async data=>{
    if(connected){
      try{return await io.compute('request',data)}
      catch(e){if(data.action!=='search')throw e;connected=false}
    }
    if(data.action==='search')return localExamples(data)
    const hit=localExamples().hits.find(row=>row.code===data.code)
    if(!hit)throw Error('Choose an available example.')
    const file=await bundled(hit)
    if(data.action==='structurePreview')return previewFile(file)
    return {file}
  }
  return browse(local,{...options,project:true,archiveRequest:io.pdbArchive,terms:options.chart?[{label:'Back to '+options.chart.gene,field:'gene',query:options.chart.gene,limit:'human'}]:projectTerms(doc),
    cachedProtein:io.cachedProtein,ask:io.explorerAdvice})
}

export async function browse(request,{archiveRequest,cachedProtein,project=false,archive=false,query:initial='',terms=[],ask,chart,filters:defaults={},defer=false,pickCode=false}={}) {
  if(document.getElementById('taskDatabase'))return null
  if(!document.getElementById('taskEditorStyles'))
    document.head.append(node('link','',{id:'taskEditorStyles',rel:'stylesheet',href:new URL('./task-editor.css',import.meta.url).href}))
  const m=modal('taskDatabase','Browse Peptide Database')
  const query=node('input','',{id:'taskQuery',type:'search',maxLength:150,placeholder:'Search names, features or PDB IDs'})
  query.setAttribute('aria-label','Search protein name, gene or PDB ID')
  const source=select('taskSource',[['suggested','Suggested molecules'],['archive','RCSB archive · online']],archive?'archive':'suggested')
  query.value=initial
  const field=select('taskSearchField',[['','All fields'],['id','PDB ID'],['gene','Gene'],['accession','UniProt'],['component','Component ID'],['organism','Organism']])
  field.setAttribute('aria-label','Search field')
  source.setAttribute('aria-label','Molecule source')
  const search=button('Search',()=>find(0),'taskSearch','primary')
  const online=button('Search RCSB',()=>{source.value='archive';void find(0)},'taskOnline')
  const family=select('taskFamily',[['','All types'],...['Peptide','Protein','Antibody','Kinase'].map(x=>[x,x])])
  const method=select('taskMethod',[['','All methods'],['xray','X-ray'],['nmr','Solution NMR'],['em','Electron microscopy']])
  const chains=select('taskChains',[['','Any count'],['single','One'],['multiple','Two or more']])
  const resolution=select('taskResolution',[['','Any'],...['1.5','2','2.5','3','4'].map(x=>[x,'≤ '+x+' Å'])])
  const limit=select('taskLimit',[['','No restriction'],['human','Human source'],['components','Nonpolymer present'],['small','≤ 100k atoms']])
  const sort=select('taskSort',[['','Default order'],['resolution','Resolution ↑'],['newest','Newest first']])
  const state=select('taskState',states)
  const change=node('input','',{id:'taskChange',type:'text',maxLength:9,placeholder:'G696A'})
  const site=control('Substitution',change)
  const assembly=select('taskAssembly',[['','Any assembly'],['one','Monomer'],['many','Multimer'],['partner','Distinct proteins']])
  const coverage=node('input','',{id:'taskCoverage',type:'text',maxLength:32,placeholder:'Q16288:680-700',title:'Exact UniProt accession and position or interval. Sequence alignment does not guarantee resolved coordinates.'})
  const controlsByKey={family,method,chains,resolution,sort,query,field,limit,state,change,assembly,coverage}
  function patch(p){for(const [key,value] of Object.entries(p))if(Object.hasOwn(controlsByKey,key))controlsByKey[key].value=value}
  patch(defaults)
  if(chart){
    m.dialog.dataset.chart='true'
    m.heading.textContent+=' · '+chart.gene
    change.value=chart.change||''
  }
  const reset=button('Reset',()=>{for(const el of Object.values(controlsByKey))el.value=''
    void find(0);query.focus()},'taskReset')
  function control(name,el) {
    const label=node('label',name,{htmlFor:el.id})
    label.append(el)
    return label
  }
  const familyBox=control('Molecule',family)
  const limitBox=control('Include',limit)
  const filters=box('teFilters',familyBox,control('Method',method),control('Polymer chains',chains),
    control('Resolution',resolution),limitBox,control('Sort by',sort),reset)
  const variantBox=control('Structure',state)
  const extra=box('teExplore teConstruct',variantBox,site)
  const model=button('Model variant',()=>{
    if(!chart)return
    path={fold:true,change:change.value.trim().toUpperCase()}
    m.dialog.close()
  },'taskModel','outline')
  model.title='Open variant modeling in Compute Scheduler'
  if(chart){
    const variants=select('taskVariants',[['','Choose variant'],...chart.variants.map(v=>[v,v])],chart.change)
    variants.setAttribute('aria-label','Finding to review')
    variants.onchange=()=>{change.value=variants.value;edited()}
    if(chart.variants.length>1)extra.append(variants)
    extra.append(model)
  }
  extra.append(control('Assembly',assembly),control('UniProt region',coverage))
  const controls=box('teInline',source,field,query,search,online)
  const hint=node('p','',{className:'teFilterHint'})
  function explore(item){
    source.value='archive'
    field.value=item.field||''
    query.value=item.query||''
    for(const el of [family,method,chains,resolution,sort,limit,state,assembly,coverage])el.value=''
    if(item.family)family.value=item.family
    if(item.limit)limit.value=item.limit
    if(item.chains)chains.value=item.chains
    void find(0)
  }
  const shortcut=item=>button(item.label,()=>explore(item),'','outline')
  const routes=terms.length?terms:[{label:'Short chains',family:'Peptide'},{label:'Antibodies',family:'Antibody'},
    {label:'Kinases',family:'Kinase'},{label:'Complexes',chains:'multiple'}]
  const shortcuts=box('teExplore',node('strong',chart?'Investigator':terms.length?'From this project':'Explore RCSB'),...routes.map(shortcut))
  const results=box('teResults')
  results.id='taskResults'
  results.setAttribute('role','group')
  results.setAttribute('aria-label','Molecule search results')
  const previous=button('Previous',()=>find(start-15),'taskPrev')
  const next=button('Next',()=>find(start+15),'taskNext')
  const page=node('input','',{id:'taskPage',type:'number',min:1,step:1})
  page.setAttribute('aria-label','Page number, press Enter to load')
  const pages=node('span')
  const jump=()=>{if(page.checkValidity()&&page.valueAsNumber>=1)void find((page.valueAsNumber-1)*15);else page.reportValidity()}
  page.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();jump()}}
  const pager=box('tePager',previous,page,pages,button('Go',jump,'taskGo'),next)
  m.actions.prepend(pager)
  const use=button(pickCode?'Use in Scheduler':project?'Open in new tab':'Use structure',download,'taskFetch','primary')
  m.actions.append(use)
  const title=node('h3'),name=node('p'),reason=node('p')
  const canvas=node('canvas','',{id:'taskTrace',width:720,height:425,hidden:true})
  canvas.setAttribute('role','img')
  const caption=node('p','',{className:'teTraceCaption'})
  caption.setAttribute('role','status')
  const legend=box('teLegend')
  const load=button('Load preview',()=>preview(selected),'taskLoad')
  const left=button('Turn left',()=>drawTrace(canvas,trace,angle-=Math.PI/6),'taskLeft')
  const right=button('Turn right',()=>drawTrace(canvas,trace,angle+=Math.PI/6),'taskRight')
  const info=node('dl'),related=box('teExplore')
  const details=box('teDetails',title,name,canvas,legend,caption,box('teInline',load,left,right),reason,related,info)
  const conversation=entryConversation({dialog:m.dialog,title,ask})
  details.id='taskDetails'
  details.tabIndex=0
  details.setAttribute('role','region')
  details.setAttribute('aria-label','Selected molecule')
  details.hidden=true
  m.body.before(controls,filters,extra,shortcuts,hint)
  let hits=[]
  const guide=explorerGuide({dialog:m.dialog,header:m.heading.parentElement,filters:extra,ask,
    getHits:()=>hits,apply:p=>{source.value='archive';patch(p);edited()},
    pick:code=>{const n=hits.findIndex(h=>h.code===code);if(n>=0){
      const item=results.children[n];item.click();item.scrollIntoView({block:'nearest'})
    }}})
  const target=()=>field.value==='gene'?query.value.trim().toUpperCase():''
  const variant=()=>change.value.trim().toUpperCase()
  m.body.append(results,details)
  let start=0,total=0,selected=null,busy=false,path=null,trace=null,angle=0,revision=0
  let responseToken=0,imageTimer,loadingTrace=false
  const previews=new Map()
  const suggested=()=>source.value==='suggested'
  function sync() {
    pager.hidden=suggested()||total<=15
    pager.inert=busy
    page.max=Math.max(1,Math.ceil(total/15))
    page.value=start/15+1
    pages.textContent='of '+Number(page.max).toLocaleString()
    previous.disabled=busy||start<=0
    next.disabled=busy||start+15>=total
    const large=Number(selected?.atoms)>100000
    use.disabled=busy||!selected?.protein||large
    use.title=large?'This entry exceeds the 100,000 atom import limit. Use the size filter to find smaller entries.':''
    search.disabled=online.disabled=busy
    left.hidden=right.hidden=!trace
    load.hidden=!!trace||!selected?.protein||large
    field.hidden=limitBox.hidden=extra.hidden=suggested()
    site.hidden=state.value!=='exact'&&!chart
    model.disabled=busy||target()!==chart?.gene||!/^[ACDEFGHIKLMNPQRSTVWY][1-9]\d{0,4}[ACDEFGHIKLMNPQRSTVWY]$/.test(variant())
    sort.options[2].hidden=suggested()
    online.hidden=!suggested()
    query.placeholder=suggested()?'Filter examples by name or PDB ID':
      ({id:'e.g. 1UBQ',gene:'Gene symbol',component:'e.g. ATP',accession:'e.g. P0CG48',organism:'Scientific name'})[field.value]||'Search any PDB ID or topic, or leave blank for all entries'
    hint.textContent=suggested()?'Examples work offline. Search RCSB and the shortcuts above send the selected terms to the public archive.':
      'RCSB · '+(family.value==='Peptide'?'Protein chains up to 50 residues. ':['Antibody','Kinase'].includes(family.value)?'Molecule class uses keyword matching. ':'')+
      'Search sends only terms and filters. Browse all experimental entries. Open supported proteins up to 100,000 atoms.'
    if(!suggested()){
      const notes={inhibitor:'¹ Inhibitor keyword plus nonpolymer. Verify the compound, target chain and contacts.',
        compound:'At least one nonpolymer ≥150 Da. Buffers and cofactors can match.',
        reference:'At least one unchanged entity. Check the matching chain for reported changes.',
        mutant:'At least one polymer has reported changes. Check which chain.',
        exact:'Matches deposited substitution annotations for this gene. The change is checked locally.',
        drug:'DrugBank component listed. This alone does not establish inhibition.',
        apo:'No nonpolymer recorded. Biological apo state is unverified.'}
      if(notes[state.value]||chart)hint.textContent=(notes[state.value]||'Choose a structure, or model an unreported substitution.')+' Search sends public terms and filters to RCSB.'
    }
    m.body.setAttribute('aria-busy',String(busy))
  }
  function empty(){
    clearTimeout(imageTimer)
    revision++
    selected=null
    hits=[];guide.clear();conversation.select(null)
    results.replaceChildren()
    details.hidden=true
    canvas.hidden=true
    trace=null
    total=0
    start=0
  }
  async function preview(hit){
    if(!hit?.protein)return
    const id=revision
    clearTimeout(imageTimer)
    loadingTrace=true
    load.disabled=true
    caption.textContent='Reading '+hit.code+' coordinates…'
    const valid=()=>m.dialog.open&&id===revision&&selected===hit
    try{
      let data=previews.get(hit.code)
      if(!data){
        data=project&&!hit.bundled?await previewFile(await archiveRequest({action:'coordinates',code:hit.code})):
          await request({action:'structurePreview',code:hit.code})
        if(!valid())return
        if(previews.size>=12)previews.delete(previews.keys().next().value)
        previews.set(hit.code,data)
      }
      if(!valid())return
      if(!data?.points?.length)throw Error('Preview unavailable.')
      drawTrace(canvas,data,0)
      trace=data
      angle=0
      canvas.hidden=false
      caption.textContent=data.points.length.toLocaleString()+' Cα positions · first model · trace only'
      legend.replaceChildren(...data.legend.slice(0,12).map((chain,i)=>{
        const label=node('span',chain)
        label.style.borderColor=tracePalette[i%tracePalette.length]
        return label
      }))
      if(data.legend.length>12)legend.append('+'+(data.legend.length-12)+' more')
    }catch(e){
      if(valid())caption.textContent='Preview unavailable. '+e.message
    }finally{
      if(valid()){load.disabled=false;loadingTrace=false;sync()}
    }
  }
  async function thumbnail(hit,id){
    const valid=()=>m.dialog.open&&revision===id&&selected===hit&&!loadingTrace&&!trace
    try{
      const image=await archiveRequest({action:'image',code:hit.code})
      if(!valid()||!image)return
      const bitmap=await createImageBitmap(new Blob([image],{type:'image/jpeg'}))
      try{
        if(!valid())return
        const ctx=canvas.getContext('2d')
        const scale=Math.min(canvas.width/bitmap.width,canvas.height/bitmap.height)
        const width=bitmap.width*scale,height=bitmap.height*scale
        ctx.clearRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(bitmap,(canvas.width-width)/2,(canvas.height-height)/2,width,height)
        canvas.setAttribute('aria-label','RCSB PDB '+hit.code+' · assembly 1')
        canvas.hidden=false
        caption.textContent='RCSB PDB · assembly 1 image'+(hit.protein?' · load preview for the deposited model':' · no protein chains')
      }finally{bitmap.close()}
    }catch{/* A missing external image must not prevent coordinate import. */}
  }
  function choose(hit,entry) {
    clearTimeout(imageTimer)
    revision++
    loadingTrace=false
    selected=hit
    trace=null
    details.hidden=false
    canvas.hidden=true
    legend.replaceChildren()
    load.disabled=false
    title.textContent=hit.code+' · '+hit.detail
    name.textContent=hit.title
    conversation.select(hit)
    reason.textContent=Number(hit.atoms)>100000?'Metadata only · over 100,000 atoms. Choose ≤ 100k atoms under Include for smaller entries.':hit.reason||''
    reason.hidden=!reason.textContent
    info.replaceChildren()
    const links=relatedTerms(hit)
    related.hidden=!links.length
    related.replaceChildren(node('strong','Find related entries'),...links.map(shortcut))
    const d=describeHit(hit,target(),variant())
    const rows=[['Construct',d.status],['Inhibition evidence',d.reason],['Reported assays',hit.evidence?.join(', ')],
      ['Ligand details',d.compounds.slice(0,8).map(c=>[c.id,c.name,c.drugbank].filter(Boolean).join(' · ')).join(' / ')],
      ['Molecules',hit.names],['Protein chains · lengths',hit.chains],['Source organisms',hit.organisms],
      ['Released',hit.date],['Deposited atoms',hit.atoms?.toLocaleString()],
      ['Other components',hit.components],['Biological assemblies',hit.assemblies?.map(a=>[a.id,a.description,a.proteins!=null?a.proteins+' protein types':''].filter(Boolean).join(' · ')).join(' / ')],
      ['UniProt alignment',hit.mappings?.map(m=>(m.chains||'')+' · '+m.ref+' · '+m.segments.map(s=>s.start+'–'+s.end).join(', ')).join(' / ').slice(0,1100)],
      ['Coverage limits',hit.mappings?.length?'Aligned sequence can include unresolved residues. Opening loads deposited coordinates, which can differ from an assembly.':''],
      ['Coordinates',hit.bundled?'Bundled example':'RCSB · downloaded on request']]
    for(const [key,value] of rows)if(value)info.append(node('dt',key),node('dd',value))
    caption.textContent=hit.protein?'Load the first model from the PDB to see a trace.':'No protein chains available.'
    for(const child of results.children)child.setAttribute('aria-pressed',String(child===entry))
    sync()
    details.scrollTop=0
    if(hit.bundled||previews.has(hit.code))void preview(hit)
    else if(archiveRequest)imageTimer=setTimeout(thumbnail,160,hit,revision)
    if(window.innerWidth<=630)m.body.scrollTop=0
  }
  async function find(offset) {
    const term=query.value.trim()
    const ticket=++responseToken
    busy=true
    empty()
    sync()
    m.report(suggested()?'Finding suggestions…':'Searching the RCSB Protein Data Bank…')
    const settings={source:source.value,method:method.value,chains:chains.value,sort:sort.value,
      family:family.value,resolution:resolution.value}
    const send=suggested()?request:archiveRequest
    if(!suggested())Object.assign(settings,{field:field.value,limit:limit.value,state:state.value,assembly:assembly.value,coverage:coverage.value.trim(),...(state.value==='exact'?{change:variant()}:{})})
    try {
      const response=await send({action:'search',start:offset,query:term,filters:settings})
      if(!m.dialog.open||ticket!==responseToken)return
      start=offset
      total=response.total
      hits=response.hits
      for(const hit of hits) {
        const entry=button('',()=>choose(hit,entry),'','teHit')
        entry.append(box('teHitInfo',node('b',hit.code),node('span',hit.detail)),node('span',hit.title))
        entry.dataset.code=hit.code
        const annotation=describeHit(hit,target(),variant()).summary
        if(annotation)entry.append(node('small',annotation))
        entry.setAttribute('aria-controls',details.id)
        entry.setAttribute('aria-pressed','false')
        entry.ondblclick=()=>{if(hit.protein)void download()}
        entry.onkeydown=e=>{
          if(!['ArrowUp','ArrowDown','End','Home'].includes(e.key))return
          e.preventDefault()
          const target=e.key==='Home'?results.firstElementChild:e.key==='End'?results.lastElementChild:
            e.key==='ArrowUp'?entry.previousElementSibling:entry.nextElementSibling
          if(target){target.focus();target.click()}
        }
        results.append(entry)
        if(!selected&&hit.protein)choose(hit,entry)
      }
      if(!selected&&results.firstElementChild)results.firstElementChild.click()
      m.body.scrollTop=results.scrollTop=0
      if(!total)results.append(node('p',suggested()?'No suggestions match. Clear filters or search RCSB.':'No matches. Try another term or clear filters.'))
      m.report(!total&&chart&&state.value==='exact'?'No annotated match. Choose Model variant for a local calculation or switch to WT-like.':!total?'No matching structures.':total===1?'One matching structure.':
        (start+1)+'–'+(start+response.hits.length)+' of '+total.toLocaleString()+' entries. Use ↑ or ↓ to compare molecules.')
    }catch(e){if(ticket===responseToken)m.report(e.message.replace(/^Error invoking remote method '[^']+': Error: /,''),true)}
    finally{if(ticket===responseToken){busy=false;sync()}}
  }
  async function download() {
    if(!selected?.protein||busy||Number(selected.atoms)>100000)return
    busy=true
    const hit=selected
    if(pickCode){path=hit.code;m.dialog.close();return}
    sync()
    controls.inert=filters.inert=shortcuts.inert=m.body.inert=true
    m.report('Checking '+hit.code+' coordinates…')
    try {
      if(project&&!hit.bundled)path=await archiveRequest({action:'coordinates',code:hit.code})
      else{
        const result=await request({action:'fetch',code:hit.code})
        path=project?result.file||await cachedProtein(result.path):result.path
      }
      if(m.dialog.open){
        if(chart)path={file:path,hit,change:variant()}
        m.dialog.close()
      }else path=null
    }catch(error){m.report(error.message,true)}
    finally{busy=false;controls.inert=filters.inert=shortcuts.inert=m.body.inert=false;sync()}
  }
  function edited(){
    responseToken++
    busy=false
    empty()
    sync()
    m.report('Select Search to apply the new filters.')
  }
  coverage.oninput=edited
  coverage.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void find(0)}}
  change.oninput=edited
  for(const input of [source,field,family,method,resolution,chains,sort,limit,state,assembly])input.onchange=()=>{
    if(suggested()&&sort.value==='newest')sort.value=''
    edited()
    if(suggested()||input===source||(input===state&&!defer&&state.value!=='exact'))void find(0)
  }
  query.oninput=edited
  query.onkeydown=event=>{
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void find(0)}
    if(event.key==='ArrowDown'&&results.firstElementChild){event.preventDefault();results.firstElementChild.focus()}
  }
  sync()
  m.dialog.showModal()
  query.focus()
  if(defer)m.report(chart?'Check the gene symbol before contacting RCSB. Click Search to continue.':'Check the search term before contacting RCSB. Click Search to continue.')
  else void find(0)
  await m.closed
  clearTimeout(imageTimer)
  return path
}

export async function openTask(io,options={}) {
  if(document.getElementById('taskEditor'))return null
  if(!document.getElementById('taskEditorStyles'))
    document.head.append(node('link','',{id:'taskEditorStyles',rel:'stylesheet',href:new URL('./task-editor.css',import.meta.url).href}))
  const {edit=false,adapt=false,saved='',onHistory,planStage=false,initial,priorStages=[]}=options
  const request=data=>io.compute('request',data)
  const m=modal('taskEditor',planStage?(initial?'Edit campaign task':'Add campaign task'):edit?'Edit task':adapt?'New task from template':saved?'Repeat task':'Add task')
  const {body,dialog,report,actions}=m
  report('Loading available tasks…')
  dialog.showModal()
  let result=null,history=false
  async function load() {
    body.replaceChildren()
    report('Loading available tasks…')
    try {
      const data=planStage&&options.planCatalog?.planOnly ? structuredClone(options.planCatalog) : await request({action:'catalog',saved,adapt})
      if(!dialog.open)return
      if(!data.types?.length)throw Error('No available task types. Check this Scheduler installation.')
      if(saved&&!data.saved)throw Error('The original task could not be loaded.')
      const local=['library_search','library_build'].includes(options.presetKind)&&initial?.kind===options.presetKind
      if(local&&initial.params?.mode==='Reviewed variations'&&!data.types.find(t=>t.id==='library_build')?.fields.some(f=>f.key==='variation_sha'))
        throw Error('The selected Scheduler needs the structure variations update. The task was not submitted.')
      if(local&&initial.params?.mode==='Multi-site combinations'&&!data.types.find(t=>t.id==='library_build')?.fields.some(f=>f.key==='combination_sha'))
        throw Error('The selected Scheduler needs the multi-site library update. The task was not submitted.')
      build(planStage?{...data,canColab:false,saved:initial}:local?{...data,saved:initial}:data)
    }catch(e){
      report(e.message,true)
      body.replaceChildren(button('Try again',load))
    }
  }
  function build(data) {
    const old=data.saved
    const types=select('taskType',[['','Select task type'],...data.types.map(s=>[s.id,s.title])],old?.kind||options.presetKind||'')
    if(options.presetKind){
      if(types.value!==options.presetKind)throw Error('Update Compute Scheduler to add this protocol.')
      types.disabled=true
    }
    const name=node('input','',{id:'taskName',type:'text',maxLength:100})
    const preset=select('taskPreset')
    const target=select('taskTarget')
    const fast=check('taskFastest','Switch to a faster GPU when available')
    const hold=check('taskHold','Hold until I release it',edit&&old?.state==='Held')
    const save=button(edit?'Save changes':'Add to queue',submit,'taskSave','primary')
    if(!edit&&!planStage)save.dataset.agentJob='new'
    actions.prepend(hold.label)
    actions.append(save)
    const description=node('p')
    const presetName=node('input','',{id:'taskPresetName',type:'text',maxLength:54,placeholder:'Preset name',autocomplete:'off'})
    presetName.setAttribute('aria-label','Personal preset name')
    const remove=button('Delete preset',()=>changePreset(true),'taskPresetDelete')
    const personalize=node('details','',{className:'tePersonal'})
    personalize.append(node('summary','Save a personal preset'),presetName,box('teShortcuts',
      button('Save preset',()=>changePreset(false),'taskPresetSave'),remove),
      node('p','Saved on this computer for this task type. Includes numbers, checkboxes and menu choices. Files, free text and computers stay out.'))
    const reset=button('Reset settings',()=>{
      preset.value='default'
      presetName.value=''
      remove.disabled=true
      renderFields(presetInput(spec,values,{}))
      report('Restored default settings. Kept files and text inputs.')
    },'taskReset')
    const presetRow=row('Parameter preset',preset,'',[box('teShortcuts',reset,personalize)])
    let personal=[]
    function listPresets(){
      for(const opt of Array.from(preset.options))if(opt.value.startsWith('local-'))opt.remove()
      try{personal=localPresets(localStorage,spec)}catch{personal=[]}
      personal.forEach((p,i)=>preset.add(new Option('Personal · '+p.name,'local-'+i)))
      remove.disabled=!preset.value.startsWith('local-')
    }
    function changePreset(deleting){
      const item=personal[Number(preset.value.split('-')[1])]
      const label=deleting?item?.name:presetName.value.trim()
      if(!label){presetName.focus();report('Choose or name a preset first.',true);return}
      if((deleting||personal.some(x=>x.name===label))&&!confirm((deleting?'Delete':'Replace')+' preset “'+label+'”?'))return
      try{
        localPresets(localStorage,spec,{name:label,remove:deleting,values:visibleValues(spec,values)})
        listPresets()
        preset.value=deleting?'default':'local-'+personal.findIndex(x=>x.name===label)
        remove.disabled=deleting
        presetName.value=deleting?'':label
        report(deleting?'Preset removed. Current parameters kept.':'Saved on this computer for '+spec.title+'.')
      }catch(e){report(e.message,true)}
    }
    const destination=row('Compute on',target,'',[fast.label])
    const info=node('p','',{className:'teRoute'})
    destination.lastElementChild.append(info)
    const fields=box('teParameters')
    const intro=box('teList')
    const group=box('teGeneral',presetRow,row('Task name',name),destination)
    let spec,values,controls,saving=false,preferred='',savedCopy,portable=true
    const routeLabel=node('span','',{className:'teDeviceName'})
    m.heading.after(routeLabel)
    if(data.protocol) {
      types.disabled=true
      body.append(row('Task type',types),box('teProcedure',node('strong','Saved procedure'),node('span',data.protocol)))
    }else body.append(row('Task type',types))
    if(data.adapted)body.append(box('teProcedure','Compatible settings copied. Choose new inputs and check the parameters.'))
    body.append(description,intro,group,fields)
    for(const groupName of ['Preparation','Simulation','Design','Docking','Analysis','Visualization']) {
      const tasks=data.types.filter(s=>groupOf(s.id)===groupName)
      if(!tasks.length)continue
      const shortcuts=box('teShortcuts')
      for(const item of tasks) {
        const b=button(item.title,()=>{types.value=item.id;selectType();name.focus({preventScroll:true})})
        b.title=item.description
        shortcuts.append(b)
      }
      intro.append(box('teRow',node('h3',groupName),shortcuts))
    }
    if(onHistory&&!old)intro.append(box('teReuse',button('Task history',()=>{history=true;dialog.close()}),'Review a previous run or reuse its settings.'))

    function selectType() {
      routeLabel.textContent=''
      spec=data.types.find(s=>s.id===types.value)
      intro.hidden=!!spec
      group.hidden=fields.hidden=hold.label.hidden=save.disabled=!spec
      body.scrollTop=0
      fields.replaceChildren()
      description.textContent=spec?.description||'Select a task above or choose a procedure below.'
      if(!spec){report('');return}
      savedCopy=old?.kind===spec.id
      name.value=savedCopy?old.name+(edit||planStage||data.adapted?'':' · copy'):spec.title
      const presets=spec.presets||[]
      preset.replaceChildren(new Option('Default settings','default'))
      presets.forEach((p,i)=>preset.add(new Option(p.name,String(i))))
      if(savedCopy)preset.add(new Option(data.adapted?'Transferred settings':'Saved task settings','saved',true,true))
      presetName.value=''
      personalize.open=false
      listPresets()
      presetRow.hidden=false
      preferred=savedCopy?old.target||'':''
      fast.input.checked=!!(savedCopy&&!data.adapted&&old.fastest)
      renderFields(savedCopy?old.params:{})
    }
    function numericDefault(field){return ['int','float'].includes(field.kind)&&field.default!=null}
    function renderFields(patch) {
      values=valuesFor(spec,patch)
      // Only the frozen-plan workflow can issue or reuse evaluation receipts.
      if(spec.id==='analysis_boltz')delete values.planKey
      portable=values.portable
      controls=new Map()
      fields.replaceChildren(node('h3','Parameters'))
      for(const field of [...spec.fields].sort((a,b)=>Number(!!a.optional)-Number(!!b.optional))) {
        const {key,label,kind}=field
        if(spec.id==='analysis_boltz'&&(key==='planKey'||key==='molBlock'&&!values[key]))continue
        const id='taskField-'+key
        const extra=[]
        let input,clearOutput=()=>{},refreshOutput
        if(kind==='choice') {
          input=select(id,field.options.map(s=>[s,s]),values[key])
        }else if(kind==='peptide') {
          input=select(id)
          fillStructures(input,field)
          if(field.allowPdb) {
            const online=button('Browse database…',()=>pickStructure(key,true),'taskBrowse-'+key)
            const local=button('Open PDB…',()=>pickStructure(key,false),'taskImport-'+key)
            extra.push(box('teShortcuts',online,local))
          }
        }else if(spec.id==='library_search'&&key==='query'){
          input=node('textarea','',{id,rows:3,value:values[key],maxLength:131072})
        }else if(spec.id==='analysis_boltz'&&key==='molBlock'){
          input=node('textarea','',{id,readOnly:true,rows:3,value:values[key]})
          extra.push(button('Clear embedded ligand',()=>{renderFields({...values,molBlock:''})}))
        }else if(kind==='bool') {
          input=node('input','',{id,type:'checkbox',checked:values[key]})
        }else{
          const numeric=kind==='int'||kind==='float'
          input=node('input','',{id,type:numeric?'number':'text',value:values[key],maxLength:field.maxLength||4096})
          if(numeric) {
            input.step=kind==='int'?1:'any'
            if(field.min!=null)input.min=field.min
            if(field.max!=null)input.max=field.max
            input.title=[field.min,field.max].filter(x=>x!=null).join(' – ')
          }
          if(spec.id==='analysis_feature_track'&&key==='parent'){
            extra.push(button('Choose trajectory and atoms…',async()=>{
              try{
                const {openFeatureTrack}=await import('./feature-track.js')
                if(!dialog.open||spec.id!=='analysis_feature_track')return
                openFeatureTrack({io,draft:params=>{
                  if(!dialog.open||spec.id!=='analysis_feature_track')throw Error('Reopen the tracking task.')
                  renderFields({...values,...params})
                  report('Sampling and atom map attached. Check the settings before saving.')
                }},{params:{...values}})
              }catch(e){report(e.message,true)}
            },'taskFeatureTrack'))
          }
          if(spec.id==='prepare_conformers'&&key==='plan_file'){
            extra.push(button('Choose molecules and settings…',async()=>{
              try{
                const {openConformerLab}=await import('./conformer-lab.js')
                if(!dialog.open||spec.id!=='prepare_conformers')return
                openConformerLab({io,draft:params=>{
                  if(!dialog.open||spec.id!=='prepare_conformers')throw Error('Reopen the conformer task.')
                  renderFields({...values,...params})
                  report('Reviewed settings attached. Check the destination before saving.')
                }})
              }catch(e){report(e.message,true)}
            },'taskConformerLab'))
          }
          if(kind==='folder'||kind==='file') {
            const outputs=kind==='folder'?eligibleOutputs(data.outputs||[],key):[]
            if(outputs.length) {
              const prior=select(id+'Prior',[['','Use a previous task’s output…'],...outputs.map(o=>[o.value,o.label])])
              prior.setAttribute('aria-label','Use prior output for '+label)
              prior.onchange=()=>{
                if(!prior.value)return
                clearOutput()
                input.value=prior.value
                prior.value=''
                read()
              }
              extra.push(prior)
            }
          }
        }
        if(planStage&&['folder','file','peptide'].includes(kind)&&priorStages.length&&data.artifacts?.version===1){
          const upstream=select(id+'Upstream')
          upstream.setAttribute('aria-label','Compatible campaign outputs for '+label)
          let last=''
          refreshOutput=()=>{
            const choices=compatibleOutputs(data.artifacts,priorStages,spec.id,key,values)
            const stamp=JSON.stringify(choices)
            if(stamp!==last){
              upstream.replaceChildren(new Option(choices.length?'Use a compatible output…':'No compatible output yet',''),
                ...choices.map(([v,t])=>new Option(t,v)))
              upstream.disabled=!choices.length
              last=stamp
            }
            upstream.value=choices.some(([v])=>v===values[key])?values[key]:''
          }
          upstream.onchange=()=>{
            const path=upstream.value
            if(kind==='peptide'&&!Array.from(input.options).some(o=>o.value===path))input.add(new Option(path||'Choose a protein…',path))
            input.value=path
            read()
          }
          extra.push(upstream)
        }else if(planStage&&['folder','file','peptide'].includes(kind)&&priorStages.length){
          const upstream=select(id+'Upstream',[['','Use an earlier stage…'],...priorStages.map(s=>['@'+s.id,s.id+' · '+s.name])])
          upstream.setAttribute('aria-label','Use a campaign output for '+label)
          const suffix=node('input','',{type:'text',placeholder:kind==='folder'?'Relative folder (optional)':'Relative file, e.g. structure.pdb'})
          suffix.setAttribute('aria-label','Relative output path for '+label)
          suffix.hidden=true
          const prior=String(values[key]||'').match(/^(@[a-zA-Z0-9_-]+)(?:\/(.*))?$/)
          if(prior&&priorStages.some(s=>'@'+s.id===prior[1])){
            upstream.value=prior[1]
            suffix.hidden=false
            suffix.value=prior[2]||''
          }
          const syncOutput=()=>{
            suffix.hidden=!upstream.value
            const path=upstream.value+(upstream.value&&suffix.value?'/'+suffix.value:'')
            if(kind==='peptide'&&path&&!Array.from(input.options).some(o=>o.value===path))input.add(new Option(path,path))
            input.value=path
            read()
          }
          upstream.onchange=syncOutput
          suffix.oninput=syncOutput
          clearOutput=()=>{upstream.value='';suffix.value='';suffix.hidden=true}
          input.addEventListener(kind==='peptide'?'change':'input',()=>{
            if(kind==='peptide'&&['@database','@import'].includes(input.value))return
            clearOutput()
          })
          extra.push(upstream,suffix)
        }
        input.required=!field.optional&&kind!=='bool'
        const line=row(label+(field.optional?' (optional)':''),input,field.help,extra)
        const validation=node('p','',{id:id+'Error',className:'teParamError',hidden:true})
        validation.setAttribute('role','alert')
        input.setAttribute('aria-errormessage',validation.id)
        input.addEventListener('invalid',()=>{
          validation.textContent=input.validationMessage
          validation.hidden=false
          input.setAttribute('aria-invalid','true')
        })
        const clearError=()=>{validation.hidden=true;input.removeAttribute('aria-invalid')}
        input.addEventListener('input',clearError)
        input.addEventListener('change',clearError)
        if(numericDefault(field))line.lastElementChild.append(node('p','Default '+field.default+
          (field.min!=null&&field.max!=null?' · Range '+field.min+'–'+field.max:'')))
        line.lastElementChild.append(validation)
        if(kind==='folder'||kind==='file') {
          const picker=button('Browse…',async()=>{
            try {
              const path=await io.compute('pick',{kind,title:label,extensions:/pdbqt/i.test(label)?['pdbqt']:[]})
              if(path&&input.isConnected){clearOutput();input.value=path;read()}
            }catch(e){report(e.message,true)}
          })
          line.lastElementChild.prepend(box('teInline',input,picker))
        }
        if(kind==='bool')line.classList.add('teBoolean')
        function read() {
          if(kind==='peptide'&&['@database','@import'].includes(input.value)){
            const online=input.value==='@database'
            input.value=values[key]
            pickStructure(key,online)
            return
          }
          values[key]=kind==='bool'?input.checked:input.value
          if(key==='portable')portable=input.checked
          update()
        }
        input.addEventListener(input.tagName==='SELECT'||kind==='bool'?'change':'input',read)
        controls.set(key,{input,line,field,clearOutput,refreshOutput})
        fields.append(line)
      }
      if(data.artifacts?.chemistry?.[spec.id])chemistryControls()
      update()
      body.scrollTop=0
    }
    function chemistryControls(){
      const output=node('div','',{role:'status',className:'teChemResult'})
      const actions=box('teShortcuts')
      const label=()=>JSON.stringify(visibleValues(spec,values))
      let last=null,ticket=0
      const requestCheck=async(op,button)=>{
        button.disabled=true
        const id=++ticket,stamp=last=label()
        output.textContent=op==='preview'?'Reading a sample on this computer…':'Checking the local chemistry environment…'
        const current=()=>id===ticket&&output.isConnected&&stamp===label()&&last===stamp
        try{
          const r=await request({action:'chemistry',op,...op==='preview'?{params:JSON.parse(stamp)}:{}})
          if(!current())return
          output.replaceChildren()
          if(op==='capabilities'){
            output.append(node('strong','RDKit '+r.rdkit+' · '+r.descriptors+' registered properties'),
              node('p',r.build+' · Interface '+r.version),
              node('p','Modules found · '+Object.keys(r.optional).filter(k=>r.optional[k]).join(', ')),
              node('p','Unavailable · '+(Object.keys(r.optional).filter(k=>!r.optional[k]).join(', ')||'None listed')),
              node('p','Up to '+r.limits.states+' states, '+r.limits.conformersPerState+' shapes per state and '+r.limits.poseMappings+' pose mappings.'))
            for(const device of data.devices||[]){
              const enabled=device.types?.includes(spec.id)
              output.append(node('p',device.name+' · '+(!enabled?'Unsupported route':device.id==='local'?'Local runtime': 'Eligible route · remote RDKit build unverified')))
            }
            return
          }
          if(r.variation){
            const {mode,rule,total,limit,warnings}=r.variation
            output.append(node('p',[mode,rule,'Limit '+limit,total==null?'Total unknown':total+' possible attempts'].filter(Boolean).join(' · ')))
            for(const warning of warnings)output.append(node('small',warning))
          }
          if(r.enumeration){
            const {total,count,skipped_by_cap}=r.enumeration
            output.append(node('p',count+' of '+total+' combinations · '+skipped_by_cap+' beyond the cap. Each attempt is counted before duplicate and invalid checks.'))
          }
          if(r.columns.length){
            const menus=box('teShortcuts')
            for(const k of ['smiles_column','id_column']){
              const c=controls.get(k)
              if(!c||c.line.hidden)continue
              const chooser=select(c.input.id+'Mapping',[['',c.field.label+'…'],...r.columns.map(n=>[n,n])])
              chooser.setAttribute('aria-label','Pick '+c.field.label)
              if(r.columns.includes(c.input.value))chooser.value=c.input.value
              chooser.onchange=()=>{
                if(!chooser.value)return
                c.input.value=chooser.value
                c.input.dispatchEvent(new Event('input',{bubbles:true}))
              }
              menus.append(chooser)
            }
            output.append(menus)
          }
          output.append(node('p',r.mappingError||('First '+r.sampled+' records · RDKit '+r.rdkit+(r.more?' · More records will be checked by Scheduler.':''))))
          if(!r.rows.length)return
          const table=node('table')
          table.setAttribute('aria-label','Sampled molecule records')
          const header=table.createTHead().insertRow()
          for(const name of ['Row','Identifier','Status','Structure or issue'])header.append(node('th',name))
          const tbody=table.createTBody()
          for(const record of r.rows){
            const tr=tbody.insertRow()
            for(const v of [record.record,record.id,record.status,record.reason||(record.duplicate_of?'Same as row '+record.duplicate_of:record.smiles)])tr.insertCell().textContent=v??'—'
          }
          output.append(table)
        }catch(e){if(current())output.textContent=e.message}
        finally{button.disabled=false}
      }
      if(spec.id==='library_build')actions.append(button('Preview records',e=>requestCheck('preview',e.currentTarget),'taskPreviewLibrary'))
      actions.append(button('Check RDKit',e=>requestCheck('capabilities',e.currentTarget),'taskChemCheck'))
      fields.append(box('teChem',actions,output))
      const stale=()=>{
        if(!last||last===label())return
        last=null
        const picker=output.querySelector('.teShortcuts')
        output.replaceChildren(...(picker?[picker]:[]),node('p','Settings changed. Check the sample again.'))
      }
      controls.get(spec.id==='library_build'?'file':spec.fields[0].key).refreshChem=stale
    }
    function fillStructures(input,field) {
      const value=values[field.key]
      input.replaceChildren()
      for(const option of structureOptions(data,spec,field,value)) {
        const item=new Option(option.label,option.value)
        item.title=option.value
        input.add(item)
      }
      if(field.allowPdb) {
        if(!data.planOnly)input.add(new Option('Browse Peptide Database…','@database'))
        input.add(new Option('Open local PDB file…','@import'))
      }
      input.value=value
    }
    async function pickStructure(key,online) {
      const {input,field}=controls.get(key)
      try {
        let path
        if(online)path=await browse(request,{archiveRequest:io.pdbArchive,ask:io.explorerAdvice})
        else {
          const file=await io.compute('pick',{kind:'pdb',title:'Select a protein',extensions:['pdb']})
          if(!file||!input.isConnected)return
          body.inert=true
          save.disabled=true
          report('Checking protein coordinates…')
          path=data.planOnly?file:(await request({action:'import',path:file})).path
        }
        if(!path||!input.isConnected)return
        controls.get(key).clearOutput()
        data.recent=[path,...(data.recent||[]).filter(p=>p!==path)]
        values[key]=path
        fillStructures(input,field)
        update()
      }catch(e){report(e.message,true)}
      finally{body.inert=false;save.disabled=false}
    }

    function update() {
      report('')
      const visible=visibleValues(spec,values)
      for(const [key,{line,input,refreshOutput,refreshChem}] of controls) {
        line.hidden=!(key in visible)
        input.disabled=line.hidden
        if(!line.hidden)refreshOutput?.()
        refreshChem?.()
        if(input.tagName==='SELECT')input.title=input.value
      }
      const route=routes(data,spec,values)
      const selected=destinationFor(route,preferred)
      const choices=selected?route.choices:[{id:'',name:'Select another computer…'},...route.choices]
      if(choices.length!==target.options.length||choices.some((d,i)=>d.id!==target.options[i].value||d.name!==target.options[i].text)) {
        target.replaceChildren()
        for(const device of choices){
          const option=new Option(device.name,device.id)
          option.disabled=!device.id
          if(device.info)option.title=device.info
          target.add(option)
        }
      }
      target.value=selected?.id||''
      target.title=selected?.info||''
      const cloud=target.value==='colab'
      if(controls.has('portable')){
        const input=controls.get('portable').input
        input.checked=values.portable=cloud||portable
        input.disabled=cloud
      }
      hold.label.hidden=cloud||planStage
      fast.label.hidden=planStage||!supportsFastest(spec,values,target.value)
      fast.label.title='Compare measured GPU speed and switch at a verified checkpoint when the expected gain is at least 20%.'
      save.textContent=planStage?'Save stage':edit?'Save changes':cloud?'Add held notebook':'Add to queue'
      const device=data.devices.find(d=>d.id===target.value)
      const notes=data.planOnly?['Planning only. Local files and hardware will be checked when Scheduler is connected.']:[]
      routeLabel.textContent=selected?(cloud?'Free Colab T4':(device?.name||'Automatic')+' · '+(route.gpu?'GPU':'CPU')):''
      routeLabel.title=selected?.name||''
      if(!selected)report(choices.length>1?'That computer no longer supports this setup. Select another computer.':'No computer supports this procedure. Check Settings.',true)
      if(cloud)notes.push('One CUDA replica, 20 ps portable checkpoints and up to 25 ns. Confirm the free T4 launch in Queue.')
      else if(target.value==='auto')notes.push('Uses an eligible local or SSH computer as it becomes available.')
      else if(device) {
        if(device.id!=='local')notes.push('This SSH computer will receive the required inputs.')
        if(route.gpu&&device.reserved)notes.push(device.reserved)
        if(device.idleOnly)notes.push('Waits for '+device.minutes+' idle minutes.')
      }
      if(values.source==='Extend a Studio dynamics job')notes.push('Native continuation requires the original computer and platform.')
      if(spec.id==='analysis_boltz'&&values.study==='Predict complex'){
        const check=data.boltzPreflight?.[values.platform]
        if(check){
          notes.push(...check.issues)
          notes.push('Cache '+check.cache+' · '+(check.diskGiB??'Unknown')+' GiB free · '+(check.ramGiB??'Unknown')+' GiB available RAM.')
        }else if(values.platform.includes('SSH')){
          notes.push('The Linux host receives the sequence and ligand SMILES. Reference files stay on this computer.')
        }else if(values.platform==='Export Colab notebook'){
          notes.push('The notebook includes your sequence and ligand SMILES. You choose whether to upload it.')
        }
      }
      if(data.canColab&&spec.id==='md_dynamics'&&route.gpu&&!route.choices.some(d=>d.id==='colab'))
        notes.push('For a free T4, select a saved project model or a PDB with a Studio preparation.')
      if(/\.pdb$/i.test(values.peptide)) {
        if(['dock_vina','dock_search'].includes(spec.id))notes.push('Check the box center and size against the imported coordinates.')
        if(spec.id.startsWith('md_')&&values.chain==='*')notes.push('All-chain mode requires a resolved standard protein complex.')
      }
      info.textContent=notes.join(' ')
      info.hidden=!notes.length
    }
    async function submit() {
      if(saving||!spec)return
      if(!target.value){target.focus();report('Select a computer to run this task.',true);return}
      const alternate=repairModel(data,spec,values.peptide)
      if(alternate) {
        if(!await askRepair(alternate))return
        values.peptide=alternate
        const {input,field}=controls.get('peptide')
        fillStructures(input,field)
        update()
        report('Prepared model selected. Review the updated settings before submitting.')
        return
      }
      for(const {line,input,field} of controls.values()) {
        if(!line.hidden&&!input.checkValidity()) {
          input.focus()
          report(field.label+' — '+input.validationMessage,true)
          return
        }
      }
      try {
        const payload=submission(spec,values,{name:name.value,target:target.value,hold:hold.input.checked,
          fastest:fast.input.checked,edit:edit?old.id:''})
        if(planStage){
          const {kind,name,target,params}=payload
          result={kind,name,target,params}
          dialog.close()
          return
        }
        saving=true
        body.inert=actions.inert=true
        report('Saving task…')
        result=await submitted(request(payload),payload.target,payload.hold)
        if(!result?.id)throw Error('Scheduler did not confirm this task. Check Queue before trying again.')
        dialog.close()
      }catch(e){
        result=null
        report(e.message,true)
      }finally{
        saving=false
        body.inert=actions.inert=false
      }
    }
    dialog.oncancel=e=>{if(saving)e.preventDefault()}
    types.onchange=selectType
    preset.onchange=()=>{
      remove.disabled=!preset.value.startsWith('local-')
      if(!remove.disabled){
        const entry=personal[Number(preset.value.slice(6))]
        if(!entry)return
        presetName.value=entry.name
        renderFields(presetInput(spec,values,entry.settings))
        report('Personal preset applied. Check the inputs and destination.')
        return
      }
      presetName.value=''
      const chosen=spec.presets?.[Number(preset.value)]
      if(!savedCopy&&[spec.title,...(spec.presets||[]).map(p=>p.name)].includes(name.value))
        name.value=chosen?.name||spec.title
      renderFields(preset.value==='saved'?old.params:chosen?.values||{})
    }
    target.onchange=()=>{preferred=target.value;update()}
    selectType()
    const firstControl=types.disabled?name:types
    firstControl.focus()
  }
  load()
  await m.closed
  if(history)onHistory?.()
  return result
}
