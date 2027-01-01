import {helpForCommand,commandHelpBody} from './menu-help.js'
import {scopeLabel} from './workspace-tools.js'
// Dialogs render observed data only. Computation, persistence, and edits belong
// to the controller passed to openTool. Closing a dialog drops pending results.
import {preflight,inspectionTargets,dynamicsPreview,complexPreview} from './preflight.js'
import {destinations,deviceLabel,engineNames,fastLabel,fastOption,sourceNote} from './pane-state.js'
import {AA} from './model.js'
import {workbench} from './workbench.js'
import {docking} from './docking.js'
import {partner} from './partner.js'
import {loopTool} from './loop-tool.js'
import {pairReview} from './pair-review.js'
import {fabWorkbench} from './fab-workbench.js'
import {variantBatch} from './variant-batch.js'
import {surfaceArea} from './area.js'
import {contactsPanel,pocketsPanel} from './priority-tools.js'
import {defineRegions,availableDefinitions,availableLabels,schemeNames} from './antibody-regions.js'
import {benchmark} from './benchmark.js'

const tools = {
  loops:['Predict loop conformations',loopTool],
  pairReview:['Pairing and germline review',pairReview],
  fab:['Antibody workbench',fabWorkbench],
  variantBatch:['Batch variant design',variantBatch],
  surfaceArea:['Solvent-accessible area',surfaceArea],
  benchmark:['Experimental pose recovery',benchmark],
  partner:['Protein partner docking',partner],
  docking:['Ligands and docking',docking],
  pockets:['Find binding pockets',pocketsPanel],
  neighbors:['Contacts and neighbors',contactsPanel],
  interfaces:['Chain interfaces',contactsPanel],
  workbench:['Edit structure',workbench],
  repair:['Repair geometry',workbench],
  numbering:['Compute Scheduler', scheduler],
  peptideTools:['Peptide chemistry', chemistry],
  relax:['Compute Scheduler', scheduler],
  scheduler:['Compute Scheduler', scheduler],
  prepare:['Compute Scheduler', scheduler],
  differences:['Compare structures', differences],
}
function el(tag, text, className) {
  const node=document.createElement(tag)
  if (text!=null) node.textContent=text
  if (className) node.className=className
  return node
}
function identified(tag,id,text) {
  const node=el(tag,text)
  node.id=id
  return node
}
function group(tag,className,...children) {
  const node=el(tag,null,className)
  node.append(...children)
  return node
}
function button(id,text,handler,primary=false) {
  const b=identified('button',id,text)
  b.type='button'
  b.className=primary?'primary':'outline'
  b.addEventListener('click',handler)
  return b
}
function label(text,control) {
  const field=group('label','toolField',el('span',text),control)
  field.htmlFor=control.id
  return field
}
function textField(id,type='text') {
  const input=identified('input',id)
  input.type=type
  input.autocomplete='off'
  input.spellcheck=false
  return input
}
const note=text=>el('p',text,'toolNote')
const chainName=id=>'Chain '+(id || '–')
const residueName=r=>r?chainName(r.chain)+' · '+r.name+' '+r.number+(r.icode||''):'No residue selected'
const setHidden=(node,hidden=true)=>{ node.hidden=hidden; return node }

const inlineOnly=new Set(['repair','neighbors','interfaces','pockets'])
const sidebarTools=new Set(['peptideTools','differences','surfaceArea',...inlineOnly])

export function openTool(action,doc,api,preset,panel,workspace={}) {
  if (!Object.hasOwn(tools,action)) throw Error('Unknown tool.')
  const previous=document.getElementById('toolDialog')
  if(previous?.open){
    if(!panel?.isOpen(previous)||previous.querySelector('#toolCancel').disabled)return
    if(previous.dataset.tool===action&&preset==null)return panel.open(previous)
    panel.close(previous,{focus:false})
  }
  previous?.remove()
  const docked=panel&&sidebarTools.has(action)
  const [title,build]=tools[action]
  const dialog=identified('dialog','toolDialog')
  dialog.dataset.tool=action
  dialog.setAttribute('aria-labelledby','toolTitle')
  const heading=identified('h2','toolTitle',title)
  const name=el('span',scopeLabel(doc),'toolName')
  name.title=name.textContent
  const close=button('toolClose','×',()=>dialog.close())
  close.className='toolClose'
  close.setAttribute('aria-label','Close '+title)
  const header=group('header','toolHeader',heading,name,close)
  const body=identified('div','toolBody')
  const actions=identified('div','toolActions')
  const cancel=button('toolCancel',docked?'Close':'Cancel',()=>dialog.close())
  const controls=group('fieldset','toolFields',body)
  const scroller=group('div','toolControls',controls)
  const buttons=group('fieldset','toolButtons',actions)
  const busy=setHidden(identified('p','toolBusy'))
  busy.setAttribute('role','status')
  const error=setHidden(identified('p','toolError'))
  error.setAttribute('role','alert')
  const footer=group('div','dialogButtons',cancel,buttons)
  dialog.append(header,scroller,busy,error,footer)
  const info=!docked&&helpForCommand(action)
  if(info){
    const guide=commandHelpBody(info)
    guide.id='toolDialogHelp'
    guide.tabIndex=0
    guide.hidden=true
    const toggle=button('toolDialogInfo','?',()=>{
      guide.hidden=!guide.hidden
      toggle.setAttribute('aria-expanded',String(!guide.hidden))
      if(!guide.hidden)guide.focus({preventScroll:true})
      else toggle.focus({preventScroll:true})
    })
    toggle.title='Help for '+title+' (F1)'
    toggle.setAttribute('aria-label','Help for '+title)
    toggle.setAttribute('aria-expanded','false')
    toggle.setAttribute('aria-controls',guide.id)
    header.insertBefore(toggle,close)
    header.after(guide)
    dialog.addEventListener('keydown',e=>{
      if(e.key==='F1'||(e.key==='Escape'&&!guide.hidden)){
        e.preventDefault()
        e.stopPropagation()
        toggle.click()
      }
    })
  }
  dialog.addEventListener('close',()=>dialog.remove(),{once:true})
  dialog.addEventListener('cancel',event=>{ if (cancel.disabled) event.preventDefault() })
  const clearError=()=>{error.hidden=true;error.textContent=''}
  const fail=message=>{
    error.textContent=message || 'The operation could not be completed.'
    error.hidden=false
  }
  function lock(active,commit) {
    controls.disabled=buttons.disabled=active
    close.disabled=cancel.disabled=active && commit
    if(docked)panel.setBusy(dialog,active&&commit)
    busy.hidden=!active
    dialog.setAttribute('aria-busy',String(active))
  }
  // Keep Cancel available during read-only calculations. A mutation or a job
  // submission is a short commit and cannot safely be cancelled mid-write.
  async function run(message,work,done,commit=false) {
    if (!dialog.open || controls.disabled) return
    clearError()
    busy.textContent=message
    lock(true,commit)
    try {
      const result=await work()
      if (dialog.open) done(result)
    } catch (err) {
      if (dialog.open) fail(err?.message || String(err))
    } finally {
      if (dialog.open) lock(false,false)
    }
  }
  const apply=(message,work)=>run(message,work,()=>dialog.close(),true)
  // Keep the result list and filters in place while reviewing multiple sites.
  function locate(index){
    if(!docked)return apply('Focusing site…',()=>api.inspect(index))
    try {clearError();api.inspect(index);panel.dock(dialog)}
    catch(err){fail(err.message)}
  }
  function markSite(){
    for(const row of body.querySelectorAll('tr[data-residue]')){
      const selected=Number(row.dataset.residue)===doc.options.selected
      if(selected)row.setAttribute('aria-current','true')
      else row.removeAttribute('aria-current')
    }
  }
  let follow,cleanup
  const start=build({body,actions,doc,api,run,apply,clearError,fail,dialog,cancel,action,preset,
    workspace,onExit:fn=>{cleanup=fn},docked,
    locate,markSite,followSelection:fn=>{follow=fn}})
  document.body.append(dialog)
  if(docked)panel.open(dialog,{title,expandable:!inlineOnly.has(action),onClose:()=>{cleanup?.();dialog.remove()},onUpdate:()=>{
    if(follow)follow()
    else markSite()
  }})
  else dialog.showModal()
  if (start) start()
}

