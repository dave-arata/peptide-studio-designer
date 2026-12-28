import {validScan,demoScan,sitePoint,sliceFrame,previewGrid,cameraFrame,renderSurface} from './patient-map-volume.js'
export {loadPatientScan} from './patient-map-volume.js'

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const layers=[['mri','MRI'],['surface','3D anatomy'],['rna','RNA-seq'],['biopsy','Biopsies'],['mutation','Mutations']]
const axes=['X','Y','Z']
const panel=kind=>`<div class="pm-panel pm-${kind}">
  <canvas class="pm-image" tabindex="0"></canvas><canvas class="pm-leaders" aria-hidden="true"></canvas>
  <div class="pm-markers"></div><span class="pm-caption"></span><span class="pm-hint"></span>
</div>`

function heat(value,range) {
  const end=value<0?[48,180,255]:[255,73,79]
  const fraction=Math.min(1,Math.abs(value/range))
  return 'rgb('+[255,238,178].map((v,i)=>Math.round(v+(end[i]-v)*fraction)).join(',')+')'
}
function sizeCanvas(canvas,w,h) {
  canvas.width=w
  canvas.height=h
  return canvas.getContext('2d')
}
function renderPixels(canvas,w,h,pixels) {
  sizeCanvas(canvas,w,h).putImageData(new ImageData(pixels,w,h),0,0)
}

