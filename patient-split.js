import {splitLaunchers} from './studio-dock.js'
// Endpoints retain a keyboard-reachable divider even when either workspace is hidden.
export function createSplit(root,bar){
  const prefs=localStorage,minimum=19
  let ratio=Number(prefs.getItem('studioSplit')??NaN)
  let last=Number(prefs.getItem('studioMiddle'))||.46
  if(!Number.isFinite(ratio))ratio=Math.min(.65,(Number(prefs.getItem('patientHeight'))||420)/innerHeight)
  const button=(id,title,symbol)=>{
    const b=document.createElement('button')
    b.id=id;b.title=title;b.setAttribute('aria-label',title);b.type='button'
    b.textContent=symbol
    return b
  }
  const up=button('pcUp','Minimize Investigator','▲'),down=button('pcDown','Minimize Designer','▼')
  const grip=document.createElement('div')
  bar.removeAttribute('tabindex');bar.removeAttribute('role');bar.removeAttribute('aria-orientation')
  bar.setAttribute('aria-label','Workspace layout');bar.setAttribute('role','group')
  grip.tabIndex=0;grip.id='pcGrip';grip.setAttribute('role','separator')
  grip.setAttribute('aria-orientation','horizontal')
  grip.setAttribute('aria-label','Resize Investigator. Arrow keys to move, Home or End to minimize, Enter to restore.')
  grip.setAttribute('aria-controls','pcBody')
  grip.setAttribute('aria-valuemin','0');grip.setAttribute('aria-valuemax','100')
  grip.title='Drag to resize · double-click to restore the split'
  bar.replaceChildren(up,grip,down)
  splitLaunchers(bar)
  const header=document.querySelector('body > header')
  function resize(){
    const h=Math.round(minimum+(innerHeight-minimum)*ratio)
    const below=innerHeight-h
    root.style.height=h+'px'
    root.dataset.compact=h<168?'yes':'no'
    root.dataset.lower=below<90?'hidden':below<206?'tiny':below<315?'short':'full'
    for(const node of [header,document.querySelector('main'),document.getElementById('sequence'),document.querySelector('body > footer')])
      node.inert=!root.hidden&&below<90
    const label=Math.round(100*ratio)
    grip.setAttribute('aria-valuenow',label)
    grip.setAttribute('aria-valuetext',!ratio?'Investigator minimized':ratio===1?'Designer minimized':label+' percent Investigator')
    up.title=up.ariaLabel=ratio===1?'Restore split':'Minimize Investigator'
    down.title=down.ariaLabel=!ratio?'Restore split':'Minimize Designer'
    up.disabled=!ratio;down.disabled=ratio===1
  }
  function set(n,save=true){
    ratio=Math.max(0,Math.min(1,n))
    if(save){
      if(ratio>.18&&ratio<.8){last=ratio;prefs.setItem('studioMiddle',String(last))}
      prefs.setItem('studioSplit',String(ratio))
    }
    resize()
  }
  const restore=()=>set(last)
  const go=n=>{set(n);grip.focus({preventScroll:true})}
  up.onclick=()=>go(ratio===1?last:0)
  down.onclick=()=>go(!ratio?last:1)
  let offset
  bar.onpointerdown=e=>{
    if(e.target.closest('button')||e.button!==0)return
    bar.setPointerCapture(e.pointerId)
    offset=root.offsetHeight-e.clientY
    grip.focus({preventScroll:true})
    e.preventDefault()
  }
  bar.onpointermove=e=>{
    if(!bar.hasPointerCapture(e.pointerId))return
    const y=e.clientY+offset
    set(y<minimum+20?0:y>innerHeight-25?1:(y-minimum)/(innerHeight-minimum),false)
  }
  bar.onlostpointercapture=()=>set(ratio)
  bar.ondblclick=e=>{if(!e.target.closest('button'))restore()}
  bar.onkeydown=e=>{
    const step=(e.shiftKey?72:24)/(innerHeight-minimum)
    const keys={Home:0,End:1,ArrowUp:ratio-step,ArrowDown:ratio+step}
    if(e.target===grip)keys.Enter=last
    if(Object.hasOwn(keys,e.key)){e.preventDefault();go(keys[e.key])}
  }
  window.addEventListener('resize',resize)
  return {resize,restore,showDesigner(){if((1-ratio)*innerHeight<245)restore()},
    showChart(){if(ratio*innerHeight<178)restore()}}
}
