import * as THREE from './node_modules/three/build/three.module.js'
import {Viewport} from './viewport.js'
import {parsePDB} from './model.js'
import {listDynamics,listMotion,queueModes,queueHelicity,readMotion,exportMotion,importMotion,reportCSV} from './motion-api.js'

const node=(tag,text,cls)=>{
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  if(cls)n.className=cls
  return n
}
const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—'
const sd=x=>Number.isFinite(x)?(100*x).toFixed(1)+' pp':'—'
const siteName=s=>(s.chain||'–')+' · '+s.name+' '+s.position
const nfmt=n=>n.toLocaleString('en-US')
const btn=(text,onClick,cls='')=>{
  const b=node('button',text,cls)
  b.type='button'
  b.onclick=onClick
  return b
}
const icon=(path)=>'<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="'+path+'"/></svg>'
const playLabel=icon('M3 1L15 8L3 15Z')+'Play',pauseLabel=icon('M3 2H7V14H3ZM9 2H13V14H9Z')+'Pause'
const panel=`
<header><h2 id="msTitle">Molecular motion</h2>
  <button id="msImport" class="outline" title="Replay a saved .psmotion file without a Scheduler">Open report…</button>
  <button id="msExport" class="outline" disabled title="Save data and the current selection for offline replay">Save report…</button>
  <button id="msCsv" class="outline" disabled>CSV</button><button id="msDone">Done</button>
</header>
<div id="msTabs" role="tablist" aria-label="Motion analysis">
  <button id="msModes" role="tab" aria-controls="msWork">Normal modes</button>
  <button id="msHelicity" role="tab" aria-controls="msWork">Peptide helicity</button>
</div>
<div id="msBar">
  <label>Analysis<select id="msJob"></select></label>
  <button id="msNew" class="outline">New analysis</button>
  <button id="msRefresh" class="outline">Refresh</button>
  <button id="msShow" hidden>Show in Scheduler</button>
</div>
<div id="msWork" role="tabpanel"></div>
<div id="msStatus" role="status" aria-live="polite"></div>`

// Reuse Designer's orbit, zoom, picking and keyboard controls. Build the trace
// topology once on the unperturbed coordinates. Every deformation is from the
// original Cα positions, never from the last displayed pose.
function modeViewer(canvas,report,pick){
  const model=parsePDB(report.pdb),atoms=model.atoms
  if(atoms.length!==report.sites.length||atoms.some((a,i)=>a.name!=='CA'||a.ri!==i))
    throw Error('The Cα trace does not match the numbered sites.')
  const ref=atoms.map(a=>new THREE.Vector3(a.x,a.y,a.z)),links=[]
  for(let i=1;i<ref.length;i++){
    const a=model.residues[i-1],b=model.residues[i],gap=ref[i].distanceTo(ref[i-1])
    if(a.chain===b.chain&&a.segment===b.segment&&gap>0.1&&gap<=4.8)links.push(i)
  }
  const view=new Viewport(canvas,{pick})
  view.setModel(model,{style:'backbone',trajectory:true,ghost:model})
  for(const child of [...view.base.children]){
    child.removeFromParent()
    child.geometry?.dispose()
    child.material?.dispose()
    child.dispose?.()
  }
  const color=new THREE.Color(),up=new THREE.Vector3(0,1,0)
  const sphere=new THREE.InstancedMesh(new THREE.SphereGeometry(1,16,12),new THREE.MeshPhongMaterial(),atoms.length)
  const bonds=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,12),new THREE.MeshPhongMaterial(),links.length*2)
  sphere.userData.ids=atoms.map((_,i)=>i)
  bonds.userData.ids=links.flatMap(i=>[i-1,i])
  view.base.add(sphere,bonds)
  const moved=ref.map(p=>p.clone()),obj=new THREE.Object3D(),d=new THREE.Vector3()
  function paint(lengths,selected){
    const max=Math.max(...lengths)||1
    sphere.userData.ids.forEach(i=>{
      color.setHex(0x1c68a8).lerp(new THREE.Color(0x039774),lengths[i]/max)
      sphere.setColorAt(i,i===selected?new THREE.Color(0xef811d):color)
    })
    bonds.userData.ids.forEach((i,k)=>{sphere.getColorAt(i,color);bonds.setColorAt(k,color)})
    for(const m of [sphere,bonds])if(m.instanceColor)m.instanceColor.needsUpdate=true
  }
  function draw(vector,factor,selected){
    obj.quaternion.identity()
    for(let i=0;i<ref.length;i++){
      moved[i].fromArray(vector[i]).multiplyScalar(factor).add(ref[i])
      obj.position.copy(moved[i])
      obj.scale.setScalar(i===selected?1.05:.55)
      obj.updateMatrix()
      sphere.setMatrixAt(i,obj.matrix)
    }
    for(let j=0;j<links.length;j++){
      const i=links[j],a=moved[i-1],b=moved[i]
      d.subVectors(b,a)
      obj.scale.set(.34,d.length()/2,.34)
      obj.quaternion.setFromUnitVectors(up,d.normalize())
      for(const k of [0,1]){
        obj.position.lerpVectors(a,b,.25+.5*k)
        obj.updateMatrix()
        bonds.setMatrixAt(j*2+k,obj.matrix)
      }
    }
    for(const m of [sphere,bonds]){
      m.instanceMatrix.needsUpdate=true
      m.boundingSphere=null
    }
    view.request()
  }
  return {paint,draw,fit:()=>view.fit(),ghost:b=>{view.reference.visible=b;view.request()},dispose:()=>view.dispose()}
}

