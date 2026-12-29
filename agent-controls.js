// One observation grants a single reference to each of its visible controls.
// The model never supplies selectors, DOM ids, scripts, callbacks or native paths.
const names=s=>new Set(s.trim().split(/\s+/))
const menus=names('newMenu fileMenu exportMenu toolsMenu')
const actions=names(`
  new fetch molecules example tab duplicate left right inspect edit sequence chain annotate hide
  isolate fit focus orbit fly measure previous next compare interfaceView review issue closeReview
  bookmarks closeBookmarks selectPocket recallSelection recallView preview select cancel
  variantReview templates scaffold evidence observation roadmap loops pairReview fab variantBatch surfaceArea workbench
  repair docking benchmark partner pockets prepare numbering peptideTools scheduler relax differences queue project-table
`)
const tools=names('conformation chiMinus60 phiHelix shell5 shell8 contacts5 saveSelection')
// Grant only named operations with a revision or a Scheduler receipt. A
// button caption, provider reply or plugin cannot grant itself access.
const edits=names('cadApply editApply chemApply relaxApply numberApply dkPlaceLigand dkDelete')
const jobs=names('jobSubmit numberRun relaxRun dkSubmit dkStateSubmit saSubmit fabQueue lpQueue ptSubmit vbSubmit obsQueue')
function effect(n){
  if(n.matches('button')){
    if(edits.has(n.id)||n.dataset.action==='pack'||
       n.type==='submit'&&['mutation','chi1Form','torsion'].includes(n.form?.id)||
       n.id==='confirm'&&n.form?.querySelector('#role'))return 'edit'
    if(jobs.has(n.id)||n.dataset.agentJob==='new')return 'job'
  }
  if(n.type==='checkbox'&&['dkReview','jobReview'].includes(n.id))return 'accept'
}
const buttons=names(`
  tsTemplate tsDonor tsRefine tsDone tsBuild tsSwap tsCopy tsCheck tsSelection
  suiteClose toolClose toolCancel obsClose obsFocus queueToggle queueHide tasksTab queueTab
  historyTab backupsTab cadMore cadReset cadCancel surfaceExpand surfaceArea compareApply
  comparePrev compareNext fabFit fabFocus lpFit lpH3 lpQuick lpDefault lpDeep lpTop lpOld
  lpPrev lpNext lpPlay lpSpread lpPin saPrevious saNext prShow editFit editPreview
  scHelp scHelpClose scGrid scDims scPane scPaletteToggle scHome scFit scFocus scIn scOut
  scedit scadd scpaint scpick scAtSite scCopy
  dkFit dkAll dkStateRefresh dkWire dkSelection dkNext dkPrevious dkCompare dkBackToPoses
  dkMark dkFind dkMeasure dkFrom dkBoundBox scGeneric scSpecific scRun scCompare scSequences scDone
  vbFit vbPrev vbNext ptFit ptSetup ptHistory bmFit evClose trajFit trajPlay trajBack
  trajNext trajResetMap ensClose taskDatabaseCancel taskLeft taskRight ptbClose
`)
const fields=names(`
  tsSource tsChain tsCopySource tsReceiver tsStart tsCount tsDonorSource tsDonorChain tsDonorStart tsDonorCount tsShelf tsSites tsBackbone
  query scope style color ligands water radius speed letter rotamer kind minimize chi1Degrees
  degrees peptideName peptideSequence shape role start1 start2 start3 end1 end2 end3
  cadFind cadAxis cadAngle cadOverlay surfaceScope surfaceProbe surfaceOpacity surfaceColor
  surfacePick surfaceToggle suiteSearch suiteState level compareSource compareFit compareOrder
  compareDomain compareStart compareEnd obsRadius obsTab obsSite queueShowDone queueSearch
  queueEvents lpScope lpCompare lpParent lpAtoms lpLoop lpMethod lpRepeats lpStarts lpKeep lpSeed
  lpRanking lpContext lpGroup lpTest fabParent fabDonor fabDefinition fabDisplay fabOverlay
  fabRegion fabChanges saProbe saPoints saOrder saInterface prHeavy prLight prChain prCutoff prFilter
  evFilter evGroup evRun evSiteCode editMode editChain editStart editCount editLetters editFlank
  editJoin editSplit editShape editScope editAxis editDegrees editLock editGhost chemKind chemPartner
  scReference scRegions scSnap scSeed scCandidate bmStyle bmBox bmDocked bmCrystal
  scCamera scPriority scTolerance scDirection scSequence dkSource
  dkStyle dkLigand dkStateCount dkShapeCount dkStateSeed dkPad dkFrom dkModes dkSeeds dkRange dkEffort dkRadius dkOverlay dkSites
  dkCrossSeed dkCrossBase vbParent vbChain vbFilter vbCutoff vbSort ptStyle ptGhost ptKind ptMode
  ptFixed ptMobile ptSamples ptModes ptSeed trajStyle trajOverlay trajMode trajSpeed trajScrub
  ensScope ensSort ensFilter ensCutoff ensSkip ensEnd ensEvery ensBlocks ensClusters
  numberChain numberDefinition numberDisplay jobKind jobChain jobPh jobRadius jobTemp jobSeed
  jobNs jobReplicas jobInterval jobEq jobPreflightChain taskQuery taskFamily taskChains taskMethod
  taskSearchField taskState taskLimit taskResolution taskSort taskType taskPage ptbQuery ptbGroup ptbMetric ptbOrder
`)
const privateControls='[id^="hm"],#computeSettings,#patientDesk,#patientDialog,#antibodyLibrary,#comparisonStudio,#portableCheck,#flexReview,#boltzReview,#stateReview,#contextReview,#geometryReview,#motionStudio,#recoveryReview,#taskDatabase[data-chart],.teGuide,.teEntryChat,#teEntryToggle,#foldDialog,#strip,[hidden],[inert],[aria-hidden="true"]'
const stale='The control changed. Read the current controls again.'
const privateText=/(?:[a-z]:[\\/]|[\\/~][\w.-]+[\\/]|\\\\|https?:|[\w.-]+@[\w.-]+\.\w+|\b(?:\d{1,3}\.){3}\d{1,3}\b|password|passphrase|secret|token\b|private.?key|api.?key|bearer\s|[a-z0-9_-]{36,})/i
const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim()
const visible=n=>n.isConnected&&!n.closest(privateControls)&&
  (n.checkVisibility?n.checkVisibility({visibilityProperty:true,opacityProperty:true}):!!n.getClientRects().length)
