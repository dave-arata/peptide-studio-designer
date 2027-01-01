import {selectionContext,anglesFor,axes,rotateSite} from './cad-model.js'
import {pocketSites} from './neighborhood.js'
import {closePairs} from './project.js'

const $=id=>document.getElementById(id)
const native=name=>document.querySelector('button[data-action="'+name+'"]')
const blocked=()=>document.querySelector('dialog[open]:not([data-workspace-docked])')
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

export function mountSelection({io,current,act,view,host,restore,report,ask,plugins,runPlugin,closeChat,panel:workspace}){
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
  panel.dataset.panelKey='conformation'
  panel.setAttribute('aria-label','Conformation preview')
  panel.innerHTML=`
    <div id="cadFields">
      <label for="cadResidue">Residue</label><select id="cadResidue"></select>
      <p id="cadPrompt" role="status"></p>
      <div id="cadRotation" hidden>
        <label for="cadAxis">Rotation axis</label><select id="cadAxis"></select>
        <div id="cadDegrees"><span>Original <output id="cadBase"></output></span><span>Target <output for="cadAngle" id="cadValue"></output></span></div>
        <input id="cadAngle" type="range" min="-180" max="180" step="0.1" aria-label="Target angle in degrees">
        <div id="cadPresets" role="group" aria-label="Target angle presets"></div>
        <label id="cadOverlayLabel"><input type="checkbox" id="cadOverlay" checked> Original in amber</label>
        <p id="cadStats" title="Across the full model. Close pairs count nonbonded heavy-atom contacts between this site and other sites below 2 Å."></p>
        <small>Unrelaxed preview. Choosing a different residue discards the preview.</small>
      </div>
    </div>
    <div id="cadActions"><button id="cadReset" disabled>Reset</button><button id="cadCancel" class="outline">Cancel</button><button id="cadApply" class="primary" disabled>Apply</button></div>`
  scene.append(panel)
  let session=null,frame=0,prior=null,restoring=false,sourceModel
  const axis=$('cadAxis'),angle=$('cadAngle'),residue=$('cadResidue')
  function restorePreview(){
    if(!session)return
    const {camera,doc,model}=session
    session=null
    scene.classList.remove('cadActive')
    cancelAnimationFrame(frame)
    if(doc===current()&&doc.model===model){
      restoring=true
      try{restore(camera)}finally{restoring=false}
    }
  }
  function cancel({keepPanel=false}={}){
    if(!keepPanel&&workspace.isOpen(panel))workspace.close(panel,{focus:false})
    else restorePreview()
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
    $('cadReset').disabled=target===angles[key]
    $('cadApply').disabled=!moved
    angle.setAttribute('aria-valuetext',deg(target))
    for(const b of $('cadPresets').children)b.setAttribute('aria-pressed',String(target===+b.dataset.degrees))
    view.setModel(proposed,{...doc.options,trajectory:true,style:'sticks',color:'element',isolate:sites,selectionTint:0x07988f,surface:null,
      ghost:$('cadOverlay').checked&&moved?model:null,marked:[],distance:[],atom:-1,highlight:[]})
    if(cam)view.setCamera(cam)
    else view.focus(ri)
  }
  function setAngle(value,first=false,lazy=false){
    if(!session)return
    angle.value=String(value)
    session.degrees=value
    $('cadApply').disabled=true
    cancelAnimationFrame(frame)
    const paint=()=>{try{draw(first)}catch(error){cancel();report(error)}}
    if(lazy)frame=requestAnimationFrame(paint)
    else paint()
  }
  function switchAxis(target,first=false){
    if(!session||session.angles[axis.value]==null)return
    const presets=axes[axis.value].presets.map(n=>{
      const b=button(deg(n),()=>setAngle(n))
      b.dataset.degrees=n
      return b
    })
    $('cadPresets').replaceChildren(...presets)
    setAngle(target??session.angles[axis.value],first)
  }
  function syncPreview(key){
    if(restoring||!workspace.isOpen(panel))return
    const doc=current(),model=doc.model,ri=doc.options.selected
    const multiple=doc.options.marked.length>1
    if(!key&&session&&session.model===model&&session.ri===ri&&!multiple){
      // A general application render may have reapplied the normal display.
      // Retain both the exact preview angle and the user's current camera.
      setAngle(session.degrees)
      return
    }
    restorePreview()
    if(model!==sourceModel){
      sourceModel=model
      const choices=[new Option('Choose one residue','')]
      model.residues.forEach((r,i)=>{
        if(!r.hetero)choices.push(new Option((r.chain||'–')+' · '+r.name+' '+r.number+(r.icode||''),String(i)))
      })
      residue.replaceChildren(...choices)
      residue.disabled=choices.length===1
    }
    const r=model.residues[ri]
    residue.value=multiple||!r||r.hetero?'':String(ri)
    const angles=multiple?{}:anglesFor(model,ri)
    const ready=Object.keys(angles).length>0
    $('cadRotation').hidden=!ready
    $('cadPrompt').hidden=ready
    $('cadReset').disabled=$('cadApply').disabled=true
    if(!ready){
      $('cadPrompt').textContent=residue.disabled?'This entry contains no protein residues.':
        residue.value?'No rotatable angle is available at this site. Choose a different residue.':
        'Pick one protein residue here, in the sequence or in the model to preview its angles.'
      return
    }
    session={doc,model,ri,angles,camera:view.getCamera(),sites:pocketSites(model,ri,5)}
    const previous=axis.value
    axis.replaceChildren(...Object.keys(angles).map(id=>new Option(axes[id].title,id)))
    if(key&&angles[key]!=null)axis.value=key
    else if(angles[previous]!=null)axis.value=previous
    scene.classList.add('cadActive')
    switchAxis(key&&angles[key]!=null?-60:null,true)
  }
  function preview(key){
    if(!current()||current().preview||blocked())return
    if(!workspace.open(panel,{title:'Conformation',expandable:false,onClose:()=>{
      sourceModel=null
      restorePreview()
    }}))return
    syncPreview(key)
    $('cadFields').scrollTop=0
    if(session)angle.focus({preventScroll:true})
    else if(!residue.disabled)residue.focus({preventScroll:true})
  }
  residue.onchange=()=>act('select',residue.value===''?-1:Number(residue.value)).catch(report)
  axis.onchange=()=>switchAxis()
  angle.oninput=()=>setAngle(+angle.value,false,true)
  $('cadOverlay').onchange=()=>session&&setAngle(session.degrees)
  $('cadReset').onclick=()=>session&&setAngle(session.angles[axis.value])
  $('cadCancel').onclick=()=>{cancel();host.focus()}
  $('cadApply').onclick=()=>{
    if(!session||!workspace.isOpen(panel))return
    const {model,doc,ri,degrees}=session,kind=axis.value
    if(doc!==current()||model!==doc.model||ri!==doc.options.selected||doc.options.marked.length>1)return cancel()
    cancel()
    act(kind==='chi1'?'chi1':'torsion',{kind,degrees}).catch(report)
    host.focus()
  }

  async function execute(id){
    if(blocked()||!context().tools.some(t=>t.id===id))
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
    syncPreview()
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
    if(current().preview||session||blocked())return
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
    if(e.defaultPrevented||e.isComposing||blocked())return
    if(e.target.isContentEditable||e.target.closest('#patientDesk,#queuePane,#agentDock,#hmPane,#hmPanel,#campaignEditor,#workspacePanel,[data-workspace-docked]'))return
    if(!menu.contains(e.target)&&!panel.contains(e.target)&&e.target.closest('input,textarea,select'))return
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
  return {context,execute,update,cancel,open,openConformation:()=>preview(),camera:()=>session?.camera}
}
