import {changeSide} from './studio-dock.js'
import {scopeLabel} from './workspace-tools.js'

// A tool can follow picks within a structure, but never silently retarget edits
// to a different tab or model. Keep a snapshot of mutable selection arrays.
const selection=doc=>[doc.options.selected,...doc.options.marked].join(',')
export function capturePanelScope(doc,followSelection=true){
  const {model,cursor,preview}=doc
  const picks=followSelection?null:selection(doc)
  return next=>next===doc&&next.model===model&&next.cursor===cursor&&next.preview===preview&&
    (followSelection||selection(next)===picks)
}

// Move the real controls. Duplicating them breaks the IDs used by Designer
// and loses pending text, focus and scroll position on expand / dock.
export function mountWorkspacePanel({current,changed=()=>{}}){
  const inspector=document.getElementById('inspector')
  const pane=document.createElement('section')
  pane.id='workspacePanel'
  pane.hidden=true
  pane.setAttribute('aria-labelledby','wpTitle')
  pane.innerHTML=`
    <div class="wpBar">
      <button type="button" id="wpBack" aria-label="Back to inspector" title="Back to inspector (Esc)">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M9 4l-6 6 6 6M3 10h14"/></svg>
      </button>
      <h2 id="wpTitle"></h2>
      <button type="button" id="wpExpand" title="Expand tool" aria-label="Expand tool">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3h6v6m0-6-6 6M9 17H3v-6m0 6 6-6"/></svg>
      </button>
      <button type="button" id="wpDock" title="Dock in inspector" hidden>
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="1"/><path d="M12 3v14"/></svg>Dock
      </button>
    </div>
    <p id="wpScope"></p>
    <div id="wpContent"></div>`
  const find=id=>pane.querySelector('#'+id)
  const back=find('wpBack'),expand=find('wpExpand'),dock=find('wpDock')
  const title=find('wpTitle'),context=find('wpScope'),content=find('wpContent')
  inspector.append(pane)
  // Only this wrapper becomes modal. The inner dialog remains open during
  // both transitions, so its close handlers run exactly once, at the end.
  const overlay=document.createElement('dialog')
  overlay.id='wpExpanded'
  overlay.setAttribute('aria-labelledby','wpTitle')
  document.body.append(overlay)
  let active=null

  function reveal(){
    if(inspector.hidden||inspector.classList.contains('dockFold'))changeSide('right')
  }
  function alignRevision(){
    if(active?.el.id!=='reviewDialog'||active.aligned)return
    pane.querySelector('#revisions [aria-current]')?.scrollIntoView({block:'nearest'})
    active.aligned=true
  }
  function page(name){
    pane.dataset.reviewPage=name
    if(active?.el.id!=='reviewDialog')return
    title.textContent=title.title=name==='revisions'?'Revision history':'Structure review'
    if(name==='revisions')alignRevision()
    changed()
  }
  function isOpen(el){return !!active&&(!el||active.el===el)}
  function setBusy(el,busy){
    if(!isOpen(el)||!!active.busy===busy)return
    active.busy=busy
    back.disabled=expand.disabled=dock.disabled=busy
    document.getElementById('inspectorGrid').inert=busy
  }
  function close(el,{focus=true}={}){
    if(!isOpen(el))return false
    const tool=active
    setBusy(tool.el,false)
    active=null
    observer.disconnect()
    const node=tool.el
    const restore=content.contains(node)
    node.removeAttribute('data-workspace-docked')
    if(tool.dialog&&node.open)node.close()
    node.hidden=tool.hidden
    if(restore&&tool.home.parentNode)tool.home.replaceWith(node)
    else {tool.home.remove();if(restore)node.remove()}
    pane.hidden=true
    if(overlay.open)overlay.close()
    if(pane.parentNode!==inspector)inspector.append(pane)
    delete inspector.dataset.workspaceTool
    tool.onClose?.()
    changed()
    if(focus&&!active){
      const target=tool.invoker
      if(target?.isConnected&&target.getClientRects().length&&!target.disabled)target.focus({preventScroll:true})
      else document.getElementById('viewport')?.focus({preventScroll:true})
    }
    return true
  }
  function update(){
    if(!active)return false
    const {el,valid,dialog}=active,doc=current()
    if(!content.contains(el)||el.hidden||(dialog&&!el.open)||!valid(doc)){
      close(el,{focus:pane.contains(document.activeElement)&&valid(doc)})
      return false
    }
    const next=active.scope?active.scope(doc):scopeLabel(doc)
    if(context.textContent!==next)context.textContent=context.title=next
    active.onUpdate?.(doc)
    return true
  }
  const observer=new MutationObserver(update)
  function restorePosition(floating){
    // Narrow result tables share one scrollbar with their settings. The
    // expanded table scrolls independently, so carry the visible row too.
    const offsets=[]
    const scroller=active.el.querySelector('.toolControls')
    const rect=scroller?.getBoundingClientRect()
    const anchor=rect&&[...scroller.querySelectorAll('tr[data-residue]')].find(row=>{
      const r=row.getBoundingClientRect()
      const frame=row.closest('.numberScroll,#saRows').getBoundingClientRect()
      return r.height&&r.top>=Math.max(rect.top+36,frame.top)&&r.top<Math.min(rect.bottom,frame.bottom)
    })
    for(const el of [content,active.el,...active.el.querySelectorAll('.reviewList,.savedItems,textarea,.toolControls,.numberScroll,#saRows,[data-preserve-scroll]')]){
      if(el.scrollTop||el.scrollLeft)offsets.push([el,el.scrollTop,el.scrollLeft])
    }
    if(floating)overlay.append(pane)
    else {inspector.append(pane);overlay.close();reveal()}
    dock.hidden=!floating
    expand.hidden=floating||!active.expandable
    if(floating)overlay.showModal()
    for(const [el,y,x] of offsets){el.scrollTop=y;el.scrollLeft=x}
    if(anchor&&offsets.length){
      const outer=anchor.closest('.numberScroll,#saRows')
      if(floating){
        scroller.scrollTop+=outer.getBoundingClientRect().top-scroller.getBoundingClientRect().top
        outer.scrollTop+=anchor.getBoundingClientRect().top-outer.getBoundingClientRect().top-30
      }else{
        const sticky=active.el.querySelector('.numberMapping,.saPager')
        scroller.scrollTop+=anchor.getBoundingClientRect().top-scroller.getBoundingClientRect().top-(sticky?.offsetHeight||0)
      }
    }
    if(floating)alignRevision()
    const target=floating?dock:expand
    target.focus({preventScroll:true})
  }
  function open(el,{title:label,onClose,onUpdate,scope,expandable=true,followSelection=true}={}){
    if(!el||!current())return false
    if(isOpen(el)&&update()){
      if(!overlay.open)reveal()
      back.focus({preventScroll:true})
      return true
    }
    const invoker=pane.contains(document.activeElement)?active?.invoker:document.activeElement
    close(undefined,{focus:false})
    reveal()
    const home=document.createComment('workspace tool')
    el.before(home)
    const dialog=el.tagName==='DIALOG'
    active={el,home,invoker,dialog,onClose,onUpdate,scope,expandable,hidden:el.hidden,valid:capturePanelScope(current(),followSelection)}
    inspector.dataset.workspaceTool=el.id||'tool'
    title.textContent=title.title=label||el.querySelector('h2')?.textContent||'Tool'
    pane.hidden=false
    dock.hidden=true
    expand.hidden=!expandable
    el.setAttribute('data-workspace-docked','')
    content.append(el)
    el.hidden=false
    if(dialog&&!el.open)el.show()
    if(el.id==='reviewDialog')page('geometry')
    observer.observe(content,{childList:true})
    observer.observe(el,{attributes:true,attributeFilter:['hidden','open']})
    update()
    changed()
    back.focus({preventScroll:true})
    return true
  }
  function cancel(){
    if(!active)return
    const {el}=active
    if(el.dispatchEvent(new Event('cancel',{cancelable:true})))close(el)
  }
  back.onclick=()=>close()
  expand.onclick=()=>{if(update())restorePosition(true)}
  dock.onclick=()=>{if(update())restorePosition(false)}
  overlay.oncancel=event=>{event.preventDefault();cancel()}
  overlay.onclose=()=>{if(!overlay.open&&pane.parentElement===overlay)close()}
  pane.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented||event.isComposing)return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  })
  pane.addEventListener('click',event=>{
    if(!update()){event.preventDefault();event.stopImmediatePropagation()}
  },true)
  return {open,close,isOpen,update,page,setBusy,
    retitle(el,label){if(isOpen(el)){title.textContent=title.title=label;changed()}},
    dock(el){if(isOpen(el)&&overlay.open&&update())restorePosition(false)},
    get active(){return active?.el||null},
    showInspector(){close(undefined,{focus:false});reveal()}}
}
