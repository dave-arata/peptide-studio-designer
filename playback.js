import {Viewport,measure} from './viewport.js'
import {createSession,decodePage,timeAt} from './trajectory.js'
import {openEnsemble} from './ensemble.js'

const $=id=>document.getElementById('traj'+id)
const path=d=>'<svg width="15" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="'+d+'"/></svg>'
const play=path('M3 1L15 8L3 15Z')+'Play'
const pause=path('M3 2H7V14H3ZM9 2H13V14H9Z')+'Pause'

function build() {
  const css=document.createElement('link')
  css.rel='stylesheet'
  css.href=new URL('./playback.css',import.meta.url).href
  document.head.append(css)
  const context=document.createElement('div')
  context.id='playContext'
  context.hidden=true
  context.innerHTML=`
    <button class="outline" id="trajClose" title="Return to design (Esc)">← Return to design</button>
    <h2>Trajectory</h2><span id="trajTitle"></span><small id="trajId"></small>`
  document.querySelector('header nav').prepend(context)
  const panel=document.createElement('section')
  panel.id='trajectory'
  panel.hidden=true
  panel.setAttribute('aria-label','Simulation playback')
  panel.innerHTML=`
    <div id="trajTools" hidden>
      <label>Replica <select id="trajReplica"></select></label>
      <select id="trajStyle" aria-label="Representation">
        <option value="sticks">Sticks</option><option value="backbone">Backbone</option>
        <option value="spheres">Spheres</option>
      </select>
      <label title="Superimpose each frame on the submitted structure using a rigid least-squares fit">
        <input type="checkbox" id="trajAlign" checked><span id="trajFitName"></span>
      </label>
      <label title="Display the submitted revision in amber">
        <input type="checkbox" id="trajOverlay" checked><span id="trajSource"></span>
      </label>
      <span class="flex"></span>
      <select id="trajMode" aria-label="Navigation"><option value="orbit">Orbit</option><option value="fly">Fly</option></select>
      <button id="trajFit" title="Fit the current structure to the window">Fit view</button>
      <button id="trajPocket" class="outline" hidden title="Focus on the fixed measurement sphere in the aligned structure">Focus pocket</button>
      <button id="trajImage" title="Save this view as a PNG">PNG</button>
      <button id="trajTrack" class="outline" title="Plot distances, contacts, torsions, pocket volume and feature positions across production frames">Track features</button>
      <button id="trajHelicity" class="outline" title="Compare α-helical geometry by residue, replica and frame">Helicity</button>
      <button id="trajAnalyze" class="outline">Analyze replicas</button>
    </div>
    <div id="trajStage">
      <div id="trajCanvas" tabindex="0"></div>
      <div id="trajStats"><span id="trajCount"></span><output id="trajRmsd"></output></div>
      <div id="trajLegend" hidden>
        <b id="trajMetric"></b><span id="trajScope"></span>
        <div><span>0</span><i></i><span id="trajMax"></span></div>
        <small>Gray · outside region</small>
        <button id="trajResetMap">Clear map</button>
      </div>
      <div id="trajMessage" role="status" hidden><span id="trajNote"></span><button id="trajRetry" class="outline">Retry</button></div>
      <div id="trajPick"><span id="trajSelected"></span><button id="trajClear" hidden>Clear</button></div>
    </div>
    <div id="trajTransport" hidden>
      <div class="row">
        <button id="trajBack" title="Previous frame" aria-label="Previous frame">${path('M2 2H4V14H2ZM14 2L5 8L14 14Z')}</button>
        <button id="trajPlay" class="primary">${play}</button>
        <button id="trajNext" title="Next frame" aria-label="Next frame" disabled>${path('M14 2H12V14H14ZM2 2L11 8L2 14Z')}</button>
        <select id="trajSpeed" aria-label="Playback speed"><option value="1">1 fps</option><option value="5" selected>5 fps</option><option value="10">10 fps</option><option value="20">20 fps</option></select>
        <span class="flex"></span>
        <span id="trajPhase"></span><output id="trajTime"></output><output id="trajFrame"></output>
      </div>
      <input type="range" min="0" step="1" id="trajScrub" aria-label="Simulation frame">
    </div>`
  document.querySelector('main').prepend(panel)
  return {context,panel}
}