function differences({body,actions,api,run,locate,markSite,clearError,doc,preset}) {
  const refs=api.references()
  const ref=identified('select','compareSource')
  refs.forEach((r,i)=>ref.add(new Option(r.label,String(i))))
  const chains=[null,...new Set(doc.model.residues.filter(r=>!r.hetero).map(r=>r.chain))]
  const chain=identified('select','compareFit')
  chains.forEach((c,i)=>chain.add(new Option(i?chainName(c):'All chains',String(i))))
  const domain=identified('select','compareDomain')
  const fields=group('div','compareFields',label('Reference',ref),label('Fit Cα atoms in',chain),label('Fit range',domain))
  const first=textField('compareStart'),last=textField('compareEnd')
  const authorIDs=identified('datalist','compareAuthorIDs')
  for (const input of [first,last]) input.setAttribute('list',authorIDs.id)
  const fitButton=button('compareApply','Apply range',refresh)
  const custom=setHidden(group('div','compareCustom',label('Start',first),label('End',last),
    note('Use author positions in sequence order, including insertion codes. Both ends are included.'),fitButton,authorIDs))
  const presets=new Map()
  function loadDomains(){
    const id=chains[chain.selectedIndex]
    custom.hidden=true
    domain.disabled=false
    domain.replaceChildren(new Option(id==null?'All residues':'Whole chain','all'))
    presets.clear()
    authorIDs.replaceChildren()
    first.value=last.value=''
    if (id==null) {
      for(const [side,list] of [['Current',doc.bookmarks?.selections],['Reference',refs[ref.selectedIndex]?.selections]]) {
        for(const selection of list||[]) {
          const key='selection'+presets.size
          presets.set(key,{selection,onReference:side==='Reference'})
          domain.add(new Option(side+' · '+selection.name+' ('+selection.keys.length+')',key))
        }
      }
      domain.disabled=!presets.size
      return
    }
    domain.add(new Option('Custom range…','custom'))
    const role=doc.roles?.[id]
    const add=(key,name,start,end)=>{
      if (start==null || end==null) return
      presets.set(key,{start,end})
      domain.add(new Option(name+' · '+start+'–'+end,key))
    }
    const numbered=role?.positions
    if (numbered?.length && !role.numberingStale) {
      add('variable','Variable domain',numbered[0].author,numbered.at(-1).author)
      for (const region of ['FR1','FR2','FR3','FR4']) {
        const positions=numbered.filter(p=>p.region===region)
        if (positions.length) add(region,region,positions[0].author,positions.at(-1).author)
      }
    }
    for (const c of role?.cdrs || []) add(c.name,c.name,c.start,c.end)
  }
  function prepareCustom(){
    if (!authorIDs.options.length) {
      const options=document.createDocumentFragment()
      for (const r of doc.model.residues) if (!r.hetero && r.chain===chains[chain.selectedIndex]) {
        const site=String(r.number)+(r.icode||'')
        options.append(new Option(r.name,site))
      }
      authorIDs.append(options)
    }
    if (!first.value) first.value=authorIDs.options[0]?.value || ''
    if (!last.value) last.value=authorIDs.options[authorIDs.options.length-1]?.value || ''
    custom.hidden=false
    first.focus()
    first.select()
  }
  const summary=identified('div','compareSummary')
  summary.setAttribute('aria-live','polite')
  const order=identified('select','compareOrder')
  for(const title of ['Largest changes','Sequence order','Changed contacts','Substitutions','Fitted sites','Outside fit']) order.add(new Option(title))
  const range=identified('small','compareRange')
  let start=0,rows=[],result,reference
  const pageSize=80
  function movePage(delta){
    start+=delta*pageSize
    draw()
    if(body.closest('#inspector'))pager.scrollIntoView({block:'start'})
  }
  const prev=button('comparePrev','Previous',()=>movePage(-1))
  const next=button('compareNext','Next',()=>movePage(1))
  const pager=group('div','toolRow',range,prev,next)
  const filters=group('div','numberMapping',label('Sites',order),pager)
  const table=identified('table','compareTable')
  const header=el('tr')
  for(const text of ['Site','Residue','Cα shift','Side RMSD','Gained','Lost']) header.append(el('th',text))
  const tbody=el('tbody')
  table.append(group('thead','',header),tbody)
  const area=group('div','numberScroll',table)
  area.tabIndex=0
  const info=note('Choose All chains to fit a saved selection from either tab. Match by chain, author number and insertion code. Distances in Å. Side RMSD uses shared heavy atoms of the same residue type. Contacts are interchain pairs within 4 Å. Select a site to focus it.')
  const results=group('section','compareResults',summary,filters,area)
  const save=button('compareExport','Export all sites as CSV',()=>run('Writing comparison…',()=>api.exportComparison(result,reference),()=>{}),true)
  actions.append(save)
  const options=group('details','panelSetup',el('summary','Reference and fit'),fields,custom)
  options.open=true
  body.append(options,results,group('details','panelSetup',el('summary','How sites are matched'),info))
  const distance=v=>v==null?'—':v.toFixed(3)
  function draw(){
    tbody.replaceChildren()
    area.scrollTop=0
    const end=Math.min(start+pageSize,rows.length)
    range.textContent=rows.length?(start+1)+'–'+end+' of '+rows.length:'0 sites'
    prev.hidden=next.hidden=rows.length<=pageSize
    prev.disabled=!start
    next.disabled=end===rows.length
    if(!rows.length) {
      const msg=el('td','No matching sites for this filter.')
      msg.colSpan=6
      tbody.append(group('tr','',msg))
    }
    for (const r of rows.slice(start,end)) {
      const link=button('compareSite'+r.ri,(r.chain||'–')+' '+r.site,()=>locate(r.ri))
      const name=r.from===r.to?r.to:r.from+' → '+r.to
      const tr=group('tr',r.from===r.to?'':'changed',group('th','',link),el('td',name),
        el('td',distance(r.ca)),el('td',distance(r.side)),el('td',r.gained.join(', ')||'—'),el('td',r.lost.join(', ')||'—'))
      tr.dataset.residue=r.ri
      tbody.append(tr)
    }
    markSite()
  }
  function filter(){
    if(!result)return
    start=0
    rows=result.rows.slice()
    const magnitude=r=>Math.max(r.ca??-1,r.side??-1)
    if(order.selectedIndex===0) rows.sort((a,b)=>magnitude(b)-magnitude(a))
    if(order.selectedIndex===2) rows=rows.filter(r=>r.gained.length||r.lost.length)
    if(order.selectedIndex===3) rows=rows.filter(r=>r.from!==r.to)
    if(order.selectedIndex===4) rows=rows.filter(r=>r.fit)
    if(order.selectedIndex===5) rows=rows.filter(r=>!r.fit)
    draw()
  }
  function invalidate(){
    clearError()
    result=null
    results.hidden=save.hidden=true
  }
  function refresh(){
    invalidate()
    const interval=domain.value==='custom'?{start:first.value.trim(),end:last.value.trim()}:presets.get(domain.value)
    reference=refs[ref.selectedIndex]
    run('Fitting matched coordinates…',()=>api.differences(reference,chains[chain.selectedIndex],interval),data=>{
      result=data
      summary.replaceChildren(el('strong','Cα RMSD '+distance(data.rmsd)+' Å'),
        el('span',data.fitCount+' fitted · '+data.matched+' matched · '+data.skipped+' skipped'),
        el('span',data.gained+' contacts gained · '+data.lost+' lost'))
      results.hidden=save.hidden=false
      filter()
    })
  }
  ref.onchange=()=>{
    if(chain.selectedIndex===0){
      const previous=domain.value
      const keep=presets.get(previous)?.onReference===false
      loadDomains()
      if(keep)domain.value=previous
    }
    refresh()
  }
  chain.onchange=()=>{loadDomains();refresh()}
  domain.onchange=()=>{
    custom.hidden=true
    if (domain.value==='custom') {invalidate();prepareCustom();return}
    const preset=presets.get(domain.value)
    first.value=preset?.start ?? ''
    last.value=preset?.end ?? ''
    refresh()
  }
  for (const input of [first,last]) {
    input.oninput=invalidate
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();refresh()}}
  }
  order.onchange=filter
  if(Number.isInteger(preset?.referenceTab)){
    const index=refs.findIndex(r=>r.tabIndex===preset.referenceTab)
    if(index>=0)ref.selectedIndex=index
  }
  loadDomains()
  return refresh
}

