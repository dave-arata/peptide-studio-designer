import {mountCommands,organizeTools,scopeLabel,unavailable} from './workspace-tools.js'
// The UI is a projection of the current document. Local state covers panels,
// filters and form drafts only. Model edits always pass through send().
import {analyzeStructure} from './quality.js'
import {selectedSites,resolveBookmark} from './bookmarks.js'
import {setupPane} from './pane.js'
import {changeSide} from './studio-dock.js'
import {helpForCommand,commandHelpBody} from './menu-help.js'
import {mountWorkspacePanel} from './workspace-panel.js'
import {openPropertySelection} from './property-selection.js'
import {mountInspectorGrid} from './inspector-grid.js'
import {chainInfo,getShowDepositedNames} from './chain-names.js'

const reviews=new WeakMap()
const $ = id => document.getElementById(id)
const query = selector => document.querySelector(selector)
const action = name => query('[data-action="' + name + '"]')
const AA = {
  A:'Ala', R:'Arg', N:'Asn', D:'Asp', C:'Cys', Q:'Gln', E:'Glu', G:'Gly',
  H:'His', I:'Ile', L:'Leu', K:'Lys', M:'Met', F:'Phe', P:'Pro', S:'Ser',
  T:'Thr', W:'Trp', Y:'Tyr', V:'Val'
}
const icons = {
  settings:'M3 6h9m4 0h5M3 12h4m4 0h10M3 18h11m4 0h3M12 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  plot:'M4 3v17h17M7 15l4-5 3 2 6-8M19 14v3M11 14v3',
  run:'M6 3v18l14-9z',
  more:'M4 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M20 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  projectTable:'M3 4h18v16H3zM3 9h18M3 14h18M10 4v16',
  queue:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h8',
  bookmark:'M6 3h12v18l-6-4-6 4V3Z',
  remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  review:'M8 5H5v16h14V5h-3M9 3h6v4H9zM8 14l3 3 5-6',
  pair:'M7 4a8 8 0 0 0 0 16V4ZM17 4a8 8 0 0 1 0 16V4ZM11 8h2m-2 4h2m-2 4h2',
  plus: 'M5 12h14M12 5v14', x:'M6 6l12 12M6 18L18 6',
  down:'M6 9l6 6 6-6', up:'M6 15l6-6 6 6',
  open:'M3 18V5a1 1 0 0 1 1-1h5l2 3h8a1 1 0 0 1 1 1v3M3 19l3-8h16l-3 9H4a1 1 0 0 1-1-1z',
  database:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  save:'M4 3h13l4 4v13q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM7 3v6h9V3M7 21v-7h10v7',
  export:'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6',
  undo:'M9 5 3 11l6 6M3 11h11q7 0 7 8',
  redo:'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
  compare:'M10 5a7 7 0 0 0 0 14M14 5a7 7 0 0 1 0 14M12 2v20M8 9a5 5 0 0 0 0 6m8 0a5 5 0 0 0 0-6',
  left:'M3 4h18v16H3zM9 4v16M6 7v10', right:'M3 4h18v16H3zM15 4v16M18 7v10',
  ribbon:'M4 3q0 5 8 6t8 6M4 21q0-5 8-6t8-12M7 5h10M7 19h10M4 10q1 3 4 4m8-3q4 2 4 10',
  palette:'M12 3a9 9 0 0 0 0 18q3 0 2-3t3-3q4 0 4-4a9 9 0 0 0-9-8ZM7 13h.5M9 9h.5M13 7h.5M17 10h.5',
  orbit:'M4 20a12 4.5-43 1 0 16-16A12 4.5-43 1 0 4 20ZM7 5a8 8 0 1 0 11 11M12 4a8 8 0 0 1 8 8',
  fly:'M21 3 3 10l8 3 3 8zM11 13 21 3',
  fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 9h8v6H8z',
  focus:'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 2v5m0 10v5M2 12h5m10 0h5M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  ruler:'M2 16 16 2l6 6L8 22zM6 12l3 3m0-6 2 2m1-5 3 3m0-6 2 2',
  inspect:'M12 2 4 6v11l8 5 8-5V6ZM4 6l8 5 8-5M12 11v11',
  edit:'M4 15 16 3l5 5L9 20l-6 1zM13 6l5 5M4 15l5 5',
  search:'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M15 15l6 6',
  eye:'M2 12q10-15 20 0-10 15-20 0ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  hidden:'M3 3l18 18M8 6q8-4 14 6l-3 4M5 8l-3 4q6 10 14 6M10 10a3 3 0 0 0 4 4',
  image:'M3 4h18v16H3ZM3 17l5-5 4 4 4-5 5 6M8 8a1 1 0 1 0 .1 0',
  duplicate:'M9 9h12v12H9zM5 15H3V3h12v2',
  peptide:'M2 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0M10 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M18 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0M5 14l6-5m2 0 6 5',
  antibody:'M4 3l8 9 8-9M12 12v9M2 7l5 6M22 7l-5 6',
}
function icon(name, size=16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path = document.createElementNS(svg.namespaceURI,'path')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('width',size)
  svg.setAttribute('height',size)
  svg.setAttribute('aria-hidden','true')
  path.setAttribute('d',icons[name])
  path.setAttribute('fill','none')
  path.setAttribute('stroke','currentColor')
  path.setAttribute('stroke-width','1.8')
  path.setAttribute('stroke-linecap','round')
  path.setAttribute('stroke-linejoin','round')
  svg.append(path)
  return svg
}
function element(tag, content, className) {
  const el = document.createElement(tag)
  if (content != null) el.textContent = content
  if (className) el.className = className
  return el
}
function button(name, text, symbol, value, title) {
  const b = element('button',text)
  b.type = 'button'
  b.dataset.action = name
  if(name==='loops')b.setAttribute('aria-keyshortcuts','Control+Shift+L')
  if (value != null) b.dataset.value = value
  if (title) b.title = title
  if (symbol) b.prepend(icon(symbol, symbol==='x' ? 14 : 16))
  if (!text && title) b.setAttribute('aria-label',title)
  return b
}
function selectInput(options, id, value) {
  const select = element('select')
  select.id = id
  for (const [key,label] of options) select.add(new Option(label,key))
  select.value = value
  return select
}
function input(id, placeholder='', maxLength=80) {
  const el = element('input')
  Object.assign(el, { id, placeholder, maxLength, spellcheck:false, autocomplete:'off' })
  return el
}
function field(caption, el) {
  const label = element('label',caption)
  label.append(el)
  return label
}
function section(title, count) {
  const el = element('div',null,'sectionHead')
  el.append(element('h4',title),element('span',count))
  return el
}
function swatch(color) {
  const el = element('i',null,'swatch')
  el.style.setProperty('--chain-color', color || '#69929d')
  return el
}
function count(n) { return n.toLocaleString('en-US') }
function code(res) { return String(res.number) + (res.icode || '') }
function chainName(chain) { return chain || '–' }
function short(res) { return res.name + ' ' + code(res) }
function pressed(name,on) { action(name).setAttribute('aria-pressed',String(!!on)) }

