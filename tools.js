// Dialogs render observed data only. Computation, persistence, and edits belong
// to the controller passed to openTool. Closing a dialog drops pending results.
const tools = {
  numbering:['Number antibody chains', numbering],
  peptideTools:['Peptide chemistry', chemistry],
  relax:['Minimize in OpenMM', relaxation],
  scheduler:['Compute Scheduler', scheduler],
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

export function openTool(action,doc,api) {
  if (!Object.hasOwn(tools,action)) throw Error('Unknown tool.')
  const previous=document.getElementById('toolDialog')
  if (previous?.open) return
  previous?.remove()
  const [title,build]=tools[action]
  const dialog=identified('dialog','toolDialog')
  dialog.dataset.tool=action
  dialog.setAttribute('aria-labelledby','toolTitle')
  const heading=identified('h2','toolTitle',title)
  const name=el('span',doc.name,'toolName')
  name.title=doc.name
  const close=button('toolClose','×',()=>dialog.close())
  close.className='toolClose'
  close.setAttribute('aria-label','Close '+title)
  const header=group('header','toolHeader',heading,name,close)
  const body=identified('div','toolBody')
  const actions=identified('div','toolActions')
  const cancel=button('toolCancel','Cancel',()=>dialog.close())
  const controls=group('fieldset','toolControls',body)
  const buttons=group('fieldset','toolButtons',actions)
  const busy=setHidden(identified('p','toolBusy'))
  busy.setAttribute('role','status')
  const error=setHidden(identified('p','toolError'))
  error.setAttribute('role','alert')
  const footer=group('div','dialogButtons',cancel,buttons)
  dialog.append(header,controls,busy,error,footer)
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
  const start=build({body,actions,doc,api,run,apply,clearError,fail})
  document.body.append(dialog)
  dialog.showModal()
  if (start) start()
}

function differences({body,actions,api,run,apply,doc}) {
  const refs=api.references()
  const ref=identified('select','compareSource')
  refs.forEach((r,i)=>ref.add(new Option(r.label,String(i))))
  const chains=[null,...new Set(doc.model.residues.filter(r=>!r.hetero).map(r=>r.chain))]
  const chain=identified('select','compareFit')
  chains.forEach((c,i)=>chain.add(new Option(i?chainName(c):'All chains',String(i))))
  const fields=group('div','compareFields',label('Reference',ref),label('Fit Cα atoms in',chain))
  const summary=identified('div','compareSummary')
  summary.setAttribute('aria-live','polite')
  const order=identified('select','compareOrder')
  for(const title of ['Largest changes','Sequence order','Changed contacts','Substitutions']) order.add(new Option(title))
  const range=identified('small','compareRange')
  let start=0,rows=[],result,reference
  const pageSize=80
  const prev=button('comparePrev','Previous',()=>{start-=pageSize;draw()})
  const next=button('compareNext','Next',()=>{start+=pageSize;draw()})
  const pager=group('div','toolRow',range,prev,next)
  const filters=group('div','numberMapping',label('Sites',order),pager)
  const table=identified('table','compareTable')
  const header=el('tr')
  for(const text of ['Site','Residue','Cα shift','Side RMSD','Gained','Lost']) header.append(el('th',text))
  const tbody=el('tbody')
  table.append(group('thead','',header),tbody)
  const area=group('div','numberScroll',table)
  area.tabIndex=0
  const info=note('Matches use chain, residue number and insertion code. Check that the sites correspond. Distances are in Å. Side-chain RMSD uses shared heavy atoms of the same residue type. Gained and lost partners are interchain contacts within 4 Å. Select a site to focus the current structure.')
  const results=group('section','compareResults',summary,filters,area)
  const save=button('compareExport','Export all sites as CSV',()=>run('Writing comparison…',()=>api.exportComparison(result,reference),()=>{}),true)
  actions.append(save)
  body.append(fields,results,info)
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
      const link=button('compareSite'+r.ri,(r.chain||'–')+' '+r.site,()=>apply('Focusing site…',()=>api.inspect(r.ri)))
      const name=r.from===r.to?r.to:r.from+' → '+r.to
      const tr=group('tr',r.from===r.to?'':'changed',group('th','',link),el('td',name),
        el('td',distance(r.ca)),el('td',distance(r.side)),el('td',r.gained.join(', ')||'—'),el('td',r.lost.join(', ')||'—'))
      tbody.append(tr)
    }
  }
  function filter(){
    if(!result)return
    start=0
    rows=result.rows.slice()
    const magnitude=r=>Math.max(r.ca??-1,r.side??-1)
    if(order.selectedIndex===0) rows.sort((a,b)=>magnitude(b)-magnitude(a))
    if(order.selectedIndex===2) rows=rows.filter(r=>r.gained.length||r.lost.length)
    if(order.selectedIndex===3) rows=rows.filter(r=>r.from!==r.to)
    draw()
  }
  function refresh(){
    result=null
    results.hidden=save.hidden=true
    reference=refs[ref.selectedIndex]
    run('Fitting matched coordinates…',()=>api.differences(reference,chains[chain.selectedIndex]),data=>{
      result=data
      summary.replaceChildren(el('strong','Cα RMSD '+distance(data.rmsd)+' Å'),
        el('span',data.fitCount+' fitted · '+data.matched+' matched · '+data.skipped+' skipped'),
        el('span',data.gained+' contacts gained · '+data.lost+' lost'))
      results.hidden=save.hidden=false
      filter()
    })
  }
  ref.onchange=chain.onchange=refresh
  order.onchange=filter
  return refresh
}