function numbering({actions,api,run,apply}) {
  const intro=el('p','ANARCII identifies antibody variable domains in the observed chain sequences on the local CPU.')
  const caution=note('Choose position labels and loop boundaries separately for each chain. The summary uses author positions. Check gaps against the original sequence before applying.')
  const results=setHidden(identified('section','numberResults'))
  const list=identified('div','numberRows')
  const choose=identified('select','numberChain')
  const table=identified('table','numberTable')
  const mapping=group('div','numberMapping',label('Inspect chain',choose))
  const definition=identified('select','numberDefinition'),display=identified('select','numberDisplay')
  const schemes=group('div','numberMapping',label('Position labels',display),label('CDR definition',definition))
  const manual=identified('div','numberManual')
  const invalid=identified('p','numberProblem')
  invalid.setAttribute('role','alert')
  const help=note('')
  const tableArea=group('div','numberScroll',table)
  tableArea.tabIndex=0
  tableArea.setAttribute('aria-label','Antibody residue numbering')
  const warnings=identified('ul','numberWarnings')
  const version=identified('small','numberVersion')
  mapping.append(version)
  results.append(list,mapping,schemes,help,manual,invalid,warnings,tableArea)
  let rows=[], selections=[]
  const exportCSV=button('numberExport','Export CSV',()=>{
    run('Preparing the numbering table…',()=>api.exportNumbering(rows),()=>{})
  })
  const selected=()=>selections.filter(item=>item.input.checked).map(item=>item.row)
  const applyRows=button('numberApply','Apply selected',()=>{
    const checked=selected()
    if (checked.length) apply('Applying chain annotations…',()=>api.applyNumbering(checked))
  },true)
  actions.append(setHidden(exportCSV),setHidden(applyRows))
  const update=()=>{
    applyRows.disabled=selected().length===0||!!invalid.textContent
    exportCSV.disabled=!!invalid.textContent
  }
  function summary(item){
    const {row,span}=item
    span.textContent=schemeNames[row.definition||'imgt']+'  '+row.cdrs.map(c=>c.name+' '+c.start+'–'+c.end).join('   ')
  }
  function setError(text=''){
    invalid.textContent=text
    invalid.hidden=!text
    choose.disabled=display.disabled=!!text
    tableArea.hidden=!!text
    update()
  }
  function remap(cdrs){
    const index=Number(choose.value),old=rows[index]
    const item=selections.find(x=>x.row===old)
    try{
      const row=defineRegions({...old,cdrs:cdrs||old.cdrs},definition.value,display.value)
      rows[index]=item.row=row
      summary(item)
      setError()
      drawTable(row)
    }catch(error){setError(error.message)}
  }
  function editManual(){
    manual.replaceChildren()
    manual.hidden=definition.value!=='manual'
    if(manual.hidden)return
    const row=rows[Number(choose.value)]
    const edits=row.cdrs.map(c=>{
      const controls=group('div','numberMapping',el('b',c.name))
      const fields={}
      for(const key of ['start','end']){
        const field=identified('select','number'+c.name+key)
        for(const p of row.positions)field.add(new Option(p.author+' · '+p.letter,p.author))
        field.value=c[key]
        field.addEventListener('change',()=>remap(edits.map(read=>read())))
        fields[key]=field
        controls.append(label(key==='start'?'First author site':'Last author site',field))
      }
      manual.append(controls)
      return ()=>({name:c.name,start:fields.start.value,end:fields.end.value})
    })
  }
  definition.addEventListener('change',()=>{remap();editManual()})
  display.addEventListener('change',()=>remap())
  function showResults(reply) {
    rows=reply.slice()
    selections=[]
    choose.replaceChildren()
    list.replaceChildren()
    if (!rows.length) list.append(note('No polymer chains were available for numbering.'))
    for (const [index,row] of rows.entries()) {
      if (!row.ok) {
        list.append(group('div','numberSkipped',el('b',chainName(row.id)),el('span',row.error || 'No variable domain detected.')))
        continue
      }
      const input=textField('numberInclude'+index,'checkbox')
      input.className='numberInclude'
      input.checked=true
      input.addEventListener('change',update)
      const name=chainName(row.id)+' · '+row.role
      const span=el('span'),item={row,input,span}
      selections.push(item)
      summary(item)
      const line=group('label','numberChoice',input,el('b',name),span)
      line.title='Apply role and selected CDR boundaries in author numbering'
      list.append(line)
      choose.add(new Option(name,String(index)))
    }
    const empty=!selections.length
    setError()
    exportCSV.hidden=applyRows.hidden=tableArea.hidden=mapping.hidden=warnings.hidden=schemes.hidden=manual.hidden=help.hidden=empty
    results.hidden=false
    if (!empty) {
      list.prepend(el('h4','Apply annotations · author positions'))
      displayChain()
      update()
    }
  }
  function displayChain() {
    const chain=rows[Number(choose.value)]
    if (!chain?.ok) return
    display.replaceChildren(...availableLabels(chain).map(k=>new Option(schemeNames[k],k)))
    definition.replaceChildren(...availableDefinitions(chain).map(k=>new Option(schemeNames[k],k)))
    display.value=chain.display||'author'
    definition.value=chain.definition||'imgt'
    editManual()
    drawTable(chain)
  }
  function drawTable(chain) {
    const key=chain.display||'author',rule=chain.definition||'imgt'
    help.textContent=rule==='manual'?'Set the first and last observed site of each loop, including insertion codes.':
      rule==='chothia'?'Chothia uses native Chothia positions, including the short heavy-chain CDR2 at 52–56.':
      'Boundaries use '+schemeNames[rule]+' positions. The chosen labels change only how the sites are displayed.'
    const notes=chain.warnings || []
    warnings.replaceChildren(...notes.map(w=>el('li',w)))
    warnings.hidden=!notes.length
    version.textContent=chain.positions.length+' observed positions · ANARCII '+(chain.version || '')
    const caption=el('caption',chainName(chain.id)+' · '+chain.role+' · variable domain')
    const head=table.createTHead()
    const line=el('tr')
    const columns=[key,...['author','imgt','kabat','chothia'].filter(k=>k!==key)]
    for (const field of [schemeNames[key],'Residue',...columns.slice(1).map(k=>schemeNames[k]),schemeNames[rule]+' region']) {
      const title=el('th',field)
      title.scope='col'
      line.append(title)
    }
    head.replaceChildren(line)
    const data=el('tbody')
    for (const position of chain.positions) {
      const row=el('tr')
      if (position.region?.startsWith('CDR')) row.className='loop'
      const primary=el('th',position[key])
      primary.scope='row'
      row.append(primary)
      for (const k of ['letter',...columns.slice(1),'region']) row.append(el('td',position[k] || '—'))
      data.append(row)
    }
    table.replaceChildren(caption,head,data)
    tableArea.scrollTop=0
  }
  choose.addEventListener('change',displayChain)
  return {
    form:group('section','jobForm',intro,caution),results,
    clear() {
      results.hidden=exportCSV.hidden=applyRows.hidden=true
      rows=selections=[]
    },
    receive:showResults
  }
}

function selectedSite(doc) {
  const ri=doc.options.selected
  const r=doc.model.residues[ri]
  const caption=group('div','toolSite',el('h4','Selection'),el('b',residueName(r)))
  return {ri,r,caption}
}

