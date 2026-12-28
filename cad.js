import {selectionContext,anglesFor,axes,rotateSite} from './cad-model.js'
import {pocketSites} from './neighborhood.js'
import {closePairs} from './project.js'

const $=id=>document.getElementById(id)
const native=name=>document.querySelector('button[data-action="'+name+'"]')
function node(tag,text,id){
  const n=document.createElement(tag)
  if(text)n.textContent=text
  if(id)n.id=id
  return n
}
function button(label,fn,id){
  const b=node('button',label,id)
  b.type='button'
  b.onclick=fn
  return b
}
const deg=n=>String(Math.round(n*10)/10).replace('-','−')+'°'

export function mountSelection({io,current,act,view,host,restore,report,ask,plugins,runPlugin,closeChat}){
  const context=()=>selectionContext(current())
  const scene=$('scene')
  const bar=node('div',null,'cadTools')
  $('identity').after(bar)
  const menu=node('section',null,'cadMenu')
  menu.hidden=true
  menu.setAttribute('role','dialog')
  menu.setAttribute('aria-labelledby','cadSite')
  const site=node('strong',null,'cadSite')
  const search=node('input',null,'cadFind')
  search.type='search'
  search.placeholder='Find a tool or preset'
  search.setAttribute('aria-label',search.placeholder)
  const results=node('div',null,'cadResults')
  menu.append(site,search,results)
  document.body.append(menu)

  const panel=node('section',null,'cadPreview')
  panel.hidden=true
  panel.setAttribute('aria-label','Conformation preview')
  panel.innerHTML=`
    <div><strong id="cadResidue"></strong><select id="cadAxis" aria-label="Rotation axis"></select><span id="cadPresets"></span></div>
    <div><output id="cadBase"></output><input id="cadAngle" type="range" min="-180" max="180" step="0.1" aria-label="Target angle in degrees"><output for="cadAngle" id="cadValue"></output></div>
    <div><label><input type="checkbox" id="cadOverlay" checked> Original in amber</label><span id="cadStats" title="Across the full model. Close pairs count nonbonded heavy-atom contacts between this site and other sites below 2 Å."></span></div>
    <div><small>Unrelaxed preview</small><button id="cadReset">Reset</button><button id="cadCancel" class="outline">Cancel</button><button id="cadApply" class="primary">Apply</button></div>`
  scene.append(panel)
  let session=null,frame=0,prior=null
  const axis=$('cadAxis'),angle=$('cadAngle')
  function cancel(){
    if(!session)return
    const {camera}=session
    session=null
    panel.hidden=true
    scene.classList.remove('cadActive')
    cancelAnimationFrame(frame)
    restore(camera)
  }
  function draw(first=false){
    const {doc,ri,angles,sites,model}=session
    const key=axis.value
    const target=session.degrees
    const cam=first?null:view.getCamera()
    const proposed=target===angles[key]?model:rotateSite(model,ri,key,target)
    let moved=0,max=0
    proposed.atoms.forEach((a,i)=>{
      const b=model.atoms[i]
      if(a===b||['H','D','T'].includes(a.element))return
      const delta=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
      if(delta>.001)moved++
      max=Math.max(max,delta)
    })
    $('cadValue').textContent=deg(target)
    $('cadBase').textContent=deg(angles[key])
    $('cadStats').textContent=moved+' heavy atoms moved · max '+max.toFixed(1)+' Å · '+closePairs(proposed,ri)+' close pairs'
    $('cadApply').disabled=!moved
    angle.setAttribute('aria-valuetext',deg(target))
    for(const b of $('cadPresets').children)b.setAttribute('aria-pressed',String(target===+b.dataset.degrees))
    view.setModel(proposed,{...doc.options,trajectory:true,style:'sticks',color:'element',isolate:sites,selectionTint:0x07988f,surface:null,
      ghost:$('cadOverlay').checked&&moved?model:null,marked:[],distance:[],atom:-1,highlight:[]})
    if(cam)view.setCamera(cam)
    else view.focus(ri)
  }
  function setAngle(value,first=false,lazy=false){
    angle.value=String(value)
    session.degrees=value
    cancelAnimationFrame(frame)
    const paint=()=>{try{draw(first)}catch(error){cancel();report(error)}}
    if(lazy)frame=requestAnimationFrame(paint)
    else paint()
  }
  function switchAxis(target,first=false){
    const presets=axes[axis.value].presets.map(n=>{
      const b=button(deg(n),()=>setAngle(n))
      b.dataset.degrees=n
      return b
    })
    $('cadPresets').replaceChildren(...presets)
    setAngle(target??session.angles[axis.value],first)
  }
  function preview(key){
    const doc=current(),model=doc.model,ri=doc.options.selected
    const angles=anglesFor(model,ri)
    session={doc,model,ri,angles,camera:view.getCamera(),sites:pocketSites(model,ri,5)}
    $('cadResidue').textContent=context().selection
    axis.replaceChildren(...Object.keys(angles).map(id=>new Option(axes[id].title,id)))
    if(key)axis.value=key
    panel.hidden=false
    scene.classList.add('cadActive')
    switchAxis(key?-60:null,true)
    angle.focus({preventScroll:true})
  }
  axis.onchange=()=>switchAxis()
  angle.oninput=()=>setAngle(+angle.value,false,true)
  $('cadOverlay').onchange=()=>setAngle(session.degrees)
  $('cadReset').onclick=()=>setAngle(session.angles[axis.value])
  $('cadCancel').onclick=()=>{cancel();host.focus()}
  $('cadApply').onclick=()=>{
    const {model,doc,ri,degrees}=session,kind=axis.value
    if(doc!==current()||model!==doc.model||ri!==doc.options.selected)return cancel()
    cancel()
    act(kind==='chi1'?'chi1':'torsion',{kind,degrees}).catch(report)
    host.focus()
  }

  async function execute(id){
    if(document.querySelector('dialog[open]')||!context().tools.some(t=>t.id===id))
      throw Error('This tool is unavailable for the current selection.')
    hide()
    cancel()
    const doc=current(), o=doc.options
    switch(id){
      case 'conformation':return preview()
      case 'chiMinus60':return preview('chi1')
      case 'phiHelix':return preview('phi')
      case 'shell5':case 'shell8':case 'contacts5':
        if(o.pocket&&o.pocket.center!==o.selected)await act('isolate')
        await act('radius',id==='shell8'?8:5)
        if(!o.pocket)await act('isolate')
        if(id==='contacts5')await act('selectPocket')
        return
      case 'compare':case 'interfaceView':case 'measure':return act(id,true)
      case 'edit':
        closeChat()
        if($('inspector').hidden||$('inspector').classList.contains('dockFold'))native('right').click()
        return native('edit').click()
      case 'review':return native('review').click()
      case 'saveSelection':if($('bookmarks').hidden)native('bookmarks').click();return
      case 'queue':return io.pane('show')
      default:return act(id)
    }
  }

  function hide(focus=false){
    if(menu.hidden)return
    menu.hidden=true
    $('cadMore')?.setAttribute('aria-expanded','false')
    if(focus)(prior?.isConnected?prior:host).focus({preventScroll:true})
  }
  function update(){
    hide()
    const {recommended,tools}=context()
    bar.hidden=!tools.length
    const buttons=recommended.slice(0,2).map(id=>{
      const tool=tools.find(item=>item.id===id)
      const b=button(tool.label,()=>execute(id).catch(report))
      b.title=tool.description
      b.dataset.tool=id
      return b
    })
    const more=button('Tools',()=>menu.hidden?open(more):hide(true),'cadMore')
    more.title='All selection tools (Ctrl+K)'
    more.setAttribute('aria-haspopup','dialog')
    more.setAttribute('aria-controls','cadMenu')
    more.setAttribute('aria-expanded','false')
    more.setAttribute('aria-keyshortcuts','Control+K Shift+F10')
    bar.replaceChildren(...buttons,more)
  }

  function list(){
    const {recommended,tools}=context()
    const needle=search.value.trim().toLowerCase()
    const content=[]
    function group(title,items,fn){
      const matches=items.filter(t=>(t.label+' '+t.id+' '+t.description).toLowerCase().includes(needle))
      if(!matches.length)return
      content.push(node('h4',title))
      for(const t of matches){
        const b=button(t.label,()=>{hide(true);Promise.resolve().then(()=>fn(t.id)).catch(report)})
        b.dataset.tool=t.id
        b.title=t.description||t.label
        if(t.description&&title==='Suggested')b.append(node('small',t.description))
        content.push(b)
      }
    }
    group('Suggested',tools.filter(t=>recommended.includes(t.id)),execute)
    group('Assistant',[{label:'Ask Cancer Hitman',id:'hitman',description:'Open chat with this selection'}],ask)
    group('Plugins',plugins(),runPlugin)
    group('More tools',tools.filter(t=>!recommended.includes(t.id)),execute)
    if(!content.length)content.push(node('p','No matching tools for this selection.'))
    results.replaceChildren(...content)
    results.scrollTop=0
  }
  function open(source,x,y){
    if(current().preview||session||document.querySelector('dialog[open]'))return
    const rect=source.getBoundingClientRect()
    prior=source
    site.textContent=context().selection||'Whole structure'
    search.value=''
    list()
    menu.hidden=false
    const clamp=(v,max)=>Math.max(5,Math.min(v,max-5))
    menu.style.left=clamp(x??rect.left,innerWidth-menu.offsetWidth)+'px'
    menu.style.top=clamp(y??rect.bottom,innerHeight-menu.offsetHeight)+'px'
    $('cadMore')?.setAttribute('aria-expanded','true')
    search.focus()
  }
  search.oninput=list
  const localTarget=target=>target.closest('#strip [data-action=select],#neighbors [data-action=select],#roles [data-action=select],#identity,#chains [data-action=chain]')
  async function forSite(source,ri,event){
    if(session||current().preview)return
    const o=current().options
    if(ri>=0&&ri!==o.selected&&!o.marked.includes(ri))await act('select',ri)
    open(source.isConnected?source:host,event?.clientX,event?.clientY)
  }
  function residueFor(target){
    if(target.dataset.action==='chain')return current().model.residues.findIndex(r=>r.chain===target.dataset.value&&!r.hetero)
    return Number(target.dataset.value??-1)
  }
  view.onContext=(id,event)=>forSite(host,current().model.atoms[id]?.ri??-1,event).catch(report)
  document.addEventListener('contextmenu',e=>{
    const b=localTarget(e.target)
    if(!b)return
    e.preventDefault()
    forSite(b,residueFor(b),e).catch(report)
  })
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]'))return
    const stop=()=>{e.preventDefault();e.stopPropagation()}
    if(session&&e.key==='Escape'){stop();cancel();host.focus();return}
    if(!menu.hidden){
      if(e.key==='Escape'){stop();hide(true);return}
      const buttons=[...results.querySelectorAll('button')]
      if(e.key==='Enter'&&e.target===search){stop();buttons[0]?.click();return}
      if(['ArrowUp','ArrowDown'].includes(e.key)){
        stop()
        const choices=[search,...buttons]
        const next=choices.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)
        choices[(next+choices.length)%choices.length].focus()
        return
      }
    }
    const source=localTarget(e.target)
    const hotkey=(e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='k'
    const contextual=e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey)
    if(hotkey||contextual&&(source||host.contains(e.target))){
      stop()
      if(!menu.hidden)return hide(true)
      if(source)forSite(source,residueFor(source)).catch(report)
      else open(host,host.getBoundingClientRect().left+15,host.getBoundingClientRect().top+55)
    }
  },true)
  for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{
    if(!menu.contains(e.target)&&e.target.id!=='cadMore')hide()
  },true)
  window.addEventListener('resize',()=>hide())
  update()
  return {context,execute,update,cancel,camera:()=>session?.camera}
}
