// One observation grants a single reference to each of its visible controls.
// The model never supplies selectors, DOM ids, scripts, callbacks or native paths.
import {registeredCommandIds} from './workspace-tools.js'

const names=s=>new Set(s.trim().split(/\s+/))
const menus=names('newMenu fileMenu exportMenu toolsMenu')
const categories=names('file prepare edit predict compare run examples')
const helpCommands=new Set([...registeredCommandIds,'fetch'])
const panels=names(`
  inspect edit review measure sites bookmarks annotate byProperty surface revisions
  peptideTools peptideFormats cifReview differences surfaceArea
  layers neighbors conformation pockets prepareCopy hydrogenBonds crystalContacts inspectStructure interfaces repair
`)
// Menu actions are separate grants from opening a category or reading help.
// In particular, File contains both built-in tools and native file operations.
const menuActions=names(`
  new newMolecule peptideFormats molecules duplicate cifReview project-table roadmap
  inspectStructure peptideReview chemAlerts prepareCopy conformers prepare repair
  fragments reactionReview combinations variations workbench scaffold templates peptideTools variantBatch numbering fab layers
  loops docking partner pockets pairReview proteinPanel poseCompare pharmacophore properties3d
  series loopAnalysis differences compare interfaceView variantReview surfaceArea evidence review
  queue scheduler relax example benchmark pairedReview
`)
const suggestions=names('inspect shell5 edit contacts5 series focus variantBatch fit review prepare measure loops conformation isolate')
const contacts=names('ptFive ptEight ptIsolate ptRecenter ptSelect ptArea ptFocus ptPrev ptNext')
const contactFields=names('ptA ptB ptRadius ptLines')
const repairOptions=names('side oxygen terminal alt plane pack')
const inspectionFields=names('irAtomPick irMode irDistance irAngle irGroup irExplicit irCross irRadius irNav irStyle irLabel irBond irOrder')
const inspectionButtons=names('irFit irFocus irAxes irRock irSend irMoreChecks')
// Scene-layer edits mark the document dirty without a revision receipt. Keep
// them behind manual review, including changes to the atom selection mask.
const layerFields=names('layersPick layersEntry layersSource layersOnly layersOp layersSteps')
const actions=names(`
  new peptideReview peptideFormats chemAlerts fragments reactionReview combinations variations conformers poseCompare pharmacophore properties3d featureTrack pairedReview proteinPanel series loopAnalysis newMolecule chemEditor cifReview inspectStructure prepareCopy fetch molecules example tab duplicate left right inspect edit sequence chain annotate hide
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
const panelEffects=new Map([
  ['editApply',['repair','workbench']],['chemApply',['peptideTools']],['saSubmit',['surfaceArea']]
])
function effect(n){
  if(isRoute(n))return
  if(n.matches('button')){
    const owners=panelEffects.get(n.id)
    if(owners&&!owners.includes(n.closest('#toolDialog')?.dataset.tool))return
    if(edits.has(n.id)||n.dataset.action==='pack'||
       n.type==='submit'&&['mutation','chi1Form','torsion'].includes(n.form?.id)||
       n.id==='confirm'&&n.form?.querySelector('#role'))return 'edit'
    if(jobs.has(n.id)||n.dataset.agentJob==='new')return 'job'
  }
  if(n.type==='checkbox'&&['dkReview','jobReview'].includes(n.id))return 'accept'
}
const buttons=names(`
  psSelect psFocus
  prTopology prSites prLinks prDefinitions prReadiness prSketchCompare prSketchMotion prMotionRefresh prMotionCompare prMotionViewStart prMotionViewCurrent prClose pfClose caClose ppAlignment ppVariants ppAntibody ppFlags ppClose laClose seriesClose ceUndo ceRedo ceFit ceRead ceLayout ceEmbed ceNormalize ceStereo ceCompare ceBonds ceDiscard ceKeep ceApply ceAppend ceAddRing ceReset
  m3dExample m3dRun m3dAtoms m3dShape m3dVectors m3dReset m3dClose cvProperties
  ph4Example ph4Inspect ph4Match ph4Sites ph4Limits ph4Results ph4Reset ph4Close pcmpPharm cvPharm
  pcmpClose pcmpExample pcmpSwap pcmpRun pcmpReset pcmpFrame pcmpAligned pcmpPose pcmpShape cvCompare dkMeasurePose
  cifClose dkEditor irBefore irAfter irInspect irPrepare irClose
  tsTemplate tsDonor tsRefine tsDone tsBuild tsSwap tsCopy tsCheck tsSelection
  suiteInspect suiteDesign mpAdd mpUndo mpClear mpDone wpBack wpDock wpExpand suiteClose toolClose toolCancel obsClose obsFocus queueToggle queueHide tasksTab queueTab
  toolHelp toolGridFold toolDialogInfo suiteClear suiteContextMore
  historyTab backupsTab cadMore cadReset cadCancel surfaceExpand surfaceArea compareApply
  comparePrev compareNext fabFit fabFocus lpFit lpH3 lpQuick lpDefault lpDeep lpTop lpOld
  lpPrev lpNext lpPlay lpSpread lpPin saPrevious saNext prShow editFit editPreview
  scHelp scHelpClose scGrid scDims scPane scPaletteToggle scHome scFit scFocus scIn scOut
  scedit scadd scpaint scpick scAtSite scCopy
  dkFit dkAll dkStateRefresh dkWire dkSelection dkNext dkPrevious dkCompare dkBackToPoses
  dkMark dkFind dkMeasure dkFrom dkBoundBox scGeneric scSpecific scRun scCompare scSequences scDone
  vbFit vbPrev vbNext ptFit ptSetup ptHistory bmFit evClose trajFit trajPlay trajBack
  trajNext trajResetMap ensClose taskDatabaseCancel taskLeft taskRight taskPreviewLibrary taskChemCheck ptbClose
`)
const fields=names(`
  tsSource tsChain tsCopySource tsReceiver tsStart tsCount tsDonorSource tsDonorChain tsDonorStart tsDonorCount tsShelf tsSites tsBackbone
  psGroup psWithin psMethod
  query scope style color ligands water radius speed letter rotamer kind minimize chi1Degrees
  degrees peptideName peptideSequence shape role start1 start2 start3 end1 end2 end3
  mpChain mpResidue mpAtom surfacePreview suiteSiteQuery suiteSiteType cadFind cadAxis cadAngle cadOverlay surfaceScope surfaceProbe surfaceOpacity surfaceColor
  surfacePick surfaceToggle suiteSearch suiteState level compareSource compareFit compareOrder
  compareDomain compareStart compareEnd obsRadius obsTab obsSite queueShowDone queueSearch
  queueEvents lpScope lpCompare lpParent lpAtoms lpLoop lpMethod lpRepeats lpStarts lpKeep lpSeed
  lpRanking lpContext lpGroup lpTest fabParent fabDonor fabDefinition fabDisplay fabOverlay
  fabRegion fabChanges saProbe saPoints saOrder saInterface prMotionStart prMotionCurrent prHeavy prLight prChain prCutoff prFilter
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
  ppReference seriesMode laLength laFamily laStudy ceFormat ceTemplate ceElement ceOrder ceRing ceLabels ceAtoms ceSymbol ceCharge ceIsotope ceRadicals ceH ceMap ceLimit ceCoord ceKekule ceAromatic ceNet
  m3dRadius m3dNumbers m3dMetric m3dFamily
  ph4Frame ph4Radii ph4Numbers ph4ShowProbe pcmpMethod pcmpTolerance pcmpNumbers pcmpErrors pcmpFeatures pcmpMap pcmpStrategy
  cifModel cifAssembly cifSite cifRadius irSite irWaters irH irScope irIon irState irRefine
  taskField-registration taskField-mode taskField-unique taskField-invalid taskField-batch_size taskField-states taskField-conformers taskField-seed taskField-embed_seed taskField-geometry
  taskSearchField taskState taskLimit taskResolution taskSort taskType taskPage ptbQuery ptbGroup ptbMetric ptbOrder
`)
const privateControls='[id^="hm"],.psPrivate,#preferencesDialog,#recordReview,#pcRecordReview,#assaySeries,#seriesBrowser,#chemEditor,#computeSettings,#preferencesDialog,#patientDesk,#patientDialog,#antibodyLibrary,#comparisonStudio,#portableCheck,#flexReview,#boltzReview,#stateReview,#contextReview,#geometryReview,#motionStudio,#featureTrack,#evalPlan,#pairedReview,#recoveryReview,#taskDatabase[data-chart],.teGuide,.teEntryChat,#teEntryToggle,#foldDialog,#strip,[hidden],[inert],[aria-hidden="true"]'
const stale='The control changed. Read the current controls again.'
const privateText=/(?:[a-z]:[\\/]|[\\/~][\w.-]+[\\/]|\\\\|https?:|[\w.-]+@[\w.-]+\.\w+|\b(?:\d{1,3}\.){3}\d{1,3}\b|password|passphrase|secret|token\b|private.?key|api.?key|bearer\s|[a-z0-9_-]{36,})/i
const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim()
// Chain labels have their own checked command. Never type into a user's
// in-progress rename form, including on a detached background workspace.
const visible=n=>n.isConnected&&!n.closest(privateControls)&&!n.closest('#chainNameEditor,[data-rename-chain]')&&
  (n.checkVisibility?n.checkVisibility({visibilityProperty:true,opacityProperty:true}):!!n.getClientRects().length)
function area(doc){
  const open=doc.querySelectorAll('dialog[open]:not([data-workspace-docked])')
  if(open.length){
    const active=doc.activeElement?.closest('dialog[open]:not([data-workspace-docked])')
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
  const row=n.closest('[data-chain-id]')
  if(row&&n.matches('button')&&['chain','select','hide'].includes(n.dataset.action)){
    const id=clean(row.dataset.chainId)
    return (n.dataset.action==='hide'?'Toggle visibility of ':'Select ')+
      (/^[A-Za-z0-9]{1,8}$/.test(id)?'chain '+id:id?'chain':'blank chain')
  }
  const title=aliases.get(n.dataset.action)
  const offset=n.dataset.action==='revision'?0:1
  if(title)return /^\d{1,6}$/.test(n.dataset.value)?title+' '+(+n.dataset.value+offset):title
}
const choices=new Map(Object.entries({
  obsTab:'Source tab',fabParent:'Parent entry',fabDonor:'Donor entry',compareSource:'Reference',
  evGroup:'Series',evRun:'Run',evSiteCode:'Site',dkSites:'Site',dkLigand:'Ligand',ptOther:'Partner',
  layersPick:'Layer',layersEntry:'Project entry'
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
  if(n.dataset.suiteAction)return clean(n.querySelector?.('span')?.textContent||n.textContent)
  if(n.dataset.suiteSite!=null)return clean(n.title||n.textContent)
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
const routes=['suiteMenu','suiteAction','helpCommand','panelTool','suiteSite']
function isRoute(n){return routes.some(k=>n.dataset[k]!=null)}
function routeAllowed(n){
  if(!n.matches('button')||routes.filter(k=>n.dataset[k]!=null).length!==1||
     ['menu','action','tool','agentJob'].some(k=>n.dataset[k]!=null)||n.type==='submit'&&n.form)return false
  const {suiteMenu,suiteAction,helpCommand,panelTool,suiteSite}=n.dataset
  if(suiteMenu)return categories.has(suiteMenu)&&!!n.closest('#suiteCategories')
  if(helpCommand)return helpCommands.has(helpCommand)&&!!n.closest('#suiteActions,#menu')
  if(suiteAction)return (menuActions.has(suiteAction)&&!!n.closest('#suiteActions'))||
    (suggestions.has(suiteAction)&&!!n.closest('#suiteNext'))
  if(panelTool)return panels.has(panelTool)&&!!n.closest('#inspectorGrid')
  return /^\d+$/.test(suiteSite)&&!!n.closest('#suiteContents')
}
function panelControl(n,set){
  const tool=n.closest('#toolDialog')?.dataset.tool
  const row=!set&&!n.id&&!n.form
  if(tool==='neighbors'||tool==='interfaces'){
    if(set&&contactFields.has(n.id))return true
    if(!set&&contacts.has(n.id)||row&&n.closest('#ptSites')&&n.matches('.ptSite'))return true
  }
  if(tool==='pockets'){
    if(set&&(/^dk(?:Center|Size)[XYZ]$/.test(n.id)||n.id==='dkPick'||
      !n.id&&n.type==='checkbox'&&n.closest('#dkChains')))return true
    if(!set&&['dkSelectLining','dkUse'].includes(n.id))return true
  }
  if(tool==='repair'||tool==='workbench'){
    if(set&&!n.id&&n.type==='checkbox'&&repairOptions.has(n.value)&&n.closest('#editChecks'))return true
    if(!set&&n.id==='editDiscard')return true
  }
  if(n.closest('#sceneLayers')&&(set?layerFields.has(n.id):n.id==='layersFit'))return true
  if(n.closest('#inspectionDialog,.irScene')){
    if((set?inspectionFields:inspectionButtons).has(n.id))return true
    if(row&&n.closest('#irRows,#irAuditList,#irChanges'))return true
  }
  if(set&&n.id==='cadResidue'&&n.closest('#cadPreview'))return true
  if(row&&n.closest('#cadPresets')&&n.dataset.degrees&&Math.abs(Number(n.dataset.degrees))<=180)return true
  if(row&&n.closest('#toolHelpBody')&&n.type==='button')return true
  if(row&&n.closest('#suiteContents .sitePage'))return true
  if(!set&&tool==='surfaceArea'&&(n.id==='saInterface'||row&&n.closest('#saSites tr[data-residue]')))return true
  if(!set&&tool==='differences'&&/^compareSite\d+$/.test(n.id))return true
  return false
}
function automatic(n,set){
  const {action,menu,tool}=n.dataset
  if(isRoute(n))return routeAllowed(n)
  if(set)return fields.has(n.id)||/^sc(?:Size|Min)[0-2]$/.test(n.id)||panelControl(n,true)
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
  if(n.matches('button')&&!n.id&&!n.form&&n.closest('#dkContacts,#dkFound'))return true
  if(n.matches('button')&&panelControl(n,false))return true
  return buttons.has(n.id)||/^dkTab\d+$|^evTab-(?:timed|remote|independent|recovery|assays)$/.test(n.id)
}
function disabled(n){
  return n.matches(':disabled')||n.readOnly||!!n.closest('[aria-disabled="true"],[aria-busy="true"]')
}
function observe(n,full){
  if(!visible(n)||n.matches('input[type=password],input[type=file],input[type=hidden]')||
     /password|passphrase|auth|api.?key|secret|token|credential|location|username|email|fingerprint|private.?key|device|path/i.test(n.id+' '+(n.name||'')))return
  const title=caption(n)
  if(!title||privateText.test(title))return
  const label=title+(n.dataset.panelTool?' · Sidebar':n.dataset.suiteMenu?' · Menu':n.dataset.suiteAction?' · Toolbar':'')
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
  const owner=n.closest('[data-panel-key],#toolDialog')
  const identity=JSON.stringify([n.id,n.type,n.dataset,n.value,n.checked,n.min,n.max,n.step,n.maxLength,
    owner?.dataset.panelKey,owner?.dataset.tool,n.closest('[data-residue]')?.dataset.residue,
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
  // Keep the target local. Switching panels, tabs or revisions invalidates old
  // controls even when the app has reused the same button with the same label.
  function target(){
    return JSON.stringify([
      doc.querySelector?.('#inspectorGrid [aria-pressed="true"]')?.dataset.panelTool,
      doc.querySelector?.('#suiteCategories [aria-expanded="true"]')?.dataset.suiteMenu,
      doc.querySelector?.('[data-action="tab"][aria-selected="true"]')?.dataset.value,
      doc.querySelector?.('#suiteScope')?.textContent,
      doc.querySelector?.('#workspacePanel:not([hidden]) #wpTitle')?.textContent,
      doc.querySelector?.('#workspacePanel:not([hidden]) #wpScope')?.textContent
    ])
  }
  function snapshot(){
    const {root,label}=area(doc)
    refs.clear()
    const scope=privateText.test(label)?'Dialog':label.slice(0,90)
    if(root.closest(privateControls))return {scope:'Private settings',controls:[]}
    const controls=[],context=target()
    const rows=root.querySelectorAll(':is(button,input,select,textarea,summary):not(#strip *,#hmPane *,#hmToggle)')
    // Keep toolbar, filters, menus and modal actions ahead of long tables.
    const ordered=[[],[],[],[],[],[]]
    for(const n of rows){
      if(n.closest('#suiteActions,#menu,#cadMenu,#toolActions,#reviewDialog header,#toolHelpBody'))ordered[0].push(n)
      else if(n.closest('#ptSites,#saSites,#irRows,#irAuditList,#irChanges,#dkContacts,#dkFound,#compareTable,#dkChains')||
        n.dataset.suiteSite!=null||/^compareSite\d+$/.test(n.id))ordered[4].push(n)
      else if(n.closest('#workspacePanel,#cadPreview,.irScene')&&
        (n.id||n.matches('summary')||n.closest('#editChecks,#cadPresets')))ordered[1].push(n)
      else if(n.closest('#inspectorGrid,#suiteCategories,#suiteNext')||['toolHelp','toolGridFold'].includes(n.id))ordered[2].push(n)
      else if(n.id||n.dataset.panelTool||n.dataset.menu||n.dataset.action&&!n.dataset.value&&n.dataset.action!=='issue')ordered[3].push(n)
      else ordered[5].push(n)
    }
    let more=0
    for(const group of ordered)for(const n of group){
      if(controls.length>=100){if(visible(n))more++;continue}
      const full=fullAccess()===true
      const item=observe(n,full)
      if(!item)continue
      const id='ctl'+(++serial)
      refs.set(id,{node:n,root,label,context,identity:item.identity,full,effect:item.effect})
      controls.push({id,...item.state})
    }
    return {scope,controls,...(more?{more}:{})}
  }
  function run(step){
    const ref=refs.get(step?.id)
    refs.clear()
    const {root,label}=area(doc)
    if(!ref||root!==ref.root||label!==ref.label||!root.contains(ref.node)||target()!==ref.context)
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
