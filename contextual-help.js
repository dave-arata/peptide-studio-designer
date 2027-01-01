// Local, read-only guides. Keep the same explanations as the command menus.
// Tool dialogs, the Inspector and Easy-Scaffold already own their help buttons.
import {helpForCommand,commandHelpBody} from './menu-help.js'

const guide=(title,when,...options)=>({title,when,options})
const local={
  structure:guide('Structure and chains','Use the chain list to tell copies of a molecule apart.',
    ['Display name','Click the pencil or focus a chain and press F2. Enter saves the name and Escape cancels. Clear the field to return to the original label.'],
    ['Chain ID','A new name changes only the display label. Use the original chain ID and residue numbers for searches and exports.'],
    ['Visibility','Select a chain to inspect it. Use its eye to hide or show it. The Ligands and Water controls affect the display across chains.']),
  scene:guide('3D view','Use the camera to inspect a site from different directions.',
    ['Orbit','Drag to rotate, right-drag to pan and scroll to zoom. Fit frames the whole model. Focus centers the selection.'],
    ['Fly','Drag to look around. Move with WASD or the arrow keys. Space moves up, Ctrl moves down and Shift speeds up movement.'],
    ['Representation','Cartoon shows the overall fold. Use sticks or spheres for individual atoms. Change the color scheme to distinguish chains or elements.'],
    ['Isolate','Select a site and choose a radius in ångströms to see nearby atoms. Toggle Isolate again to restore the wider view.']),
  sequence:guide('Sequence','Find a site and link it to the 3D structure.',
    ['Chain filter','Narrow the sequence to one chain. Enter a motif, a residue number or a chain and number such as A:42 in the search field.'],
    ['Selection','Click a residue, Shift-click to extend a range or Ctrl-click to toggle a site. Click empty space in the 3D view to clear the selection.'],
    ['Selections & views','Save a group of residues to reuse it later. Save a view to return to the same camera position.']),
  suiteHeader:guide('Workspace','Use the current tab and selection to decide which tools are available.',
    ['Commands','Press Ctrl+Shift+P to search the tools. Each menu has a question mark beside commands with a guide.'],
    ['Selection','Right-click the model or press Ctrl+K for tools that use the current selection. Ctrl+A selects all sites when the workspace has focus.'],
    ['Side panels','Use the panel icons to show chains or structure tools. Hover over the left or right edge for Agent or Compute. File → Preferences sets defaults.']),
  wsCommands:guide('Find a command','Search by a tool name or shortcut, then narrow the results by category.',
    ['Available commands','Check the current structure and selection. A disabled command explains what it needs.'],
    ['Sidebar','Use this filter to find tools that open alongside the model. Look for the question mark at the top of the active tool.']),
  hmPane:guide('Cancer Hitman','Choose how much control the assistant should have over this project.',
    ['Chat and Agent','Use Chat to ask questions. Choose Agent for actions. Check the selected tab and pinned molecule before sending a request.'],
    ['Automatic steps','Turn off automatic execution to review each step. Full access can permit edits and compute submissions without asking. Check the action log afterward.'],
    ['Work in background','The agent uses a private copy of the tab. A conflicting result opens separately so you can compare the changes.'],
    ['Provider','Open settings to choose a provider and model. Check what information can leave this computer before using an online service.']),
  hmConfig:guide('Agent settings','Choose the model and tools available to the assistant.',
    ['Provider','Use the offline guide for local help or pick an installed Ollama model. For online answers, confirm which service will receive your question before sending it.'],
    ['Model and account','For Claude, Kimi or Gemini, enter the key for that provider in its settings. For Codex and Antigravity, use the signed-in command line tool. Keep keys out of chat.'],
    ['Reasoning','Choose a model first. Leave the default for ordinary questions or try a higher level for complex comparisons. More reasoning may take longer and use more of your quota. Some models manage reasoning automatically.'],
    ['Plugins','Review the source and permissions before enabling a plugin. Only use plugins you trust.']),
  queuePane:guide('Compute Scheduler','Follow a calculation from submission through the saved result.',
    ['Tasks','See available devices and active jobs. Add task opens the catalog. From design uses the current Designer entry.'],
    ['Queue','Select a task to inspect progress, pause or resume supported jobs, or change the compute source. Check the latest checkpoint first.'],
    ['History and backups','Search past tasks and check the original revision and timestamp before reusing saved work.'],
    ['Settings','Manage local, SSH and cloud devices. Check availability before assigning a task to a particular machine.']),
  computeSettings:guide('Scheduler settings','Choose where queued work may run.',
    ['Devices','Review connection status and idle rules for each device. Idle-only work can pause when someone returns to that computer.'],
    ['SSH','Use a trusted host, verify its fingerprint and test the connection before submitting a task.'],
    ['Colab','Check the account and runtime status. Session limits can interrupt a run. Check local backups before switching devices.']),
  taskDatabase:guide('Browse Peptide Database','Find a structure by accession, name, organism or molecular feature.',
    ['Search','Choose the archive to search online or use available examples. Limit the search to an ID, gene or component when a broad query returns too many entries.'],
    ['Variant and coverage','Check residue numbering, resolved coordinates and chains in the preview. A sequence alignment alone can include missing coordinates.'],
    ['Ligands','Inspect the bound molecules before opening an entry. A component can be a solvent or additive.']),
  taskRepair:guide('Prepared model','Review the source before using a prepared copy for a new task.',
    ['Prepared copy','Check which parts were kept or changed and whether the copy belongs to the intended revision.'],
    ['Back','Return to the input and review the original structure if the prepared model is unsuitable.']),
  playContext:guide('Trajectory playback','Inspect how a simulation changed over time.',
    ['Replica and frame','Choose an independent run, then play or scrub through the saved frames. Use the time readout to compare runs.'],
    ['Alignment and overlay','Align frames to reduce apparent motion from rotation and translation. Overlay the submitted structure to see local changes.']),
  ensemble:guide('Replica comparison','Compare independent runs of the same system before drawing conclusions about a motion.',
    ['Selection','Check the submitted structure and replica identifiers. Compare the same site and time interval across runs.'],
    ['Summary','Look at individual runs alongside any average. A single unusual run can dominate an apparent change.']),
  patientDesk:guide('Investigator','Choose the chart before reviewing findings or linking an entry in Designer.',
    ['Imaging','Use the reference scan and verify registration before comparing sample positions across series.'],
    ['Proteins & NGS','Filter molecular findings by assay, gene or change. Check numbering and coverage in the PDB preview before opening a structure.'],
    ['Compare specimens','Check that specimen labels and measurement units agree. A missing observation is different from a measured zero.'],
    ['Campaigns','Open the pipeline editor to organize tasks and monitor their runs. The divider adjusts how much room the chart occupies.']),
  patientDialog:guide('Chart details','Keep the selected observation, specimen and source connected to the right chart.',
    ['Check the source','Confirm the chart, sample and measurement units. Keep missing or unverified details explicit.'],
    ['Link to Designer','Verify the chain and residue correspondence before pinning a structure or observation to the chart.']),
  pcImport:guide('Import research data','Use de-identified files on a separate local chart. Example charts retain their original data.',
    ['Imaging','The first 3D NIfTI volume sets the reference grid. Review registration for additional series before using aligned markers.'],
    ['Molecular data','Use the supported table or variant file formats. Verify sample labels, units and site numbering against the original file.']),
  pcComplex:guide('Complex contacts','Review which chains and residues correspond across models.',
    ['Chain mapping','Assign each chain to the correct partner. Omit unmatched chains instead of assuming identical chain IDs.'],
    ['Contacts','Check the structure and distance rule behind each result. Missing coordinates can hide a contact.']),
  pcTime:guide('Observation timeline','Review changes across dates, specimens and linked calculations.',
    ['Observations','Compare the same measurement and units. Check for missing time points before interpreting a trend.'],
    ['Simulation link','Confirm the source revision, task and time range. Simulation time and specimen dates use separate scales.']),
  pcAntibody:guide('Paired antibody sequences','Review paired heavy and light chain records together.',
    ['Pair identity','Keep each source pair together. Check sequence labels, chain roles and numbering before comparing records.'],
    ['Reference','Inspect coverage and gaps before using a structural template.']),
  recordReview:guide('Research record','Prepare an offline report with only the observations needed for review.',
    ['Scope','Choose the observation, then check the selected site, contacts or local campaign run before including them.'],
    ['Privacy','Inspect the report preview for identifying details. Rare sequences or measurements can still be identifying.']),
  campaignEditor:guide('Research Campaigns','Build a reusable pipeline and keep its design separate from its runs.',
    ['Plan','Choose the inputs for each task and check which outputs the next task needs. Save a draft before starting a run.'],
    ['Run','Review the plan, target devices and conditions for continuing. Verify progress in Compute Scheduler.'],
    ['Monitor','Inspect failed steps, saved checkpoints and file availability before resuming interrupted work.']),
  cpPortable:guide('Campaign templates','Transfer a reusable plan between workspaces.',
    ['Save','Check the template and the inputs it expects. Review what is included before sharing.'],
    ['Open','Match each input to the appropriate local file. Review the resulting copy before starting a run.']),
  evalPlan:guide('Paired evaluation','Define a comparison using the same cases and outcome rules for both methods.',
    ['Cases','Use a separate development group and a held-out group. Review training overlap and related families.'],
    ['Review','Check pairing, exclusions and the primary outcome before freezing the plan.']),
  cofoldPilot:guide('Cofolding pilot','Review a small pose-recovery comparison against experimental references.',
    ['Reference','Confirm the input identities and matched atoms before interpreting pose errors.'],
    ['Results','Check failed and excluded cases as well as the recovered poses.'])
}