function chemistry({body,actions,doc,api,apply,clearError,followSelection}) {
  let {ri,r,caption}=selectedSite(doc)
  const kind=identified('select','chemKind'),partner=identified('select','chemPartner')
  const operations=[
    ['invert','Invert stereochemistry · L → D','Invert the selected standard L residue. Glycine has no chiral α carbon.'],
    ['disulfide','Close disulfide','Both cysteines must be unlinked, with sulfur atoms already 1.90–2.20 Å apart and compatible bond angles.'],
    ['cycle','Cyclize head to tail','Join the ends of the selected chain segment. The terminal carbon and nitrogen must already be 1.20–1.50 Å apart with near-planar geometry.'],
    ['acetyl','Acetylate N terminus','Add an acetyl cap to the free N terminus of a chain made with New peptide.'],
    ['amide','Amidate C terminus','Replace the terminal oxygen at the free C terminus of a chain made with New peptide.']
  ]
  for (const [value,label] of operations) kind.add(new Option(label,value))
  const sulfur=res=>doc.model.atoms[res?.atoms.find(i=>doc.model.atoms[i].name==='SG')]
  function partners(){
    const selectedS=sulfur(r)
    partner.replaceChildren()
    doc.model.residues.forEach((item,index)=>{
      if (index===ri || item.hetero || item.name!=='CYS') return
      const s=sulfur(item)
      const distance=s && selectedS ? ' · '+Math.hypot(s.x-selectedS.x,s.y-selectedS.y,s.z-selectedS.z).toFixed(2)+' Å':''
      partner.add(new Option(residueName(item)+distance,String(index)))
    })
  }
  partners()
  followSelection(()=>{
    if(doc.options.selected===ri)return
    ri=doc.options.selected
    r=doc.model.residues[ri]
    caption.querySelector('b').textContent=residueName(r)
    partners()
    update()
  })
  const pair=label('Partner cysteine · S–S distance',partner)
  const description=el('p')
  const caution=setHidden(note(''))
  const applyEdit=button('chemApply','Apply edit',()=>{
    const rj=kind.value==='disulfide'?Number(partner.value):undefined
    apply('Applying chemistry edit…',()=>api.chemistry(kind.value,rj,ri))
  },true)
  function update() {
    clearError()
    description.textContent=operations[kind.selectedIndex][2]
    const closure=kind.value==='disulfide'
    pair.hidden=!closure || !partner.options.length || r?.name!=='CYS'
    let issue=''
    if (!r || r.hetero) issue='Select a standard residue in the structure or sequence.'
    else if (closure && r.name!=='CYS') issue='Select a cysteine in the structure first.'
    else if (closure && !partner.options.length) issue='The structure has no other cysteine.'
    else if (['acetyl','amide'].includes(kind.value) && !doc.model.generated)
      issue='Terminal caps require a chain made with New peptide.'
    else if (kind.value==='invert' && r.name==='GLY') issue='Choose a residue other than glycine.'
    applyEdit.disabled=!!issue
    caution.hidden=!issue
    caution.textContent=issue
  }
  kind.addEventListener('change',update)
  partner.addEventListener('change',clearError)
  body.append(caption,label('Modification',kind),pair,description,caution,
    note('Closure checks use the current coordinates and never pull distant atoms together. Check the edited geometry in Review.'))
  actions.append(applyEdit)
  update()
}

function relaxation({actions,doc,api,apply}) {
  const {r,caption}=selectedSite(doc)
  let result
  const requirements=note('Use one complete standard chain of up to 250 residues with heavy atoms only. Remove waters, ligands and alternate locations. Crosslinks are unsupported.')
  const description=el('p','OpenMM uses the CPU and Amber ff14SB without solvent. Hydrogens are added at pH 7 for the calculation only.')
  const movement=el('p','Only heavy atoms of the selected side chain are updated in Designer. Other heavy atoms stay fixed.')
  const summary=setHidden(identified('div','relaxResults'))
  summary.setAttribute('role','status')
  const applyButton=button('relaxApply','Apply coordinates',()=>{
    if (result) apply('Applying minimized coordinates…',()=>api.applyRelax(result))
  },true)
  const form=group('section','jobForm',caption,description,movement,requirements)
  const {atoms,residues,conect,header}=doc.model
  const protein=!!r && !r.hetero && r.atoms.some(i=>!['N','CA','C','O','OXT'].includes(atoms[i].name))
  const valid=protein && residues.length<=250 &&
    residues.every(site=>!site.hetero && site.chain===r.chain && site.segment===r.segment && AA[site.letter]===site.name) &&
    !atoms.some(a=>a.altloc || ['H','D','T'].includes(a.element)) &&
    !conect.length && !header.some(line=>/^(LINK  |SSBOND)/.test(line))
  if (!valid) form.append(el('p',protein?
    'The current structure does not meet the single-chain requirements for side-chain minimization.':
    'Close this window and select a protein residue with a side chain.','preflightCaution'))
  actions.append(setHidden(applyButton))
  return {
    form,results:summary,valid,
    clear() {result=null;summary.hidden=applyButton.hidden=true},
    receive(data) {
      const energies=el('dl',null,'energyList')
      for (const [name,value] of [['Before',data.before],['After',data.after],['Change',data.after-data.before]]) {
        energies.append(el('dt',name),el('dd',value.toFixed(2)+' kJ/mol'))
      }
      summary.replaceChildren(el('h4','Potential energy · OpenMM '+data.version),energies,
        note('These energies describe the prepared system. They cannot establish binding affinity.'))
      result=data
      summary.hidden=applyButton.hidden=false
    }
  }
}