const examples = [
  'Examples',
  ['example','Antibody · 1FDL','antibody','antibody'],
  ['example','Protein · 1UBQ','ribbon','protein'],
  ['example','Peptide · 1L2Y','peptide','peptide']
]
const createItems = [
  ['peptideFormats','Sequence, FASTA & HELM…','peptide',null,'Check a peptide and convert its file format'],
  ['newMolecule','New molecule…','peptide',null,'Draw a molecule with RDKit'],
  ['new','New peptide','plus'],
  ['open','Open file…','open'],
  ['fetch','Fetch from PDB…','database']
]
const exportsList = [
  ['cifReview','mmCIF & assemblies…','export'],
  ['interface','Interface contacts (.csv)','pair'],
  ['export','Coordinates (.pdb)','export'],
  ['image','Viewport image (.png)','image']
]
const menus = {
  toolsMenu:[['correspondence','Align & compare entries…','compare'],['gridReview','Scaffold grid review…','review'],['residuePlots','Residue plots…','review'],['inspectStructure','Inspect structure…','focus'],['prepareCopy','Preview preparation…','peptide'],null,['scaffold','Easy-Scaffold…','peptide',null,'Block layout editor (Ctrl+Shift+K)'],['evidence','Evaluate predictions…','compare',null,'Evidence review (Ctrl+Shift+E)'],null,['templates','Templates, fragments and refinement…','compare'],['workbench','Edit structure and sequence…','peptide'],['repair','Repair geometry…','review'],
    ['variantBatch','Batch variant design…','compare'],['variantReview','Variants and surface patches…','review'],
    ['comparisonStudio','Compare predictions and measurements…','compare'],['pairedReview','Review paired results…','review'],['motionStudio','Motion and helicity…','ribbon'],['featureTrack','Track trajectory features…','ribbon'],null,
    ['docking','Ligands and docking…','peptide'],['partner','Protein partner docking…','pair'],['recoveryReview','Blinded complex recovery…','review'],['dockingAudit','Docking diagnostics…','review'],['flexReview','Receptor flexibility and ranking…','compare'],['boltzReview','Predict complex with Boltz-2…','compare'],['stateReview','Ligand states and site preparation…','compare'],['contextReview','Receptor ensembles and rescoring…','compare'],['geometryReview','Ligand geometry and ranking…','compare'],['benchmark','Experimental pose recovery…','compare'],['surfaceArea','Solvent-accessible area…','focus'],['pockets','Find binding pockets…','focus'],null,
    ['numbering','Number antibody chains','antibody'],['fab','Antibody workbench…','antibody'],
    ['loops','Predict loop conformations…','ribbon',null,'Predict loop conformations (Ctrl+Shift+L)'],['pairReview','Pairing and germline review…','pair'],
    ['antibodyLibrary','Antibody reference library…','pair'],null,
    ['peptideTools','Peptide chemistry','peptide'],['relax','Minimize in OpenMM','ribbon'],
    ['differences','Compare structures','compare'],null,['campaigns','Research Campaigns…','queue'],['queue','Compute Scheduler','queue'],['scheduler','New compute task…','plus']],
  newMenu:[...createItems, ...examples],
  exportMenu:exportsList,
  fileMenu:[...createItems, ['project-table','Project table…','projectTable'], ['molecules','Browse peptide database…','database',null,'Browse structures (Ctrl+Shift+B)'], ['campaigns','Research Campaigns…','queue',null,'Open Research Campaigns (Ctrl+Shift+G)'], ['investigator','Open Investigator','open'], ['evidence','Evaluate predictions…','compare',null,'Evidence review (Ctrl+Shift+E)'], ['observation','Observation link…','review',null,'Review a linked structure (Ctrl+Shift+O)'], ['portableCheck','Portable project…','review'], ['preferences','Preferences…','settings'], ['roadmap','Suite roadmap…','review'], null, ['save','Save project','save'], ['saveAs','Save as…','save'],
    ['duplicate','Duplicate project','duplicate'],null,['saveWorkspace','Save workspace…','save'],['openWorkspace','Open workspace…','open'],['layers','Scene layers…','projectTable'], ...examples, 'Export', ...exportsList]
}

