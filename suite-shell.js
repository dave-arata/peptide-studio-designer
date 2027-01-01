// The shell only presents and routes actions. Designer and the CAD registry
// remain the owners of the current model, undo history and tool eligibility.
import {commandRows,scopeLabel,unavailable} from './workspace-tools.js'
import {helpForCommand,commandHelpBody} from './menu-help.js'

const names={file:'File',edit:'Edit',prepare:'Prepare',predict:'Predict',compare:'Compare',run:'Run',examples:'Examples & validation',other:'Other tools'}
const captions={
  inspect:'Inspect',shell5:'Neighbors · 5 Å',edit:'Design',contacts5:'Contacts · 5 Å',
  boltzReview:'Predict complex',series:'Compare compounds',focus:'Focus',saveSelection:'Save selection',
  variantBatch:'Variants',fit:'Fit model',review:'Review',prepare:'Prepare complex',measure:'Measure',
  loops:'Loop models',conformation:'Conformation',isolate:'Show all',chemEditor:'Edit ligand'
}
const fileGroups=[
  ['Open and create','open openWorkspace molecules new newMolecule peptideFormats duplicate'],
  ['Save','save saveAs saveWorkspace'],
  ['Export','export cifReview interface image'],
  ['Workspace','project-table investigator observation preferences roadmap']
]
const ordered={
  file:fileGroups.map(([,ids])=>ids).join(' '),
  prepare:'inspectStructure prepareCopy prepare repair peptideReview stateReview conformers chemAlerts',
  edit:'workbench scaffold variantBatch templates peptideTools chemEditor reactionReview fragments combinations variations numbering fab antibodyLibrary layers',
  predict:'boltzReview docking partner pockets loops pairReview',
  compare:'compare review interfaceView correspondence proteinPanel series assaySeries poseCompare comparisonStudio motionStudio featureTrack residuePlots',
  run:'scheduler campaigns queue relax'
}
const glyphs={
  inspectStructure:'inspect',shell5:'focus',contacts5:'focus',edit:'edit',chemEditor:'edit',
  boltzReview:'peptide',series:'compare',focus:'focus',saveSelection:'bookmark',variantBatch:'duplicate',
  fit:'fit',review:'review',prepare:'inspect',measure:'ruler',loops:'ribbon',isolate:'eye'
}
export function scopeInfo(doc,ctx){
  const {selected,marked=[]}=doc.options
  const r=doc.model.residues[selected],indices=marked.length?marked:r?[selected]:[]
  const chains=new Set(indices.map(i=>doc.model.residues[i]?.chain||'–'))
  const address=r?[(r.chain||'–'),r.name,String(r.number)+(r.icode||'')].join(' '):'Whole entry'
  return {
    title:scopeLabel(doc),name:doc.name,revision:'r'+doc.cursor,
    address,count:indices.length,chains:chains.size,kind:ctx.kind,
    water:!!r?.hetero&&/^(HOH|WAT|DOD|H2O)$/.test(r.name),
    pocket:!!doc.options.pocket
  }
}
export function suggestions(info,ctx){
  let ids
  if(info.count>1)ids=['focus','saveSelection','variantBatch']
  else if(!info.count)ids=['fit','review','prepare']
  else if(info.water)ids=['shell5','focus','measure']
  else if(info.kind==='ligand')ids=['contacts5','boltzReview','series']
  else if(info.kind==='antibody'&&ctx.recommended.includes('loops'))ids=['loops','shell5','edit']
  else ids=['inspect','shell5','edit']
  if(info.pocket)ids=['isolate',...ids.filter(k=>!['shell5','contacts5'].includes(k))]
  const available=new Map(ctx.tools.map(t=>[t.id,t]))
  // The Inspect switch shows one site's geometry. The separate inspectStructure
  // report in Prepare checks the entire entry and should not stand in for it.
  if(available.has('edit')){
    available.set('inspect',{id:'inspect',description:'Inspect atoms and contacts at '+info.address})
    available.set('edit',{...available.get('edit'),description:'Design a substitution or adjust angles at '+info.address})
  }
  return [...new Set([...ids,...ctx.recommended])].filter(k=>available.has(k)).slice(0,3).map(k=>({
    ...available.get(k),label:captions[k]||available.get(k).label
  }))
}
// Follow actual menu headings. Newly registered tools get the same grouping in
// the toolbar and command search, without adding a button per tool.
export function categoryGroups(registry,rows){
  const listed=new Map()
  let label=''
  for(const item of registry.toolsMenu){
    if(typeof item==='string')label=item
    else if(label&&Array.isArray(item))listed.set(item[0],label)
  }
  for(const row of registry.exportMenu||[])if(Array.isArray(row))listed.set(row[0],names.file)
  const groups=new Map()
  for(const row of rows){
    if(row.context||['undo','redo'].includes(row.id))continue
    const category=listed.get(row.id)||row.group
    if(!groups.has(category))groups.set(category,new Set())
    groups.get(category).add(row.id)
  }
  const order=Object.values(names)
  const rank=name=>order.includes(name)?order.indexOf(name):order.indexOf(names.other)
  return [...groups].sort(([a],[b])=>rank(a)-rank(b)).map(([label,ids],index)=>({
    key:Object.keys(names).find(k=>names[k]===label)||'category-'+index,label,ids
  }))
}
export function menuRows(group,rows,category=null){
  const ids=(ordered[group]||'').split(' ')
  const rank=r=>ids.includes(r.id)?ids.indexOf(r.id):ids.length
  return rows.filter(r=>category?category.ids.has(r.id):r.group===names[group]||ids.includes(r.id))
    .filter(r=>!['undo','redo'].includes(r.id)).sort((a,b)=>rank(a)-rank(b))
}
// Browse suggestions and search the archive with one Explorer. The new-tab
// menu still offers the shortcut which starts directly in the online archive.
export function projectRows(registry,ctx,d){
  const fileMenu=[...registry.fileMenu,...(registry.exportMenu||[])]
  const rows=commandRows({...registry,fileMenu},ctx,d)
  return rows.map(row=>row.id==='molecules'?{...row,label:'Browse PDB & peptide database'}:row)
}
const compact={examples:'Examples',other:'Other'}
const mini={prepare:'Prep',examples:'Tests'}