// Dialog IDs that match an existing command need no separate entry. Aliases
// capture cases where two views of the same tool have different DOM names.
const aliases={
  preferencesDialog:'preferences',projectTable:'project-table',taskEditor:'scheduler',
  obsDialog:'observation',suiteRoadmap:'roadmap',combinationReview:'combinations',
  conformerLab:'conformers',corDialog:'correspondence',evidenceReview:'evidence',
  fragmentReview:'fragments',pharmacophoreBuilder:'pharmacophore',properties3D:'properties3d',
  seriesBrowser:'series',templateStudio:'templates',variationReview:'variations',
  inspectionDialog:'inspectStructure',reviewDialog:'review'
}
export function guideForSurface(id){
  if(Object.hasOwn(local,id))return local[id]
  return helpForCommand(Object.hasOwn(aliases,id)?aliases[id]:id)
}

// Place beside existing headings, never inside a button, input or tab list.
const anchors={
  suiteHeader:'#suiteBar [data-action="right"]',scene:'#camera [data-action="focus"]',
  structure:':scope > h2',sequence:'.sequenceHead [data-action="sequence"]',
  hmPane:'.hmHead h2',queuePane:'.queueTitle h2',patientDesk:'#pcHeader > strong',
  campaignEditor:'#cpTitle',residuePlots:'.rpTop h2',playContext:'h2'
}
function contextualGuide(root){
  if(root.id==='patientDialog'){
    for(const id of ['pcComplex','pcAntibody','pcTime']){
      if(root.querySelector('#'+id))return local[id]
    }
    if(root.querySelector('#pcTable,#pcVolume'))return local.pcImport
  }
  return guideForSurface(root.id)
}