export function mountPlayback(io,projects=()=>[],onMotion=null,onTrack=null) {
  const {context,panel}=build()
  let session
  function stop() {
    if(!session) return
    session.playing=false
    clearTimeout(session.tick)
    clearTimeout(session.debounce)
    $('Play').innerHTML=play
  }
  function close() {
    if(!session) return
    stop()
    session.view?.dispose()
    session=null
    document.body.classList.remove('playingTrajectory')
    context.hidden=panel.hidden=true
  }
  function message(text,retry=false) {
    $('Note').textContent=text
    $('Message').hidden=!text
    $('Retry').hidden=!retry
  }
  function failed(error) {
    stop()
    message(error.message||String(error),true)
    $('Scrub').value=session.index
    $('Next').disabled=$('Back').disabled=$('Play').disabled=$('Scrub').disabled=true
  }
  async function open(id,analysis,frame) {
    close()
    const s=session={id,index:0,playing:false,seq:0,ids:[],frame}
    document.body.classList.add('playingTrajectory')
    panel.hidden=context.hidden=false
    $('Tools').hidden=$('Transport').hidden=$('Clear').hidden=$('Legend').hidden=true
    $('Pocket').hidden=!frame?.pocket
    for(const key of ['Title','Id','Count','Rmsd','Selected']) $(key).textContent=''
    $('Close').focus({preventScroll:true})
    message('Checking the submitted revision and atom map…')
    try {
      const meta=await io.compute('playback',{id})
      if(s!==session) return
      if(meta.id!==id) throw Error('This simulation belongs to a different task.')
      Object.assign(s,createSession(meta),{meta})
      $('Title').textContent=meta.name
      $('Title').title=meta.name
      $('Id').textContent='Input '+meta.digest.slice(0,10)
      $('Id').title='Submitted PDB · SHA-256 '+meta.digest
      $('Replica').replaceChildren(...meta.replicas.map(n=>new Option(String(n),String(n))))
      $('Replica').disabled=meta.replicas.length===1
      if(frame){
        const {token,replica,timePs}=frame
        if(token!==meta.token||!meta.replicas.includes(replica)||!Number.isSafeInteger(timePs)||timePs<meta.stride||
           timePs>meta.production||timePs%meta.stride){
          delete s.meta
          throw Error('The original trajectory or frame is unavailable. Check the source task and replica.')
        }
        $('Replica').value=String(replica)
        s.index=meta.eq/meta.eqStride+timePs/meta.stride
        if(frame.blocks){
          if(frame.digest!==meta.digest||frame.index!==s.index){
            delete s.meta
            throw Error('Frame mapping changed. Recompute the track.')
          }
          s.anchor={index:s.index,replica,block:frame.blocks.find(b=>b.endPs===Math.ceil((timePs+meta.eq)/meta.step)*meta.step)?.sha256}
          if(!s.anchor.block){
            delete s.meta
            throw Error('The report has no verified block for this frame.')
          }
          if(frame.fitIds?.length){
            meta.fit='track ('+frame.fitIds.length+')'
            s.fitIds=frame.fitIds
          }
          s.tracked=frame.atoms.map(id=>id-1)
        }
      }
      $('Style').value=meta.sites>350&&!frame?.pocket?'backbone':'sticks'
      $('Mode').value='orbit'
      $('Align').checked=$('Overlay').checked=true
      $('Source').textContent='Input r'+meta.revision
      $('FitName').textContent='Fit '+meta.fit
      $('Count').textContent=meta.sites.toLocaleString()+' matched heavy atoms'
      $('Count').title='Only protein atoms shared by the submitted and prepared structures are shown.'
      $('Tools').hidden=false
      $('Scrub').max=meta.frames-1
      $('Scrub').value=0
      $('Next').disabled=$('Back').disabled=$('Play').disabled=$('Scrub').disabled=true
      await reload()
      if(analysis&&session===s)analyze(analysis)
    } catch(error) {
      if(s===session) failed(error)
    }
  }
  function options() {
    return {trajectory:true,style:$('Style').value,mode:$('Mode').value,ghost:$('Overlay').checked?session.source:null}
  }
  function reload() {
    stop()
    const s=session
    s.pages=new Map()
    s.align=$('Align').checked
    $('Pocket').disabled=true
    s.replica=+$('Replica').value
    $('Canvas').hidden=true
    $('Rmsd').textContent=$('Selected').textContent=''
    $('Clear').hidden=true
    $('Next').disabled=$('Back').disabled=$('Play').disabled=$('Scrub').disabled=true
    return seek(s.index,true)
  }
  // Cache only the current page and its neighbors. Coalesce requests during scrubbing.
  function pageAt(s,start) {
    const pages=s.pages
    if(!pages.has(start)) {
      const request={id:s.id,token:s.meta.token,replica:s.replica,align:s.align,start}
      if(s.fitIds)request.fitIds=s.fitIds
      const pending=io.compute('playback',request).then(data=>decodePage(s.meta,request,data))
      pages.set(start,pending)
      pending.catch(()=>{if(pages.get(start)===pending)pages.delete(start)})
      if(pages.size>3) pages.delete(pages.keys().next().value)
    }
    return pages.get(start)
  }
  function schedule() {
    const s=session
    clearTimeout(s.tick)
    if(s.playing) s.tick=setTimeout(()=>seek(s.index+1),1000/+$('Speed').value)
  }
  async function seek(index,reset=false) {
    const s=session,{meta}=s,seq=++s.seq
    const start=Math.floor(index/meta.chunk)*meta.chunk
    if(index<0||index>=meta.frames) return stop()
    if(!s.pages.has(start)) message('Loading frame '+(index+1)+'…')
    try {
      const a=s.anchor
      let page
      if(a&&a.index===index&&s.replica===a.replica){
        const request={id:s.id,token:meta.token,replica:s.replica,align:s.align,start:index,block:a.block}
        if(s.fitIds)request.fitIds=s.fitIds
        page=decodePage(meta,request,await io.compute('playback',request))
      }else page=await pageAt(s,start)
      if(session!==s||seq!==s.seq) return
      const rmsd=page.apply(s.model,index)
      s.index=index
      $('Transport').hidden=$('Canvas').hidden=false
      if(!s.view) s.view=new Viewport($('Canvas'),{pick})
      if(!s.view.model){
        if(s.tracked)s.view.compoundMatch={model:s.model,atoms:s.tracked}
        s.view.setModel(s.model,options())
      }
      else {
        s.view.rebuild(true)
        if(reset) s.view.fit()
      }
      if(s.frame?.pocket&&reset){
        $('Pocket').disabled=!s.align
        s.view.dockOverlay({sphere:s.align?s.frame.pocket:null})
        if(s.align)focusPocket()
      }
      updateSelection()
      const time=timeAt(meta,index)
      $('Rmsd').textContent=meta.fit+' RMSD  '+rmsd.toFixed(3)+' Å'+(s.align?'':' · unaligned')
      $('Rmsd').title='Root mean square displacement from the submitted coordinates'
      $('Phase').textContent=!time?'Minimized':time<=meta.eq?'Equilibration':'Production'
      const production=time>meta.eq
      $('Time').textContent=(production?time-meta.eq:time).toLocaleString()+' ps'
      $('Time').title=production?'Production time · '+time.toLocaleString()+' ps including equilibration':'Elapsed simulation time'
      $('Frame').textContent='Frame '+(index+1).toLocaleString()+' / '+meta.frames.toLocaleString()
      $('Scrub').value=index
      $('Scrub').setAttribute('aria-valuetext',$('Frame').textContent+', '+$('Phase').textContent+' '+$('Time').textContent)
      $('Back').disabled=index===0
      $('Next').disabled=index===meta.frames-1
      $('Scrub').disabled=$('Play').disabled=$('Fit').disabled=$('Image').disabled=false
      message('')
      if(index===meta.frames-1) stop()
      else if(s.playing) {
        const next=start+meta.chunk
        if(next<meta.frames&&index>=next-Math.ceil(meta.chunk/2)) pageAt(s,next)
        schedule()
      }
    } catch(error) {
      if(session===s&&seq===s.seq) failed(error)
    }
  }
  function pick(id,e) {
    const {model,view,ids}=session
    const selected=session.ids=id<0?[]:e?.shiftKey&&ids.length&&!ids.includes(id)?[ids.at(-1),id]:[id]
    view.update({selected:model.atoms[id]?.ri??-1,atom:id,distance:selected})
    updateSelection()
  }
  function updateSelection() {
    const {model,source,ids}=session
    const text=ids.map(id=>{
      const atom=model.atoms[id],r=model.residues[atom.ri]
      return [r.chain,r.name+' '+r.number+r.icode,atom.name].filter(Boolean).join(' ')
    })
    $('Clear').hidden=!ids.length
    if(!ids.length&&session.frame?.pocket){
      const {anchor,index,replica,frame,tracked,align}=session,p=frame.pocket
      const here=anchor.index===index&&anchor.replica===replica
      const value=here&&align&&p.value!=null?' · '+frame.label.replace(' (Å³)','')+' '+Number(p.value.toFixed(4))+' Å³':''
      const group=!tracked.length?'':' · Orange · '+tracked.length+(p.omitted?' omitted in comparison':' center atom'+(tracked.length===1?'':'s'))
      $('Selected').textContent=(align?'Pocket sphere · radius '+p.radius+' Å':'Enable Fit to show the pocket sphere')+group+value
    }
    else if(!ids.length&&session.tracked)$('Selected').textContent='Orange · '+session.frame.label+' · '+session.tracked.length+' mapped atom'+(session.tracked.length===1?'':'s')
    else if(!ids.length) $('Selected').textContent='Pick an atom to track displacement. Shift-click a second atom for distance.'
    else if(ids.length===2) $('Selected').textContent=text.join(' ↔ ')+'   '+measure(model,ids)+'  ·  input '+measure(source,ids)
    else {
      const a=model.atoms[ids[0]],b=source.atoms[ids[0]]
      $('Selected').textContent=text[0]+'   '+Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z).toFixed(2)+' Å from input'
      if(session.map) {
        const {label,samples,unit}=session.map
        const value=samples[a.ri]
        $('Selected').textContent+=value==null?' · outside region':' · '+label+' '+value.toFixed(unit==='%'?1:3)+' '+unit
      }
    }
  }
  $('Clear').onclick=()=>pick(-1)
  function analyze(analysis) {
    stop()
    const s=session
    openEnsemble(io,s,projects(),id=>{if(session===s&&s.view)pick(id)},map=>{
      if(session!==s||!s.view)throw Error('Wait for the trajectory to finish loading.')
      s.map=map
      $('Metric').textContent=map.label
      $('Scope').textContent=map.source
      $('Max').textContent=map.max+' '+map.unit
      $('Legend').hidden=false
      s.view.update({residueColors:map.colors})
      updateSelection()
    },analysis,g=>{
      if(session!==s)return
      $('Replica').value=String(g.replica)
      s.index=s.meta.eq/s.meta.eqStride+g.timePs/s.meta.stride
      if(s.map)$('ResetMap').click()
      reload()
    })
  }
  $('ResetMap').onclick=()=>{
    session.map=null
    $('Legend').hidden=true
    session.view.update({residueColors:null})
    updateSelection()
  }
  $('Track').hidden=!onTrack
  $('Track').onclick=()=>{
    stop()
    if(session?.meta)onTrack({id:session.id,token:session.meta.token,replica:session.replica,
      picked:session.ids.map(i=>i+1),job:session.frame?.track,metric:session.frame?.metric,
      timePs:timeAt(session.meta,session.index)-session.meta.eq})
  }
  $('Helicity').hidden=!onMotion
  $('Helicity').onclick=()=>{
    stop()
    if(session?.meta)onMotion({tab:'helicity',id:session.id,token:session.meta.token,replica:session.replica,startPs:0,endPs:session.meta.production})
  }
  $('Analyze').onclick=()=>analyze()
  $('Close').onclick=close
  $('Retry').onclick=()=>session.meta?reload():open(session.id,null,session.frame)
  $('Align').onchange=$('Replica').onchange=reload
  $('Overlay').onchange=$('Mode').onchange=$('Style').onchange=()=>{
    session.view?.update(options())
    if(session.view) $('Canvas').focus({preventScroll:true})
  }
  $('Fit').onclick=()=>session.view?.fit()
  function focusPocket(){
    if(!session?.align||!session.frame?.pocket)return
    const {center,radius}=session.frame.pocket
    session.view?.fitGrid({center,size:Array(3).fill(2*radius+3)})
  }
  $('Pocket').onclick=focusPocket
  $('Image').onclick=async()=>{
    const s=session
    if(!s.view) return
    stop()
    try {await io.write('png','Simulation '+s.id.slice(0,8)+' replica '+s.replica+' frame '+(s.index+1),s.view.snapshot(),null)}
    catch(error){if(session===s)message(error.message,true)}
  }
  $('Play').onclick=()=>{
    const s=session
    if(s.playing) return stop()
    clearTimeout(s.debounce)
    s.playing=true
    $('Play').innerHTML=pause
    if(s.index===s.meta.frames-1) seek(0)
    else schedule()
  }
  $('Back').onclick=()=>{stop();seek(session.index-1)}
  $('Next').onclick=()=>{stop();seek(session.index+1)}
  $('Scrub').oninput=e=>{
    stop()
    const s=session,index=+e.target.value
    ++s.seq
    const cached=s.pages.has(Math.floor(index/s.meta.chunk)*s.meta.chunk)
    if(cached) seek(index)
    else {
      message('Seeking '+timeAt(s.meta,index).toLocaleString()+' ps…')
      s.debounce=setTimeout(()=>seek(index),100)
    }
  }
  document.addEventListener('keydown',e=>{
    if(!session||e.defaultPrevented||document.querySelector('dialog[open]:not([data-workspace-docked])')) return
    if(e.key==='Escape') {e.preventDefault();close()}
    else if(e.target.closest('#trajCanvas')&&!e.ctrlKey&&!e.altKey&&!e.metaKey) {
      const key={ArrowLeft:'Back',ArrowRight:'Next',Space:'Play'}[e.code]
      if(key) {e.preventDefault();$(key).click()}
    }
  })
  window.addEventListener('studio-playback',e=>open(e.detail.id,e.detail.analysis))
  return {open,close,pause:stop}
}