function numbering({body,actions,api,run,apply}) {
  const start=button('numberRun','Run numbering',()=>{
    run('Running ANARCII on the local CPU. This may take 30 seconds…',()=>api.number(),showResults)
  },true)
  const intro=group('div','toolRow',el('p','ANARCII identifies antibody variable domains from each observed chain sequence on this computer.'),start)
  const caution=note('CDR boundaries follow IMGT in every column. Check gaps and missing residues against the original sequence before applying the proposed loops.')
  const results=setHidden(identified('section','numberResults'))
  const list=identified('div','numberRows')
  const choose=identified('select','numberChain')
  const table=identified('table','numberTable')
  const mapping=group('div','numberMapping',label('Inspect chain',choose))
  const tableArea=group('div','numberScroll',table)
  tableArea.tabIndex=0
  tableArea.setAttribute('aria-label','Antibody residue numbering')
  const warnings=identified('ul','numberWarnings')
  const version=identified('small','numberVersion')
  mapping.append(version)
  results.append(list,mapping,warnings,tableArea)
  body.append(intro,caution,results)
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
  const update=()=>{applyRows.disabled=selected().length===0}
  function showResults(reply) {
    rows=reply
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
      selections.push({row,input})
      const name=chainName(row.id)+' · '+row.role
      const ranges=row.cdrs.map(c=>c.name+' '+c.start+'–'+c.end).join('    ')
      const line=group('label','numberChoice',input,el('b',name),el('span',ranges))
      line.title='Apply role and IMGT CDR boundaries in author numbering'
      list.append(line)
      choose.add(new Option(name,String(index)))
    }
    const empty=!selections.length
    exportCSV.hidden=applyRows.hidden=tableArea.hidden=mapping.hidden=warnings.hidden=empty
    results.hidden=false
    start.textContent='Run again'
    if (!empty) {
      start.className='outline'
      list.prepend(el('h4','Apply annotations · author positions'))
      displayChain()
      update()
    }
  }
  function displayChain() {
    const chain=rows[Number(choose.value)]
    if (!chain?.ok) return
    const notes=chain.warnings || []
    warnings.replaceChildren(...notes.map(w=>el('li',w)))
    warnings.hidden=!notes.length
    version.textContent=chain.positions.length+' observed positions · ANARCII '+(chain.version || '')
    const caption=el('caption',chainName(chain.id)+' · '+chain.role+' · variable domain')
    const head=table.createTHead()
    const line=el('tr')
    for (const field of ['Author','Residue','IMGT','Kabat','Chothia','IMGT region']) {
      const title=el('th',field)
      title.scope='col'
      line.append(title)
    }
    head.replaceChildren(line)
    const data=el('tbody')
    for (const position of chain.positions) {
      const row=el('tr')
      if (position.region?.startsWith('CDR')) row.className='loop'
      const author=el('th',position.author)
      author.scope='row'
      row.append(author)
      for (const key of ['letter','imgt','kabat','chothia','region']) row.append(el('td',position[key] ?? '—'))
      data.append(row)
    }
    table.replaceChildren(caption,head,data)
    tableArea.scrollTop=0
  }
  choose.addEventListener('change',displayChain)
}

function selectedSite(doc) {
  const ri=doc.options.selected
  const r=doc.model.residues[ri]
  const caption=group('div','toolSite',el('h4','Selection'),el('b',residueName(r)))
  return {ri,r,caption}
}