function area(doc){
  const open=doc.querySelectorAll('dialog[open]')
  if(open.length){
    const active=doc.activeElement?.closest('dialog[open]')
    const root=active||open[open.length-1]
    return {root,label:clean(root.querySelector('h1,h2')?.textContent||root.getAttribute('aria-label')||'Dialog')}
  }
  return {root:doc.body,label:'Designer'}
}
// User-defined names and file titles can include case details even if there
// are no path separators. Refer to the same entry by position instead.
const aliases=new Map(Object.entries({
  tab:'Project tab',close:'Close project tab',revision:'Revision',
  recallSelection:'Recall selection',recallView:'Recall view',
  removeSelection:'Remove selection',removeView:'Remove view',
  deleteSelection:'Delete selection',deleteView:'Delete view',observation:'Observation link'
}))
function alias(n){
  const title=aliases.get(n.dataset.action)
  const offset=n.dataset.action==='revision'?0:1
  if(title)return /^\d{1,6}$/.test(n.dataset.value)?title+' '+(+n.dataset.value+offset):title
}
const choices=new Map(Object.entries({
  obsTab:'Source tab',fabParent:'Parent entry',fabDonor:'Donor entry',compareSource:'Reference',
  evGroup:'Series',evRun:'Run',evSiteCode:'Site',dkSites:'Site',dkLigand:'Ligand',ptOther:'Partner'
}))
function optionLabel(n,o){
  const name=choices.get(n.id)
  if(name)return name+' '+(o.index+1)
  if(n.id==='compareDomain'&&/^selection/.test(o.value))return 'Saved selection '+(o.index+1)
  return clean(o.label)
}
function caption(n){
  const safeTitle=alias(n)
  if(safeTitle)return safeTitle
  const aria=n.getAttribute('aria-label')
  if(aria)return clean(aria)
  if(n.labels?.length){
    const label=n.labels[0].cloneNode(true)
    for(const control of label.querySelectorAll('select,input,textarea,output'))control.remove()
    if(clean(label.textContent))return clean(label.textContent)
  }
  const text=n.matches('button,summary')?n.textContent:''
  return clean(text||n.title||n.placeholder||n.id.replace(/([a-z])([A-Z])/g,'$1 $2'))
}