menus.toolsMenu=organizeTools(menus.toolsMenu)
export function createUI(send) {
  let state, model, active, lastSelected, mode='inspect', currentChain
  let chains = new Map(), residueButtons = new Map(), rows = [], matches = [], cursor=-1
  let menuOwner, noticeTimeout, submitEntry, roleKey, tabKey
  const menu = $('menu'), dialog=$('dialog'), viewport=$('viewport')
  document.querySelectorAll('[data-icon]').forEach(el=>el.prepend(icon(el.dataset.icon)))
  const panel=mountWorkspacePanel({current:()=>state?.doc,changed:syncTools})
  const grid=mountInspectorGrid({activate:activateTool})
  let linked={}
  function linkTools(api){linked=api;syncTools()}
  function currentTool(){
    const el=panel.active
    if(!el)return mode
    if(el.dataset.panelKey)return el.dataset.panelKey
    if(el.id==='toolDialog')return el.dataset.tool
    if(el.id==='peptideFormats'||el.id==='cifReview')return el.id
    if(el===dialog)return el.querySelector('#role')?'annotate':'new'
    if(el.id==='reviewDialog')return $('workspacePanel').dataset.reviewPage==='revisions'?'revisions':'review'
    return ({suiteContents:'sites',surfaceSettings:'surface',measurePanel:'measure',bookmarks:'bookmarks'})[el.id]
  }
  function unavailableTools(){
    const disabled={}
    if(!chains.get(currentChain)?.polymer.length)disabled.annotate='Choose a chain containing amino acids.'
    if(!linked.sites)disabled.sites='Site search needs the main workspace.'
    if(!linked.surface)disabled.surface='Surface controls are loading.'
    if(state.doc.preview){
      for(const key of ['review','revisions','sites','surface','measure','annotate','bookmarks','byProperty',
        'peptideTools','peptideFormats','cifReview','differences','surfaceArea',
        'layers','neighbors','conformation','pockets','prepareCopy','hydrogenBonds','crystalContacts','inspectStructure','interfaces','repair'])
        disabled[key]='Apply or cancel the current preview first.'
    }
    return disabled
  }
  function syncTools(){
    if(!state?.doc)return
    grid.update(currentTool(),unavailableTools())
  }
  function activateTool(key){
    if(!state?.doc)return
    closeMenu()
    const reason=unavailableTools()[key]
    if(reason){syncTools();return toast(reason,true)}
    if(currentTool()==='conformation'&&key!=='conformation')linked.cancelAngle?.()
    if(key==='inspect'||key==='edit')return action(key).click()
    if($('inspector').hidden||$('inspector').classList.contains('dockFold'))changeSide('right')
    if(key===currentTool()){
      if(key==='sites')$('suiteSiteQuery')?.focus()
      return
    }
    switch(key){
      case 'review':case 'revisions':
        if(!panel.isOpen($('reviewDialog')))review()
        if(panel.isOpen($('reviewDialog')))panel.page(key==='review'?'geometry':'revisions')
        break
      case 'sites':case 'surface':return linked[key]()
      case 'annotate':return annotation(currentChain)
      case 'bookmarks':return showBookmarks()
      case 'byProperty':return openPropertySelection({panel,doc:state.doc,send})
      case 'measure':return send('measure',true)
      case 'layers':case 'neighbors':case 'conformation':case 'pockets':case 'prepareCopy':
      case 'hydrogenBonds':case 'crystalContacts':case 'inspectStructure':case 'interfaces':case 'repair':
      case 'peptideTools':case 'peptideFormats':case 'cifReview':case 'differences':case 'surfaceArea':return send(key)
    }
  }
  new MutationObserver(syncTools).observe($('scene'),{attributes:true,attributeFilter:['class']})
  const queue=setupPane({send,toast})
  document.querySelectorAll('[data-arrow]').forEach(el=>el.append(icon('down',12)))
  document.querySelectorAll('[data-menu]').forEach(el=>{
    el.setAttribute('aria-haspopup','true')
    el.setAttribute('aria-expanded','false')
  })
  for (const key of Object.keys(AA).sort()) $('letter').add(new Option(key + '  ·  ' + AA[key],key))
  function toast(text,isError=false) {
    if(isError&&!$('bookmarks').hidden) {
      bookmarkStatus(text,true)
      return
    }
    const el = $('notice')
    el.textContent = text
    el.hidden = !text
    el.classList.toggle('error',isError)
    clearTimeout(noticeTimeout)
    noticeTimeout = setTimeout(()=>el.hidden=true,isError ? 6500 : 3000)
  }
  function hover(text,x,y) {
    const el = $('hover')
    el.hidden = !text || !Number.isFinite(x) || !Number.isFinite(y)
    if (el.hidden) return
    if (text !== el.textContent) el.textContent = text
    const w = viewport.clientWidth, h = viewport.clientHeight
    el.style.left = Math.max(4,Math.min(x+14,w-el.offsetWidth-5)) + 'px'
    el.style.top = Math.max(4,y+el.offsetHeight+22<h ? y+16 : y-el.offsetHeight-10) + 'px'
  }
  viewport.addEventListener('pointerleave',()=>hover(''))
  function closeMenu() {
    menu.hidden = true
    menu.replaceChildren()
    menuOwner?.setAttribute('aria-expanded','false')
    menuOwner = null
  }
  function bookmarkStatus(text,warning=false) {
    $('bookmarkStatus').textContent=text
    $('bookmarkStatus').classList.toggle('warning',warning)
  }
  function closeBookmarks(returnFocus=false) {
    panel.close($('bookmarks'),{focus:returnFocus})
  }
  function showBookmarks() {
    if(!$('bookmarks').hidden)return closeBookmarks(true)
    panel.open($('bookmarks'),{title:'Selections & views',
      onClose:()=>action('bookmarks').setAttribute('aria-expanded','false')})
    action('bookmarks').setAttribute('aria-expanded','true')
    bookmarkStatus(state.doc.options.marked.length?'Edits target the active site shown in orange.':'Saved with this project.')
    drawBookmarks()
    $(action('saveSelection').disabled?'viewName':'selectionName').focus()
  }
  function drawBookmarks() {
    const {options:o,bookmarks}=state.doc
    const sites=selectedSites(o),active=model.residues[o.selected]
    $('setCount').hidden=sites.length<2
    $('setCount').textContent=count(sites.length)
    action('bookmarks').disabled=!!state.doc.preview
    if($('bookmarks').hidden)return
    $('activeSet').textContent=sites.length>1?count(sites.length)+' sites · '+chainName(active.chain)+' '+code(active):
      active?chainName(active.chain)+' · '+short(active):'No sites selected'
    $('activeView').textContent=(o.pocket?o.radius+' Å · ':'')+o.style+' · '+o.color
    action('selectPocket').hidden=!o.pocket
    if(o.pocket)action('selectPocket').textContent='Select visible sites within '+o.radius+' Å'
    action('saveSelection').disabled=$('selectionName').disabled=!sites.length
    for(const [kind,suffix] of [['selections','Selection'],['views','View']]) {
      const list=$('saved'+suffix+'s')
      list.replaceChildren()
      bookmarks[kind].forEach((entry,i)=>{
        const {missing,sites}=resolveBookmark(model,entry)
        const row=element('div',null,'savedRow')
        const label=entry.name
        const details=missing?missing+' unavailable':kind==='selections'?
          count(sites.length)+(sites.length===1?' site':' sites'):(entry.pocket?entry.radius+' Å · ':'')+entry.style
        const recall=button('recall'+suffix,null,null,i,
          missing?'Saved sites are unavailable in this revision':(kind==='views'?'Restore view ':'Select and focus ')+label)
        recall.append(element('b',label),element('small',details))
        if(missing) {recall.disabled=true;row.classList.add('unavailable')}
        const remove=button('remove'+suffix,null,'remove',i,'Remove '+label)
        remove.onclick=event=>{
          event.stopPropagation()
          const confirm=button('delete'+suffix,'Delete',null,i,'Delete '+label+' from this project')
          confirm.className='delete'
          const cancel=button(null,'Cancel')
          delete cancel.dataset.action
          cancel.onclick=()=>{confirm.remove();cancel.replaceWith(remove);remove.focus()}
          remove.replaceWith(confirm,cancel)
          cancel.focus()
        }
        row.append(recall,remove)
        list.append(row)
      })
    }
  }
  function addBookmark(name) {
    const isView=name==='saveView', field=$(isView?'viewName':'selectionName')
    if(field.disabled)return
    send(name,field.value).then(saved=>{
      if(saved) {
        field.value=''
        const list=$(isView?'savedViews':'savedSelections')
        list.scrollTop=list.scrollHeight
        bookmarkStatus((isView?'View':'Selection')+' added. Save the project to keep it.')
      }
      field.focus()
    })
  }
  for(const id of ['selectionName','viewName']) {
    $(id).onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing) {
        e.preventDefault()
        addBookmark(id==='selectionName'?'saveSelection':'saveView')
      }
    }
  }
  function closeMenuHelp(){
    const q=menu.querySelector('[data-help-command][aria-expanded=true]')
    if(!q)return false
    q.setAttribute('aria-expanded','false')
    q.removeAttribute('aria-controls')
    menu.querySelector('.commandHelpBody')?.remove()
    q.previousElementSibling.focus({preventScroll:true})
    return true
  }
  function menuEntry(b,id,name){
    const info=helpForCommand(id)
    if(!info)return b
    const row=element('div',null,'menuChoice')
    const q=element('button','?','menuGuide')
    q.type='button'
    q.dataset.helpCommand=id
    q.title='Help for '+name+' (F1)'
    q.setAttribute('aria-label','Help for '+name)
    q.setAttribute('aria-expanded','false')
    b.setAttribute('aria-keyshortcuts','F1')
    q.onclick=()=>{
      const shown=q.getAttribute('aria-expanded')==='true'
      closeMenuHelp()
      if(!shown){
        const guide=commandHelpBody(info)
        guide.id='entryGuide'
        guide.setAttribute('role','region')
        guide.setAttribute('aria-label',name+' help')
        q.setAttribute('aria-controls',guide.id)
        q.setAttribute('aria-expanded','true')
        row.append(guide)
        menu.style.top=Math.min(menuOwner.getBoundingClientRect().bottom+4,innerHeight-menu.offsetHeight-5)+'px'
        q.focus({preventScroll:true})
        row.scrollIntoView({block:'nearest'})
      }
    }
    row.append(b,q)
    return row
  }
  function openMenu(owner) {
    if (owner === menuOwner) return closeMenu()
    closeMenu()
    menuOwner = owner
    owner.setAttribute('aria-expanded','true')
    if(state?.doc)menu.append(element('p',scopeLabel(state.doc),'wsScopeText'))
    for (const item of menus[owner.dataset.menu]) {
      if (!item) menu.append(element('hr'))
      else if (typeof item==='string') menu.append(element('h4',item))
      else {
        const b=button(...item)
        const reason=state?.doc?unavailable(item[0],state.doc):''
        if(reason&&['chemEditor','cifReview','newMolecule'].includes(item[0])){
          b.disabled=true
          b.title=reason
          b.setAttribute('aria-description',reason)
        }
        menu.append(menuEntry(b,item[0],item[1]))
      }
    }
    const pos = owner.getBoundingClientRect()
    menu.hidden = false
    menu.style.left = Math.min(pos.left,window.innerWidth-menu.offsetWidth-5)+'px'
    menu.style.top = Math.min(pos.bottom+4,window.innerHeight-menu.offsetHeight-5)+'px'
    menu.querySelector('button')?.focus()
  }
  document.addEventListener('pointerdown',event=>{
    if (menuOwner && !event.target.closest('#menu,[data-menu]')) closeMenu()
  })
  document.addEventListener('focusin',event=>{
    if (menuOwner && !event.target.closest('#menu,[data-menu]')) closeMenu()
  })
  document.addEventListener('keydown',event=>{
    if (event.defaultPrevented||event.isComposing||query('dialog[open]:not([data-workspace-docked])')) return
    if(event.target.closest?.('input,textarea,select,[contenteditable=true]'))return
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='n') {
      event.preventDefault()
      closeMenu()
      newPeptide()
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='f') {
      event.preventDefault()
      showSequence(true)
      $('query').focus()
      $('query').select()
    } else if(menuOwner&&event.key==='F1'){
      event.preventDefault()
      event.target.closest('.menuChoice')?.querySelector('.menuGuide')?.click()
    } else if (event.key==='Escape' && menuOwner) {
      if(closeMenuHelp())return
      menuOwner.focus()
      closeMenu()
    } else if (menuOwner && ['ArrowUp','ArrowDown'].includes(event.key)) {
      event.preventDefault()
      const buttons = Array.from(menu.querySelectorAll('button[data-action]:enabled'))
      const delta = event.key==='ArrowUp' ? -1 : 1
      buttons[(buttons.indexOf(document.activeElement)+delta+buttons.length)%buttons.length].focus()
    }
  })

  // Keep unfinished entries only in memory, scoped to the original tab.
  // Chain annotations are also specific to a model and revision.
  const drafts=new WeakMap()
  let discardDraft
  function showDialog(title, confirm, fields, onSubmit,chain) {
    if(panel.isOpen(dialog))panel.close(dialog,{focus:false})
    const doc=state.doc, {model:source,cursor}=doc
    if(!drafts.has(doc))drafts.set(doc,new Map())
    const forms=drafts.get(doc), old=forms.get(chain)
    $('dialogTitle').textContent = title
    $('confirm').textContent = confirm
    $('fields').replaceChildren(...fields)
    $('error').hidden = true
    submitEntry = onSubmit
    const inputs=[...$('fields').querySelectorAll('input,select,textarea')]
    const original=inputs.map(field=>field.value)
    $('entryReset').onclick=()=>{
      inputs.forEach((field,i)=>{field.value=original[i]})
      $('error').hidden=true
      inputs[0]?.focus()
    }
    if(old&&(chain===undefined||(old.source?.deref()===source&&old.cursor===cursor)))
      inputs.forEach((field,i)=>{if(old.values[i]!==undefined)field.value=old.values[i]})
    let discard=false
    discardDraft=()=>{discard=true;forms.delete(chain)}
    const scope=chain===undefined?()=>'Builds a separate project tab.':d=>d.name+' · r'+d.cursor+' · '+chainCaption(chain)
    panel.open(dialog,{title,scope,onClose:()=>{
      if(!discard){
        const values=inputs.map(field=>field.value)
        if(values.some((value,i)=>value!==original[i]))forms.set(chain,{source:chain===undefined?null:new WeakRef(source),cursor,values})
        else forms.delete(chain)
      }
      $('entryReset').onclick=discardDraft=submitEntry=null
    }})
    inputs[0]?.focus()
  }
  $('entry').addEventListener('submit',event=>{
    event.preventDefault()
    try {
      if(!panel.isOpen(dialog)||!panel.update())return
      const call = submitEntry()
      discardDraft()
      panel.close(dialog,{focus:false})
      send(...call)
    } catch (error) {
      $('error').hidden = false
      $('error').textContent = error.message
    }
  })
  function newPeptide() {
    const name = input('peptideName','Untitled peptide')
    const sequence = element('textarea')
    Object.assign(sequence,{id:'peptideSequence',required:true,placeholder:'One-letter sequence or a single FASTA record',spellcheck:false})
    const shape = selectInput([['helix','α helix'],['strand','β strand'],['extended','Extended chain']],'shape','helix')
    showDialog('New peptide','Build peptide',[
      field('Sequence (required)',sequence),field('Project name',name),field('Starting conformation',shape),
      element('small','Choose a starting shape for the chain. The default helix gives a compact model. This step does not predict folding.')
    ],()=>{
      const raw = sequence.value.trim(), header = raw.match(/^>([^\r\n]*)/)
      const seq = raw.slice(header?.[0].length || 0).replace(/\s/g,'').toUpperCase()
      if (seq.includes('>')) throw Error('Enter one FASTA record per project.')
      if (!seq || [...seq].some(letter=>!AA[letter])) throw Error('Use the 20 standard one-letter amino acid codes.')
      if (seq.length>9999) throw Error('A PDB chain supports up to 9,999 residues.')
      return ['new',{name:name.value.trim() || header?.[1].trim().slice(0,80) || 'Untitled peptide',sequence:seq,shape:shape.value}]
    })
  }
  function annotation(chain) {
    const info = roleOf(chain), keys = chains.get(chain).polymer.map(ri=>code(model.residues[ri]))
    const types = ['Heavy','Light','Antigen','Protein','Peptide','Other']
    const role = selectInput(types.map(t=>[t,t]),'role',info.role)
    const row = element('div',null,'row')
    row.append(element('span','Region'),element('span','Start'),element('span','End'))
    const fields = [field('Chain role',role), element('small','Optional CDR ranges use the structure’s own residue numbers, including insertion codes. Both endpoints are included.'),row]
    const ranges = [1,2,3].map(i=>{
      const name = 'CDR'+i, old = info.cdrs?.find(item=>item.name===name)
      const start = input('start'+i,'',6), end=input('end'+i,'',6)
      start.value=old?.start ?? ''
      end.value=old?.end ?? ''
      start.setAttribute('aria-label',name+' start')
      end.setAttribute('aria-label',name+' end')
      const line = element('div',null,'row')
      line.append(element('b',name),start,end)
      fields.push(line)
      return {name,start,end}
    })
    showDialog('Annotate chain '+chainName(chain),'Apply',fields,()=>{
      const cdrs = []
      let previous = -1
      for (const entry of ranges) {
        const name=entry.name,start=entry.start.value.trim().toUpperCase(),end=entry.end.value.trim().toUpperCase()
        if (!start && !end) continue
        if (!start || !end) throw Error('Complete both endpoints for '+name+'.')
        const first=keys.indexOf(start), last=keys.indexOf(end)
        if (first<0 || last<0) throw Error('Check the residue numbers in '+name+' against chain '+chainName(chain)+'.')
        if (first!==keys.lastIndexOf(start) || last!==keys.lastIndexOf(end)) throw Error('Ambiguous residue numbers in '+name+'.')
        if (last<first || first<=previous) throw Error('CDR ranges must be ordered and cannot overlap.')
        previous=last
        cdrs.push({name,start,end})
      }
      return ['annotate',{chain,role:role.value,cdrs}]
    },chain)
  }


  // Keep revision summaries readable for older files without a saved description.
  // Advance just the displayed names, leaving actual replay to the controller.
  function revisionLabel(edit,names) {
    const r=state.doc.original.model.residues[edit.ri]
    const previous=names.get(edit.ri) || r?.name
    const site=r?chainName(r.chain)+' '+previous+' '+code(r)+' · ':''
    const next=AA[edit.letter]?.toUpperCase()
    if (edit.action==='mutate' && next) names.set(edit.ri,next)
    if (typeof edit.summary==='string' && edit.summary.trim()) return edit.summary
    const angle=Number.isFinite(edit.degrees)?edit.degrees.toFixed(1)+'°':''
    switch (edit.action) {
      case 'mutate': return site+'Change to '+(next || edit.letter)+' · rotamer '+((edit.rotamer??0)+1)
      case 'annotate': return 'Chain '+chainName(edit.chain)+' · '+edit.role+
        (edit.cdrs?.length?' · '+edit.cdrs.map(c=>c.name+' '+c.start+'–'+c.end).join(', '):'')
      case 'torsion': return site+'Set '+(edit.kind==='phi'?'φ':'ψ')+' to '+angle
      case 'chi1': return site+'Set χ₁ to '+angle
      case 'pack': return site+'Pack side chain'+(edit.minimize?' and minimize torsion':'')
      case 'loopPrediction': return edit.summary || 'Predicted loop · model '+edit.rank
      default: return site+String(edit.action || 'Edit').replace(/([a-z])([A-Z])/g,'$1 $2')
    }
  }
  function showFindings() {
    const {issues,truncated,complete,counts,total}=reviews.get(model)
    const level=$('level').value
    const list=issues.filter(issue=>level==='all' || issue.level===level)
    const pane=$('issues')
    pane.replaceChildren()
    const description=['error','warning','info'].map(key=>count(counts[key])+' '+({
      error:counts[key]===1?'error':'errors',warning:counts[key]===1?'warning':'warnings',info:'info'
    })[key]).join('   ·   ')
    $('issueCount').textContent=description+(!complete?' · Partial scan':'')
    for (const issue of list) {
      const b=button('issue',null,null,issue.ri,'Select and focus this residue')
      b.disabled=!model.residues[issue.ri]
      b.append(element('b',issue.level,issue.level),element('span',issue.message),icon('focus',15))
      pane.append(b)
    }
    if (!total) pane.append(element('p','No findings from these geometry checks. Review the limitations before using the structure.'))
    if (truncated) pane.append(element('p','Showing '+count(list.length)+' of '+count(level==='all'?total:counts[level])+
      ' findings. The on-screen list prioritizes errors and warnings.'))
    pane.scrollTop=0
  }
  $('level').onchange=showFindings
  function review() {
    if (!state?.doc) return
    try {
      if (!reviews.has(model)) reviews.set(model,analyzeStructure(model))
    } catch (err) { return toast(err.message,true) }
    const {notes,counts}=reviews.get(model)
    const {doc}=state
    $('reviewName').textContent=doc.name
    $('level').replaceChildren(new Option('All findings','all'))
    for (const [key,title] of [['error','Errors'],['warning','Warnings'],['info','Info']])
      if (counts[key]) $('level').add(new Option(title,key))
    $('qualityNotes').open=false
    $('qualityNotes').querySelector('ul').replaceChildren(...notes.map(note=>element('li',note)))
    showFindings()
    const pane=$('revisions'), names=new Map()
    pane.replaceChildren()
    $('revisionCount').textContent='Revision '+doc.cursor+' of '+doc.history.length
    const labels=['Original structure',...doc.history.map(edit=>revisionLabel(edit,names))]
    labels.forEach((label,index)=>{
      const current=index===doc.cursor
      const b=button('revision',null,null,index,current?'Current revision':'Go to revision '+index)
      b.append(element('b',String(index)),element('span',label))
      if (current) {
        b.setAttribute('aria-current','step')
        b.append(element('small','Current'))
      }
      pane.append(b)
    })
    panel.open($('reviewDialog'),{title:'Structure review',scope:d=>d.name+' · r'+d.cursor+' · Whole entry'})
  }

  function renderTabs() {
    const key = JSON.stringify([state.active,state.tabs])
    if (key===tabKey) return
    tabKey=key
    const tabs=$('tabs')
    tabs.replaceChildren()
    state.tabs.forEach((tab,index)=>{
      const activeTab=index===state.active
      const wrapper=element('div',null,'project'+(activeTab?' active':''))
      const b=button('tab',null,'inspect',index,tab.name+(tab.dirty?' • Unsaved changes':''))
      b.setAttribute('role','tab')
      b.setAttribute('aria-selected',String(activeTab))
      b.append(element('span',tab.name))
      if (tab.dirty) b.append(element('i',null,'dirty'))
      wrapper.append(b,button('close',null,'x',index,'Close '+tab.name))
      wrapper.draggable=true
      wrapper.addEventListener('dragstart',e=>{
        e.dataTransfer.setData('application/x-studio-project',String(index))
        e.dataTransfer.effectAllowed='move'
      })
      wrapper.addEventListener('dragover',e=>{
        if (!e.dataTransfer.types.includes('application/x-studio-project')) return
        e.preventDefault()
        wrapper.classList.add('drop')
      })
      wrapper.addEventListener('dragleave',()=>wrapper.classList.remove('drop'))
      wrapper.addEventListener('drop',e=>{
        wrapper.classList.remove('drop')
        const data=e.dataTransfer.getData('application/x-studio-project')
        if (!data) return
        e.preventDefault()
        if (+data!==index) send('move',{from:+data,to:index})
      })
      tabs.append(wrapper)
    })
    tabs.children[state.active]?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  $('tabs').addEventListener('wheel',e=>{ if (e.deltaY) $('tabs').scrollLeft+=e.deltaY })
  function roleOf(chain) {
    return state.doc.roles?.[chain] || {role:'Protein',cdrs:[]}
  }
  function chainCaption(id) {
    const {name}=chainInfo(state.doc,id)
    return 'Chain '+chainName(id)+(name?' · '+name:'')
  }
  const chainRows=new Map()
  let rowDoc,rowModel,chainEdit
  function finishRename(editor,focus=true) {
    if(!editor || chainEdit!==editor)return
    chainEdit=null
    editor.form.remove()
    editor.pen.setAttribute('aria-expanded','false')
    editor.pen.removeAttribute('aria-controls')
    if(focus&&editor.pen.isConnected)editor.pen.focus()
  }
  function startRename(id,row,pen) {
    if(chainEdit?.pen===pen)return finishRename(chainEdit)
    finishRename(chainEdit,false)
    const doc=state.doc,source=doc.model
    if(doc.preview)return toast('Finish the preview before renaming a chain.',true)
    const {custom,deposited:sourceName,role}=chainInfo(doc,id)
    const preferSource=getShowDepositedNames(),deposited=preferSource?sourceName:''
    const form=element('form')
    form.id='chainNameEditor'
    const editor=chainEdit={id,custom,pen,form,preferSource}
    const value=input('chainNameInput',deposited||role||'Display name',100)
    value.value=custom||(deposited.length<=value.maxLength?deposited:'')
    const label=element('label','Name for chain '+chainName(id))
    label.htmlFor=value.id
    const original=element('p',deposited?'PDB · '+deposited:'Default · '+role)
    original.id='chainNameSource'
    original.title=original.textContent
    const hint=element('p','Only the display name changes. Clear to reset.')
    hint.id='chainNameHint'
    value.setAttribute('aria-describedby',original.id+' '+hint.id)
    const actions=element('div',null,'chainNameActions')
    const control=(key,caption)=>{
      const b=element('button',caption)
      b.id='chainName'+key
      b.type='button'
      return b
    }
    const save=control('Save','Save'),reset=control('Reset','Reset'),cancel=control('Cancel','Cancel')
    save.type='submit'
    save.className='primary'
    reset.disabled=!custom
    reset.title=deposited?'Restore the deposited name':'Restore the default name'
    actions.append(reset,cancel,save)
    form.append(label,value,original,hint,actions)
    pen.setAttribute('aria-expanded','true')
    pen.setAttribute('aria-controls',form.id)
    row.after(form)
    const current=()=>chainEdit===editor&&doc===state.doc&&doc.model===source&&getShowDepositedNames()===preferSource&&
      !doc.preview&&chainInfo(doc,id).custom===custom
    const commit=async name=>{
      if(!current()||editor.busy)return
      if(name===deposited||(!deposited&&name===role))name=''
      if(name===custom)return finishRename(editor)
      editor.busy=value.disabled=save.disabled=reset.disabled=cancel.disabled=true
      const changed=await send('renameChains',{changes:[{chain:id,name}]})
      if(chainEdit!==editor)return
      if(changed||!current())return finishRename(editor)
      editor.busy=value.disabled=save.disabled=cancel.disabled=false
      reset.disabled=!custom
      hint.textContent='The name could not be saved. Check the entry and try again.'
      hint.setAttribute('role','alert')
      value.focus()
    }
    form.onsubmit=event=>{
      event.preventDefault()
      commit(value.value.replace(/\s+/g,' ').trim())
    }
    form.onkeydown=event=>{
      if(event.isComposing||event.key!=='Escape')return
      event.preventDefault()
      event.stopPropagation()
      if(!editor.busy)finishRename(editor)
    }
    reset.onclick=()=>commit('')
    cancel.onclick=()=>finishRename(editor)
    value.focus({preventScroll:true})
    value.select()
    form.scrollIntoView({block:'nearest'})
  }
  function makeChainRow(id,info) {
    const row=element('div',null,'chain')
    row.dataset.chainId=id
    const select=button(info.polymer.length?'chain':'select',null,null,info.polymer.length?id:info.all[0])
    select.className='chainPick'
    const role=element('span',null,'chainRole'),name=element('span',null,'name')
    select.append(swatch(state.chainColors[id]),element('b',chainName(id)),role,
      element('small',count(info.polymer.length || info.all.length)),name)
    const pen=element('button')
    pen.type='button'
    pen.dataset.renameChain=id
    pen.title='Rename chain '+chainName(id)+' (F2)'
    pen.setAttribute('aria-label','Rename chain '+chainName(id))
    pen.setAttribute('aria-expanded','false')
    pen.setAttribute('aria-keyshortcuts','F2')
    pen.append(icon('edit',15))
    pen.onclick=()=>startRename(id,row,pen)
    row.onkeydown=e=>{
      if(e.key==='F2'&&!e.isComposing&&!e.repeat){
        e.preventDefault()
        pen.click()
      }
    }
    const hide=button('hide',null,null,id)
    row.append(select,pen,hide)
    $('chains').append(row)
    const nodes={row,select,role,name,pen,hide}
    chainRows.set(id,nodes)
    return nodes
  }
  function loadChains() {
    const scope=$('scope'), previous=scope.value
    chains=new Map()
    model.residues.forEach((res,index)=>{
      if (!chains.has(res.chain)) chains.set(res.chain,{polymer:[],ranges:[],all:[]})
      const info=chains.get(res.chain)
      info.all.push(index)
      if (!res.hetero) info.polymer.push(index)
    })
    scope.replaceChildren(new Option('All chains','*'))
    for (const [id,info] of chains) {
      if (!info.polymer.length) continue
      scope.add(new Option(chainCaption(id),id))
      const keys=info.polymer.map(ri=>code(model.residues[ri]))
      for (const {start,end,name} of roleOf(id).cdrs || []) {
        const first=keys.indexOf(String(start)), last=keys.indexOf(String(end))
        if (first<0 || last<first) continue
        info.ranges.push({name,start,end,indices:info.polymer.slice(first,last+1)})
      }
    }
    if (active===state.active && chains.get(previous)?.polymer.length) scope.value=previous
    $('chainCount').textContent=count(chains.size)
    buildStrip()
  }
  function updateChains(selected) {
    const pane=$('chains')
    const oldScroll=pane.scrollTop
    // Keep the editor DOM and caret during selection, visibility and camera
    // changes. Never overwrite a new name supplied by another controller.
    if(rowDoc!==state.doc||rowModel!==model) {
      finishRename(chainEdit,false)
      chainRows.clear()
      pane.replaceChildren()
      rowDoc=state.doc
      rowModel=model
    }else if(chainEdit&&(state.doc.preview||chainEdit.preferSource!==getShowDepositedNames()||chainInfo(state.doc,chainEdit.id).custom!==chainEdit.custom)){
      const remote=!chainEdit.busy&&chainInfo(state.doc,chainEdit.id).custom!==chainEdit.custom
      finishRename(chainEdit,chainEdit.busy||chainEdit.form.contains(document.activeElement))
      if(remote)toast('The chain name changed. Reopen Rename to use the latest name.')
    }
    currentChain=selected?.chain ?? chains.keys().next().value
    for (const [id,info] of chains) {
      const hidden=!!state.doc.options.hidden?.includes(id)
      const {row,select,role,name,pen,hide}=chainRows.get(id)||makeChainRow(id,info)
      const data=chainInfo(state.doc,id)
      row.classList.toggle('active',currentChain===id)
      row.classList.toggle('dimmed',hidden)
      role.textContent=data.role
      name.textContent=data.name
      name.hidden=!data.name||data.name===data.role
      select.title='Select chain '+chainName(id)+' · '+data.name+(name.hidden?'':' · '+data.role)
      select.setAttribute('aria-label',select.title)
      pen.disabled=!!state.doc.preview
      const title=(hidden?'Show':'Hide')+' chain '+chainName(id)
      if(hide.title!==title){
        hide.title=title
        hide.setAttribute('aria-label',title)
        hide.replaceChildren(icon(hidden?'hidden':'eye'))
      }
    }
    pane.scrollTop=oldScroll
    const info=chains.get(currentChain)
    const roles=$('roles')
    roles.hidden=!info?.polymer.length
    roles.replaceChildren()
    if (roles.hidden) return
    const top=element('div',null,'row')
    top.append(element('h4','Chain '+chainName(currentChain)),button('annotate','Annotate',null,currentChain,'Set chain role and CDR ranges'))
    roles.append(top)
    if (!info.ranges.length) {
      const role=roleOf(currentChain).role
      roles.append(element('small',['Heavy','Light'].includes(role)?role+' · No CDRs marked':role))
    } else for (const range of info.ranges) {
      const b=button('select',null,null,range.indices[0],'Select first residue of '+range.name)
      b.append(element('span',range.name),element('span',range.start+' – '+range.end))
      b.className='range'+(range.indices.includes(state.doc.options.selected)?' active':'')
      const line=element('div',null,'loopShortcut')
      const predict=button('loops','Predict',null,range.indices[0],'Predict backbone conformations for '+chainName(currentChain)+' '+range.name)
      if(roleOf(currentChain).numberingStale){
        predict.disabled=true
        predict.title='Repeat numbering after sequence changes or select a range manually in Tools.'
      }
      predict.setAttribute('aria-label',predict.title)
      line.append(b,predict)
      roles.append(line)
    }
  }
  function showSequence(open) {
    $('strip').hidden=!open
    action('sequence').setAttribute('aria-expanded',String(open))
    if (open) reveal(state.doc.options.selected)
  }
  function reveal(index) {
    const b=residueButtons.get(index), strip=$('strip')
    if (!b || strip.hidden) return
    const x=b.getBoundingClientRect().left-strip.getBoundingClientRect().left
    if (x<38 || x>strip.clientWidth-24) strip.scrollLeft += x-strip.clientWidth/2
  }
  function buildStrip() {
    const pane=$('strip'), scroll=pane.scrollLeft, scope=$('scope').value
    const fragment=document.createDocumentFragment()
    residueButtons=new Map()
    rows=[]
    for (const [chain,info] of chains) {
      if (!info.polymer.length || (scope!=='*' && scope!==chain)) continue
      const color=state.chainColors[chain] || '#638794'
      const label=element('span',chainName(chain),'key')
      label.title=chainCaption(chain)
      label.style.setProperty('--chain-color',color)
      fragment.append(label)
      const cdr=new Map()
      for (const range of info.ranges) for (const ri of range.indices) cdr.set(ri,range.name)
      let row
      for (const ri of info.polymer) {
        const res=model.residues[ri], letter=res.letter || 'X'
        if (!row || row.segment!==res.segment) {
          row={chain,segment:res.segment,indices:[],letters:''}
          rows.push(row)
        }
        row.indices.push(ri)
        row.letters+=letter
        const title=chainName(chain)+' · '+short(res)+(cdr.has(ri)?' · '+cdr.get(ri):'')+' · '+label.title+' · Ctrl-click to toggle · Shift-click for range'
        const b=button('select',null,null,ri,title)
        b.style.setProperty('--chain-color',color)
        b.classList.toggle('inRange',cdr.has(ri))
        const marker=row.indices.length===1 || (res.number%5===0 && !res.icode && row.indices.length>2)
        b.append(element('small',marker?code(res):''),element('b',letter))
        residueButtons.set(ri,b)
        fragment.append(b)
      }
    }
    if (!residueButtons.size) fragment.append(element('small','No polymer sequence in this structure.'))
    pane.replaceChildren(fragment)
    pane.scrollLeft=scroll
    $('length').textContent=count(residueButtons.size)+' residues'
    runSearch(false)
  }
  function selectMatch(step=0) {
    if (!matches.length) return
    cursor=(cursor+step+matches.length)%matches.length
    $('results').textContent=(cursor+1)+' / '+matches.length
    const ri=matches[cursor]
    reveal(ri)
    send('select',ri)
  }
  function runSearch(jump) {
    for (const b of $('strip').querySelectorAll('.match')) b.classList.remove('match')
    const raw=$('query').value.toUpperCase().replace(/\s/g,'')
    const [target,term]=raw.includes(':') ? raw.split(':') : [null,raw]
    matches=[]
    cursor=0
    if (term) for (const row of rows) {
      if (target!==null && target!==row.chain.toUpperCase()) continue
      if (/^-?\d+[A-Z]?$/.test(term)) {
        for (const ri of row.indices) {
          if (code(model.residues[ri]).toUpperCase()!==term) continue
          matches.push(ri)
          residueButtons.get(ri).classList.add('match')
        }
      } else {
        // Overlapping occurrences share highlights. Keep one index per hit.
        let painted=0
        for (let i=row.letters.indexOf(term);i>=0;i=row.letters.indexOf(term,i+1)) {
          matches.push(row.indices[i])
          for (let j=Math.max(i,painted);j<i+term.length;j++)
            residueButtons.get(row.indices[j]).classList.add('match')
          painted=i+term.length
        }
      }
    }
    action('next').disabled=action('previous').disabled=!matches.length
    $('results').textContent=raw?(matches.length?'1 / '+matches.length:'No hits'):''
    if (jump) selectMatch()
  }
  $('query').addEventListener('input',()=>{ showSequence(true); runSearch(true) })
  $('query').addEventListener('keydown',e=>{
    if (e.key==='Enter') {e.preventDefault();selectMatch(e.shiftKey?-1:1)}
  })
  $('scope').addEventListener('change',()=>{
    showSequence(true)
    buildStrip()
    updateSequence(true)
  })
  $('strip').addEventListener('wheel',e=>{
    if (!e.deltaY || e.ctrlKey) return
    e.preventDefault()
    $('strip').scrollLeft+=e.deltaY
  },{passive:false})
  $('strip').addEventListener('keydown',e=>{
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return
    const at=Array.from(residueButtons.keys()), next=at[at.indexOf(state.doc.options.selected)+(e.key==='ArrowRight'?1:-1)]
    if (next!=null) {
      e.preventDefault()
      if(e.shiftKey)send('extend',{ri:next,range:true})
      else send('select',next)
      residueButtons.get(next)?.focus({preventScroll:true})
    }
  })
  function updateSequence(scroll) {
    const ri=state.doc.options.selected
    for(const el of $('strip').querySelectorAll('.marked')) {
      el.classList.remove('marked')
      el.removeAttribute('aria-pressed')
    }
    for(const index of state.doc.options.marked) {
      const el=residueButtons.get(index)
      if(!el)continue
      el.classList.add('marked')
      el.setAttribute('aria-pressed','true')
    }
    const last=$('strip').querySelector('.selected')
    last?.classList.remove('selected')
    last?.removeAttribute('aria-current')
    const b=residueButtons.get(ri)
    b?.classList.add('selected')
    b?.setAttribute('aria-current','true')
    if (scroll) reveal(ri)
  }
  function showAngle() {
    const value=state.angles?.[$('kind').value]
    const missing=!Number.isFinite(value)
    $('degrees').value=missing?'':value.toFixed(1)
    $('degrees').disabled=$('torsion').querySelector('button').disabled=missing
    $('degrees').placeholder=missing?'N/A':''
    $('torsion').title=missing?'Angle unavailable at this residue':'Set backbone angle in degrees'
  }
  function showChi1(refresh) {
    const angle=state.chi1
    const missing=!Number.isFinite(angle), preview=!!state.doc.preview
    $('chi1Reading').textContent='χ₁ '+(missing?'—':angle.toFixed(1)+'°')
    const input=$('chi1Degrees')
    if (refresh || missing) input.value=missing?'':angle.toFixed(1)
    input.placeholder=missing?'N/A':''
    input.disabled=$('minimize').disabled=action('pack').disabled=
      $('chi1Form').querySelector('button[type=submit]').disabled=missing || preview
    $('packNote').textContent=preview?'Apply the mutation or exit Preview before packing.':
      missing?'No editable χ₁ angle for this residue.':
      'Only the selected residue moves. The soft overlap score measures geometry in Å², not energy.'
  }
  function mutationSelection() {
    return {letter:$('letter').value,rotamer:+$('rotamer').value}
  }
  function updateRotamer() {
    const fixed=['A','G','P'].includes($('letter').value)
    const select=$('rotamer')
    select.disabled=fixed
    if (fixed) select.value='0'
    select.options[0].textContent=fixed?'Fixed template':'1 · −60°'
  }
  function updatePreview() {
    const preview=state.doc.preview
    pressed('preview',!!preview)
    action('preview').title=preview?'Exit preview without applying':'Preview the substitution before applying'
    $('previewInfo').hidden=!preview
    if (!preview) return
    const n=state.clashCount
    $('closePairs').classList.toggle('warning',n>0)
    $('closePairs').textContent=AA[preview.letter]+' preview · '+count(n)+' close pair'+(n===1?'':'s')
  }
  function showInspector(refresh) {
    const {options}=state.doc, res=model.residues[options.selected]
    const identity=$('identity')
    identity.replaceChildren()
    pressed('inspect',mode==='inspect')
    pressed('edit',mode==='edit')
    $('analysis').hidden=mode!=='inspect' || !res
    $('editor').hidden=mode!=='edit' || !res || res.hetero
    if (!res) {
      identity.append(element('h3','Select a residue'),element('p','Click the model or a letter in the sequence to '+(mode==='edit'?'edit the residue.':'inspect its atoms and contacts.')))
      return
    }
    const head=element('div',null,'row')
    head.append(swatch(state.chainColors[res.chain]),element('h3',short(res)),button('select',null,'x',-1,'Clear selection'))
    const info=['Chain '+chainName(res.chain),res.hetero?'Hetero':roleOf(res.chain).role]
    const region=chains.get(res.chain)?.ranges.find(item=>item.indices.includes(options.selected))
    if (region) info.push(region.name)
    if (!res.hetero) info.push(({sheet:'Sheet',helix:'Helix',coil:'Coil'})[res.ss] || 'Coil')
    identity.append(head,element('p',info.join(' · ')))
    const chain=chainInfo(state.doc,res.chain)
    if(chain.name&&chain.name!==chain.role){
      const caption=element('p',chain.name,'identityChainName')
      caption.title=chain.name
      identity.append(caption)
    }
    if (!res.hetero) {
      const role=roleOf(res.chain)
      const index=role.positions?chains.get(res.chain)?.polymer.indexOf(options.selected):-1
      const p=role.positions?.find(item=>item.index===index)
      if(p) {
        const labels=['IMGT '+p.imgt,p.kabat&&'Kabat '+p.kabat,p.chothia&&'Chothia '+p.chothia]
        const line=element('p',labels.filter(Boolean).join(' · '),'numberedSite')
        line.title='ANARCII '+role.version+' · '+p.region
        identity.append(line)
      } else if(role.numberingStale) {
        identity.append(element('p','Sequence changed. Run numbering again to verify the previous loop ranges.','staleSite'))
      }
    }
    const atom=model.atoms[options.atom]
    if (atom && atom.ri===options.selected) {
      const record=element('code',atom.name+'  ·  '+[atom.x,atom.y,atom.z].map(n=>n.toFixed(1)).join(', ')+' Å')
      record.title='Atom '+atom.serial+' · X, Y, Z coordinates (Å)'
      identity.append(record)
    }
    if (mode==='edit') {
      if (res.hetero) identity.append(element('p','Select a standard amino acid to edit.'))
      if (refresh && !state.doc.preview) {
        $('letter').value=res.letter in AA ? res.letter : 'A'
        $('rotamer').value=String(res.rotamer ?? 0)
        $('kind').value=Number.isFinite(state.angles?.phi)?'phi':'psi'
        showAngle()
      }
      if (state.doc.preview) {
        $('letter').value=state.doc.preview.letter
        $('rotamer').value=String(state.doc.preview.rotamer)
      }
      updateRotamer()
      updatePreview()
      showChi1(refresh)
      return
    }
    const geometry=$('geometry')
    geometry.hidden=!!res.hetero
    const angles=element('div',null,'row')
    for (const [kind,label] of [['phi','φ Phi'],['psi','ψ Psi'],['omega','ω Omega']]) {
      const val=state.angles?.[kind], entry=element('div',null,'angle')
      entry.append(element('small',label),Number.isFinite(val)?val.toFixed(1)+'°':'—')
      angles.append(entry)
    }
    geometry.replaceChildren(element('h4','Backbone angles'),angles)
    const contacts=state.contacts || [], pane=$('neighbors')
    const title=section('Contacts ≤ 4 Å',count(contacts.length))
    title.title='Closest heavy atom pair for each visible neighboring residue within 4 Å'
    pane.replaceChildren(title)
    if (!contacts.length) pane.append(element('p','No nearby residues found.','note'))
    for (const {ri,distance,atomA,atomB} of contacts) {
      const other=model.residues[ri]
      if (!other) continue
      const a=model.atoms[atomA]?.name || atomA, b=model.atoms[atomB]?.name || atomB
      const label=element('span')
      label.append(swatch(state.chainColors[other.chain]),chainName(other.chain)+' '+short(other))
      const item=button('select',null,null,ri,'Select '+chainName(other.chain)+' '+short(other)+' · '+a+' to '+b+' · '+distance.toFixed(2)+' Å')
      item.className='contact'
      item.append(label,element('span',a+'–'+b,'pair'),element('span',distance.toFixed(2)+' Å','distance'))
      pane.append(item)
    }
  }
  $('kind').onchange=showAngle
  $('chi1Form').onsubmit=e=>{
    e.preventDefault()
    send('chi1',{degrees:+$('chi1Degrees').value})
  }
  $('letter').onchange=$('rotamer').onchange=()=>{
    updateRotamer()
    if (state.doc.preview) send('preview',mutationSelection())
  }
  $('mutation').onsubmit=e=>{
    e.preventDefault()
    send('mutate',mutationSelection())
  }
  $('torsion').onsubmit=e=>{
    e.preventDefault()
    send('torsion',{kind:$('kind').value,degrees:+$('degrees').value})
  }


  function render(next) {
    state=next
    panel.update()
    const {doc,chainColors}=state
    const {options,roles}=doc
    const key=JSON.stringify([roles,chainColors,doc.chainNames,getShowDepositedNames()])
    if(doc.preview)mode='edit'
    const switched=state.active!==active
    const rebuild=switched || model!==doc.model || key!==roleKey
    const moved=switched || options.selected!==lastSelected
    if(moved&&panel.isOpen($('reviewDialog'))){
      const flagged=$('issues').querySelector('[aria-current]')
      if(flagged&&+flagged.dataset.value!==options.selected)flagged.removeAttribute('aria-current')
    }
    model=doc.model
    roleKey=key
    if (switched) {
      closeBookmarks()
      $('selectionName').value=$('viewName').value=''
      $('query').value=''
      $('scope').value='*'
      $('strip').scrollLeft=0
      $('inspector').querySelector('.scroller').scrollTop=0
      hover('')
    }
    $('loading').hidden=true
    renderTabs()
    action('undo').disabled=!state.undo
    action('redo').disabled=!state.redo
    action('compare').disabled=!state.canCompare
    action('review').disabled=!!doc.preview
    action('review').title=doc.preview?'Apply or exit Preview to review changes':'Check geometry and review revisions'
    pressed('compare',doc.compare)
    pressed('interfaceView',doc.interfaceView)
    pressed('measure',doc.measuring)
    action('interfaceView').disabled=state.interfaceCount===0 && !doc.interfaceView
    action('interfaceView').title=action('interfaceView').disabled?'No interchain contacts within 4 Å':'Highlight interchain contacts within 4 Å'+(state.interfaceCount!=null?' · '+state.interfaceCount+' residue pairs':'')
    action('focus').disabled=!model.residues[options.selected]
    action('focus').title=options.marked.length?'Frame all visible selected sites (F)':'Center on selection (F)'
    action('isolate').disabled=!options.pocket && !model.residues[options.selected]
    action('isolate').textContent=options.pocket?'Show all':'Isolate'
    action('isolate').title=options.pocket?'Restore the previous view':'Show nearby residues and ligands as sticks'
    pressed('isolate',!!options.pocket)
    $('radius').value=String(options.radius??5)
    const selected=model.residues[options.selected]
    $('modelName').textContent=doc.name
    $('description').textContent=doc.description || ''
    $('source').textContent=doc.source || ''
    $('source').title=doc.source || ''
    if (rebuild) {
      const warnings=model.warnings || []
      $('warnings').hidden=!warnings.length
      $('warnings').querySelector('summary').textContent=count(warnings.length)+' import warning'+(warnings.length===1?'':'s')
      $('warnings').querySelector('ul').replaceChildren(...warnings.map(warning=>element('li',warning)))
      loadChains()
    }
    if (moved && selected && !selected.hetero && !residueButtons.has(options.selected)) {
      $('scope').value='*'
      buildStrip()
    }
    updateChains(selected)
    showInspector(moved || rebuild)
    syncTools()
    updateSequence(moved || rebuild)
    drawBookmarks()
    for (const id of ['ligands','water']) $(id).checked=!!options[id]
    for (const id of ['style','color','speed']) $(id).value=options[id] ?? 1
    pressed('orbit',options.mode==='orbit')
    pressed('fly',options.mode==='fly')
    $('flight').hidden=options.mode!=='fly'
    $('rate').textContent=$('speed').value+'×'
    $('measurement').hidden=!doc.measuring && !state.measurement
    $('measurement').textContent=state.measurement || 'Pick 2–4 atoms for distance, angle or torsion.'
    $('status').textContent=state.status || 'Ready'
    $('status').title=$('status').textContent
    $('selected').textContent=state.selectionText || ''
    $('counts').textContent=(doc.interfaceView && state.interfaceCount!=null?count(state.interfaceCount)+' interface pairs   ·   ':'')+
      count(chains.size)+' chain'+(chains.size===1?'':'s')+'   ·   '+count(model.atoms.length)+' atoms'
    lastSelected=options.selected
    active=state.active
  }
  document.addEventListener('click',event=>{
    const b=event.target.closest('button')
    if (!b || b.disabled) return
    const owner=b.closest('dialog')
    if (owner && owner!==dialog && owner!==$('reviewDialog') && owner.id!=='wpExpanded') return
    if (b.dataset.menu) return openMenu(b)
    if (!b.dataset.action) return
    closeMenu()
    const {action:name,value}=b.dataset
    switch (name) {
      case 'queue':return queue.show()
      case 'new': return newPeptide()
      case 'fetch': return send('fetch')
      case 'annotate': return annotation(value)
      case 'cancel':
        discardDraft?.()
        return panel.close(dialog)
      case 'review': return review()
      case 'closeReview': return panel.close($('reviewDialog'))
      case 'repair':
        panel.close($('reviewDialog'),{focus:false})
        return send('repair')
      case 'issue':
        if($('wpExpanded').open)panel.close($('reviewDialog'),{focus:false})
        else {
          $('reviewDialog').querySelector('[data-action=issue][aria-current]')?.removeAttribute('aria-current')
          b.setAttribute('aria-current','true')
        }
        send('select',+value)
        return send('focus')
      case 'revision':
        panel.close($('reviewDialog'),{focus:false})
        return send('revision',+value)
      case 'qualityCSV': case 'changesCSV':
        if($('wpExpanded').open)panel.close($('reviewDialog'),{focus:false})
        return send(name)
      case 'pack': return send('pack',{minimize:$('minimize').checked})
      case 'bookmarks': return showBookmarks()
      case 'closeBookmarks': return closeBookmarks(true)
      case 'saveSelection': case 'saveView': return addBookmark(name)
      case 'selectPocket':
        return send(name).then(chosen=>{
          if(!chosen)return
          bookmarkStatus('Selection captures the sites visible now. Edits target the center.')
          $('selectionName').focus()
        })
      case 'recallSelection': case 'recallView':
        closeBookmarks(true)
        return send(name,+value)
      case 'deleteSelection': case 'deleteView':
        return send(name,+value).then(removed=>{
          if(!removed)return
          bookmarkStatus('Removed from this project.')
          $(name==='deleteView'?'viewName':'selectionName').focus()
        })
      case 'select':
        if(+value>=0&&(event.metaKey||event.ctrlKey||event.shiftKey))return send('extend',{ri:+value,range:event.shiftKey})
        return send(name,+value)
      case 'close': case 'tab': return send(name,+value)
      case 'measure': return send(name,!state.doc.measuring)
      case 'preview': return send('preview',state.doc.preview?null:mutationSelection())
      case 'compare': case 'interfaceView': return send(name,!state.doc[name])
      case 'orbit': case 'fly':
        send('options',{mode:name})
        return viewport.focus()
      case 'left': case 'right':return changeSide(name)
      case 'inspect': case 'edit':
        panel.showInspector()
        if (mode===name) return
        mode=name
        syncTools()
        $('inspector').querySelector('.scroller').scrollTop=0
        if (mode==='inspect' && state.doc.preview) return send('preview',null)
        return showInspector(true)
      case 'sequence': return showSequence($('strip').hidden)
      case 'next': return selectMatch(1)
      case 'previous': return selectMatch(-1)
      default: return send(name,value)
    }
  })
  for(let i=2;i<=15;i++) $('radius').add(new Option(i+' Å',String(i)))
  $('radius').onchange=()=>send('radius',Number($('radius').value))
  for (const id of ['style','color','ligands','water']) {
    const control=$(id)
    control.addEventListener('change',()=>{
      send('options',{[id]:control.type==='checkbox'?control.checked:control.value})
      viewport.focus()
    })
  }
  $('speed').addEventListener('input',()=>send('options',{speed:+$('speed').value}))
  const commands=options=>mountCommands({...options,menus,closeMenu,send,review,newPeptide,queue,sidebar:grid.commands,activateTool})
  return {render,hover,toast,commands,menus,panel,linkTools}
}