function chemistry({body,actions,doc,api,apply,clearError}) {
  const {ri,r,caption}=selectedSite(doc)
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
  const selectedS=sulfur(r)
  doc.model.residues.forEach((item,index)=>{
    if (index===ri || item.hetero || item.name!=='CYS') return
    const s=sulfur(item)
    const distance=s && selectedS ? ' · '+Math.hypot(s.x-selectedS.x,s.y-selectedS.y,s.z-selectedS.z).toFixed(2)+' Å':''
    partner.add(new Option(residueName(item)+distance,String(index)))
  })
  const pair=label('Partner cysteine · S–S distance',partner)
  const description=el('p')
  const caution=setHidden(note(''))
  const applyEdit=button('chemApply','Apply edit',()=>{
    const rj=kind.value==='disulfide'?Number(partner.value):undefined
    apply('Applying chemistry edit…',()=>api.chemistry(kind.value,rj))
  },true)
  function update() {
    clearError()
    description.textContent=operations[kind.selectedIndex][2]
    const closure=kind.value==='disulfide'
    pair.hidden=!closure || !partner.options.length || r?.name!=='CYS'
    let issue=''
    if (!r || r.hetero) issue='Close this window and select a standard polymer residue.'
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

function relaxation({body,actions,doc,api,run,apply}) {
  const {r,caption}=selectedSite(doc)
  let result
  const requirements=note('Use one complete standard chain of up to 250 residues with heavy atoms only and no crosslinks.')
  const description=el('p','OpenMM uses the CPU and Amber ff14SB without solvent. Hydrogens are added at pH 7 for the calculation only.')
  const movement=el('p','Only heavy atoms of the selected side chain are updated in Designer. Other heavy atoms stay fixed.')
  const summary=setHidden(identified('div','relaxResults'))
  summary.setAttribute('role','status')
  const start=button('relaxRun','Run minimization',()=>{
    run('Minimizing the selected side chain on the local CPU…',()=>api.relax(),data=>{
      result=data
      const energies=el('dl',null,'energyList')
      for (const [name,value] of [['Before',data.before],['After',data.after],['Change',data.after-data.before]]) {
        energies.append(el('dt',name),el('dd',value.toFixed(2)+' kJ/mol'))
      }
      summary.replaceChildren(el('h4','Potential energy · OpenMM '+data.version),energies,
        note('These energies describe the prepared system. They cannot establish binding affinity.'))
      summary.hidden=false
      start.hidden=true
      applyButton.hidden=false
    })
  },true)
  start.disabled=!r || r.hetero
  const applyButton=button('relaxApply','Apply coordinates',()=>{
    if (result) apply('Applying minimized coordinates…',()=>api.applyRelax(result))
  },true)
  body.append(caption,description,movement,requirements,summary)
  if (start.disabled) body.append(note('Close this window and select a standard residue.'))
  actions.append(start,setHidden(applyButton))
}

function scheduler({body,actions,doc,api,run,clearError,fail}) {
  let location
  const revision=doc.cursor, r=doc.model.residues[doc.options.selected]
  const path=identified('span','jobPath','Checking Scheduler location…')
  const connect=button('jobConnect','Connect…',()=>{
    run('Choose the local Scheduler installation…',()=>api.connect(),selected=>{
      if (selected) updateConnection(selected)
    })
  })
  const destination=group('div','toolRow jobDestination',path,connect)
  const positions=textField('jobPositions')
  positions.value=r?.number!=null?String(r.number):''
  positions.placeholder='e.g. 12, 36, 81'
  const radius=textField('jobRadius','number')
  Object.assign(radius,{value:'4',min:'1',max:'10',step:'any',required:true})
  const settings=group('div','jobSettings',label('Residue numbers · all chains',positions),label('Radius (Å)',radius))
  const output=setHidden(identified('section','jobResults'))
  const line=identified('p','jobState')
  line.setAttribute('role','status')
  const message=note('')
  const info=identified('p','jobSnapshot')
  const report=identified('pre','jobReport')
  report.tabIndex=0
  report.setAttribute('aria-label','Inspection report')
  output.append(line,message,info,report)
  const status=button('jobStatus','Check status',()=>ticket('status'))
  const submit=button('jobSubmit','Submit held job',()=>ticket('submit'),true)
  function reset() {
    clearError()
    output.hidden=true
    report.textContent=''
    status.textContent='Check status'
    status.disabled=submit.disabled=!location
  }
  function updateConnection(selected) {
    location=selected
    path.textContent=location || 'No local Scheduler connected'
    path.title=location || ''
    connect.textContent=location?'Change…':'Connect…'
    reset()
  }
  function ticket(action) {
    if (!location) return fail('Connect to the local Scheduler first.')
    if (!radius.checkValidity()) return fail('Enter a contact radius from 1 to 10 Å.')
    const text=positions.value.trim(), distance=radius.valueAsNumber
    const submitting=action==='submit'
    const label=submitting?'Submitting the frozen revision on hold…':'Checking the local queue…'
    output.hidden=true
    run(label,()=>api.ticket(action,text,distance),data=>{
      const progress=data.progress==null?'':' · '+String(data.progress).replace(/%$/,'')+'%'
      line.textContent=data.state+progress+(data.id!=null?' · Job '+data.id:'')
      message.textContent=data.message || ''
      message.hidden=!data.message
      info.textContent='Revision '+data.revision+' · SHA-256 '+String(data.digest).slice(0,14)+'…'
      info.title='SHA-256 '+data.digest+'\nSnapshot key '+data.key
      report.textContent=data.report || ''
      report.hidden=!data.report
      report.scrollTop=0
      output.hidden=false
      status.textContent='Recheck status'
      submit.disabled=data.id!=null
    },submitting)
  }
  for (const control of [positions,radius]) control.addEventListener('input',reset)
  body.append(el('p','Submit a frozen copy of revision '+revision+' for inspection on the local CPU. The job stays on hold until you release it in Compute Scheduler.'),
    destination,settings,note('Enter up to 32 comma-separated PDB residue numbers. Check status with the same settings to retrieve a matching report.'),output)
  actions.append(status,submit)
  reset()
  return ()=>run('Checking connection…',()=>api.location(),updateConnection)
}