// A new tool is discoverable as soon as it appears, but activation is opt-in.
// Never infer permission from a button's caption or a user-supplied plugin label.
function automatic(n,set){
  const {action,menu,tool}=n.dataset
  if(set)return fields.has(n.id)||/^sc(?:Size|Min)[0-2]$/.test(n.id)
  if(n.matches('summary'))return !n.parentElement.ontoggle
  if(menu)return menus.has(menu)
  if(action)return actions.has(action)
  if(tool){
    if(n.closest('#cadResults')){
      let group=n.previousElementSibling
      while(group&&group.tagName!=='H4')group=group.previousElementSibling
      if(!['Suggested','More tools'].includes(group?.textContent))return false
    }
    return tools.has(tool)||actions.has(tool)
  }
  if(n.closest('#projectTable .ptbEntry')&&/^Compare with project \d+$/.test(n.getAttribute('aria-label')))return true
  if(n.closest('#scKinds')&&n.dataset.kind)return true
  if(n.closest('#scAminos')&&n.dataset.amino)return true
  if(n.matches('button')&&n.closest('#dkContacts,#dkFound'))return true
  return buttons.has(n.id)||/^dkTab\d+$|^evTab-(?:timed|remote|independent|recovery|assays)$/.test(n.id)
}
function disabled(n){
  return n.matches(':disabled')||n.readOnly||!!n.closest('[aria-disabled="true"],[aria-busy="true"]')
}
function observe(n,full){
  if(!visible(n)||n.matches('input[type=password],input[type=file],input[type=hidden]')||
     /password|passphrase|auth|api.?key|secret|token|credential|location|username|email|fingerprint|private.?key|device|path/i.test(n.id+' '+(n.name||'')))return
  const label=caption(n)
  if(!label||privateText.test(label))return
  const set=n.matches('input,select,textarea')
  const choice=n.matches('select'),check=n.matches('input[type=checkbox]'),number=n.matches('input[type=number],input[type=range]')
  const state={label:label.slice(0,90),kind:set?'set':'click'}
  let options
  if(disabled(n)){
    const hint=alias(n)?'':clean(n.title)
    state.blocked=hint&&hint!==label&&!privateText.test(hint)?
      ('Unavailable. '+hint).slice(0,100):'Unavailable for the current selection or busy.'
  }
  else if(!automatic(n,set)&&!(full&&effect(n)))state.blocked='Requires user review in Designer.'
  else if(check){
    state.options=['off','on']
    state.value=n.checked?'on':'off'
  }
  else if(choice){
    options=Array.from(n.options).filter(o=>!o.matches(':disabled')&&!o.hidden)
    const labels=options.map(o=>optionLabel(n,o))
    const values=options.map(o=>o.value)
    if(!labels.length||n.multiple)state.blocked='No single choice available.'
    else if(labels.some(l=>!l||privateText.test(l))||new Set(labels).size!==labels.length||new Set(values).size!==values.length)
      state.blocked='Choose a private or ambiguous option in Designer.'
    else {
      state.options=labels.filter(l=>l.length<=60).slice(0,30)
      if(!state.options.length)state.blocked='Choose a long option in Designer.'
      const index=options.indexOf(n.selectedOptions[0])
      if(index>=0)state.value=labels[index].slice(0,120)
    }
  }
  else if(set){
    if(!number&&!n.matches('textarea,input[type=search],input[type=text]')&&n.type!=='text')
      state.blocked='Set this field in Designer.'
    else if(number){
      const range=[n.min&&'min '+n.min,n.max&&'max '+n.max,n.step&&'step '+n.step].filter(Boolean)
      state.label=(label+' · '+(range.join(', ')||'number')).slice(0,90)
      state.value=n.value
    }
    // A field may contain user text, imported sequences or notes.
    // Advertise that it can be edited without transmitting its contents.
    else state.label=label.slice(0,83)+' · text'
  }
  else {
    const status=n.getAttribute('aria-pressed')??n.getAttribute('aria-selected')??n.getAttribute('aria-expanded')
    if(status!=null)state.value=status==='true'?'on':'off'
  }
  const identity=JSON.stringify([n.id,n.type,n.dataset,n.value,n.checked,n.min,n.max,n.step,n.maxLength,
    label,state,alias(n)&&n.textContent,options?.map(o=>[o.label,o.value]),n.matches('summary')&&n.parentElement.open])
  return {state,identity,options,check,number,effect:effect(n)}
}