const $=id=>document.getElementById(id)
const qs=selector=>document.querySelector(selector)
export function indexResidues(model){
  const counts={polymer:0,hetero:0,water:0}
  const residues=model.residues.map((r,ri)=>{
    const kind=!r.hetero?'polymer':/^(HOH|WAT|DOD|H2O)$/.test(r.name)?'water':'hetero'
    const id=String(r.number)+(r.icode||'')
    counts[kind]++
    const address=(r.chain||'–')+':'+id
    return {ri,kind,address,name:r.name,atoms:r.atoms.length,text:[address,r.name].join(' ').toLowerCase()}
  })
  return {counts,residues}
}
export function findResidues(rows,kind,query){
  const words=query.toLowerCase().trim().split(/\s+/)
  return rows.filter(r=>(kind==='all'||r.kind===kind)&&words.every(word=>r.text.includes(word)))
}
function node(tag,text,cls){
  const e=document.createElement(tag)
  if(text!=null)e.textContent=text
  if(cls)e.className=cls
  return e
}
function glyph(type){
  return type&&qs('#suiteHeader [data-icon="'+type+'"]>svg, #scene [data-icon="'+type+'"]>svg, #inspector [data-icon="'+type+'"]>svg, #sequence [data-icon="'+type+'"]>svg')?.cloneNode(true)
}
function attachIcon(el,type){
  const icon=glyph(type)
  if(icon)el.prepend(icon)
}
const native=id=>qs('#suiteHeader [data-action="'+id+'"]')
function explain(id,d){
  const b=native(id),why=unavailable(id,d)
  if(why)return why
  if(b?.disabled)return id==='compare'?'No prior geometry to overlay.':b.title||'Unavailable on this entry.'
  return ''
}
// Inspect and Design have dedicated switches in the inspector grid.
export function stripItems(items){
  return items.filter(item=>item.id!=='inspect'&&item.id!=='edit')
}
export function mountSuiteShell({current,cad,act,report,menus,panel}){
  const header=$('suiteHeader'),bar=$('suiteBar'),tray=$('suiteActions'),next=$('suiteNext')
  const scope=$('suiteScope'),clear=$('suiteClear'),more=$('suiteContextMore')
  const registry=menus||{toolsMenu:[],fileMenu:[]}
  const categoryBar=$('suiteCategories')
  const categories=categoryGroups(registry,projectRows(registry,{tools:[],recommended:[]},current()))
  const categoryButtons=categories.map(({key,label},i)=>{
    const b=node('button')
    b.dataset.suiteMenu=key
    b.title=label
    b.tabIndex=i===0?0:-1
    b.setAttribute('aria-label',label)
    b.textContent=label
    categoryBar.append(b)
    return b
  })
  function markCategory(target){
    for(const b of categoryButtons)b.tabIndex=b===target?0:-1
  }
  const icons=new Map([...registry.toolsMenu,...registry.fileMenu].filter(Array.isArray).map(r=>[r[0],r[2]]))
  let prior=null,owner=null,key='',serial=0,collapsed=false,userOpened=false,buttons=[]
  let guide=null
  const invoke=fn=>Promise.resolve().then(fn).catch(report)
  const contents=node('section')
  contents.id='suiteContents'
  contents.hidden=true
  contents.setAttribute('aria-label','Select a site by address')
  $('identity').after(contents)
  // One finder serves the empty inspector and the explicit tool. Move the
  // live controls so picking a result preserves the query, page and focus.
  let finder=null
  const finding=()=>panel?.isOpen(contents)
  function openSites(){
    const d=current()
    if(!d||d.preview||cad.camera()||!panel)return false
    if(!panel.open(contents,{title:'Find site',expandable:false,onClose:()=>{
      const doc=current()
      contents.hidden=!doc||!!doc.preview||!!cad.camera()||doc.options.selected>=0||!!doc.options.marked?.length
    }}))return false
    listSites(d,false)
    finder.query.focus()
    finder.query.select()
    return true
  }
  function listSites(d,empty){
    const active=finding()
    if(active&&(d.preview||cad.camera()))panel.close(contents,{focus:false})
    contents.hidden=!empty&&!finding()
    if(contents.hidden)return
    if(finder?.valid()){
      finder.sync()
      return
    }
    const {model,cursor}=d
    const valid=()=>current()===d&&d.model===model&&d.cursor===cursor
    const {counts,residues}=indexResidues(model)
    const row=node('div',null,'siteFilters')
    const query=node('input'),filter=node('select'),choices=node('div',null,'siteMatches')
    query.type='search';query.placeholder='Chain:number or name'
    query.setAttribute('aria-label','Find site by chain, number or residue name')
    query.id='suiteSiteQuery';query.spellcheck=false
    filter.setAttribute('aria-label','Site type')
    filter.id='suiteSiteType'
    filter.add(new Option('All sites  ·  '+residues.length,'all'))
    for(const [kind,name] of [['polymer','Polymer'],['hetero','Other components'],['water','Water']]){
      const option=new Option(name+'  ·  '+counts[kind],kind)
      option.disabled=!counts[kind]
      filter.add(option)
    }
    if(!active&&counts.hetero)filter.value='hetero'
    const count=node('span')
    count.setAttribute('role','status')
    const title=node('div',null,'sectionHead')
    title.append(node('h4','Sites'),count)
    row.append(filter,query)
    const prev=node('button','Previous'),following=node('button','Next'),page=node('div',null,'sitePage')
    page.append(prev,following)
    const step=10
    const sync=()=>{
      for(const b of choices.querySelectorAll('button')){
        if(+b.dataset.suiteSite===d.options.selected)b.setAttribute('aria-current','true')
        else b.removeAttribute('aria-current')
      }
    }
    finder={query,valid,sync}
    function display(offset=0){
      const matches=findResidues(residues,filter.value,query.value)
      choices.replaceChildren()
      count.textContent=matches.length>step?(offset+1)+'–'+Math.min(matches.length,offset+step)+' / '+matches.length:matches.length+' found'
      page.hidden=matches.length<=step
      prev.disabled=offset===0;following.disabled=offset+step>=matches.length
      const jump=offset=>{
        display(offset)
        choices.querySelector('button')?.focus()
      }
      prev.onclick=()=>jump(offset-step)
      following.onclick=()=>jump(offset+step)
      if(!matches.length)choices.append(node('small','No match. Check site type and chain.'))
      for(const r of matches.slice(offset,offset+step)){
        const button=node('button')
        button.dataset.suiteSite=r.ri
        button.title='Show and focus '+r.address+' '+r.name
        button.append(node('code',r.address),node('b',r.name),node('small',r.atoms+' atom'+(r.atoms===1?'':'s')))
        attachIcon(button,'focus')
        button.onclick=()=>invoke(async()=>{
          if(!valid()||d.preview||cad.camera()||!contents.contains(button)||contents.hidden)
            throw Error('This entry changed. Choose the site again.')
          await act('highlightSites',{sites:[r.ri]})
          if(!valid()||d.options.selected!==r.ri)return
          if(r.kind==='water'&&!d.options.water)await act('options',{water:true})
          if(r.kind==='hetero'&&!d.options.ligands)await act('options',{ligands:true})
          if(!valid()||d.options.selected!==r.ri)return
          await act('focus')
          if(valid()&&!finding())$('viewport').focus({preventScroll:true})
        })
        choices.append(button)
      }
      sync()
    }
    query.oninput=filter.onchange=()=>display()
    query.onkeydown=e=>{
      if(e.isComposing)return
      if(e.key==='Enter'){e.preventDefault();choices.querySelector('button')?.click()}
      if(e.key==='ArrowDown'){e.preventDefault();choices.querySelector('button')?.focus()}
    }
    choices.onkeydown=e=>{
      if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return
      const b=e.target.closest('button')
      if(!b)return
      const to={ArrowUp:b.previousElementSibling||query,ArrowDown:b.nextElementSibling||b,
        Home:choices.firstElementChild,End:choices.lastElementChild}[e.key]
      if(to){e.preventDefault();to.focus()}
    }
    contents.replaceChildren(title,row,choices,page)
    display()
  }
  function close(focus=false){
    const old=owner
    if(!old)return
    owner=null
    guide=null
    tray.hidden=true
    tray.replaceChildren()
    buttons=[]
    old.setAttribute('aria-expanded','false')
    if(focus)old.focus({preventScroll:true})
  }
  function route(row,d,ctx){
    const model=d.model,cursor=d.cursor
    return ()=>{
      if(row.why)return
      close(true)
      invoke(()=>{
        if(current()!==d||d.model!==model||d.cursor!==cursor||cad.context().selection!==ctx.selection)
          throw Error('The entry or selection changed. Choose the command again.')
        const reason=explain(row.id,d)
        if(reason)throw Error(reason)
        if(row.context)return cad.execute(row.id)
        if(row.id==='queue')return cad.execute('queue')
        const b=native(row.id)
        if(b&&row.value==null)return b.click()
        return act(row.id,row.value)
      })
    }
  }
  function dismissHelp(focus=false){
    if(!guide)return
    const {toggle,content,action}=guide
    guide=null
    toggle.setAttribute('aria-expanded','false')
    toggle.removeAttribute('aria-controls')
    action.removeAttribute('aria-describedby')
    content.remove()
    if(focus)action.focus({preventScroll:true})
  }
  function addHelp(action,row){
    const line=node('div',null,'suiteCommandLine')
    const toggle=node('button',null,'suiteCommandHelp')
    const contentId='suiteGuide'+buttons.length
    toggle.type='button'
    toggle.tabIndex=-1
    toggle.dataset.helpCommand=row.id
    toggle.setAttribute('aria-expanded','false')
    toggle.setAttribute('aria-label','Help for '+row.label)
    toggle.title='Help for '+row.label+' (F1)'
    toggle.append(node('span','?'))
    action.setAttribute('aria-keyshortcuts','F1')
    toggle.onclick=()=>{
      if(guide?.action===action)return dismissHelp(true)
      dismissHelp()
      // An extension may supply a description before a full guide is available.
      const info=helpForCommand(row.id)||{when:row.detail||row.label,options:[]}
      const content=commandHelpBody(info)
      content.id=contentId
      content.setAttribute('role','region')
      content.setAttribute('aria-label',row.label+' help')
      toggle.setAttribute('aria-expanded','true')
      toggle.setAttribute('aria-controls',content.id)
      action.setAttribute('aria-describedby',content.id)
      guide={toggle,content,action}
      line.append(content)
      // A short dropdown can grow past the bottom of a small window.
      tray.style.top=Math.max(5,Math.min(owner.getBoundingClientRect().bottom+5,innerHeight-tray.offsetHeight-6))+'px'
      line.scrollIntoView({block:'nearest'})
    }
    line.append(action,toggle)
    return line
  }
  function addGroup(text,rows,d,ctx){
    if(!rows.length)return
    if(text)tray.append(node('h4',text))
    for(const item of rows){
      const row={...item,why:item.why||explain(item.id,d)}
      const b=node('button'),label=node('span',row.label)
      b.type='button';b.dataset.suiteAction=row.id
      b.append(label)
      if(row.why){
        b.setAttribute('aria-disabled','true')
        b.title=row.why
        b.append(node('small',row.why))
      }else if(row.shortcut)b.append(node('kbd',row.shortcut))
      else if(row.detail)b.title=row.detail
      const toggle=native(row.id)
      if(toggle?.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',toggle.getAttribute('aria-pressed'))
      attachIcon(b,icons.get(row.id)||toggle?.dataset.icon||glyphs[row.id])
      b.onclick=route(row,d,ctx)
      tray.append(addHelp(b,row));buttons.push(b)
    }
  }
  function expand(target,last=false){
    const old=owner
    close()
    if(old===target||!current()||qs('dialog[open]:not([data-workspace-docked])'))return
    const d=current(),ctx=cad.context(),rows=projectRows(registry,ctx,d)
    const group=target.dataset.suiteMenu
    owner=target
    owner.setAttribute('aria-expanded','true')
    const category=categories.find(c=>c.key===group)
    if(category)markCategory(target)
    const title=node('h3',category?.label||names[group])
    title.id='suiteGroupLabel'
    const head=node('div',null,'suiteMenuHead')
    head.append(title,node('p',scopeLabel(d)))
    tray.append(head)
    const items=menuRows(group,rows,category)
    if(group==='file'){
      const remaining=new Set(items)
      for(const [text,commands] of fileGroups){
        const ids=commands.split(' ')
        const section=items.filter(row=>ids.includes(row.id))
        for(const row of section)remaining.delete(row)
        addGroup(text,section,d,ctx)
      }
      addGroup('Other',[...remaining],d,ctx)
    }else addGroup('',items,d,ctx)
    tray.hidden=false
    const rect=target.getBoundingClientRect()
    tray.style.left=Math.max(5,Math.min(rect.left,innerWidth-tray.offsetWidth-6))+'px'
    const edge=rect.bottom+5
    tray.style.top=Math.max(5,Math.min(edge,innerHeight-tray.offsetHeight-6))+'px'
    tray.scrollTop=0
    buttons.at(last?-1:0)?.focus({preventScroll:!last})
  }
  for(const button of categoryButtons){
    button.type='button'
    button.setAttribute('aria-controls','suiteActions')
    button.setAttribute('aria-expanded','false')
    button.onclick=()=>expand(button)
    button.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
        e.preventDefault()
        const n=categoryButtons.length
        const i=e.key==='Home'?0:e.key==='End'?n-1:(categoryButtons.indexOf(button)+n+(e.key==='ArrowLeft'?-1:1))%n
        markCategory(categoryButtons[i])
        categoryButtons[i].focus()
        return
      }
      if(!['ArrowUp','ArrowDown'].includes(e.key))return
      e.preventDefault();expand(button,e.key==='ArrowUp')
    }
  }
  tray.onkeydown=e=>{
    const line=document.activeElement?.closest('.suiteCommandLine')
    const index=buttons.indexOf(line?.querySelector('[data-suite-action]'))
    if(e.key==='F1'&&line){
      e.preventDefault()
      e.stopPropagation()
      if(!e.repeat)line.querySelector('.suiteCommandHelp').click()
    }else if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
      e.preventDefault()
      dismissHelp()
      const i=e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+buttons.length+(e.key==='ArrowUp'?-1:1))%buttons.length
      buttons[i]?.focus()
    }else if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault()
      const list=categoryButtons
      if(!list.length)return
      expand(list[(list.indexOf(owner)+list.length+(e.key==='ArrowLeft'?-1:1))%list.length])
    }else if(e.key==='Tab'){
      // The flyout is outside the flex container. Return to the correct point
      // in document order before allowing Tab to continue.
      close(true)
    }
  }
  for(const type of ['pointerdown','focusin'])document.addEventListener(type,e=>{
    if(owner&&!tray.contains(e.target)&&!owner.contains(e.target))close()
  },true)
  document.addEventListener('keydown',e=>{
    if(owner&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(guide)dismissHelp(true);else close(true)}
  },true)
  window.addEventListener('blur',()=>close())
  $('tabs').addEventListener('keydown',e=>{
    if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key)||e.target.getAttribute('role')!=='tab')return
    e.preventDefault()
    const tabs=[...$('tabs').querySelectorAll('[role=tab]')]
    const index=tabs.indexOf(e.target)
    const n=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+tabs.length+(e.key==='ArrowRight'?1:-1))%tabs.length
    tabs[n]?.click()
    requestAnimationFrame(()=>qs('#tabs [aria-selected=true]')?.focus())
  })
  const clearSelection=async()=>{
    const d=current()
    if(d.preview)return act('preview',null)
    if(cad.camera())return cad.cancel()
    await act('clearSelection')
    $('viewport').focus({preventScroll:true})
  }
  clear.onclick=()=>invoke(clearSelection)
  more.onclick=()=>cad.open(more)
  function update(){
    if(owner)close()
    const d=current()
    if(!d)return
    const ctx=cad.context(),info=scopeInfo(d,ctx)
    const preview=d.preview?'Mutation preview':cad.camera()?'Angle preview':''
    const items=preview?[]:suggestions(info,ctx)
    const stamp=JSON.stringify([info,items,preview,d.options.atom,d.compare])
    listSites(d,!info.count&&!preview)
    if(prior===d&&stamp===key)return
    prior=d;key=stamp;serial++
    const n=serial
    $('suiteEntry').textContent=info.name
    $('suiteRev').textContent=info.revision
    $('suiteAddress').textContent=info.address
    $('suiteMarkedCount').textContent=preview||(info.count?info.count+' selected'+(info.chains>1?' · '+info.chains+' chains':''):'No selection')
    scope.title=scope.ariaLabel=info.title+(preview?' · '+preview:'')
    $('suiteContext').dataset.preview=preview?'yes':'no'
    clear.hidden=!info.count&&!preview
    clear.querySelector('span').textContent=preview?'Cancel preview':'Clear'
    clear.title=clear.ariaLabel=preview?'Cancel preview (Esc)':'Clear selection'
    more.hidden=!!preview
    const active=document.activeElement?.dataset?.suiteAction
    next.replaceChildren()
    for(const item of stripItems(items)){
      const b=node('button',item.label)
      b.dataset.suiteAction=item.id
      b.type='button'
      attachIcon(b,glyphs[item.id])
      const why=explain(item.id,d)
      b.title=why||item.description
      if(why){b.disabled=true;b.setAttribute('aria-description',why)}
      b.onclick=()=>invoke(()=>{
        if(n!==serial||current()!==d)throw Error('The selection changed. Choose the action again.')
        const reason=why||explain(item.id,d)
        if(reason)throw Error(reason)
        return cad.execute(item.id)
      })
      next.append(b)
      if(active===item.id)b.focus({preventScroll:true})
    }
    for(const id of ['undo','redo']){
      const b=native(id)
      b.title=b.disabled?explain(id,d):id==='undo'?'Undo (Ctrl+Z)':'Redo (Ctrl+Y)'
      b.setAttribute('aria-description',b.title)
    }
  }
  function fit(){
    if(!bar.clientWidth)return
    if(owner)close()
    // Measure actual text after fonts and dock widths settle. No action moves
    // to a hidden overflow menu, even when the desktop changes DPI.
    for(const size of ['full','compact','tiny','narrow']){
      for(const b of categoryButtons){
        const key=b.dataset.suiteMenu
        const text=size==='full'?b.title:(size==='compact'?'':mini[key])||compact[key]||b.title
        if(b.textContent!==text)b.textContent=text
      }
      bar.dataset.fit=size
      if(bar.scrollWidth<=bar.clientWidth&&categoryBar.scrollWidth<=categoryBar.clientWidth)break
    }
    bar.scrollLeft=0
  }
  // Keep the Inspector shortcuts distinct from those already visible above
  // the model. A compact window can expose them again as the strip contracts.
  function deduplicate(){
    const shown=new Set([...next.children].filter(b=>b.offsetWidth).map(b=>b.dataset.suiteAction))
    const bar=$('cadTools')
    if(!bar)return
    let visible=0
    for(const b of bar.querySelectorAll('[data-tool]')){
      b.hidden=shown.has(b.dataset.tool)
      if(!b.hidden)visible++
    }
    bar.classList.toggle('suiteDuplicate',!visible&&!more.hidden&&!!more.offsetWidth)
  }
  const toggle=qs('#sequence [data-action=sequence]')
  let resizing=false
  toggle.addEventListener('click',()=>{
    if(!resizing){userOpened=true;collapsed=false}
  })
  function vertical(){
    const desk=$('patientDesk')
    const room=innerHeight-(desk?.offsetHeight||0)
    if(room>=455)userOpened=false
    header.dataset.dense=room<455?'yes':'no'
    if(room<455&&room>=315&&!userOpened&&!$('strip').hidden){
      resizing=true;toggle.click();collapsed=true;resizing=false
    }else if(room>=455&&collapsed){
      if($('strip').hidden){resizing=true;toggle.click();resizing=false}
      collapsed=false
    }
  }
  let pending=0,lastWidth=0
  function fitIfChanged(){
    if(lastWidth!==bar.clientWidth){
      lastWidth=bar.clientWidth
      fit()
    }
  }
  function queueLayout(){
    if(pending)return
    pending=requestAnimationFrame(()=>{
      pending=0
      vertical()
      fitIfChanged()
      deduplicate()
    })
  }
  const resize=new ResizeObserver(queueLayout)
  // A pane can move from a detached window to either dock in the same
  // event turn. Refit before the first paint, without writing layout from
  // inside a ResizeObserver callback.
  const changed=new MutationObserver(records=>{
    if(records.some(r=>['hmToggle','hmPane','agentDock','queuePane','suiteDock','patientDesk'].includes(r.target.id)))fitIfChanged()
  })
  changed.observe(document.body,{attributes:true,subtree:true,attributeFilter:['hidden','data-lower','style']})
  resize.observe(header)
  resize.observe(qs('main'))
  const previewObserver=new MutationObserver(()=>update())
  previewObserver.observe($('scene'),{attributes:true,attributeFilter:['class']})
  new MutationObserver(queueLayout).observe($('cadTools'),{childList:true})
  window.addEventListener('resize',queueLayout)
  update();vertical();fit()
  document.fonts.ready.then(()=>{lastWidth=0;queueLayout()})
  return {update,openSites}
}