function preflightPanel(model,positions,chain,api,run) {
  const panel=identified('details','jobPreflight')
  const title=identified('summary','jobPreflightSummary','Review PDB components')
  panel.append(title)
  let report
  try {
    report=preflight(model)
  } catch (err) {
    title.textContent='PDB export needs attention'
    panel.append(el('p',err.message,'preflightCaution'))
    panel.open=true
    return {panel,allowed:()=>false,update:()=>{}}
  }
  const inspect=report.inspection
  const assembly=complexPreview(report)
  const n=(number,noun)=>number.toLocaleString('en-US')+' '+noun+(number===1?'':'s')
  const atoms=number=>n(number,'atom')
  title.textContent='Review PDB components · '+n(report.chains.length,'chain')+' · '+n(report.rows.length,'residue')
  const counts=Object.entries(report.counts).map(([type,total])=>type+' '+total).join(' · ')
  const alts=[...report.altlocs].map(([alt,num])=>alt+' × '+num).join(', ')
  const description=identified('div','jobInspection')
  const coverage=[...inspect.numbers].map(([id,values])=>chainName(id)+' · '+n(values.size,'position')).join('   /   ')
  description.append(el('h4','CPU inspection · all chains'),
    el('p',atoms(inspect.atoms)+' eligible out of '+report.atoms.toLocaleString('en-US')+' atom records · '+n(inspect.residues.length,'residue')),
    note(counts),note('Alternate records '+(alts || '0')+' · Zero occupancy '+report.zero+' ('+inspect.zero+' eligible)'))
  if (coverage) description.append(note(coverage))
  if (inspect.invalidNumbers || !inspect.atoms) {
    description.append(el('p',inspect.invalidNumbers?'Inspection will fail on nondecimal ATOM residue numbers.':'No eligible ATOM records. Inspection requires at least one.','preflightCaution'))
    panel.open=true
  }
  const targets=identified('p','jobTargets')
  targets.setAttribute('aria-live','polite')
  let previousPositions
  function showTargets() {
    if (positions.value===previousPositions) return
    previousPositions=positions.value
    try {
      const {matches,missing,wanted}=inspectionTargets(report,positions.value)
      const list=matches.slice(0,8).map(row=>(row.chain || '–')+' '+row.name+' '+row.site)
      if (matches.length>8) list.push('+'+(matches.length-8)+' more')
      if (missing.length) list.push('Absent '+missing.join(', '))
      targets.textContent=wanted.size?'Selected sites · '+list.join(' · '):'No residue numbers selected. Only chain coverage will be reported.'
    } catch (err) { targets.textContent=err.message }
  }
  showTargets()
  description.append(targets)
  const selector=identified('select','jobPreflightChain')
  selector.add(new Option('Automatic · first eligible',''))
  for (const id of new Set(report.candidates.map(segment=>segment.chain))) {
    if (!id) continue
    selector.add(new Option(chainName(id),id))
    chain.add(new Option(chainName(id),id))
  }
  selector.disabled=selector.options.length===1
  const exportCSV=button('jobPreflightCSV','Export components CSV',()=>{
    run('Writing component review…',()=>api.exportPreflight(report,selector.value,description.hidden?'':positions.value),()=>{})
  })
  const preview=identified('p','jobDynamics')
  preview.setAttribute('aria-live','polite')
  const hints=note('')
  const table=identified('table','jobComponents')
  table.setAttribute('aria-label','PDB component counts, inspection eligibility and estimated Dynamics handling')
  const header=el('tr')
  for (const text of ['PDB group','Residues','Atoms read','Dynamics']) {
    const th=el('th',text)
    th.scope='col'
    header.append(th)
  }
  const tbody=el('tbody')
  table.append(group('thead','',header),tbody)
  const scroll=group('div','preflightTable',table)
  scroll.tabIndex=0
  function showPreview() {
    const {segment,groups,totals,rows}=dynamicsPreview(report,selector.value)
    const text=segment?chainName(segment.chain)+' · segment '+(segment.index+1)+' · '+
      Object.entries(totals).filter(([,n])=>n).map(([label,n])=>label+' '+n).join(' · '):
      'No chain contains a carbon atom named CA. The single-chain preparation cannot run.'
    preview.textContent=text
    const changes=[...new Set(rows.filter(r=>r.action==='Replace').map(({component:r})=>r.name+' → '+r.parent))]
    hints.hidden=!changes.length
    hints.textContent='Possible replacements · '+changes.slice(0,8).join(', ')+(changes.length>8?'…':'')
    tbody.replaceChildren()
    for (const g of groups) {
      const site=el('th',(g.chain || '–')+' · '+g.kind)
      site.scope='row'
      site.append(el('small',g.record))
      tbody.append(group('tr','',site,el('td',g.residues),el('td',g.included+' / '+g.atoms),
        el('td',g.action,g.action==='Retain'?'':'preflightCaution')))
    }
  }
  selector.addEventListener('change',showPreview)
  showPreview()
  const rules=group('details','preflightRules',el('summary','How components are handled'),
    note('Inspection reads first-model ATOM records with blank or A alternate locations. It skips HETATM and elements H and D. Zero occupancy is included. Each requested number matches every insertion code across chains. Coverage counts distinct numbers per chain. Contacts include adjacent residues.'),
    note('Dynamics would use the first matching chain segment with a carbon CA. Other segments are dropped. OpenMM normally takes the first alternate position for each atom. PDBFixer can replace nonstandard residues, including D forms, and remove ligands, terminal caps, original water and ions. Component types and replacements are estimates. Verify stereochemistry in the prepared structure.'),
    note('Missing atoms and up to 12 internal residues can be rebuilt. Hydrogens are regenerated at the selected pH. New TIP3P water and ions are added. This preview performs no preparation.'))
  const chainLabel=label('Preview chain',selector)
  const controlRow=group('div','preflightControls',chainLabel,exportCSV)
  const explanation=note('')
  const dynamics=group('section','preflightDynamics',el('h4','Single-chain Dynamics · preview only'),
    explanation,controlRow,preview,hints,scroll,rules)
  panel.append(description,dynamics)
  return {
    panel,assembly,
    allowed:kind=>kind==='inspect'?!!inspect.atoms&&!inspect.invalidNumbers:
      !!report.candidates.length&&(chain.value!=='*'||!assembly.issues.length),
    update(kind){
      const combined=kind!=='inspect'&&['*','@ATP','@ADP'].includes(chain.value)
      description.hidden=chainLabel.hidden=kind!=='inspect'
      if(combined)return
      explanation.textContent=kind==='inspect'?'Changing the preview chain only updates the estimate below. Inspection uses all chains.':
        'Estimate for the chosen chain. Review the actual changes after preparation finishes.'
      if (kind==='inspect') showTargets()
      else if (selector.value!==chain.value) {selector.value=chain.value;showPreview()}
    }
  }
}

const jobNames={
  inspect:'Structure inspection',numbering:'Number antibody chains',relax:'Minimize in OpenMM',
  prepare:'Protein preparation',dynamics:'Molecular dynamics'
}
const retryable=job=>['Failed','Cancelled','Interrupted'].includes(job?.state)

function jobFields(doc,api,run) {
  const positions=textField('jobPositions'),site=textField('jobSite')
  site.placeholder='B:42: or B:42:A'
  site.addEventListener('input',()=>{if(site.value.trim())positions.value=''})
  positions.addEventListener('input',()=>{if(positions.value.trim())site.value=''})
  const radius=textField('jobRadius','number')
  Object.assign(radius,{min:'1',max:'10',step:'any',required:true})
  positions.placeholder='e.g. 12, 36, 81'
  const inspect=group('section','jobForm',
    group('div','jobSettings',label('Residue numbers · all chains',positions),label('Radius (Å)',radius)),
    label('Exact site · chain:number:insertion',site),
    note('Enter either an exact site or up to 32 numbers across all chains. Leave both blank for chain coverage.'))
  const chain=identified('select','jobChain')
  chain.add(new Option('First eligible chain',''))
  chain.add(new Option('All protein chains · intact complex','*'))
  chain.add(new Option('All chains + ATP⁴⁻ ± Mg²⁺ · CHARMM36','@ATP'))
  chain.add(new Option('All chains + ADP³⁻ ± Mg²⁺ · CHARMM36','@ADP'))
  const ph=textField('jobPh','number')
  Object.assign(ph,{min:'2',max:'12',step:'any',required:true})
  const pre=preflightPanel(doc.model,positions,chain,api,run)
  const platform=identified('select','jobPlatform')
  platform.add(new Option('CPU · 1 thread','CPU'))
  platform.add(new Option('GPU · CUDA','CUDA'))
  const device=label('Dynamics platform',platform)
  const warning=el('p','','jobWarning')
  const review=identified('details','jobAssembly')
  const cofactor=identified('details','jobATP')
  const ligand=name=>doc.model.residues.filter(r=>r.hetero&&r.name===name)
  const nucleotide=()=>chain.value==='@ADP'?'ADP':'ATP'
  const magnesium=doc.model.residues.filter(r=>r.hetero&&r.name==='MG')
  cofactor.append(el('summary',''),
    note('The selected nucleotide and optional nonbonded Mg²⁺ have fixed charge states independent of the protein pH. Enter one heavy-atom nucleotide and up to one Mg, each fully occupied. The force field supplies the hydrogen and charge model.'),
    note('The worker checks identity, ribose stereochemistry, bond orders, particle charges and bonded terms. It retains first-shell waters and compares oxygen distances before and after minimization. Playback shows the protein only.'))
  cofactor.open=true
  if(pre.assembly) {
    const {chains,ions,waters,issues}=pre.assembly
    const title=issues.length?'Preparation blocked · '+issues.length+' component issues':
      chains+' protein chains · '+ions.length+' input ions · '+waters+' waters replaced'
    review.append(el('summary',title,issues.length?'preflightCaution':''))
    review.open=!!issues.length
    for(const item of issues.slice(0,50))review.append(el('p',item,'preflightCaution'))
    if(issues.length>50)review.append(note('Showing the first 50 issues.'))
    if(ions.length)review.append(note('Input ions for parameter review · '+ions.join(', ')))
    review.append(note('Scheduler also checks continuity, missing atoms and disulfide assignments.'))
  }
  const prep=group('section','jobForm',group('div','prepFields',label('Protein chain',chain),label('pH',ph),device),warning,review,cofactor)
  const grid=group('div','runFields')
  const interval=identified('select','jobInterval')
  for (const n of [2,4,10,20,40]) interval.add(new Option(String(n),String(n)))
  const fields={platform,interval}
  function numeric(id,name,key,min,max,step=1) {
    const input=textField(id,'number')
    Object.assign(input,{min,max,step,required:true})
    fields[key]=input
    grid.append(label(name,input))
  }
  numeric('jobNs','Production (ns)','production_ns',0.002,1000,0.001)
  numeric('jobEq','Equilibration (ps)','eq_ps',0,5000)
  numeric('jobReplicas','Replicas','replicas',1,32)
  numeric('jobTemp','Temp (K)','temp',270,350,'any')
  grid.append(label('Checkpoint (ps)',interval))
  numeric('jobSeed','Seed base','seed',1,2147400000)
  const details=note('Per replica · Restraints end at 40 and 80 ps or when equilibration ends. Production frames every 2 ps.')
  const short=el('p','Equilibration below 80 ps shortens restraint phases. Use 0 ps only for technical checks.','jobWarning')
  const md=group('section','jobForm',grid,details,short)
  function fill(settings={}) {
    site.value=settings.site??''
    positions.value=settings.positions??doc.model.residues[doc.options.selected]?.number??''
    radius.value=settings.radius??4
    chain.value=settings.chain??''
    ph.value=settings.ph??7.4
    const values={platform:'CPU',interval:20,production_ns:0.1,eq_ps:200,replicas:1,temp:310,seed:93000,...settings}
    for (const [key,input] of Object.entries(fields)) input.value=values[key]
  }
  fill()
  function read(kind) {
    if (kind==='inspect') {
      if (!radius.checkValidity()) throw Error('Choose an inspection radius from 1 to 10 Å.')
      return {positions:positions.value.trim(),site:site.value.trim(),radius:radius.valueAsNumber}
    }
    if (kind!=='prepare' && kind!=='dynamics') return {}
    if (chain.selectedIndex<0) throw Error('Select an available chain.')
    if(['@ATP','@ADP'].includes(chain.value)&&(ligand(nucleotide()).length!==1||magnesium.length>1))throw Error('Choose a structure with one '+nucleotide()+' and at most one magnesium.')
    if (!ph.checkValidity()) throw Error('Choose a pH between 2 and 12.')
    const settings={chain:chain.value,ph:ph.valueAsNumber}
    if (kind==='prepare') return settings
    for (const [key,input] of Object.entries(fields)) {
      if (!input.checkValidity() || input.value==='') throw Error(input.labels[0].firstChild.textContent+' · '+(input.validationMessage || 'Select a value.'))
      settings[key]=key==='platform'?input.value:Number(input.value)
    }
    if (settings.eq_ps%settings.interval) throw Error('Equilibration must be a multiple of '+settings.interval+' ps.')
    const n=settings.production_ns*1000/settings.interval
    if (Math.abs(n-Math.round(n))>1e-7)
      throw Error('Each production run must be a multiple of '+settings.interval+' ps ('+(settings.interval/1000)+' ns).')
    return settings
  }
  function display(kind) {
    const preparing=['prepare','dynamics'].includes(kind)
    short.hidden=!(fields.eq_ps.valueAsNumber<80)
    md.hidden=device.hidden=kind!=='dynamics'
    prep.hidden=!preparing
    inspect.hidden=kind!=='inspect'
    const complex=preparing && chain.value==='*'
    cofactor.hidden=!preparing||!['@ATP','@ADP'].includes(chain.value)
    cofactor.firstElementChild.textContent=ligand(nucleotide()).length+' '+nucleotide()+' · '+magnesium.length+' magnesium · review assumptions'
    review.hidden=!complex||!pre.assembly
    warning.textContent=!cofactor.hidden?'Use the nucleotide preset only when its fixed charge state and nonbonded magnesium model fit your structure.':complex?
      'Keep standard protein chains together. Add fresh solvent and hydrogens. Only explicitly charged, nonbonded Na⁺ and Cl⁻ can be retained as input ions. Playback shows protein atoms.':
      'Preparation uses one chain. Other chains, ligands and original solvent can be removed.'
    pre.panel.hidden=(kind==='inspect'&&!!site.value.trim()) || complex || !cofactor.hidden || (inspect.hidden && !preparing)
    if (!pre.panel.hidden) pre.update(kind)
  }
  return {inspect,prep,md,pre,chain,ph,fields,fill,display,read}
}