function setField(n,s,value,win){
  if(typeof value!=='string'||value.length>120||
     (!s.options&&/[\u0000-\u001f\u007f\\\/<>$|;@\x60]/.test(value))||
     (s.state.options&&!s.state.options.includes(value)))return false
  if(s.check){
    if(n.checked!==(value==='on'))n.click()
    return true
  }
  if(s.options){
    const option=s.options.find(o=>optionLabel(n,o)===value)
    if(!option)return false
    n.selectedIndex=option.index
  }else{
    if(n.maxLength>=0&&value.length>n.maxLength)return false
    if(s.number){
      if(!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||!Number.isFinite(+value))return false
      const trial=n.cloneNode(false)
      trial.value=value
      if(trial.value===''||+trial.value!==+value||!trial.validity.valid)return false
    }else if(privateText.test(value))return false
    n.value=value
  }
  n.dispatchEvent(new win.Event('input',{bubbles:true}))
  if(n.isConnected)n.dispatchEvent(new win.Event('change',{bubbles:true}))
  return true
}

export function createAgentControls(doc,fullAccess=()=>false){
  let serial=0,refs=new Map()
  function snapshot(){
    const {root,label}=area(doc)
    refs.clear()
    const scope=privateText.test(label)?'Dialog':label.slice(0,90)
    if(root.closest(privateControls))return {scope:'Private settings',controls:[]}
    const controls=[]
    const rows=root.querySelectorAll(':is(button,input,select,textarea,summary):not(#strip *,#hmPane *,#hmToggle)')
    // Keep toolbar, filters, menus and modal actions ahead of long tables.
    const ordered=[[],[],[]]
    for(const n of rows){
      if(n.closest('#menu,#cadMenu,#cadPreview,#toolActions,#reviewDialog header'))ordered[0].push(n)
      else if(n.id||n.dataset.menu||n.dataset.action&&!n.dataset.value&&n.dataset.action!=='issue')ordered[1].push(n)
      else ordered[2].push(n)
    }
    let more=0
    for(const group of ordered)for(const n of group){
      if(controls.length>=100){if(visible(n))more++;continue}
      const full=fullAccess()===true
      const item=observe(n,full)
      if(!item)continue
      const id='ctl'+(++serial)
      refs.set(id,{node:n,root,label,identity:item.identity,full,effect:item.effect})
      controls.push({id,...item.state})
    }
    return {scope,controls,...(more?{more}:{})}
  }
  function run(step){
    const ref=refs.get(step?.id)
    refs.clear()
    const {root,label}=area(doc)
    if(!ref||root!==ref.root||label!==ref.label||!root.contains(ref.node))
      return {ok:false,message:stale}
    const full=fullAccess()===true
    const n=ref.node,s=observe(n,full)
    if(!s||ref.full!==full||ref.effect!==s.effect||ref.identity!==s.identity)return {ok:false,message:stale}
    if(s.state.blocked)return {ok:false,message:s.state.blocked,review:!disabled(n)}
    if(s.state.kind==='set'){
      if(!setField(n,s,step.value,doc.defaultView))return {ok:false,message:'Choose a listed value or enter a valid value within range.'}
    }else{
      if(step.value!=null)return {ok:false,message:'Click actions take no value.'}
      n.click()
    }
    return {ok:true,...(s.effect?{effect:s.effect}:{}),message:(s.state.kind==='set'?'Set ':'Clicked ')+s.state.label}
  }
  return {snapshot,run}
}
