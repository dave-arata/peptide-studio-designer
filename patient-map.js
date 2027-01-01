import {validScan,demoScan,sitePoint,sliceFrame,previewGrid,cameraFrame,renderSurface} from './patient-map-volume.js'
import {renderSites} from './patient-map-spheres.js'
export {loadPatientScan} from './patient-map-volume.js'

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const layers=[['mri','MRI'],['surface','3D anatomy'],['rna','RNA-seq'],['biopsy','Biopsies'],['mutation','Mutations']]
const axes=['X','Y','Z']
const panel=kind=>`<div class="pm-panel pm-${kind}">
  <canvas class="pm-image" tabindex="0"></canvas><canvas class="pm-leaders" aria-hidden="true"></canvas>
  <div class="pm-markers"></div><span class="pm-caption"></span><span class="pm-hint"></span>
  ${kind==='model'?'<label class="pm-through" title="Show sites behind the intensity surface with reduced opacity. Clear to hide the covered parts."><input type="checkbox" checked aria-label="See sites through the 3D surface">See through</label>':''}
</div>`

function heat(value,range) {
  const end=value<0?[48,180,255]:[255,73,79]
  const fraction=Math.min(1,Math.abs(value/range))
  return [255,238,178].map((v,i)=>Math.round(v+(end[i]-v)*fraction))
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
  const through=get('.pm-through input')
  const slice=document.createElement('canvas'),surface=document.createElement('canvas'),spheres=document.createElement('canvas')
  const checks=Object.fromEntries(layers.map(([name])=>[name,get('[data-layer='+name+']')]))
  const on=name=>checks[name].checked
  let scan,preview,currentId,active,points=[],shown=[],range=1,isDemo=false,filterKey,fitSelection=false,registration
  let axis=2,index=0,yaw,pitch,zoom,drag,frame,frameKey,surfaceKey,timer,tissue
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
    through.checked=true
    for(const control of Object.values(checks))control.checked=true
    if(scan)index=center()
    paint()
  }
  function choose(entry){
    index=entry.point[axis]
    active=entry
    filterKey=null
    paint()
    select?.(entry.site.id)
  }
  function show(patient,selectedSiteId,{locate=false}={}) {
    const demo=patient?.demo===true&&!patient.scan
    const incoming=demo?demoScan():patient?.scan
    const changed=scan!==incoming||currentId!==patient?.id
    isDemo=!!patient?.demo
    registration=patient?.review?patient.approved?'Projected from reference':patient.review.ok?'Sites withheld · review registration':'Incompatible frames · sites withheld':''
    currentId=patient?.id
    scan=validScan(incoming)?incoming:null
    if(changed){
      frame=frameKey=surfaceKey=preview=drag=tissue=null
      for(const canvas of host.querySelectorAll('canvas'))canvas.width=0
      for(const markers of host.querySelectorAll('.pm-markers'))markers.replaceChildren()
      hits.delete(modelImage)
      hits.delete(filmImage)
      shown=[]
      surface.width=slice.width=spheres.width=0
      modelImage.title=''
    }
    const empty=get('.pm-empty')
    empty.hidden=!!scan
    empty.textContent=scan?'':incoming?'The stored scan is invalid. Reload its NIfTI file.':
      'Load a NIfTI scan (.nii or .nii.gz) to view anatomy and mapped sites.'
    const previous=active
    filterKey=null
    fitSelection=changed||locate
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
    if(genes.value&&active&&(locate||previous?.site.id!==selectedSiteId))
      genes.value=active.site.gene||''
    if(!scan)return
    if(changed)reset()
    else {
      if(active&&(locate||previous?.site.id!==selectedSiteId||previous.point[axis]!==active.point[axis])){
        index=center()
        through.checked=true
        if(locate){
          checks.mri.checked=true
          checks.biopsy.checked=true
        }
      }
      paint()
    }
  }
  // When multiple findings share a voxel, use a single sphere with a count.
  // Locate and the gene filter determine which finding supplies its color.
  function visibleSites(){
    const spots=new Map()
    for(const entry of points){
      const {site}=entry
      if(genes.value&&site.gene!==genes.value)continue
      entry.rna=on('rna')&&Number.isFinite(site.expression)
      entry.mutation=on('mutation')&&site.mutation
      if(!entry.rna&&!entry.mutation&&!on('biopsy'))continue
      const key=entry.point.join(',')
      const previous=spots.get(key)
      if(previous&&entry!==active){previous.shared++;continue}
      entry.shared=(previous?.shared||0)+1
      entry.rgb=entry.rna?heat(site.expression,range):entry.mutation?[255,210,105]:[246,251,255]
      spots.set(key,entry)
    }
    return [...spots.values()]
  }
  function description(entry){
    const {site,mutation,rna,point,shared}=entry
    return [on('biopsy')&&site.label,site.gene,mutation,rna&&('log₂FC '+site.expression),
      'Specimen marker at voxel '+point.map(n=>n+1).join(', '),
      site.uncertaintyMm?'Reported uncertainty '+site.uncertaintyMm+' mm':'Location uncertainty unknown',
      'Bulk assays apply to the specimen',shared>1&&shared+' findings here. Use Locate to choose.'].filter(Boolean).join(' · ')
  }
  function mark(node,projected) {
    const w=node.clientWidth,h=node.clientHeight,three=node===model
    const group=node.querySelector('.pm-markers')
    const ctx=three?modelImage.getContext('2d'):sizeCanvas(node.querySelector('.pm-leaders'),w,h)
    const focused=group.contains(document.activeElement)&&document.activeElement.dataset.site
    group.replaceChildren()
    const labels=[],dense=projected.length>64
    let restore
    for(const {x,y,r,entry} of projected){
      if(dense&&entry!==active){
        if(!three){
          ctx.fillStyle='rgb('+entry.rgb+')'
          ctx.fillRect(x-r,y-r,2*r,2*r)
        }
        continue
      }
      const {site,mutation,rna,shared}=entry
      const color='rgb('+entry.rgb+')'
      const name=mutation?(w<280?mutation:[site.gene,mutation].filter(Boolean).join(' ')):on('biopsy')?site.label:site.gene
      const title=description(entry)
      function button(kind){
        const b=document.createElement('button')
        b.type='button'
        b.className=kind
        b.style.setProperty('--sample',color)
        b.setAttribute('aria-pressed',entry===active)
        b.setAttribute('aria-label',title)
        b.dataset.site=site.id
        b.title=title
        b.onclick=()=>choose(entry)
        group.append(b)
        if(b.dataset.site===focused)restore=b
        return b
      }
      if(!three){
        const dot=button('pm-dot')
        dot.classList.toggle('pm-heat',rna)
        dot.classList.toggle('pm-biopsy',on('biopsy'))
        dot.style.left=x/w*100+'%'
        dot.style.top=y/h*100+'%'
      }
      const text=(name||site.gene||site.label||'Site')+(shared>1?' ×'+shared:'')
      labels.push({x,y,r,color,name:text,button,entry})
    }
    ctx.lineWidth=1
    const slots=Math.max(1,Math.floor((h-44)/23))
    labels.sort((a,b)=>Number(b.entry===active)-Number(a.entry===active)||Math.abs(b.x-w/2)-Math.abs(a.x-w/2))
    for(const left of [true,false]){
      const side=labels.filter(p=>(p.x<w/2)===left)
      const leaders=[]
      const free=Array.from({length:slots},(_,i)=>h/2+23*(i-(slots-1)/2))
      const margin=clamp((w-h*1.5)/2,6,w*.18)
      for(const {x,y,r,color,name,button,entry} of side){
        const b=button('pm-tag')
        if(!three)b.tabIndex=-1
        b.textContent=name
        if(three){
          const pos=document.createElement('span')
          pos.textContent=axes[axis]+(entry.point[axis]+1)
          b.append(pos)
        }
        b.style[left?'left':'right']=margin+'px'
        b.style.maxWidth=Math.floor(w*(three?.42:.36))+'px'
        const edge=left?margin+b.offsetWidth:w-margin-b.offsetWidth
        // Prefer a clear leader over a short one. Passing through another
        // sphere can make the label appear to refer to the wrong sample.
        const score=row=>{
          const dx=edge-x,dy=row-y
          let penalty=Math.abs(dy)
          for(const dot of labels){
            if(Math.abs(dot.y-row)<dot.r+12&&(left?dot.x<edge+dot.r+4:dot.x>edge-dot.r-4))return Infinity
            if(dot.entry===entry)continue
            const t=clamp(((dot.x-x)*dx+(dot.y-y)*dy)/(dx*dx+dy*dy),0,1)
            if(Math.hypot(dot.x-x-t*dx,dot.y-y-t*dy)<dot.r+3)penalty+=h
          }
          for(const line of leaders){
            const det=dx*line.dy-dy*line.dx
            if(!det)continue
            const a=line.x-x,b=line.y-y
            const t=(a*line.dy-b*line.dx)/det,u=(a*dy-b*dx)/det
            if(t>0&&t<1&&u>0&&u<1)penalty+=2*h
          }
          return penalty
        }
        let cy,best=Infinity
        for(const row of free){
          const cost=score(row)
          if(cost<best){cy=row;best=cost}
        }
        if(cy===undefined){
          if(!three)b.remove()
          else {
            // The keyboard still reaches the site if there is no label slot.
            b.classList.add('pm-focus')
            b.style.left=clamp(x-b.offsetWidth/2,0,w-b.offsetWidth)+'px'
            b.style.top=clamp(y+r+14,14,h-14)+'px'
          }
          continue
        }
        free.splice(free.indexOf(cy),1)
        leaders.push({x,y,dx:edge-x,dy:cy-y})
        b.style.top=cy/h*100+'%'
        ctx.beginPath()
        const distance=Math.hypot(edge-x,cy-y)
        ctx.moveTo(x+(edge-x)*r/distance,y+(cy-y)*r/distance)
        ctx.lineTo(edge,cy)
        ctx.lineWidth=2.5
        ctx.strokeStyle='#07162377'
        ctx.stroke()
        ctx.lineWidth=1
        ctx.strokeStyle=color
        ctx.stroke()
      }
    }
    if(restore?.isConnected)restore.focus({preventScroll:true})
  }
  function drawFilm(frame) {
    const w=film.clientWidth,h=film.clientHeight
    const ctx=sizeCanvas(filmImage,w,h)
    const sw=Math.min(w,h*frame.ratio),sh=sw/frame.ratio
    const x=(w-sw)/2,y=(h-sh)/2
    ctx.drawImage(slice,x,y,sw,sh)
    const visible=shown.filter(p=>p.point[axis]===index)
    const dots=visible.map(entry=>{
      const [a,b]=frame.project(entry.point)
      return {x:x+sw*a,y:y+sh*b,r:visible.length>1000?1.5:visible.length>64?2.5:8,entry}
    })
    mark(film,dots)
    hits.set(filmImage,(x,y)=>{
      let near,best=36
      for(const dot of dots){
        const d=(x-dot.x)**2+(y-dot.y)**2
        if(d<=best){near=dot.entry;best=d}
      }
      return near
    })
    heading(film,axes[axis]+' '+(index+1)+' / '+scan.dims[axis],
      visible.length+' mapped here · Scroll slices')
  }
  function drawModel(frame,quick) {
    const w=model.clientWidth,h=model.clientHeight
    if(!w||!h)return
    preview??=previewGrid(scan)
    if(fitSelection&&active){
      const [x,y]=cameraFrame(preview.size,yaw,pitch,1,w,h).project(active.coord)
      const r=.035*Math.min(w,h)
      zoom=Math.min(zoom,(w/2-4)/(Math.abs(x-w/2)+r),(h/2-4)/(Math.abs(y-h/2)+r))
      fitSelection=false
    }
    const camera=cameraFrame(preview.size,yaw,pitch,zoom,w,h)
    const key=[w,h,yaw,pitch,zoom,threshold.value,quick].join('/')
    if(key!==surfaceKey){
      const factor=Math.min(1,(quick?150:420)/Math.max(w,h))
      const nx=Math.max(1,Math.round(w*factor)),ny=Math.max(1,Math.round(h*factor))
      tissue={depth:new Float64Array(nx*ny),width:nx,height:ny}
      renderPixels(surface,nx,ny,renderSurface(preview,camera,nx,ny,threshold.value*2.55,tissue.depth))
      surfaceKey=key
    }
    const ctx=sizeCanvas(modelImage,w,h)
    ctx.drawImage(surface,0,0,w,h)
    const plane=on('mri')?{axis,position:(index+.5)/scan.dims[axis]}:null
    if(plane){
      const corner=(u,v)=>{
        const p=[]
        p[axis]=plane.position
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
    through.parentElement.hidden=!shown.length
    modelImage.title=''
    modelImage.style.cursor=''
    let info='3D'
    if(shown.length){
      const result=renderSites(camera,shown,{surface:tissue,through:through.checked,plane,active})
      hits.set(modelImage,result.pick)
      const selected=result.points.find(p=>p.entry===active)
      if(selected){
        const {x,y,r}=selected
        ctx.save()
        // Project the selected site's perpendicular onto the current slice.
        // Its footprint follows both the slice orientation and camera tilt.
        if(plane){
          const foot=active.coord.slice()
          foot[axis]=plane.position
          const [fx,fy]=camera.project(foot)
          const {u,v}=frame
          ctx.strokeStyle='#fff'
          ctx.lineWidth=1.5
          ctx.setLineDash([3,3])
          ctx.beginPath()
          ctx.moveTo(x,y)
          ctx.lineTo(fx,fy)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.beginPath()
          for(let i=0;i<=48;i++){
            const a=i*Math.PI/24
            const dx=Math.cos(a),dy=Math.sin(a)
            const radius=active.point[axis]===index?r+5:Math.max(4,r*.65)
            ctx.lineTo(fx+radius*(camera.right[u]*dx+camera.right[v]*dy),
              fy-radius*(camera.up[u]*dx+camera.up[v]*dy))
          }
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(x,y,r+2.5,0,Math.PI*2)
        ctx.strokeStyle='#061217ba'
        ctx.lineWidth=3
        ctx.stroke()
        ctx.strokeStyle='#fff'
        ctx.lineWidth=1.4
        ctx.stroke()
        ctx.restore()
      }
      mark(model,result.points)
      renderPixels(spheres,w,h,result.pixels)
      ctx.drawImage(spheres,0,0)
      if(result.obscured)info+=' · '+result.obscured+(through.checked?(w>=300?' behind surface':' behind'):' hidden')
      else info+=' · '+result.points.length+' in view'
    }else{
      hits.delete(modelImage)
      model.querySelector('.pm-markers').replaceChildren()
    }
    heading(model,info,'Drag to rotate · Scroll to zoom')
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
    const key=[on('rna'),on('mutation'),on('biopsy'),genes.value].join('/')
    if(key!==filterKey){
      shown=visibleSites()
      filterKey=key
    }
    scale.hidden=!on('rna')||!shown.some(p=>Number.isFinite(p.site.expression))
    scale.firstElementChild.textContent='−'+range
    scale.lastElementChild.textContent='+'+range
    get('.pm-info').textContent=(registration||(isDemo?'Synthetic demo':'Native grid'))+' · Research only · '+shown.length+' mapped'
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
  through.onchange=()=>paint()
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
  modelImage.setAttribute('aria-label','3D intensity surface. Spheres mark voxel centres, size is illustrative. Use arrows to rotate and plus or minus to zoom.')
  model.querySelector('.pm-caption').setAttribute('role','status')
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
  function pick(image,e){
    const rect=image.getBoundingClientRect()
    return hits.get(image)?.((e.clientX-rect.left)*image.width/rect.width,(e.clientY-rect.top)*image.height/rect.height)
  }
  modelImage.onpointerdown=e=>{
    if(e.button!==0)return
    modelImage.setPointerCapture(e.pointerId)
    drag={pointerId:e.pointerId,last:e,rotating:false}
  }
  modelImage.onpointermove=e=>{
    if(!drag){
      const entry=pick(modelImage,e)
      modelImage.style.cursor=entry?'pointer':''
      modelImage.title=entry?description(entry):''
      return
    }
    if(drag.pointerId!==e.pointerId)return
    const dx=e.clientX-drag.last.clientX,dy=e.clientY-drag.last.clientY
    if(!drag.rotating&&Math.hypot(dx,dy)<=4)return
    drag.rotating=true
    drag.last=e
    rotate(dx*.012,dy*.012)
  }
  modelImage.onlostpointercapture=()=>{
    const rotated=drag?.rotating
    drag=null
    if(rotated)paint()
  }
  for(const image of [modelImage,filmImage]){
    let down
    image.addEventListener('pointerdown',e=>{down=e.button===0?e:null})
    image.addEventListener('pointermove',e=>{
      if(down&&Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>4)down=null
    })
    image.addEventListener('pointercancel',()=>{down=null})
    image.onclick=e=>{
      if(!down||Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>4)return
      down=null
      const entry=pick(image,e)
      if(entry)choose(entry)
    }
  }
  const observer=new ResizeObserver(()=>paint())
  observer.observe(host)
  return {show,destroy(){
    clearTimeout(timer)
    observer.disconnect()
    host.replaceChildren()
    host.classList.remove('pm-map')
    scan=preview=frame=active=tissue=null
    points=shown=[]
  }}
}