function surface(canvas,draw,onpick){
  function redraw(){
    const {clientWidth:w,clientHeight:h}=canvas
    if(!w||!h)return
    const scale=Math.min(devicePixelRatio,2)
    canvas.width=Math.round(w*scale)
    canvas.height=Math.round(h*scale)
    const c=canvas.getContext('2d')
    c.scale(scale,scale)
    draw(c,w,h)
  }
  const watcher=new ResizeObserver(redraw)
  watcher.observe(canvas)
  canvas.onclick=e=>{
    const b=canvas.getBoundingClientRect()
    onpick((e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height)
  }
  return {redraw,dispose:()=>watcher.disconnect()}
}

export async function openMotionStudio(ctx,payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.querySelector('dialog#motionStudio:not([open])')?.remove()
  if(!document.getElementById('motionStudioStyle'))document.head.append(Object.assign(node('link'),{
    id:'motionStudioStyle',rel:'stylesheet',href:new URL('./motion-studio.css',import.meta.url).href}))
  const dialog=node('dialog')
  dialog.id='motionStudio'
  dialog.setAttribute('aria-labelledby','msTitle')
  dialog.innerHTML=panel
  const $=k=>dialog.querySelector('#ms'+k)
  const {io,current,act}=ctx,doc=current()
  let tab=payload.tab==='helicity'?'helicity':'modes',jobs=[],jobId='',report,clean=()=>{},pause=()=>{}
  let mode=0,index=0,replica=1,busy=false,poll
  const status=(message='',error=false)=>{
    $('Status').textContent=message
    $('Status').classList.toggle('msError',error)
  }
  const protect=fn=>async(...args)=>{
    if(busy||!dialog.open)return
    busy=true
    dialog.setAttribute('aria-busy','true')
    for(const id of ['Tabs','Bar','Work','Import','Export','Csv'])$(id).inert=true
    try{await fn(...args)}
    catch(e){if(dialog.open)status(e.message||String(e),true);else ctx.notify?.(e.message||String(e))}
    finally{
      for(const id of ['Tabs','Bar','Work','Import','Export','Csv'])$(id).inert=false
      busy=false
      dialog.setAttribute('aria-busy','false')
    }
  }
  function clear(){
    clearTimeout(poll)
    clean()
    clean=()=>{};pause=()=>{}
    $('Work').replaceChildren()
    $('Export').disabled=$('Csv').disabled=true
    report=null
  }
  function controls(){
    const modes=tab==='modes'
    for(const [k,on] of [['Modes',modes],['Helicity',!modes]]){
      $(k).setAttribute('aria-selected',String(on))
      $(k).tabIndex=on?0:-1
    }
    $('Work').setAttribute('aria-labelledby',modes?'msModes':'msHelicity')
    $('Job').replaceChildren(new Option('New '+(modes?'normal modes':'helicity')+' analysis',''))
    if(report&&!jobId)$('Job').add(new Option('Offline · '+report.name,'offline'))
    for(const job of jobs.filter(j=>j.kind===tab)){
      $('Job').add(new Option(job.state+' · '+job.name+' · '+job.id.slice(0,8),job.id))
    }
    $('Job').value=jobId||(report?'offline':'')
    $('Job').title=$('Job').selectedOptions[0]?.textContent||''
    $('Show').hidden=!jobId
    $('New').disabled=!jobId&&!report
    $('Export').disabled=$('Csv').disabled=!report
  }
  function warningArea(r){
    if(!r.warnings?.length)return
    const d=node('details',null,'msNotes')
    d.append(node('summary',r.warnings.length+' measurement note'+(r.warnings.length===1?'':'s')))
    for(const s of r.warnings)d.append(node('p',s))
    $('Work').append(d)
  }
  function transport(max,phase=false){
    const box=node('div',null,'msTransport')
    box.innerHTML=`<button id="msPlay" class="primary">${playLabel}</button>
      <label>Speed<select id="msSpeed"><option value=".25">¼×</option><option value=".5">½×</option><option selected value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label>
      <input type="range" id="msSeek" aria-label="${phase?'Phase in degrees':'Sampled frame'}" min="0" step="1" max="${max}" value="0">
      <output id="msTime" for="msSeek"></output>`
    let clock=0,then=0,t=0
    pause=()=>{
      cancelAnimationFrame(clock)
      clock=0
      $('Play').innerHTML=playLabel
    }
    const advance=now=>{
      const step=Math.max(0,Math.min(120,now-then))
      then=now
      t+=step*Number($('Speed').value)*(phase ? .09 : .005)
      const n=Number($('Seek').max)+1
      if(t>=n)t%=n
      const k=Math.floor(t)
      if(k!==+$('Seek').value){
        $('Seek').value=k
        $('Seek').oninput()
      }
      clock=requestAnimationFrame(advance)
    }
    $('Work').append(box)
    $('Play').onclick=()=>{
      if(clock)return pause()
      $('Play').innerHTML=pauseLabel
      t=+$('Seek').value
      then=performance.now()
      clock=requestAnimationFrame(advance)
    }
    $('Seek').onpointerdown=$('Seek').onkeydown=pause
    return box
  }

  function modes(r){
    const area=node('div',null,'msColumns')
    area.innerHTML=`
    <div id="msModePane">
      <div class="msLine"><b>Cα normal modes</b></div>
      <div id="msModeInfo"></div>
      <div class="msLegend"><span>Mode</span><span>Eigenvalue</span></div>
      <div id="msList" aria-label="Positive normal modes"></div>
      <div class="msNote">Smaller eigenvalues indicate softer directions in this network. Magnitudes use relative units.</div>
    </div>
    <div id="msStage">
      <div class="msLine">
        <label>RMS amplitude (Å)<input id="msAmplitude" type="range" min="0" max="3" step=".1" value=".5"></label>
        <output for="msAmplitude" id="msAmp">0.5</output><span class="flex"></span>
        <label><input type="checkbox" id="msRef" checked>Reference</label><button id="msFit" class="outline">Fit view</button>
      </div>
      <div id="msViewer">
        <div id="msModel"></div><b id="msTag"></b>
        <div id="msKey">Less <i></i> More displacement</div>
      </div>
    </div>`
    $('Work').append(area)
    $('ModeInfo').textContent=nfmt(r.sites.length)+' residues · '+r.cutoff+' Å cutoff · '+r.zeroModes+' zero modes excluded'
    const profile=node('div',null,'msProfile')
    profile.innerHTML=`<div class="msLine"><b>Relative displacement</b>
      <span class="flex"></span>
      <select id="msResidue" aria-label="Selected residue"></select><output id="msLength"></output>
    </div><canvas id="msBars" role="img" aria-label="Displacement by residue. Use the residue list to read each value."></canvas>`
    $('Stage').append(profile)
    $('Residue').replaceChildren(...r.sites.map((s,i)=>new Option(siteName(s),i)))
    let viewer,lengths,max,selected=0
    const graph=surface($('Bars'),(c,w,h)=>{
      const width=w/lengths.length
      lengths.forEach((v,i)=>{
        c.fillStyle=i===selected?'#e78519':v>=max/2?'#168472':'#306fa2'
        const y=Math.max(1,(h-3)*v/max)
        c.fillRect(i*width,h-y,Math.max(1,width-1),y)
      })
      c.fillStyle='#e78519'
      c.fillRect(Math.min(w-2,Math.max(0,(selected+.5)*width-1)),0,2,h)
    },x=>select(Math.min(lengths.length-1,Math.floor(x*lengths.length))))
    function draw(){
      const phase=+$('Seek').value
      const factor=Math.sin(phase*Math.PI/180)*+$('Amplitude').value
      viewer?.draw(r.modes[mode].vector,factor,selected)
      $('Time').textContent='Phase '+phase+'°'
      $('Seek').setAttribute('aria-valuetext',$('Time').textContent)
    }
    function select(i){
      if(!Number.isInteger(i)||i<0||i>=lengths.length)return
      selected=i
      $('Residue').value=i
      $('Length').textContent=lengths[i].toFixed(3)+' × RMS'
      graph.redraw()
      viewer?.paint(lengths,selected)
      draw()
    }
    function choose(k){
      mode=k
      $('Tag').textContent='Mode '+(k+1)+' · illustrative displacement'
      for(const [i,b] of Array.from($('List').children).entries())b.setAttribute('aria-pressed',String(i===k))
      lengths=r.modes[k].vector.map(v=>Math.hypot(...v))
      max=Math.max(...lengths)||1
      select(lengths.indexOf(max))
    }
    try{viewer=modeViewer($('Model'),r,select)}
    catch(e){
      $('Model').append(node('p','3D viewer unavailable. '+e.message,'msNote'))
      $('Fit').disabled=$('Ref').disabled=true
    }
    const transportBar=transport(359,true)
    $('Stage').insertBefore(transportBar,profile)
    $('Seek').value=90
    $('Seek').oninput=draw
    $('Residue').onchange=()=>select(+$('Residue').value)
    $('Amplitude').oninput=()=>{$('Amp').textContent=(+$('Amplitude').value).toFixed(1);draw()}
    $('Fit').onclick=()=>viewer?.fit()
    $('Ref').onchange=()=>viewer?.ghost($('Ref').checked)
    for(const [k,m] of r.modes.entries()){
      const b=btn('',()=>choose(k))
      b.append(node('strong','Mode '+(k+1)),node('span',m.eigenvalue.toPrecision(5)))
      b.setAttribute('aria-label','Mode '+(k+1)+', eigenvalue '+m.eigenvalue.toPrecision(6))
      $('List').append(b)
    }
    clean=()=>{pause();viewer?.dispose();graph.dispose()}
    choose(mode)
    $('List').children[mode]?.scrollIntoView({block:'nearest'})
    warningArea(r)
    status('Illustration of one elastic mode. Phase and speed do not represent simulation time. Orange marks the selected residue.')
  }

  function helicity(r){
    const h=node('div')
    h.id='msHelix'
    h.innerHTML=`
      <div id="msSummary" class="msLine"><b>α-helical geometry</b><span id="msWindow"></span>
        <span class="flex"></span><span>Mean</span><strong id="msMean"></strong><span>Run SD</span><strong id="msSD"></strong></div>
      <div id="msGrid">
        <div id="msHeatPane">
          <div id="msReplicaBar"></div>
          <div class="msLine"><b id="msFrame"></b><span class="flex"></span>
            <span class="msSwatch msPositive"></span> Helical <span class="msSwatch msZero"></span> Other <span class="msSwatch msNA"></span> No data</div>
          <div id="msPlot"><div id="msYAxis" aria-label="Residue ordinal"><span>1</span><b>Residue</b><span></span></div>
            <canvas id="msGridCanvas" role="img" aria-label="Helicity by residue and sampled frame. Use the frame slider and residue list to inspect cells."></canvas></div>
          <div class="msAxis"><span id="msFirst"></span><span>Production time (ps)</span><span id="msLast"></span></div>
          <div class="msLine" id="msReading"><b id="msSite"></b><span id="msState"></span><span class="flex"></span>
            <button id="msTrack" class="outline" title="Set up measurements for these replicas and sampling times">Track features</button>
            <button id="msJump" class="outline">Open frame</button></div>
        </div>
        <div id="msRight">
          <div class="msLine"><b>Residues</b><span class="flex"></span><input id="msFilter" type="search" placeholder="Chain, name or site" aria-label="Filter residues"></div>
          <div id="msTableWrap"><table id="msResidues">
            <thead><tr><th>Site</th><th>Mean</th><th>SD (pp)</th><th>Runs</th><th id="msRunHead"></th></tr></thead><tbody></tbody>
          </table></div>
          <div class="msNote">Mean across measured runs. Sample SD in percentage points (pp). A dash means insufficient data.</div>
        </div>
      </div>
      <div id="msMissing" hidden></div>`
    $('Work').append(h)
    const bar=transport(1)
    $('HeatPane').insertBefore(bar,$('Reading'))
    $('Mean').textContent=pct(r.mean)
    $('SD').textContent=sd(r.sd)
    $('YAxis').lastElementChild.textContent=r.sites.length
    $('Window').textContent=r.startPs+'–'+r.endPs+' ps · sample step '+r.stride*r.every+' ps'
    let currentRun,selected=0,map,buttons=[]
    const step=r.stride*r.every
    const first=Math.max(r.stride,Math.ceil(r.startPs/r.stride)*r.stride)
    const count=Math.max(1,Math.floor((r.endPs-first)/step)+1)
    const column=t=>Math.round((t-first)/step)
    const matrix=surface($('GridCanvas'),(c,w,h)=>{
      c.fillStyle='#bbc1c7'
      c.fillRect(0,0,w,h)
      c.imageSmoothingEnabled=false
      if(map)c.drawImage(map,0,0,w,h)
      c.fillStyle='#da710c'
      const dx=w/count,dy=h/r.sites.length
      c.fillRect(0,Math.min(h-1,Math.max(0,(selected+.5)*dy-1)),w,1.5)
      if(currentRun.times.length){
        const x=(column(currentRun.times[index])+.5)*dx
        c.fillRect(Math.min(w-2,Math.max(0,x-1)),0,2,h)
      }
    },(x,y)=>{
      pause()
      const target=first+Math.floor(x*count)*step
      const i=currentRun.times.indexOf(target)
      if(i<0){status('No measurement at '+target+' ps for this replica.',true);return}
      index=i
      select(Math.min(r.sites.length-1,Math.floor(y*r.sites.length)),true)
    })
    clean=()=>{pause();matrix.dispose()}
    // Bound the raster. At subpixel resolution sample an actual cell, never
    // imply a new classification by averaging neighboring states.
    function paintMatrix(){
      map=node('canvas')
      map.width=Math.min(2400,count)
      map.height=Math.min(1500,r.sites.length)
      const c=map.getContext('2d')
      const image=c.createImageData(map.width,map.height)
      const frameAt=new Map(currentRun.times.map((t,i)=>[column(t),i]))
      for(let x=0;x<map.width;x++){
        const k=frameAt.get(Math.floor((x+.5)*count/map.width))
        if(k==null)continue
        const states=currentRun.states[k]
        for(let y=0;y<map.height;y++){
          const i=Math.floor((y+.5)*r.sites.length/map.height)
          const color=states[i]==='1'?[11,128,115]:states[i]==='0'?[212,235,240]:[187,193,199]
          const p=(y*map.width+x)*4
          image.data[p]=color[0];image.data[p+1]=color[1];image.data[p+2]=color[2];image.data[p+3]=255
        }
      }
      c.putImageData(image,0,0)
    }
    function draw(){
      const time=currentRun.times[index]
      const state=currentRun.states[index]?.[selected]
      $('Site').textContent=siteName(r.sites[selected])
      $('State').textContent=state==='1'?'Helical':state==='0'?'Other':'No data'
      $('Time').textContent=time==null?'—':nfmt(time)+' ps'
      $('Frame').textContent=time==null?'No frames':'Sample '+nfmt(index+1)+' / '+nfmt(currentRun.times.length)
      $('Seek').setAttribute('aria-valuetext',$('Frame').textContent+' at '+$('Time').textContent)
      $('Seek').value=index
      matrix.redraw()
    }
    function select(i,reveal){
      if(reveal&&buttons[i]?.hidden){$('Filter').value='';filter()}
      buttons[selected]?.firstChild.firstChild.setAttribute('aria-pressed','false')
      buttons[selected]?.classList.remove('msChosen')
      selected=i
      buttons[i].firstChild.firstChild.setAttribute('aria-pressed','true')
      buttons[i].classList.add('msChosen')
      if(reveal)buttons[i].scrollIntoView({block:'nearest'})
      draw()
    }
    function filter(){
      const query=$('Filter').value.trim().toLowerCase()
      buttons.forEach((b,i)=>{b.hidden=!siteName(r.sites[i]).toLowerCase().includes(query)})
    }
    function useRun(run,k){
      pause()
      currentRun=run
      replica=run.replica
      index=Math.max(0,Math.min(k,run.times.length-1))
      $('RunHead').textContent='R'+replica
      for(const b of $('ReplicaBar').children)b.setAttribute('aria-pressed',String(+b.value===replica))
      $('Seek').max=Math.max(0,run.times.length-1)
      $('Play').disabled=$('Seek').disabled=run.times.length<2
      $('First').textContent=nfmt(first)
      $('Last').textContent=nfmt(first+(count-1)*step)
      const available=dynamics.some(source=>source.id===r.parent&&source.token===r.token&&source.replicas.includes(replica))
      $('Jump').disabled=!run.times.length||!available
      $('Track').disabled=!available
      $('Jump').title=!available?'The original trajectory is unavailable on this installation.':'Open the verified saved frame in Designer'
      const missing=run.missing.map(m=>m.startPs===m.endPs?m.startPs:m.startPs+'–'+m.endPs)
      $('Missing').hidden=!missing.length
      $('Missing').textContent=missing.length?'Missing intervals (ps) · '+missing.join(', '):''
      const body=$('Residues').tBodies[0]
      body.replaceChildren()
      buttons=r.sites.map((s,i)=>{
        const tr=node('tr'),cell=node('td')
        const b=btn(siteName(s),()=>select(i))
        b.setAttribute('aria-pressed','false')
        cell.append(b)
        const a=r.perSite[i]
        tr.append(cell,node('td',pct(a.mean)),node('td',Number.isFinite(a.sd)?(100*a.sd).toFixed(1):'—'),node('td',a.n),node('td',pct(run.perSite[i])))
        body.append(tr)
        return tr
      })
      paintMatrix()
      filter()
      select(selected)
    }
    $('Seek').oninput=()=>{index=+$('Seek').value;draw()}
    $('Filter').oninput=filter
    for(const run of r.runs){
      const b=btn('',()=>useRun(run,Math.max(0,run.times.indexOf(currentRun.times[index]))))
      b.value=run.replica
      b.append(node('b','Replica '+run.replica),node('strong',pct(run.fraction)),node('small',nfmt(run.times.length)+' frames'))
      $('ReplicaBar').append(b)
    }
    $('Track').onclick=protect(async()=>{
      pause()
      const {parent:id,token,runs,startPs,endPs,every}=r
      dialog.close()
      await act('featureTrack',{id,token,runs:runs.map(a=>a.replica),startPs,endPs,every})
    })
    $('Jump').onclick=protect(async()=>{
      pause()
      const frame={id:r.parent,token:r.token,replica,timePs:currentRun.times[index]}
      if(!(await listDynamics(io)).some(d=>d.id===frame.id&&d.token===frame.token&&d.replicas.includes(replica)))
        throw Error('The original trajectory is unavailable. You can still inspect the saved measurements.')
      if(!dialog.open)return
      dialog.close()
      await act('motionFrame',frame)
    })
    useRun(r.runs.find(a=>a.replica===replica)||r.runs[0],index)
    warningArea(r)
    status('Each row is one residue. Teal requires at least 3 linked residues with φ −90° to −30° and ψ −77° to −17°. Missing observations are excluded.')
  }

  let dynamics=[]
  function show(data,id='',selection={}){
    clear()
    report=data;jobId=id;tab=data.kind
    mode=selection.mode??0;replica=selection.replica??1;index=selection.index??0
    controls()
    if(tab==='modes')modes(report)
    else helicity(report)
  }
  async function showJob(id){
    clear()
    jobId=id
    controls()
    const job=jobs.find(j=>j.id===id)
    if(!job)throw Error('This job is unavailable. Refresh the list or open a saved report.')
    if(job.state==='Complete'){
      status('Verifying saved measurements…')
      const data=await readMotion(io,id)
      if(dialog.open)show(data,id)
      return
    }
    const box=node('div',null,'msPending')
    box.append(node('h3',job.name),node('p',job.state+' · '+Math.round(job.progress||0)+'%'),
      Object.assign(node('progress'),{max:100,value:job.progress||0}),
      node('p',job.message||'Open Scheduler to check the queue.'))
    $('Work').append(box)
    status('Job '+id+' · You can close this dialog while the task runs.')
    if(['Queued','Preparing','Running','Waiting','Pending','Starting'].includes(job.state)){
      poll=setTimeout(protect(async()=>{
        jobs=await listMotion(io)
        if(dialog.open&&jobId===id)await showJob(id)
      }),5000)
    }
  }
  function setup(options={}){
    clear()
    jobId=''
    controls()
    const isModes=tab==='modes'
    const form=node('form',null,'msSetup')
    form.innerHTML=`<section>
      <h3>${isModes?'Normal modes':'Peptide helicity'}</h3>
      ${isModes?`
        <p>Calculate collective directions of motion from Cα coordinates in the current model.</p>
        <label>Structure<b id="msDoc"></b></label>
        <label>Modes<input required id="msCount" type="number" min="1" max="20" value="6"></label>
        <label>Contact cutoff (Å)<input required id="msCutoff" type="number" min="6" max="20" step="0.1" value="12"></label>
        <p>Atoms within the cutoff are connected by springs. Increasing the cutoff adds connections.</p>
      `:`
        <p>Measure α-helical geometry across the production frames of one or more replicas.</p>
        <label>Trajectory<select id="msSource" required></select></label>
        <div id="msInputs"><div><b>Replicas</b><div id="msRuns"></div></div>
        <label>Start (ps)<input id="msStart" type="number" min="0" required></label>
        <label>End (ps)<input id="msEnd" type="number" min="1" required></label>
        <label>Every Nth frame<input id="msEvery" required type="number" min="1" max="1000000" value="1"></label>
        <p id="msSamples"></p></div>
      `}
      <div class="msLine"><button id="msQueue" class="primary" type="submit" data-agent-job="new">Queue analysis</button><small>Local CPU · Compute Scheduler</small></div>
    </section>
    <section id="msGuide"><b>${isModes?'Illustrative motion':'Reading the result'}</b><p>${isModes?'Play a single mode, inspect the largest displacements and compare the trace with its reference. The amplitude is adjustable. The animation does not represent elapsed time or an experimental frequency.':'The report shows a residue-by-frame map, fractions for each replica and variation between measured runs. Open an available frame in trajectory playback to inspect the coordinates.'}</p>
      <b>Offline replay</b><p>Choose Open report to view a saved .psmotion file. Save report keeps your selection and measurements. The original trajectory is needed only for 3D frame playback.</p>
    </section>`
    $('Work').append(form)
    let source,rev=doc?.cursor,model=doc?.model
    const runs=()=>[...$('Runs').querySelectorAll('input:checked')].map(b=>+b.value)
    if(isModes){
      $('Doc').textContent=doc?doc.name+' · revision '+rev:'No model selected'
      $('Queue').disabled=!model||!!doc.preview
      status('Use a single structure with 4–1,000 standard Cα sites. Choose 1–20 modes and a cutoff of 6–20 Å.')
    }else{
      const chosen=dynamics.find(d=>d.id===options.id&&(!options.token||options.token===d.token))
      $('Source').replaceChildren(...dynamics.map(d=>new Option(d.name+' · '+d.id.slice(0,8),d.id)))
      if(!dynamics.length)$('Source').add(new Option('No completed simulations',''))
      if(options.id&&!chosen)$('Source').add(new Option('Source is unavailable or changed',''))
      $('Source').value=chosen?.id??(options.id?'':dynamics[0]?.id||'')
      function samples(){
        const start=+$('Start').value,end=+$('End').value,k=+$('Every').value
        const first=Math.max(1,Math.ceil(start/source.stride))*source.stride
        const n=k>0&&start<=end&&end<=source.production?Math.max(0,1+Math.floor((end-first)/(source.stride*k))):0
        $('Samples').textContent=nfmt(n)+' scheduled samples per replica · saved every '+source.stride+' ps'
        $('Queue').disabled=!n||!runs().length
      }
      function pickSource(initial=false){
        source=dynamics.find(d=>d.id===$('Source').value)
        $('Inputs').hidden=!source
        $('Queue').disabled=!source
        if(!source){
          status(options.id?'The original trajectory is unavailable or changed. Select a verified source to start a separate analysis.':'Complete a Designer dynamics job in Scheduler, then refresh this list.',!!options.id)
          return
        }
        $('Start').max=$('End').max=source.production
        $('Start').value=initial?options.startPs??0:0
        $('End').value=initial?options.endPs??source.production:source.production
        $('Every').value=initial?options.every??1:1
        const include=i=>Array.isArray(options.runs)?options.runs.includes(i):options.replica==null||options.replica===i
        $('Runs').replaceChildren(...source.replicas.map(i=>{
          const input=Object.assign(node('input'),{type:'checkbox',value:i,checked:!initial||include(i)})
          const l=node('label')
          l.append(input,String(i))
          return l
        }))
        samples()
        status('Production time only · equilibration excluded. Sampling starts at the first saved production frame in this interval.')
      }
      $('Source').onchange=()=>pickSource()
      $('Inputs').oninput=samples
      pickSource(!!chosen)
    }
    const submit=protect(async()=>{
      const settings=isModes?{count:+$('Count').value,cutoff:+$('Cutoff').value}:
        {id:source.id,token:source.token,runs:runs(),startPs:+$('Start').value,endPs:+$('End').value,every:+$('Every').value}
      if(isModes&&(doc!==current()||doc.cursor!==rev||doc.model!==model))throw Error('The model changed. Reopen the analysis.')
      status('Submitting to Compute Scheduler…')
      const item=await(isModes?queueModes(io,doc,settings):queueHelicity(io,settings))
      if(!dialog.open)return
      jobs=[{...item,name:isModes?'Normal modes':'Peptide helicity',kind:tab,state:'Queued'},...jobs]
      await showJob(item.id)
    })
    form.onsubmit=e=>{e.preventDefault();if(!$('Queue').disabled)submit()}
  }
  async function refresh(opts={},preferred=''){
    status('Checking Scheduler history…')
    const results=await Promise.allSettled([listMotion(io),listDynamics(io)])
    if(!dialog.open)return
    jobs=results[0].value||[]
    dynamics=results[1].value||[]
    if(preferred&&preferred!=='offline'){
      if(jobs.some(j=>j.id===preferred&&j.kind===tab))return showJob(preferred)
      setup()
      throw Error('This motion report is unavailable. Verify the original compute workspace or open a saved report.')
    }
    if(report&&!jobId&&preferred==='offline'){
      const original=report
      show(original,'',{mode,index,replica})
    }else setup(opts)
    const failed=results.find(a=>a.status==='rejected')
    if(failed)status((failed.reason?.message||'Scheduler unavailable.')+' You can still open a saved report.',true)
  }
  for(const [id,key] of [['Modes','modes'],['Helicity','helicity']]){
    $(id).onclick=protect(async()=>{
      if(tab===key)return
      tab=key
      setup()
    })
    $(id).onkeydown=e=>{
      if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
        e.preventDefault()
        const other=$(e.key==='Home'?'Modes':e.key==='End'?'Helicity':key==='modes'?'Helicity':'Modes')
        other.focus();other.click()
      }
    }
  }
  $('Job').onchange=protect(async()=>{if(!$('Job').value)setup();else await showJob($('Job').value)})
  $('New').onclick=()=>setup()
  $('Refresh').onclick=protect(()=>refresh({},jobId||$('Job').value))
  $('Show').onclick=protect(async()=>{await io.pane('show',{id:jobId});dialog.close()})
  $('Done').onclick=()=>dialog.close()
  $('Import').onclick=protect(async()=>{
    pause()
    const data=await importMotion(io)
    if(data&&dialog.open)show(data.report,'',data.selection)
  })
  $('Export').onclick=protect(async()=>{
    pause()
    const out=await exportMotion(io,report,{mode,index,replica})
    if(out)status('Saved a portable report with your selection and the original measurements.')
  })
  $('Csv').onclick=protect(async()=>{
    pause()
    const out=await io.write('csv',tab==='modes'?'Normal modes':'Helicity',reportCSV(report),null)
    if(out)status('Saved the measurement table.')
  })
  dialog.addEventListener('close',()=>{clear();dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  controls()
  await protect(()=>refresh(payload,payload.jobId))()
}