// Preparation is a separate CPU request, even when a GPU has been selected for
// the subsequent dynamics run. Device choice does not change the snapshot key.
function jobRoute(api,fields) {
  const target=identified('select','jobTarget')
  const fast=textField('jobFastest','checkbox')
  const source=label('Compute source',target)
  const caption=el('span')
  const follow=group('label','',fast,caption)
  const hint=note('')
  const panel=group('section','jobRoute',source,follow,hint)
  let devices=[], item, key='', task=''
  function explain() {
    const allowed=fastOption(item,target.value)
    caption.textContent=fastLabel(target.value)
    follow.hidden=fast.disabled=!allowed
    if (!allowed) fast.checked=false
    hint.textContent=sourceNote(item,target.value,fast.checked)
    if (item.device==='gpu' && devices.some(d=>d.id==='colab') && !Array.from(target.options).some(d=>d.value==='colab'))
      hint.textContent+=(hint.textContent?' ':'')+'Colab requires one replica, 20 ps checkpoints and at most 25 ns.'
    hint.hidden=!hint.textContent
  }
  target.onchange=()=>{
    fast.checked=target.value==='auto' && fastOption(item,target.value)
    explain()
  }
  fast.onchange=explain
  return {
    panel,
    load(list) {devices=list || [];key=''},
    choose(kind,visible) {
      panel.hidden=!visible
      if (!visible) return
      const params={
        platform:fields.platform.value,replicas:Number(fields.replicas.value),
        interval:Number(fields.interval.value),production_ns:Number(fields.production_ns.value)
      }
      const cuda=kind==='dynamics' && params.platform==='CUDA'
      item={kind:engineNames[kind],device:cuda?'gpu':'cpu'}
      source.firstChild.textContent=kind==='prepare'?'Preparation source · CPU':cuda?'Compute source · CUDA':'Compute source · CPU'
      const choices=destinations(devices,kind,params)
      // Legacy Scheduler connections only expose the local computer.
      if (!devices.length) choices.push({name:'This computer',id:'local'})
      const context=kind+':'+item.device
      const signature=JSON.stringify([context,choices.map(d=>d.id)])
      if (key===signature) return
      const prior=key&&target.value
      const sameTask=task===context
      const retain=sameTask && prior && choices.some(d=>d.id===prior)
      task=context
      key=signature
      target.replaceChildren(...choices.map(d=>new Option(deviceLabel(d,item.device),d.id)))
      if (retain) target.value=prior
      else if (sameTask && prior && choices.length) {
        target.prepend(new Option('Choose another source…',''))
        target.value=''
        fast.checked=false
      } else {
        const preferred=cuda?'auto':'local'
        if (choices.some(d=>d.id===preferred)) target.value=preferred
        fast.checked=target.value==='auto' && cuda
      }
      if (!choices.length) target.add(new Option('No compatible device',''))
      explain()
    },
    apply() {
      if (!target.value) throw Error('Select a compatible compute source.')
      api.route?.(target.value,fast.checked)
    }
  }
}

