import * as T from './node_modules/three/build/three.module.js'
import {amino,kinds,addToFace,resizeBox,region,priority,surfaceSites,toleranceBounds} from './scaffold-model.js'
import {aminoBlocks,requirementFor} from './scaffold-amino.js'

const V=(...n)=>new T.Vector3(...n)
const direction=(i,s)=>V().setComponent(i,s)
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const xyz=['X','Y','Z']
const axisColors=['#cf3838','#098461','#1c59de']
const center=r=>V(...r.min).addScaledVector(V(...r.size),.5)
function paint(color){
  // One draw call for the occupied grid. A thin line inside each visible face
  // keeps adjacent cells distinct without outlining hidden edges.
  const mat=new T.MeshLambertMaterial({color})
  mat.onBeforeCompile=program=>{
    program.vertexShader='varying vec2 edgeUV;\n'+program.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nedgeUV=uv;')
    program.fragmentShader='varying vec2 edgeUV;\n'+program.fragmentShader.replace('#include <opaque_fragment>',[
      'vec2 dd=min(edgeUV,1.0-edgeUV)/max(fwidth(edgeUV),vec2(0.00001));',
      'outgoingLight*=mix(.48,1.0,smoothstep(.0,.85,min(dd.x,dd.y)));',
      '#include <opaque_fragment>'
    ].join('\n'))
  }
  return mat
}
function gridHit(ray,ref){
  const {min,max,sites,grid}=ref
  const bounds=new T.Box3(V(...min),V(...max))
  const point=bounds.containsPoint(ray.origin)?ray.origin.clone():ray.intersectBox(bounds,V())
  if(!point)return
  const dir=ray.direction.toArray()
  const pos=point.toArray().map((v,i)=>Math.floor((v+.00001*dir[i])/grid))
  const step=dir.map(Math.sign)
  const dt=dir.map(d=>d?Math.abs(grid/d):Infinity)
  const t=dir.map((d,i)=>d?((pos[i]+(d>0?1:0))*grid-point.getComponent(i))/d:Infinity)
  let face=point.toArray().findIndex((v,i)=>Math.min(Math.abs(v-min[i]),Math.abs(v-max[i]))<.000001)
  if(face<0)face=2
  let d=0
  for(let n=0;n<8192;n++){
    if(pos.some((v,i)=>v*grid<min[i]||v*grid>=max[i]))return
    const hit=sites.get(pos.join(','))
    if(hit)return {point:point.addScaledVector(ray.direction,d),normal:direction(face,-step[face]),ri:hit.ri}
    face=t.indexOf(Math.min(...t))
    d=t[face]
    pos[face]+=step[face]
    t[face]+=dt[face]
  }
}
export function sceneFor(canvas,ink,model,ui){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false})
  const scene=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,.01,4000000)
  const fly=new T.PerspectiveCamera(48,1,.04,4000000)
  let camera=ortho,flightFrame=0,lastMove=0,descentAt=0
  const keys=new Set()
  const distance=()=>h/(2*scale*Math.tan(fly.fov*Math.PI/360))
  function setMode(value){
    stopFlight()
    camera=value==='fly'?fly:ortho
    updateCamera()
    canvas.focus({preventScroll:true})
  }
  function stopFlight(){keys.clear();cancelAnimationFrame(flightFrame);flightFrame=descentAt=0}
  function blur(){
    stopFlight()
    if(drag)canvas.onpointercancel()
  }
  function move(time){
    flightFrame=0
    if(!keys.size||camera!==fly||ui.busy())return stopFlight()
    const dt=clamp((time-lastMove)/1000,.001,.06)
    lastMove=time
    const down=(code,alias)=>Number(keys.has(code)||keys.has(alias))
    const travel=V()
      .addScaledVector(right,down('KeyD','ArrowRight')-down('KeyA','ArrowLeft'))
      .addScaledVector(camDir,down('KeyS','ArrowDown')-down('KeyW','ArrowUp'))
    travel.z+=down('Space')-Number(descentAt>0&&time>=descentAt)
    aim.addScaledVector(travel.normalize(),dt*clamp(distance()*.45,3,90)*(down('ShiftLeft')||down('ShiftRight')?4:1))
    updateCamera()
    flightFrame=requestAnimationFrame(move)
  }
  canvas.onkeydown=e=>{
    if(e.defaultPrevented||e.isComposing||e.altKey||e.metaKey)return
    if(e.code==='Escape'&&(drag||keys.size||e.repeat)){
      e.preventDefault()
      blur()
      return
    }
    if(camera!==fly)return
    // As in Designer, a quick Ctrl+S saves. Holding Ctrl starts descent.
    const arrow=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)
    if(e.ctrlKey&&!arrow&&!/^(Control|Shift)(Left|Right)$|^Key[WAD]$|^Space$/.test(e.code)){
      if(e.code!=='KeyS'||(!keys.has('KeyS')&&(!descentAt||performance.now()<descentAt))){
        descentAt=0
        return
      }
    }
    if(!arrow&&!/^Key[WASD]$|^Space$|^(Control|Shift)(Left|Right)$/.test(e.code))return
    e.preventDefault()
    e.stopPropagation()
    if(e.repeat)return
    keys.add(e.code)
    if(e.code.startsWith('Control'))descentAt=performance.now()+110
    if(!flightFrame){lastMove=performance.now();flightFrame=requestAnimationFrame(move)}
  }
  canvas.onkeyup=e=>{
    keys.delete(e.code)
    if(!keys.has('ControlLeft')&&!keys.has('ControlRight'))descentAt=0
  }
  canvas.onblur=blur
  window.addEventListener('blur',blur)
  document.addEventListener('visibilitychange',blur)
  const ctx=ink.getContext('2d')
  const sun=new T.DirectionalLight(0xffffff,1.8)
  sun.position.set(6,-4,12)
  scene.background=new T.Color('#f3f6fa')
  scene.add(sun,new T.HemisphereLight(0xffffff,0xd3dbea,1.95))
  const cube=new T.BoxGeometry(1,1,1)
  const edge=new T.EdgesGeometry(cube)
  const materials=[]
  const keep=m=>{materials.push(m);return m}
  const solid=keep(paint(0xffffff))
  const gray=keep(new T.MeshLambertMaterial({color:0x9caabc,transparent:true,opacity:.27}))
  // A depth pass prevents a pile of transparent cubes from becoming opaque.
  const depth=keep(new T.MeshBasicMaterial({colorWrite:false}))
  const blockMats=Object.fromEntries(Object.entries(kinds).map(([id,[,color]])=>[id,keep(paint(color))]))
  const accent=keep(new T.LineBasicMaterial({color:0x1949d7,depthTest:false,transparent:true}))
  const normal=keep(new T.LineBasicMaterial({color:0x263750}))
  const ghost=new T.Mesh(cube,keep(new T.MeshBasicMaterial({transparent:true,opacity:.65,depthWrite:false})))
  ghost.visible=false
  scene.add(ghost)
  const draft=new T.Group()
  scene.add(draft)
  const frame=new T.LineSegments(edge,accent)
  frame.renderOrder=8
  scene.add(frame)
  const margin=new T.LineSegments(edge,keep(new T.LineBasicMaterial({color:0xd56b05,transparent:true,depthTest:false,depthWrite:false})))
  margin.visible=false
  margin.renderOrder=7
  scene.add(margin)
  const clashMaterial=keep(new T.MeshBasicMaterial({color:0xd72748,depthTest:false,depthWrite:false,transparent:true,opacity:.4}))
  let clashes=null,placed=new Map()
  const aim=V(),camDir=V(),right=V(),up=V()
  let az=-.93,alt=.53,scale=1,w=1,h=1,ref,gridMesh,assembly,path
  let show='amino',showGrid=true,dims=true,selected=-1,boxes=[],picks=[]
  let frameId=0,drag=null,cubeFaces=[],hover=-1,mask,colors,renderSites
  const raw=(x,y)=>V(x*2/w-1,1-y*2/h,0)
  function project(v){
    const p=v.clone().project(camera)
    return {x:w*(1+p.x)/2,y:h*(1-p.y)/2}
  }
  function schedule(){if(!frameId)frameId=requestAnimationFrame(draw)}
  function updateCamera(){
    camDir.set(Math.cos(az)*Math.cos(alt),Math.sin(az)*Math.cos(alt),Math.sin(alt))
    right.crossVectors(V(0,0,1),camDir).normalize()
    up.crossVectors(camDir,right)
    let range=30000
    if(ref){
      range=Math.max(range,aim.distanceTo(V(...ref.min))+1000,aim.distanceTo(V(...ref.max))+1000)
      for(const box of boxes)range=Math.max(range,aim.distanceTo(center(box))+10000)
    }
    camera.position.copy(aim).addScaledVector(camDir,camera===fly?distance():range)
    camera.up.set(0,0,1)
    camera.lookAt(aim)
    camera.left=-w/scale/2
    camera.right=-camera.left
    camera.top=h/scale/2
    camera.bottom=-camera.top
    // Keep a tight clipping range for depth precision at 1 Å.
    camera.near=camera===fly?.04:1
    camera.aspect=w/h
    camera.far=range*2
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    schedule()
  }
  function size(){
    const {width,height}=canvas.getBoundingClientRect()
    w=Math.max(1,width)
    h=Math.max(1,height)
    const ratio=Math.min(devicePixelRatio,2)
    renderer.setPixelRatio(ratio)
    renderer.setSize(w,h,false)
    ink.width=w*ratio
    ink.height=h*ratio
    ctx.setTransform(ratio,0,0,ratio,0,0)
    updateCamera()
  }
  const observer=new ResizeObserver(size)
  observer.observe(canvas)
  size()
  function draw(){
    frameId=0
    renderer.render(scene,camera)
    ctx.clearRect(0,0,w,h)
    drawCube()
    const labels=frame.visible?drawDimensions(frame.position,frame.scale):[]
    drawAxis()
    drawMarkers(labels)
  }
  // Keep the handles to the side of editable geometry so a face can still be
  // picked directly. The list in the inspector covers coincident and offscreen
  // regions too. In a result, connect to the actual assigned route cell.
  function drawMarkers(labels){
    const controls=ui.pins?.()
    if(!controls?.length)return
    const occupied=[]
    ctx.save()
    ctx.strokeStyle='#374f6d'
    ctx.lineWidth=1.3
    for(const [i,r] of boxes.entries()){
      const control=controls[i]
      if(!control)continue
      const location=placed.get(i)
      const point=location?V(...location.map(n=>(n+.5)*ref.grid)):center(r)
      const v=point.project(camera)
      control.hidden=!!drag?.proposed||Math.abs(v.z)>1||Math.abs(v.x)>1||Math.abs(v.y)>1
      if(control.hidden)continue
      const x=w*(1+v.x)/2,y=h*(1-v.y)/2
      let anchor
      for(const [dx,dy] of [[24,-24],[-24,-24],[24,24],[-24,24],[54,-24],[-54,-24],[54,24],[-54,24],[0,54],[0,-54],[-60,55],[60,55]]){
        const next=[x+dx,y+dy]
        if(next[0]<15||next[0]>w-15||next[1]<15||next[1]>h-15)continue
        if(next[1]<65&&next[0]<335||next[0]>w-118&&next[1]<122||Math.abs(next[0]-w/2)<130&&next[1]>h-70)continue
        if(labels.some(p=>Math.abs(p.x-next[0])<46&&Math.abs(p.y-next[1])<25))continue
        if(occupied.some(p=>Math.abs(p[0]-next[0])<27&&Math.abs(p[1]-next[1])<27))continue
        anchor=next
        break
      }
      if(!anchor){control.hidden=true;continue}
      occupied.push(anchor)
      control.style.transform='translate('+Math.round(anchor[0]-12)+'px,'+Math.round(anchor[1]-12)+'px)'
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(...anchor)
      ctx.stroke()
    }
    ctx.restore()
  }
  function fit(focus=false){
    const single=boxes[selected]
    const lo=V(...ref.min),hi=V(...ref.max)
    if(focus&&single){
      aim.copy(center(single))
      const bounds=toleranceBounds(single,ref.grid)||single
      scale=Math.min(w,h)*.43/Math.max(...bounds.size,ref.grid)
    }else{
      for(const b of boxes){
        lo.min(V(...b.min))
        hi.max(V(...b.min).add(V(...b.size)))
      }
      aim.lerpVectors(lo,hi,.5)
      const extent=hi.clone().sub(lo)
      const span=axis=>extent.x*Math.abs(axis.x)+extent.y*Math.abs(axis.y)+extent.z*Math.abs(axis.z)
      scale=Math.min(w*.83/span(right),h*.81/span(up))
    }
    updateCamera()
  }
  function zoom(ratio,x=w/2,y=h/2){
    const old=scale
    scale=clamp(old*ratio,.001,220)
    const diff=1/old-1/scale
    aim.addScaledVector(right,(x-w/2)*diff).addScaledVector(up,(h/2-y)*diff)
    updateCamera()
  }
  function drawAxis(){
    const origin={x:49,y:h-45}
    for(const i of [0,1,2]){
      const tip={x:origin.x+right.getComponent(i)*30,y:origin.y-up.getComponent(i)*30}
      line(origin,tip,axisColors[i],2)
      ctx.beginPath()
      ctx.arc(tip.x,tip.y,8,0,Math.PI*2)
      ctx.fillStyle=axisColors[i]
      ctx.fill()
      text(xyz[i],tip.x,tip.y,'white','600 10px "Segoe UI"')
    }
  }
  function line(a,b,color,width=1){
    ctx.strokeStyle=color
    ctx.lineWidth=width
    ctx.beginPath()
    ctx.moveTo(a.x,a.y)
    ctx.lineTo(b.x,b.y)
    ctx.stroke()
  }
  function text(label,x,y,fill='#1751ce',font='600 11px "Segoe UI"'){
    Object.assign(ctx,{fillStyle:fill,font,textAlign:'center',textBaseline:'middle'})
    ctx.fillText(label,x,y)
  }
  function drawCube(){
    const toScreen=v=>({x:w-61+right.dot(v)*23,y:59-up.dot(v)*23})
    cubeFaces=[]
    const names=[['LEFT','RIGHT'],['FRONT','BACK'],['BASE','TOP']]
    for(const i of [0,1,2]){
      const val=camDir.getComponent(i),s=Math.sign(val)
      if(Math.abs(val)<.005)continue
      const cen=direction(i,s)
      const points=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>
        toScreen(cen.clone().add(direction((i+1)%3,x)).add(direction((i+2)%3,y))))
      const poly=new Path2D()
      for(const p of points)poly.lineTo(p.x,p.y)
      poly.closePath()
      ctx.fillStyle=i===2?'#ffffff':i===1?'#ecf2fb':'#dde8f6'
      ctx.fill(poly)
      ctx.strokeStyle='#849dbf'
      ctx.lineWidth=1.2
      ctx.stroke(poly)
      cubeFaces.push({poly,i,s})
      if(Math.abs(val)<.38)continue
      const c=toScreen(cen)
      const a=points[0],b=points[i===0?1:3]
      const angle=i===2?0:Math.atan2(b.y-a.y,b.x-a.x)
      ctx.save()
      ctx.translate(c.x,c.y)
      ctx.rotate(Math.abs(angle)>Math.PI/2?angle-Math.PI:angle)
      text(names[i][+(s>0)],0,0,'#425878','600 9.5px "Segoe UI"')
      ctx.restore()
    }
  }
  function drawDimensions(pos,size){
    const corner=v=>project(pos.clone().add(V(...v).multiply(size).multiplyScalar(.5)))
    const dots=[]
    for(let i=0;i<8;i++){
      const v=[0,1,2].map(j=>i&(1<<j)?1:-1)
      if(v.every((s,j)=>s*camDir.getComponent(j)<0))continue
      dots.push(corner(v))
    }
    for(const p of dots){
      ctx.fillStyle='white'
      ctx.strokeStyle='#235bec'
      ctx.lineWidth=1.6
      ctx.beginPath()
      ctx.arc(p.x,p.y,3,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }
    if(!dims)return []
    const mid=project(pos)
    const shown=[]
    for(const i of [2,1,0]){
      let best=-Infinity,chosen
      for(const x of [-1,1])for(const y of [-1,1]){
        const signs=[]
        signs[(i+1)%3]=x
        signs[(i+2)%3]=y
        signs[i]=1
        const a=corner(signs)
        signs[i]=-1
        const b=corner(signs)
        const len=Math.hypot(a.x-b.x,a.y-b.y)
        if(len<4)continue
        const nx=(a.y-b.y)/len,ny=(b.x-a.x)/len
        const dist=(a.x-mid.x)*nx+(a.y-mid.y)*ny
        const score=Math.abs(dist)+(i===2?a.x-mid.x:mid.y-(a.y+b.y)/2)*.22
        if(score>best){
          chosen={a,b,x:nx*Math.sign(dist),y:ny*Math.sign(dist)}
          best=score
        }
      }
      if(!chosen)continue
      const {a,b,x,y}=chosen
      const offset=(p,r)=>({x:p.x+x*r,y:p.y+y*r})
      const color='#2059db'
      for(const p of [a,b])line(p,offset(p,19),color)
      line(offset(a,16),offset(b,16),color)
      const length=size.getComponent(i)
      const label=xyz[i]+' '+length+' Å'
      const middle={x:(a.x+b.x)/2,y:(a.y+b.y)/2}
      let tip=offset(middle,32)
      for(let n=0;n<4&&shown.some(p=>Math.abs(p.x-tip.x)<65&&Math.abs(p.y-tip.y)<24);n++)tip=offset(tip,23)
      shown.push(tip)
      const box=new Path2D()
      box.roundRect(tip.x-30,tip.y-10,60,20,4)
      ctx.fillStyle='white'
      ctx.fill(box)
      ctx.strokeStyle='#a5bce7'
      ctx.stroke(box)
      text(label,tip.x,tip.y)
    }
    return shown
  }
  function makeCells(cells,mat,color,step=ref.grid){
    const inst=new T.InstancedMesh(cube,mat,cells.length)
    const matrix=new T.Matrix4().makeScale(step,step,step)
    const tint=new T.Color()
    cells.forEach((cell,i)=>{
      matrix.setPosition(...cell.map(v=>(v+.5)*step))
      inst.setMatrixAt(i,matrix)
      if(color)inst.setColorAt(i,tint.set(color(i)))
    })
    scene.add(inst)
    return inst
  }
  function removeInstances(mesh){
    if(mesh){scene.remove(mesh);mesh.dispose()}
  }
  function setReference(data){
    if(assembly)assembly.instanceColor=colors
    removeInstances(assembly)
    removeInstances(mask)
    if(gridMesh){scene.remove(gridMesh);gridMesh.dispose()}
    ref=data
    const all=renderSites=surfaceSites(ref)
    assembly=makeCells(all.map(v=>v.cell),solid,i=>amino[model.residues[all[i].ri].name]||'#939bad')
    colors=assembly.instanceColor
    mask=new T.InstancedMesh(cube,depth,assembly.count)
    mask.instanceMatrix=assembly.instanceMatrix
    // Render depth after opaque blocks so the ghost remains see-through.
    mask.renderOrder=10
    scene.add(mask)
    const span=Math.max(...ref.max.map((x,i)=>x-ref.min[i]))
    const n=2*Math.min(180,Math.max(28,Math.ceil(1.8*span/ref.grid)))
    gridMesh=new T.GridHelper(n*ref.grid,n,0x9ebad0,0xd9e2ee)
    gridMesh.rotation.x=Math.PI/2
    const mid=ref.max.map((x,i)=>ref.grid*Math.round((x+ref.min[i])*.5/ref.grid))
    gridMesh.position.set(mid[0],mid[1],ref.min[2]-.001)
    scene.add(gridMesh)
    settings({reference:show,grid:showGrid,dimensions:dims})
  }
  function settings({reference,grid,dimensions}){
    if(reference!==show||assembly.userData.scheme!==reference){
      assembly.instanceColor=colors
      let i=0
      const tint=new T.Color()
      for(const v of renderSites){
        const code=model.residues[v.ri].name
        assembly.setColorAt(i++,tint.set(!Object.hasOwn(amino,code)?'#939bad':
          reference==='requirements'?kinds[requirementFor(code)][1]:amino[code]))
      }
      colors.needsUpdate=true
      assembly.userData.scheme=reference
    }
    show=reference
    showGrid=grid
    dims=dimensions
    gridMesh.visible=grid
    assembly.visible=show!=='hidden'
    mask.visible=show==='gray'
    assembly.instanceColor=show==='gray'?null:colors
    assembly.material=show==='gray'?gray:solid
    assembly.renderOrder=show==='gray'?1:0
    schedule()
  }
  function result(cells=[],placements=[]){
    placed=new Map(placements.map(p=>[p.region,p.cell]))
    removeInstances(path)
    path=null
    if(cells.length){
      // A residue can move within its tolerance. Draw the cells actually
      // assigned to the route, leaving the sketch itself unchanged.
      const palette=new Map()
      for(const {region,cell,body} of placements){
        const r=boxes[region]
        const color=r.amino?amino[r.amino]:kinds[r.kind][1]
        for(const p of body||[cell])palette.set(p.join(','),color)
      }
      path=makeCells(cells,solid,i=>palette.get(cells[i].join(','))||'#24dbc1')
    }
    for(const m of picks){
      const i=m.userData.i
      m.visible=!path||priority(boxes[i])==='excluded'
      draft.children[i*2+1].visible=!boxes[i].amino||!m.visible
    }
    schedule()
  }
  function display(obj,box){
    if(obj.isInstancedMesh){
      obj.position.set(...box.min)
      obj.updateMatrixWorld()
      return
    }
    obj.position.copy(center(box))
    obj.scale.set(...box.size)
    obj.updateMatrixWorld()
  }
  function showReview(r,overlaps=[]){
    const bounds=toleranceBounds(r,ref.grid)
    margin.visible=!!bounds
    if(bounds)display(margin,bounds)
    removeInstances(clashes)
    clashes=overlaps.length?makeCells(overlaps,clashMaterial):null
    if(clashes)clashes.renderOrder=6
  }
  function regions(data,index,overlaps=[]){
    boxes=data
    selected=index
    for(const p of picks)if(p.isInstancedMesh)p.dispose()
    picks=[]
    draft.clear()
    for(const [i,r] of data.entries()){
      const mesh=r.amino?makeCells(aminoBlocks(r.amino,[0,0,0],r.direction),solid,()=>priority(r)==='excluded'?kinds.avoid[1]:amino[r.amino],1):new T.Mesh(cube,blockMats[priority(r)==='excluded'?'avoid':r.kind])
      mesh.visible=!path||priority(r)==='excluded'
      mesh.userData.i=i
      display(mesh,r)
      picks.push(mesh)
      const lines=new T.LineSegments(edge,normal)
      lines.visible=!r.amino||!mesh.visible
      display(lines,r)
      draft.add(mesh,lines)
    }
    frame.visible=!!boxes[selected]
    if(frame.visible)display(frame,boxes[selected])
    showReview(boxes[selected],overlaps)
    ghost.visible=false
    updateCamera()
  }
  function rayAt(p){
    const ray=new T.Raycaster()
    ray.setFromCamera(raw(p.x,p.y),camera)
    return ray
  }
  function hitAt(point){
    const ray=rayAt(point)
    const h=ray.intersectObjects(picks.filter(m=>m.visible),false)[0]
    const refHit=show==='hidden'?null:gridHit(ray.ray,ref)
    if(h&&(!refHit||show==='gray'||h.distance<=ray.ray.origin.distanceTo(refHit.point)+.001))
      return {index:h.object.userData.i,point:h.point,normal:h.face.normal}
    if(refHit)return refHit
    const p=ray.ray.intersectPlane(new T.Plane(V(0,0,1),-ref.min[2]),V())
    if(p&&p.toArray().every(v=>Math.abs(v)<999969))return {point:p,normal:V(0,0,1)}
  }
  function locate(event){
    const b=canvas.getBoundingClientRect()
    return {x:event.clientX-b.x,y:event.clientY-b.y}
  }
  function next(hit){
    if(!hit)return
    const box=addToFace(hit.point.toArray(),hit.normal.toArray(),ref.grid,ui.kind())
    const code=ui.amino?.()
    if(!code)return box
    const r=region({...box,amino:code})
    r.min=r.min.map((v,i)=>v-(hit.normal.getComponent(i)<0?r.size[i]-ref.grid:hit.normal.getComponent(i)?0:Math.floor((r.size[i]-ref.grid)/(2*Math.min(ref.grid,1)))*Math.min(ref.grid,1)))
    return r
  }
  function mode(){
    ghost.visible=false
    canvas.style.cursor=ui.tool()==='add'?'crosshair':'default'
    schedule()
  }
  function orient(i,s){
    if(i===2){alt=s*(Math.PI/2-.0001);az=-Math.PI/2}
    else if(i===0){alt=0;az=s===1?0:Math.PI}
    else if(i===1){alt=0;az=s===1?Math.PI/2:-Math.PI/2}
    else {az=-.93;alt=.53}
    updateCamera()
  }
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onwheel=e=>{
    e.preventDefault()
    if(drag)return
    const p=locate(e)
    zoom(Math.exp(-clamp(e.deltaY,-220,220)*.0018),p.x,p.y)
    ghost.visible=false
  }
  canvas.onpointerdown=e=>{
    if(drag||ui.busy())return
    canvas.focus({preventScroll:true})
    const p=locate(e)
    const side=cubeFaces.find(({poly})=>ctx.isPointInPath(poly,p.x*ink.width/w,p.y*ink.height/h))
    if(e.button===0&&side){orient(side.i,side.s);return}
    const hit=e.button===0?hitAt(p):null
    const tool=ui.tool()
    const orbit=e.button===2||(e.button===0&&((tool==='edit'&&hit?.index==null)||(camera===fly&&(tool!=='edit'||hit?.index==null))))
    // In Fly, Shift accelerates travel even as the user looks with right drag.
    const pan=e.button===1||e.button===2&&e.shiftKey&&camera!==fly
    drag={p,hit,tool,orbit,pan,shift:e.shiftKey,pointerId:e.pointerId}
    if(!pan&&!orbit&&hit?.index!=null&&tool==='edit'){
      const axis=hit.normal.toArray().findIndex(n=>n!==0)
      const sign=hit.normal.getComponent(axis)
      const resizeAxes=[{axis,sign}]
      const r=boxes[hit.index]
      for(let j=0;j<3;j++)if(j!==axis&&r.size[j]*scale>24){
        const v=hit.point.getComponent(j)-r.min[j]
        if(Math.min(v,r.size[j]-v)*scale<6)resizeAxes.push({axis:j,sign:v<r.size[j]/2?-1:1})
      }
      Object.assign(drag,{box:r,axes:resizeAxes})
      ui.select(hit.index)
    }
    if(canvas.setPointerCapture&&e.isTrusted)canvas.setPointerCapture(e.pointerId)
    ghost.visible=false
    schedule()
  }
  canvas.onpointermove=e=>{
    const p=locate(e)
    if(!drag){
      if(ui.busy())return
      const hit=hitAt(p)
      const id=hit?.ri??-1
      if(id!==hover){hover=id;ui.hover(hover)}
      ghost.visible=false
      if(ui.tool()==='add'&&hit){
        try{
          const b=next(hit)
          ghost.material.color.set(b.amino?amino[b.amino]:kinds[b.kind][1])
          display(ghost,b)
          ghost.visible=true
        }catch{}
      }
      canvas.style.cursor=ui.tool()==='add'?'crosshair':hit?.index!=null?'pointer':'default'
      schedule()
      return
    }
    const d=drag,dx=p.x-d.p.x,dy=p.y-d.p.y
    if(d.pointerId!==e.pointerId||!d.moved&&Math.hypot(dx,dy)<3)return
    d.moved=true
    if(d.pan){
      d.p=p
      aim.addScaledVector(right,-dx/scale).addScaledVector(up,dy/scale)
      updateCamera()
    }else if(d.orbit){
      d.p=p
      const sensitivity=camera===fly?.0035:.007
      az-=dx*sensitivity
      // camDir points from the target to the eye. Its Z is the negative
      // of the look vector's Z, so downward pointer motion raises altitude.
      alt=clamp(alt+dy*sensitivity,-1.565,1.565)
      if(camera===fly){
        // Keyboard movement can advance the camera between pointer events.
        // Pivot around the current eye, never the drag's original position.
        aim.copy(camera.position).addScaledVector(V(Math.cos(az)*Math.cos(alt),Math.sin(az)*Math.cos(alt),Math.sin(alt)),-distance())
      }
      updateCamera()
    }else if(d.box){
      let proposed=d.box
      const step=ref.grid
      if(d.shift||d.box.amino){
        const plane=new T.Plane(d.hit.normal,-d.hit.normal.dot(d.hit.point))
        const pos=rayAt(p).ray.intersectPlane(plane,V())
        if(!pos)return
        const change=pos.sub(d.hit.point).toArray()
        proposed={...proposed,min:proposed.min.map((v,i)=>v+Math.round(change[i]/step)*step)}
      }else{
        // Project pointer displacement onto the picked face normal. For an
        // edge, solve both projected directions simultaneously when distinct.
        const axes=d.axes.map(({axis,sign})=>({axis,sign,x:sign*right.getComponent(axis),y:-sign*up.getComponent(axis)}))
        const [a,b]=axes,det=b?a.x*b.y-a.y*b.x:0
        const delta=axes.length===2&&Math.abs(det)>.1?[(dx*b.y-dy*b.x)/det,(dy*a.x-dx*a.y)/det]:null
        for(const [j,v] of axes.entries()){
          const n=v.x*v.x+v.y*v.y
          const dist=delta?delta[j]:n>.08?(dx*v.x+dy*v.y)/n:-dy
          try{proposed=resizeBox(proposed,v.axis,v.sign,Math.round(dist/(step*scale)),step)}
          catch{return}
        }
      }
      d.proposed=proposed
      display(picks[d.hit.index],proposed)
      display(draft.children[d.hit.index*2+1],proposed)
      display(frame,proposed)
      showReview(proposed)
      ui.dimensions(proposed)
      schedule()
    }
  }
  canvas.onpointerleave=()=>{hover=-1;ui.hover(-1);ghost.visible=false;schedule()}
  canvas.onpointercancel=()=>{
    const id=drag?.pointerId
    drag=null
    if(id!=null&&canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)
    ui.select(selected)
  }
  canvas.onlostpointercapture=e=>{if(drag?.pointerId===e.pointerId)canvas.onpointercancel()}
  canvas.onpointerup=e=>{
    if(!drag||drag.pointerId!==e.pointerId)return
    const {pan,orbit,moved,proposed,hit,tool}=drag
    drag=null
    if(pan||e.button!==0||ui.busy())return
    if(proposed){ui.change(hit.index,proposed);return}
    if(moved)return
    if(tool==='add'){
      if(hit){
        try{ui.add(next(hit))}catch(e){ui.error(e)}
      }
      return
    }
    if(hit?.index!=null){
      if(tool==='delete')ui.remove(hit.index)
      else if(tool==='paint')ui.change(hit.index,region({...boxes[hit.index],kind:ui.kind(),amino:ui.amino?.()}))
      else if(tool==='pick')ui.pick(boxes[hit.index].kind,boxes[hit.index].amino)
      return
    }
    if(orbit)ui.select(-1)
    if(hit?.ri!=null)ui.site(hit.ri)
  }
  function destroy(){
    stopFlight()
    window.removeEventListener('blur',blur)
    document.removeEventListener('visibilitychange',blur)
    for(const p of picks)if(p.isInstancedMesh)p.dispose()
    observer.disconnect()
    cancelAnimationFrame(frameId)
    gridMesh?.dispose()
    if(assembly)assembly.instanceColor=colors
    removeInstances(assembly)
    removeInstances(mask)
    removeInstances(path)
    removeInstances(clashes)
    for(const m of materials)m.dispose()
    cube.dispose()
    edge.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  const getCamera=()=>({position:camera.position.toArray(),forward:camera.getWorldDirection(V()).toArray()})
  return {setReference,regions,settings,result,fit,zoom,orient,destroy,mode,setMode,getCamera,schedule}
}
