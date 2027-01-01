// The chart and model occupy the central column between independent tool panes.
// Keep the inactive tool mounted on narrow windows so drafts and task state survive.
const tools=new Map(),min=318,rail=7
let front,slim=false,side='right'
const el=id=>document.getElementById(id)
const defaultSize=()=>Math.min(392,Math.max(min,Math.round(innerWidth*.261)))
function updateSides(){
  for(const name of ['left','right']){
    const panel=el(name==='left'?'structure':'inspector')
    const reduced=slim&&side!==name
    panel.classList.toggle('dockFold',reduced)
    document.querySelector('button[data-action='+name+']').setAttribute('aria-pressed',String(!panel.hidden&&!reduced))
  }
}
export function changeSide(name){
  const panel=el(name==='left'?'structure':'inspector')
  if(slim&&side!==name){side=name;panel.hidden=false}
  else panel.hidden=!panel.hidden
  updateSides()
}

function layout(){
  const open=Array.from(tools.values()).filter(tool=>tool.panel.ownerDocument===document&&!tool.panel.hidden)
  if(!open.includes(front))front=open[0]
  const dual=open.length>1&&innerWidth>=1280
  const shown=dual?open:front?[front]:[]
  for(const tool of tools.values())tool.dock.hidden=!shown.includes(tool)
  const reserve=dual?Math.min(842,Math.max(600,innerWidth-760)):Math.min(830,Math.max(600,innerWidth-390))
  let available=innerWidth-reserve-shown.length*rail
  // Leave space for search, sequence and chart controls when growing either panel.
  available=Math.max(min*shown.length,available)
  const max=Math.min(610,Math.floor(available/Math.max(1,shown.length)))
  let used=0
  for(const tool of tools.values()){
    const {panel,toggle,grip,launcher}=tool
    const visible=shown.includes(tool)
    const floating=toggle.dataset.floating==='yes'
    const expanded=visible||floating
    const caption=floating?'Show floating '+tool.title:(visible?'Hide ':'Show ')+tool.title
    toggle.hidden=expanded
    panel.classList.toggle('dockParked',!visible&&!panel.hidden&&!floating)
    grip.hidden=!visible
    toggle.setAttribute('aria-expanded',String(expanded))
    toggle.title=caption+(panel.id==='hmPane'?' (Ctrl+Shift+H)':'')+' · drag along the edge to move'
    if(launcher){
      launcher.setAttribute('aria-expanded',String(expanded))
      launcher.title=caption
    }
    if(!visible)continue
    tool.max=max
    const initial=dual?Math.min(defaultSize(),min+Math.round((innerWidth-1280)*.15)):defaultSize()
    tool.width=Math.max(min,Math.min(max,tool.preferred||initial))
    used+=tool.width+rail
    panel.style.width=tool.width+'px'
    grip.setAttribute('aria-valuemax',max)
    grip.setAttribute('aria-valuenow',tool.width)
    grip.setAttribute('aria-valuetext',tool.width+' pixels')
  }
  const space=innerWidth-used // Collapsed launchers overlay the edges and reserve no space.
  const narrow=!!used&&space<872
  if(narrow!==slim){
    if(narrow)side=el('inspector').hidden?'left':'right'
    slim=narrow
    updateSides()
  }
}
export function registerDock(panel,toggle,title){
  const right=panel.id==='queuePane',sign=right?-1:1
  const dock=el(right?'suiteDock':'agentDock')
  if(!tools.size)addEventListener('resize',layout)
  const grip=document.createElement('div')
  grip.id=panel.id+'Grip'
  grip.tabIndex=0
  grip.className='dockGrip'
  grip.setAttribute('role','separator')
  grip.setAttribute('aria-orientation','vertical')
  grip.setAttribute('aria-controls',panel.id)
  grip.setAttribute('aria-valuemin',min)
  grip.setAttribute('aria-label','Resize '+title+'. Left or right to resize, Enter to reset.')
  grip.title='Drag to resize '+title+' · double-click to reset'
  const key=panel.id+'Width'
  const tool={dock,panel,toggle,grip,title,preferred:Number(localStorage.getItem(key))||0}
  tools.set(panel.id,tool)
  if(right)dock.append(grip,panel)
  else dock.append(panel,grip)
  const set=value=>{
    tool.preferred=value?Math.max(min,Math.min(tool.max,value)):0
    layout()
  }
  const save=()=>localStorage.setItem(key,String(tool.preferred))
  let start,width
  grip.onpointerdown=e=>{
    if(e.button!==0)return
    grip.setPointerCapture(e.pointerId)
    grip.focus({preventScroll:true})
    start=e.clientX
    width=tool.width
    e.preventDefault()
  }
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))set(width+sign*(e.clientX-start))}
  grip.onlostpointercapture=save
  grip.ondblclick=()=>{set(0);save()}
  grip.onkeydown=e=>{
    const step=sign*(e.shiftKey?50:10)
    const sizes={ArrowLeft:tool.width-step,ArrowRight:tool.width+step,Home:min,End:tool.max,Enter:0}
    if(!Object.hasOwn(sizes,e.key))return
    e.preventDefault()
    e.stopPropagation()
    set(sizes[e.key])
    save()
  }
  const reveal=()=>{if(!panel.hidden)front=tool;layout()}
  // A compact window may be showing the other tool while this one remains open.
  toggle.addEventListener('click',e=>{
    if(!panel.classList.contains('dockParked'))return
    e.stopImmediatePropagation()
    reveal()
    panel.querySelector('#hmInput,#queueTabs [aria-pressed=true],#queueConnect')?.focus({preventScroll:true})
  },true)
  layout()
  return reveal
}

// A second entry point remains reachable after the entire Designer header is minimized.
export function splitLaunchers(bar){
  const launch=document.createElement('div')
  launch.id='pcTools'
  for(const tool of tools.values()){
    if(tool.panel.id==='hmPane')continue
    const b=document.createElement('button')
    b.type='button'
    b.id='pc'+tool.toggle.id
    b.textContent='Scheduler'
    b.setAttribute('aria-controls',tool.panel.id)
    b.onclick=()=>tool.toggle.click()
    tool.launcher=b
    launch.append(b)
  }
  bar.append(launch)
  layout()
}