function topologyReview(use) {
  const title=identified('h4','jobTopologyTitle')
  const summary=identified('p','jobTopologySummary')
  const stats=group('dl','jobMetrics')
  const issues=identified('ul','jobIssues')
  const report=identified('pre','jobMapReport')
  report.tabIndex=0
  const more=group('details','jobMap',el('summary','Preparation report and atom map location'),
    note('Open the JSON file listed under Atom mapping to inspect each atom. Its indices start at zero.'),report)
  const review=textField('jobReview','checkbox')
  const accept=group('label','jobAccept',review,el('span','Accept the mapped changes to the selected chains.'))
  const next=button('jobUsePreparation','Set up dynamics',use,true)
  const panel=setHidden(identified('section','jobTopology'))
  panel.append(title,summary,stats,issues,more,accept)
  function clear() {
    review.checked=false
    review.disabled=true
    more.open=false
    next.hidden=panel.hidden=accept.hidden=true
  }
  clear()
  function show(job,kind,alreadySubmitted) {
    const t=job.topology
    const ok=t.ok===true && !!t.token
    panel.classList.toggle('blocked',!ok)
    title.textContent='Prepared atom map · Job '+job.id+' · '+(ok?'Ready for review':'Dynamics blocked')
    summary.textContent=t.summary
    issues.replaceChildren(...t.issues.map(issue=>el('li',issue)))
    issues.hidden=!t.issues.length
    stats.replaceChildren()
    for (const [key,value] of [['Matched',t.matched],['Missing',t.missing],['Added',t.added],['Excluded',t.excluded??0]])
      stats.append(group('div','',el('dt',key),el('dd',value.toLocaleString('en-US'))))
    const ions=t.interface?.ions||[]
    const cof=t.interface?.cofactor
    const details=cof?[cof.template+' · '+cof.hydrogens.length+' H · charge '+cof.charge+' e',
      ...Object.entries(cof.parameters).map(([name,n])=>name+' · '+n+' terms'),
      ...(cof.coordinationAdded||[]).map(d=>'New neighbor · '+d.label+' · '+d.minimized_A.toFixed(2)+' Å'),
      ...(cof.coordination||[]).map(d=>'Mg–O · '+d.label+' · '+d.input_A.toFixed(2)+' → '+d.minimized_A.toFixed(2)+' Å')]:[]
    if(!ok&&cof?.coordinationAdded?.length)issues.append(el('li','New neighbors within 2.55 Å of Mg²⁺ · '+cof.coordinationAdded.map(d=>d.label+' ('+d.minimized_A.toFixed(2)+' Å)').join(', ')))
    report.textContent=[job.report,...details,...ions.map(a=>
      a.chain+':'+a.number+a.icode+' '+a.name+' · particle '+a.particle+' · '+a.charge_e+' e · σ '+a.sigma_nm.toFixed(4)+' nm · ε '+a.epsilon_kJ_mol.toFixed(4)+' kJ/mol')].filter(Boolean).join('\n')
    more.hidden=!job.report
    next.hidden=kind!=='prepare' || !ok
    accept.hidden=kind!=='dynamics' || !ok || alreadySubmitted
    review.disabled=accept.hidden
    if (review.disabled) review.checked=false
    panel.hidden=false
  }
  return {review,panel,next,clear,show}
}

function jobOutput() {
  const panel=setHidden(identified('section','jobResults'))
  const line=identified('p','jobState')
  line.setAttribute('role','status')
  const info=identified('p','jobSnapshot')
  const progress=identified('progress','jobProgress')
  progress.max=100
  progress.setAttribute('aria-label','Task progress')
  const message=note('')
  const report=identified('pre','jobReport')
  report.tabIndex=0
  report.setAttribute('aria-label','Scheduler report')
  panel.append(group('div','jobCaption',line,info),progress,message,report)
  function show(job,task) {
    const pct=Number(String(job.progress).replace(/%$/,''))
    const known=job.progress!=null && Number.isFinite(pct)
    const caption=job.state+(known?' · '+Number(pct.toFixed(2))+'%':'')+' · '+jobNames[task]+(job.id!=null?' · Job '+job.id:'')
    if (line.textContent!==caption) line.textContent=caption
    progress.hidden=!known || ['Held','Not submitted'].includes(job.state)
    progress.value=known?pct:0
    message.textContent=job.message || ''
    message.hidden=!job.message || job.state==='Held'
    info.textContent=job.digest?'SHA-256 '+job.digest.slice(0,12)+'…':''
    info.title='SHA-256 '+job.digest+'\nSnapshot key '+job.key
    const result=job.topology?'':job.report || ''
    if (report.textContent!==result) report.textContent=result
    report.hidden=!report.textContent
    panel.classList.toggle('blocked',retryable(job))
    panel.hidden=false
  }
  return {panel,show}
}

function historyTitle(job,doc) {
  const p=job.settings
  let description=jobNames[job.kind]
  if (job.kind==='relax') description='Minimize · '+residueName(doc.model.residues[p.ri])
  if (job.kind==='inspect') description='Inspect · '+(p.site || p.positions || 'Coverage')+' · '+p.radius+' Å'
  const chain=['@ADP','@ATP'].includes(p.chain)?'CHARMM36 · '+p.chain.slice(1):p.chain==='*'?'All protein chains':p.chain || 'Auto'
  if (job.kind==='prepare') description='Prepare · '+chain+' · pH '+p.ph
  if (job.kind==='dynamics') description='Dynamics · '+chain+' · '+p.replicas+' × '+p.production_ns+' ns · '+p.platform+' · Seed '+p.seed
  return description+' · '+job.state+' · '+job.id
}