const mounts=new WeakMap()
export function mountContextualHelp(doc=document){
  if(mounts.has(doc))return mounts.get(doc)
  const view=doc.defaultView
  let active
  function hide(returnFocus=false){
    if(!active)return
    const {button,panel}=active
    active=null
    button.setAttribute('aria-expanded','false')
    button.removeAttribute('aria-controls')
    panel.remove()
    if(returnFocus&&button.isConnected&&button.ownerDocument===doc)button.focus({preventScroll:true})
  }
  function show(button){
    const repeat=button===active?.button
    hide()
    if(repeat)return
    const root=doc.getElementById(button.dataset.contextHelp)
    const info=root&&contextualGuide(root)
    if(!info)return
    const panel=doc.createElement('div')
    panel.id='contextGuide'
    panel.tabIndex=-1
    panel.setAttribute('role','region')
    panel.setAttribute('aria-labelledby','contextGuideTitle')
    panel.setAttribute('popover','manual')
    const head=doc.createElement('div')
    head.className='contextGuideHead'
    const title=doc.createElement('strong')
    title.id='contextGuideTitle'
    title.textContent=info.title
    const close=doc.createElement('button')
    close.type='button'
    close.setAttribute('aria-label','Close help')
    close.textContent='×'
    close.onclick=event=>{event.stopPropagation();hide(true)}
    head.append(title,close)
    panel.append(head,commandHelpBody(info,doc))
    // A modal dialog makes the rest of the document inert. The guide belongs
    // to that dialog but floats over its scroll area without moving the form.
    const dialog=button.closest('dialog')
    ;(dialog||doc.body).append(panel)
    panel.showPopover?.()
    button.setAttribute('aria-controls',panel.id)
    button.setAttribute('aria-expanded','true')
    active={button,panel}
    const r=button.getBoundingClientRect()
    const w=panel.offsetWidth,h=panel.offsetHeight
    const x=r.left<view.innerWidth/2?r.left:r.right-w
    const above=view.innerHeight-r.bottom<h+12&&r.top>view.innerHeight-r.bottom
    panel.style.left=Math.max(8,Math.min(x,view.innerWidth-w-8))+'px'
    panel.style.top=Math.max(8,Math.min(above?r.top-h-5:r.bottom+5,view.innerHeight-h-8))+'px'
    panel.focus({preventScroll:true})
  }
  function install(root){
    if(!root||root.ownerDocument!==doc||!root.isConnected||!root.id)return
    const modal=root.localName==='dialog'
    if(modal&&(!root.open||root.hasAttribute('data-workspace-docked')||root.id==='scaffold'||root.id==='toolDialog'))return
    if(!modal&&!Object.hasOwn(anchors,root.id))return
    const info=contextualGuide(root)
    if(!info)return
    const anchor=root.querySelector(modal?'h2,#pcTitle':anchors[root.id])
    if(!anchor)return
    const current=root.querySelector('[data-context-help="'+root.id+'"]')
    if(current)return
    const button=doc.createElement('button')
    button.type='button'
    button.className='contextHelp'
    button.dataset.contextHelp=root.id
    button.title='Help for '+info.title+' (F1)'
    button.setAttribute('aria-label','Help for '+info.title)
    button.setAttribute('aria-expanded','false')
    button.setAttribute('aria-keyshortcuts','F1')
    const mark=doc.createElement('span')
    mark.setAttribute('aria-hidden','true')
    mark.textContent='?'
    button.append(mark)
    if(root.id==='structure'||anchor.parentNode===root)anchor.append(button)
    else anchor.after(button)
  }
  const keydown=event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return
    if(active&&(event.key==='Escape'||event.key==='F1')){
      event.preventDefault()
      event.stopImmediatePropagation()
      if(!event.repeat)hide(true)
      return
    }
    if(event.key!=='F1'||event.repeat)return
    const area=event.target.closest?.('dialog,#scene,#structure,#sequence,#suiteHeader,#patientDesk,#campaignEditor,#hmPane,#queuePane,#residuePlots,#playContext,#trajectory')
    if(!area||area.hasAttribute('data-workspace-docked'))return
    const id=area.id==='trajectory'?'playContext':area.id
    const button=doc.getElementById(id)?.querySelector('[data-context-help="'+id+'"]')
    if(!button||!button.getClientRects().length)return
    event.preventDefault()
    event.stopImmediatePropagation()
    show(button)
  }
  const click=event=>{
    const trigger=event.target.closest?.('[data-context-help]')
    if(!trigger)return
    event.preventDefault()
    event.stopImmediatePropagation()
    show(trigger)
  }
  const outside=event=>{
    if(active&&!active.panel.contains(event.target)&&!active.button.contains(event.target))hide()
  }
  const dismiss=()=>hide()
  const closed=event=>{if(active&&event.target.contains(active.button))hide()}
  for(const id of Object.keys(anchors))install(doc.getElementById(id))
  doc.querySelectorAll('dialog[open]').forEach(install)
  // Track root creation and dialog reuse. Never walk a changing residue list
  // or rerender an existing panel while somebody is editing a field.
  const observer=new view.MutationObserver(records=>{
    if(active&&(!active.button.isConnected||active.button.ownerDocument!==doc||
        active.button.closest('[hidden],dialog:not([open])')||!active.panel.isConnected))hide()
    for(const change of records){
      if(change.type==='attributes'||change.target.id==='patientDialog'||change.target.id==='queuePane'){
        install(change.target)
        continue
      }
      if(change.target!==doc.body&&change.target.localName!=='main'&&!['pcCampaignBody','suiteBar','suiteDock'].includes(change.target.id))continue
      for(const node of change.addedNodes)if(node.nodeType===1)install(node)
    }
  })
  observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']})
  const listeners=[
    [view,'keydown',keydown],[view,'resize',dismiss],[doc,'click',click],
    [doc,'pointerdown',outside],[doc,'focusin',outside],[doc,'close',closed]
  ]
  for(const [target,type,fn] of listeners)target.addEventListener(type,fn,true)
  const unmount=()=>{
    observer.disconnect()
    hide()
    for(const [target,type,fn] of listeners)target.removeEventListener(type,fn,true)
    doc.querySelectorAll('[data-context-help]').forEach(b=>b.remove())
    mounts.delete(doc)
  }
  mounts.set(doc,unmount)
  return unmount
}