export function createPatientMap(host,{select}={}) {
  host.classList.add('pm-map')
  host.innerHTML=`
    <div class="pm-empty" role="status"></div>
    <div class="pm-tools">
      <select aria-label="MRI slice plane" title="Native voxel axes. The second axis points up.">
        <option value="2">XY plane</option><option value="1">XZ plane</option><option value="0">YZ plane</option>
      </select>
      <select class="pm-genes" aria-label="Filter mapped sites by gene" hidden></select>
      ${layers.map(([key,label])=>`<label><input type="checkbox" data-layer="${key}" checked>${label}</label>`).join('')}
      <button type="button" class="pm-reset" title="Reset the plane, camera and layers">Reset</button>
    </div>
    <div class="pm-views">${panel('film')}${panel('model')}</div>
    <div class="pm-controls">
      <label class="pm-depth"><span>Slice</span><input type="range" min="1" aria-label="MRI slice"><output></output></label>
      <label class="pm-threshold" title="First surface above this percentage of the scan intensity range. Preview only.">
        Surface<input type="range" min="1" max="99" value="40" aria-label="3D intensity threshold"><output>40%</output>
      </label>
    </div>
    <div class="pm-legend"><span class="pm-info"></span>
      <span class="pm-scale" title="Color represents measured log₂ fold change at the sample. Marker size has no spatial meaning.">
        RNA log₂FC <span></span><i></i><span></span>
      </span>
    </div>`
  const get=selector=>host.querySelector(selector)
  const plane=get('select'),depth=get('.pm-depth input'),threshold=get('.pm-threshold input')
  const genes=get('.pm-genes'),hits=new WeakMap()
  const film=get('.pm-film'),model=get('.pm-model')
  const filmImage=get('.pm-film .pm-image'),modelImage=get('.pm-model .pm-image')
  const slice=document.createElement('canvas'),surface=document.createElement('canvas')
  const checks=Object.fromEntries(layers.map(([name])=>[name,get('[data-layer='+name+']')]))
  const on=name=>checks[name].checked
  let scan,preview,currentId,active,points=[],shown=[],range=1,isDemo=false
  let axis=2,index=0,yaw,pitch,zoom,drag,frame,frameKey,surfaceKey,timer
  const center=()=>active?active.point[axis]:Math.floor(scan.dims[axis]/2)
  const heading=(node,caption,hint)=>{
    node.querySelector('.pm-caption').textContent=caption
    node.querySelector('.pm-hint').textContent=hint
  }
  function reset(){
    plane.value='2'
    genes.value=''
    axis=2
    yaw=-.64
    pitch=.56
    zoom=1.03
    threshold.value='40'
    for(const control of Object.values(checks))control.checked=true
    if(scan)index=center()
    paint()
  }
  function choose(entry){
    index=entry.point[axis]
    active=entry
    paint()
    select?.(entry.site.id)
  }
  function show(patient,selectedSiteId) {
    const demo=patient?.demo===true&&!patient.scan
    const incoming=demo?demoScan():patient?.scan
    const changed=scan!==incoming||currentId!==patient?.id
    isDemo=demo
    currentId=patient?.id
    scan=validScan(incoming)?incoming:null
    if(changed){
      frame=frameKey=surfaceKey=preview=drag=null
      for(const canvas of host.querySelectorAll('canvas'))canvas.width=0
      for(const markers of host.querySelectorAll('.pm-markers'))markers.replaceChildren()
      hits.delete(modelImage)
      hits.delete(filmImage)
      shown=[]
      surface.width=slice.width=0
    }
    const empty=get('.pm-empty')
    empty.hidden=!!scan
    empty.textContent=scan?'':incoming?'The stored scan is invalid. Reload its NIfTI file.':
      'Load a NIfTI scan (.nii or .nii.gz) to view anatomy and mapped sites.'
    const previous=active
    points=[]
    range=1
    for(const site of patient?.sites||[]){
      const point=scan&&sitePoint(site,scan.dims)
      if(!point)continue
      points.push({site,point,coord:point.map((n,i)=>(n+.5)/scan.dims[i])})
      if(Number.isFinite(site.expression))range=Math.max(range,Math.abs(site.expression))
    }
    range=Math.ceil(range)
    active=points.find(p=>p.site.id===selectedSiteId)
    const names=[...new Set(points.map(p=>p.site.gene).filter(Boolean))].sort()
    genes.hidden=names.length<2
    const filter=genes.value
    if(genes.options.length!==names.length+1||names.some((n,i)=>genes.options[i+1].value!==n)){
      const options=document.createDocumentFragment()
      options.append(new Option('All genes',''))
      for(const name of names)options.append(new Option(name,name))
      genes.replaceChildren(options)
    }
    genes.value=!genes.hidden&&names.includes(filter)?filter:''
    if(genes.value&&active&&active!==previous&&previous?.site.id!==selectedSiteId)
      genes.value=active.site.gene||''
    if(!scan)return
    if(changed)reset()
    else {
      if(active&&(previous?.site.id!==selectedSiteId||previous.point[axis]!==active.point[axis]))index=center()
      paint()
    }
  }
  // Only the marker centre represents a sample. Leader lines may move to
  // avoid collisions but never move the sample or infer values between sites.
  function mark(node,entries,project) {
    const w=node.clientWidth,h=node.clientHeight
    const group=node.querySelector('.pm-markers')
    const ctx=sizeCanvas(node.querySelector('.pm-leaders'),w,h)
    group.replaceChildren()
    const labels=[],dense=entries.length>64,dots=[]
    hits.set(node.querySelector('.pm-image'),dots)
    for(const entry of entries) {
      const {site}=entry
      const rna=on('rna')&&Number.isFinite(site.expression)
      const mutation=on('mutation')&&site.mutation
      if(!rna&&!mutation&&!on('biopsy'))continue
      const [x,y]=project(entry)
      if(x<0||x>w||y<0||y>h)continue
      const color=rna?heat(site.expression,range):mutation?'#ffd269':'#f6fbff'
      // Many spatial rows can be visible at once. Keep every sample in the
      // pick list while limiting DOM nodes to the selected annotation.
      if(dense&&entry!==active){
        dots.push({x,y,entry})
        ctx.fillStyle=color
        const r=entries.length>1000?1.5:2.5
        ctx.fillRect(x-r,y-r,2*r,2*r)
        continue
      }
      const name=mutation?(w<265?mutation:[site.gene,mutation].filter(Boolean).join(' ')):on('biopsy')?site.label:site.gene
      const title=[on('biopsy')&&site.label,site.gene,mutation,rna&&('log₂FC '+site.expression),
        'Voxel '+entry.point.map(n=>n+1).join(', ')].filter(Boolean).join(' · ')
      function button(kind){
        const b=document.createElement('button')
        b.type='button'
        b.className=kind
        b.style.setProperty('--sample',color)
        b.setAttribute('aria-pressed',entry===active)
        b.setAttribute('aria-label',title)
        b.title=title
        b.onclick=()=>choose(entry)
        group.append(b)
        return b
      }
      const dot=button('pm-dot')
      dot.classList.toggle('pm-heat',rna)
      dot.classList.toggle('pm-biopsy',on('biopsy'))
      dot.style.left=x+'px'
      dot.style.top=y+'px'
      if(name)labels.push({x,y,color,name,button,entry})
    }
    ctx.lineWidth=1
    const slots=Math.max(1,Math.floor((h-44)/23))
    labels.sort((a,b)=>Number(b.entry===active)-Number(a.entry===active))
    for(const left of [true,false]){
      const side=labels.filter(p=>(p.x<w/2)===left).slice(0,slots)
      const free=Array.from({length:slots},(_,i)=>h/2+23*(i-(slots-1)/2))
      const margin=clamp((w-h*1.5)/2,7,w*.18)
      for(const {x,y,color,name,button} of side){
        const b=button('pm-tag')
        b.tabIndex=-1
        b.textContent=name
        b.style[left?'left':'right']=margin+'px'
        b.style.maxWidth=Math.floor(w*.36)+'px'
        const edge=left?margin+b.offsetWidth:w-margin-b.offsetWidth
        const cy=free.filter(row=>!labels.some(dot=>
          Math.abs(dot.y-row)<21&&(left?dot.x<edge+12:dot.x>edge-12)))
          .sort((a,b)=>Math.abs(a-y)-Math.abs(b-y))[0]
        if(cy===undefined){b.remove();continue}
        free.splice(free.indexOf(cy),1)
        b.style.top=cy+'px'
        ctx.strokeStyle=color
        ctx.beginPath()
        ctx.moveTo(x,y)
        ctx.lineTo(edge,cy)
        ctx.stroke()
      }
    }
  }
  function drawFilm(frame) {
    const w=film.clientWidth,h=film.clientHeight
    const ctx=sizeCanvas(filmImage,w,h)
    const sw=Math.min(w,h*frame.ratio),sh=sw/frame.ratio
    const x=(w-sw)/2,y=(h-sh)/2
    ctx.drawImage(slice,x,y,sw,sh)
    const visible=shown.filter(p=>p.point[axis]===index)
    mark(film,visible,p=>{
      const [a,b]=frame.project(p.point)
      return [x+sw*a,y+sh*b]
    })
    heading(film,axes[axis]+' '+(index+1)+' / '+scan.dims[axis],
      visible.length+' mapped here · Scroll slices')
  }
  function drawModel(frame,quick) {
    const w=model.clientWidth,h=model.clientHeight
    if(!w||!h)return
    preview??=previewGrid(scan)
    const camera=cameraFrame(preview.size,yaw,pitch,zoom,w,h)
    const key=[w,h,yaw,pitch,zoom,threshold.value,quick].join('/')
    if(key!==surfaceKey){
      const factor=Math.min(1,(quick?150:420)/Math.max(w,h))
      const nx=Math.max(1,Math.round(w*factor)),ny=Math.max(1,Math.round(h*factor))
      const view=cameraFrame(preview.size,yaw,pitch,zoom,nx,ny)
      renderPixels(surface,nx,ny,renderSurface(preview,view,nx,ny,threshold.value*2.55))
      surfaceKey=key
    }
    const ctx=sizeCanvas(modelImage,w,h)
    ctx.drawImage(surface,0,0,w,h)
    if(on('mri')){
      const corner=(u,v)=>{
        const p=[]
        p[axis]=(index+.5)/scan.dims[axis]
        p[frame.u]=u
        p[frame.v]=v
        return camera.project(p)
      }
      const [x,y]=corner(0,1),[a,b]=corner(1,1),[c,d]=corner(0,0)
      ctx.save()
      ctx.transform(a-x,b-y,c-x,d-y,x,y)
      ctx.globalAlpha=.48
      ctx.drawImage(slice,0,0,1,1)
      ctx.restore()
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(a,b)
      ctx.lineTo(a+c-x,b+d-y)
      ctx.lineTo(c,d)
      ctx.closePath()
      ctx.strokeStyle='#8ce9e3a8'
      ctx.stroke()
    }
    mark(model,shown,p=>camera.project(p.coord))
    heading(model,'3D · All depths','Drag to rotate · Scroll to zoom')
  }
  function paint(quick=false) {
    clearTimeout(timer)
    if(!scan||!host.clientWidth||!host.clientHeight)return
    if(quick)timer=setTimeout(()=>paint(),150)
    const mri=on('mri'),three=on('surface')
    film.hidden=!mri
    model.hidden=!three
    plane.disabled=depth.disabled=!mri
    threshold.disabled=!three
    depth.max=scan.dims[axis]
    depth.value=index+1
    get('.pm-depth span').textContent=axes[axis]+' slice'
    get('.pm-depth output').textContent=(index+1)+' / '+depth.max
    get('.pm-threshold output').textContent=threshold.value+'%'
    const scale=get('.pm-scale')
    shown=genes.value?points.filter(p=>p.site.gene===genes.value):points
    scale.hidden=!on('rna')||!shown.some(p=>Number.isFinite(p.site.expression))
    scale.firstElementChild.textContent='−'+range
    scale.lastElementChild.textContent='+'+range
    get('.pm-info').textContent=(isDemo?'Synthetic demo':'Native grid')+' · Research only · '+shown.length+' mapped'
    if(frameKey!==axis+'/'+index){
      const f=sliceFrame(scan,axis,index)
      renderPixels(slice,f.width,f.height,f.pixels)
      frameKey=axis+'/'+index
      frame=f
    }
    if(mri)drawFilm(frame)
    if(three)drawModel(frame,quick)
  }
  function move(n){
    index=clamp(n,0,scan.dims[axis]-1)
    paint()
  }
  get('.pm-reset').onclick=reset
  for(const [key,control] of Object.entries(checks)){
    control.onchange=()=>{
      if(!on('mri')&&!on('surface'))checks[key==='surface'?'mri':'surface'].checked=true
      paint()
    }
  }
  plane.onchange=()=>{axis=Number(plane.value);index=center();paint()}
  genes.onchange=()=>{
    const first=points.find(p=>p.site.gene===genes.value)
    if(first&&active?.site.gene!==genes.value)index=first.point[axis]
    paint()
  }
  depth.oninput=()=>move(Number(depth.value)-1)
  threshold.oninput=()=>paint(true)
  threshold.onchange=()=>paint()
  filmImage.setAttribute('aria-label','MRI slice. Use arrow keys to step through slices.')
  filmImage.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    move(index+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1))
  }
  modelImage.setAttribute('aria-label','3D intensity surface. Use arrows to rotate and plus or minus to zoom.')
  function rotate(x,y,z=1){
    yaw+=x
    pitch=clamp(pitch+y,-1.54,1.54)
    zoom=clamp(zoom*z,.5,3.5)
    paint(true)
  }
  modelImage.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','+','=','-'].includes(e.key))return
    e.preventDefault()
    rotate(e.key==='ArrowLeft'?-.12:e.key==='ArrowRight'?.12:0,
      e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0,e.key==='-'?.9:['+','='].includes(e.key)?1.1:1)
  }
  for(const panel of [film,model])panel.addEventListener('wheel',e=>{
    if(e.ctrlKey||!e.deltaY)return
    e.preventDefault()
    if(panel===film)move(index+Math.sign(e.deltaY))
    else rotate(0,0,e.deltaY>0?.91:1.1)
  },{passive:false})
  modelImage.onpointerdown=e=>{
    if(e.button!==0)return
    modelImage.setPointerCapture(e.pointerId)
    drag=e
  }
  modelImage.onpointermove=e=>{
    if(drag?.pointerId!==e.pointerId)return
    rotate((e.clientX-drag.clientX)*.012,(e.clientY-drag.clientY)*.012)
    drag=e
  }
  modelImage.onlostpointercapture=()=>{drag=null;paint()}
  for(const image of [modelImage,filmImage]){
    let down
    image.addEventListener('pointerdown',e=>{down=e})
    image.onclick=e=>{
      if(!down||Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>4)return
      let near,best=36
      for(const {x,y,entry} of hits.get(image)||[]){
        const d=(x-e.offsetX)**2+(y-e.offsetY)**2
        if(d<=best){near=entry;best=d}
      }
      if(near)choose(near)
    }
  }
  const observer=new ResizeObserver(()=>paint())
  observer.observe(host)
  return {show,destroy(){
    clearTimeout(timer)
    observer.disconnect()
    host.replaceChildren()
    host.classList.remove('pm-map')
    scan=preview=frame=active=null
    points=shown=[]
  }}
}