// One form owns every Scheduler request. The two engine shortcuts open this
// same form on their task. Only explicit Apply actions can edit the project.
function scheduler(ctx) {
  const {body,actions,doc,api,run,clearError,fail,dialog,cancel,action}=ctx
  cancel.textContent='Close'
  const kind=identified('select','jobKind')
  for (const [value,name] of Object.entries(jobNames)) kind.add(new Option(name,value))
  kind.value=action==='scheduler'?'inspect':action
  const history=identified('select','jobHistory')
  const header=group('div','jobPicker',label('Task type',kind),label('Tasks for this revision',history))
  const path=identified('span','jobPath','Checking Scheduler location…')
  const connect=button('jobConnect','Connect…',()=>load(true))
  const destination=group('div','toolRow jobDestination',el('b','Revision '+doc.cursor),path,connect)
  const fields=jobFields(doc,api,run)
  const route=jobRoute(api,fields.fields)
  const inQueue=button('jobInQueue','Show in Scheduler',()=>{
    const id=displayed.id
    dialog.close()
    window.studio.pane('show',{id})
  })
  const play=button('jobPlay','Play trajectory',()=>{
    const id=displayed.id
    dialog.close()
    window.dispatchEvent(new CustomEvent('studio-playback',{detail:{id}}))
  },true)
  const status=button('jobStatus','Check status',()=>request('status'))
  actions.append(status)
  const forms={numbering:numbering(ctx),relax:relaxation(ctx)}
  const topology=topologyReview(()=>{
    kind.value='dynamics'
    edit(true)
    request('status')
  })
  const output=jobOutput()
  const hint=identified('p','jobHint')
  const submit=button('jobSubmit','Submit held job',()=>request('submit'),true)
  const number=button('numberRun','Queue numbering',()=>request('submit'),true)
  const relax=button('relaxRun','Queue minimization',()=>request('submit'),true)
  body.append(destination,header,fields.inspect,fields.prep,fields.md,forms.numbering.form,forms.relax.form,
    route.panel,hint,output.panel,topology.panel,forms.numbering.results,forms.relax.results,fields.pre.panel)
  actions.append(inQueue,play,topology.next,submit,number,relax)

  let connected=false, jobs=[], displayed=null, preparation=null
  // Invalidate background refreshes whenever the user edits the request,
  // changes the Scheduler location or closes the dialog.
  let generation=0, timer
  function stop() {
    clearTimeout(timer)
    generation++
  }
  function scheduleRefresh() {
    if (['Held','Queued','Running','Pausing','Cancelling','Starting','Paused'].includes(displayed?.state))
      timer=setTimeout(()=>request('status',true),10000)
  }
  dialog.addEventListener('close',stop,{once:true})
  function currentSite(job) {
    return job.kind!=='relax' || job.settings.ri===doc.options.selected
  }
  function updateHistory() {
    const placeholder=!connected?'Connect to view tasks':jobs.length?'New task':'No tasks yet'
    history.replaceChildren(new Option(placeholder,''))
    for (const job of jobs) {
      const opt=new Option(historyTitle(job,doc),String(job.id))
      if (!currentSite(job)) {
        opt.disabled=true
        opt.text+=' · Select this residue first'
      }
      history.add(opt)
    }
    history.value=displayed?.id!=null?String(displayed.id):''
    history.disabled=!jobs.length
    history.title=history.selectedOptions[0]?.text || ''
  }
  function remember(job) {
    if (job?.id==null) return
    const {id,kind,settings,state,key}=job
    const index=jobs.findIndex(j=>j.id===id)
    if (index<0) {
      if (key) jobs=jobs.filter(j=>j.key!==key)
      jobs.unshift({id,kind,settings,state,key})
    } else jobs[index]={id,kind,settings,state,key}
  }
  function update() {
    const task=kind.value
    const valid=forms[task]?forms[task].valid!==false:fields.pre.allowed(task)
    const md=task==='dynamics'
    const reviewed=preparation?.topology?.ok===true && !!preparation.topology.token
    const linked=displayed?.id!=null
    const retry=retryable(displayed)
    const blocked=md && preparation && !reviewed
    const ready=md && reviewed
    inQueue.hidden=!linked
    play.hidden=!(linked && displayed.kind==='dynamics' && displayed.state==='Complete')
    route.choose(md && !ready?'prepare':task,connected && (!linked || retry) && !blocked)
    const primary=task==='numbering'?number:task==='relax'?relax:submit
    for (const b of [submit,number,relax]) {
      b.hidden=b!==primary || (linked && !retry) || !!blocked
      b.disabled=b.hidden || !connected || !valid || (ready && !topology.review.checked)
    }
    status.disabled=!connected || !valid
    status.textContent=linked?'Refresh':'Check status'
    const verb=retry?'Retry ':'Queue '
    submit.textContent=verb+(task==='inspect'?'inspection':ready?'dynamics':'preparation')
    number.textContent=verb+'numbering'
    relax.textContent=verb+'minimization'
    if (!connected) hint.textContent='Connect to Peptide Studio Compute Scheduler to queue tasks.'
    else if (!valid) hint.textContent='Check the structure and the selected site before submitting.'
    else if (displayed?.state==='Held') hint.textContent='Release this task in Compute Scheduler to start it. You can close this window and keep editing.'
    else if (displayed?.state==='Paused') hint.textContent='Resume this task in Compute Scheduler.'
    else if (retry) hint.textContent=(ready?'Review the atom map again and check the acceptance box below. ':'')+'Retry creates a new held task with these settings. Previous attempts stay in Scheduler history.'
    else if (displayed?.state==='Complete') hint.textContent=forms[task]?'Review the result before applying changes to revision '+doc.cursor+'.':''
    else if (linked) hint.textContent='This task runs in Compute Scheduler. You can close this window and return to this revision later.'
    else if (ready) hint.textContent=topology.review.checked?
      'Queue dynamics to create a held task, then release it in Scheduler.':
      'Review the atom map below and check the acceptance box to queue dynamics.'
    else if (md) hint.textContent='Queue preparation first. Dynamics requires your review of the finished atom map.'
    else hint.textContent='A copy of this revision will be held in Compute Scheduler until you release it.'
    hint.hidden=!hint.textContent
  }
  function clearResult() {
    stop()
    clearError()
    displayed=null
    history.value=''
    history.title=history.selectedOptions[0]?.text || ''
    output.panel.hidden=true
    for (const f of Object.values(forms)) f.clear()
  }
  function edit(keepPreparation=false) {
    clearResult()
    if (!keepPreparation) preparation=null
    topology.clear()
    if (preparation?.topology) topology.show(preparation,kind.value,false)
    fields.display(kind.value)
    for (const [name,view] of Object.entries(forms)) view.form.hidden=name!==kind.value
    update()
  }
  function present({job,prep},quiet) {
    const task=kind.value
    if (prep?.topology && prep.state==='Complete') {
      if (preparation?.topology?.token!==prep.topology.token) topology.clear()
      preparation=prep
      topology.show(prep,task,task==='dynamics' && job?.id!=null && !retryable(job))
    } else {
      preparation=null
      topology.clear()
    }
    displayed=job || prep
    remember(prep)
    remember(job)
    updateHistory()
    if (displayed && (displayed.id!=null || (!quiet && !preparation))) output.show(displayed,displayed.kind || task)
    else output.panel.hidden=true
    if (forms[task] && job?.state==='Complete' && job.payload) forms[task].receive(job.payload)
    update()
    scheduleRefresh()
  }
  // The review token is read from the verified preparation only. It never
  // comes from the history menu or a user-editable field.
  async function lookup(action) {
    const task=kind.value
    if (action==='submit') route.apply()
    if (task==='inspect') {
      const {positions,radius,site}=fields.read(task)
      return {job:await api.ticket(action,positions,radius,site,site?history.value:'')}
    }
    if (forms[task]) return {job:await api.job(task,action)}
    const inputs=fields.read('prepare')
    if (task==='prepare') return {prep:await api.job(task,action,inputs)}
    const approved=topology.review.checked && preparation?.topology?.token
    const settings=fields.read('dynamics')
    if (action==='submit' && !approved) {
      if (preparation) throw Error('Review the prepared atom map before submitting dynamics.')
      return {prep:await api.job('prepare','submit',inputs)}
    }
    const prep=action==='submit'?preparation:await api.job('prepare','status',inputs)
    if (prep.state!=='Complete' || !prep.topology?.ok || !prep.topology.token) return {prep}
    const job=await api.job('dynamics',action,{...settings,review:prep.topology.token})
    return {job,prep}
  }
  function request(action,quiet=false) {
    if (!connected || !dialog.open) return
    stop()
    if (!quiet && forms[kind.value]) forms[kind.value].clear()
    const seq=generation
    const accept=result=>{
      if (action==='submit') window.studio.pane('refresh')
      if (dialog.open && generation===seq) present(result,quiet)
    }
    if (quiet) {
      lookup(action).then(accept).catch(err=>{
        if (dialog.open && generation===seq) fail(err.message)
      })
    } else {
      const submit=action==='submit'
      run(submit?'Sending a frozen copy to Compute Scheduler…':'Reading task status…',
        ()=>lookup(action),accept,submit)
    }
  }
  function choose(job) {
    if (job) {
      if (!currentSite(job)) return fail('Select the original residue before retrieving this result.')
      kind.value=job.kind
    }
    fields.fill(job?.settings)
    edit()
    if (job) {
      history.value=String(job.id)
      request('status')
    } else if (kind.value==='dynamics' && !status.disabled) request('status',true)
  }
  function latest() {
    const task=kind.value
    const match=forms[task] && jobs.find(j=>j.kind===task && currentSite(j))
    if (match) choose(match)
    else {
      edit()
      if (task==='dynamics' && !status.disabled) request('status',true)
    }
  }
  function load(pick) {
    stop()
    const query=pick?()=>api.connect():()=>api.location()
    run(pick?'Choose the local Scheduler installation…':'Checking connection…',async()=>{
      const folder=await query()
      if (!folder) return null
      try {return {folder,entries:await api.history(true),devices:await api.devices?.()}}
      catch(err) {return {folder,entries:[],error:err.message}}
    },data=>{
      if (pick && !data) return scheduleRefresh()
      connected=!!data
      route.load(data?.devices)
      if (pick && connected) window.studio.pane('refresh')
      path.textContent=data?.folder || 'No local Scheduler connected'
      path.title=data?.folder || ''
      connect.textContent=connected?'Change…':'Connect…'
      // A retry shares the frozen request key with its earlier attempts.
      // History is newest first. Scheduler keeps the individual attempts.
      const seen=new Set()
      jobs=(data?.entries || []).filter(job=>{
        if (!Object.hasOwn(jobNames,job.kind) || seen.has(job.key??job.id)) return false
        seen.add(job.key??job.id)
        return true
      })
      displayed=null
      updateHistory()
      // Loading a matching job needs its own unlocked read after run() exits.
      queueMicrotask(()=>{
        if (!dialog.open) return
        latest()
        if (data?.error) fail(data.error)
      })
    })
  }
  history.addEventListener('change',()=>choose(jobs.find(j=>String(j.id)===history.value)))
  kind.addEventListener('change',latest)
  topology.review.addEventListener('change',update)
  for (const section of [fields.inspect,fields.prep,fields.md]) {
    for (const input of section.querySelectorAll('input,select')) {
      const retain=section===fields.md || input.id==='jobPlatform'
      input.addEventListener('input',()=>edit(retain))
      if (input!==fields.chain && input!==fields.ph) input.addEventListener('change',()=>{
        edit(retain)
        // A field edit can invalidate the first asynchronous topology lookup.
        if (retain && kind.value==='dynamics' && !preparation && !status.disabled) {
          timer=setTimeout(()=>request('status',true),200)
        }
      })
    }
  }
  for (const input of [fields.chain,fields.ph]) input.addEventListener('change',()=>{
    edit()
    if (kind.value==='dynamics' && !status.disabled) request('status',true)
  })
  updateHistory()
  edit()
  return ()=>load(false)
}
