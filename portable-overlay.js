// Registered coordinates already share one receptor frame. Rotation, projection,
// center and scale are common to all lanes. A different ligand is never fitted.
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
const button=(name,title,fn)=>Object.assign(node('button',name),{type:'button',title,onclick:fn})
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
const point=a=>[a.x,a.y,a.z]
const colors=['#087869','#ab5413','#4163a6','#874997']
const coordLabel=p=>p.map(x=>x.toFixed(3)).join(', ')+' Å'
const proteinAtom=p=>p.atoms.find(a=>a.name===p.protein)
const ligandName=p=>p.element+' #'+(p.index+1)
export const pairName=p=>p?p.protein+' ↔ '+ligandName(p)+(p.sourceIndex?' (source #'+p.sourceIndex+')':''):'Omitted'
export function contactFrame(review,row,orientation){
  const {yaw,pitch,zoom,anchor}=orientation
  const ca=Math.cos(yaw),sa=Math.sin(yaw),cb=Math.cos(pitch),sb=Math.sin(pitch)
  const all=review.columns.flatMap((c,i)=>[...c.ligand.atoms.map(point),...(row.pairs[i]?.atoms??[]).map(a=>a.xyz)])
  const origin=anchor??[0,1,2].map(i=>{
    const values=all.map(p=>p[i])
    return (Math.min(...values)+Math.max(...values))/2
  })
  const scale=zoom*75/Math.max(2,...all.map(v=>Math.hypot(...v.map((x,i)=>x-origin[i]))))
  function project(v){
    const [x,y,z]=v.map((a,i)=>(a-origin[i])*scale)
    const u=z*ca-x*sa
    return [158+x*ca+z*sa,92+y*cb-u*sb,u*cb+y*sb]
  }
  return {origin,scale,project}
}

function draw(canvas,review,row,index,frame,ghost,active){
  // A fixed aspect ratio keeps Å per pixel identical in every lane.
  const g=canvas.getContext('2d')
  g.setTransform(2,0,0,2,0,0)
  g.clearRect(0,0,316,184)
  const size=clamp(frame.scale*.17,2.5,6.4)
  const line=(a,b,color,width=1.5)=>{
    g.lineWidth=width;g.strokeStyle=color;g.lineCap='round'
    g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1]);g.stroke()
  }
  const dot=(p,r,fill,edge)=>{
    g.beginPath();g.arc(p[0],p[1],r,0,Math.PI*2)
    if(fill){g.fillStyle=fill;g.fill()}
    if(edge){g.strokeStyle=edge;g.lineWidth=1.6;g.stroke()}
  }
  const ligand=i=>review.columns[i].ligand.atoms.map(a=>frame.project(point(a)))
  const positions=ligand(index)
  const {ref,columns}=review
  const pair=row.pairs[index]
  if(ghost&&index!==ref){
    g.globalAlpha=.28
    const points=ligand(ref)
    for(const [i,j] of columns[ref].ligand.bonds)line(points[i],points[j],colors[ref],3)
    for(const p of points)dot(p,size,colors[ref])
    g.globalAlpha=1
  }
  const layers=[]
  function bond(a,b,color){
    if(a&&b)layers.push({z:(a[2]+b[2])/2,paint:()=>line(a,b,color,size*.8)})
  }
  function atom(p,color){
    layers.push({z:p[2]+.02,paint:()=>{
      const grad=g.createRadialGradient(p[0]-size*.4,p[1]-size*.5,0,p[0],p[1],size)
      grad.addColorStop(0,'#f7fcff')
      grad.addColorStop(.56,color)
      grad.addColorStop(1,color)
      dot(p,size,grad)
    }})
  }
  const atoms=new Map()
  if(pair){
    for(const a of pair.atoms){
      const p=frame.project(a.xyz)
      atoms.set(a.name,p)
      atom(p,'#5b7181')
    }
    for(const [u,v] of row.bonds)bond(atoms.get(u),atoms.get(v),'#a4b3bf')
  }
  for(const [i,j] of columns[index].ligand.bonds)bond(positions[i],positions[j],colors[index])
  for(const p of positions)atom(p,colors[index])
  layers.sort((a,b)=>a.z-b.z).forEach(item=>item.paint())
  if(!pair)return
  const a=atoms.get(pair.protein),b=positions[pair.index]
  const accent=pair.distance<=4?'#096559':'#8d4918'
  g.setLineDash([4,4]);line(a,b,accent,1.75);g.setLineDash([])
  const labels=[]
  const projected=[...positions,...atoms.values()]
  function label(p,text,color,side){
    const [x,y]=p
    if(x<0||x>316||y<0||y>184)return
    dot(p,size+3,null,color)
    if(active?.index===index&&active.label===text)dot(p,size+6,null,color)
    g.font='600 12px "Segoe UI", sans-serif'
    const width=g.measureText(text).width+10
    // Prefer an outward label without covering an atom or the other callout.
    const choices=[[0,side],[1,0],[-1,0],[1,side],[-1,side],[1,-side],[-1,-side],[0,-side]]
    const {x0,y0}=choices.map(([dx,dy],i)=>{
      const left=x+dx*(width/2+16)-width/2,mid=y+dy*26
      const x0=clamp(left,3,313-width),y0=clamp(mid,11,173)
      const covered=projected.filter(([x,y])=>x>x0-size-2&&x<x0+width+size+2&&Math.abs(y-y0)<11+size)
      const collision=labels.some(q=>q.x<x0+width+2&&q.x+q.w>x0-2&&Math.abs(q.y-y0)<20)
      return {x0,y0,score:i+covered.length*100+Number(collision)*500+Math.abs(x0-left)+Math.abs(y0-mid)}
    }).sort((a,b)=>a.score-b.score)[0]
    labels.push({x:x0,y:y0,w:width})
    line(p,[x0+width/2,y0],color,1)
    g.fillStyle='white';g.fillRect(x0,y0-9,width,18)
    g.fillStyle=color;g.textAlign='center';g.textBaseline='middle'
    g.fillText(text,x0+width/2,y0)
  }
  const side=a[1]<b[1]?-1:1
  label(a,pair.protein,'#324e63',side)
  label(b,ligandName(pair),colors[index],-side)
}

export function contactOverlay(review,actions){
  const {rows,columns,ref}=review
  const root=node('div','','pcOverlay')
  const controls=node('div','','pcOverlayTools')
  const choice=(name,items,key)=>{
    const label=node('label',name),select=node('select')
    for(const {title,value} of items)select.append(new Option(title,value))
    select.value=key
    label.append(select)
    controls.append(label)
    return select
  }
  const init=actions.orientation
  let row=rows.find(r=>r.key===init?.site)??rows[0]
  const camera={yaw:init?.yaw??-.3,pitch:init?.pitch??.25,zoom:init?.zoom??1,anchor:init?.anchor??null}
  const snapshot=()=>({...camera,site:row.key,ghost:ghost.checked})
  const site=choice('Site',rows.map(r=>({title:r.site+(r.focus?' · linked':''),value:r.key})),row.key)
  site.id='pcSite'
  const source=choice('Reference',columns.map((c,i)=>({title:c.letter,value:String(i)})),String(ref))
  source.id='pcReference'
  source.onchange=()=>{
    const next=Number(source.value)
    source.value=String(ref)
    if(next!==ref)actions.reference(next,snapshot())
  }
  const ghost=node('input')
  ghost.type='checkbox'
  ghost.checked=init?.ghost??true
  const label=node('label')
  label.append(ghost,'Trace reference')
  label.title='Draw the reference ligand in the same receptor frame in all other views.'
  const scenes=node('div','','pcLanes')
  const detail=node('div','','pcOverlayHint')
  detail.setAttribute('role','status')
  const hint='Drag or use arrow keys to rotate all poses. Select an atom to center all views.'
  const panels=[]
  let active=null
  function paint(){
    const frame=contactFrame(review,row,camera)
    panels.forEach(({canvas},i)=>draw(canvas,review,row,i,frame,ghost.checked,active))
  }
  const zoom=by=>{camera.zoom=clamp(camera.zoom*by,.5,12);paint()}
  const reset=()=>{
    Object.assign(camera,{yaw:-.3,pitch:.25,zoom:1,anchor:null})
    active=null
    detail.textContent=hint
    paint()
  }
  const minus=button('−','Zoom out',()=>zoom(1/1.25))
  const plus=button('+','Zoom in',()=>zoom(1.25))
  const fit=button('Fit','Reset rotation and fit all poses',reset)
  minus.setAttribute('aria-label','Zoom out')
  plus.setAttribute('aria-label','Zoom in')
  controls.append(label,minus,plus,fit)
  ghost.onchange=paint
  for(const [i,c] of columns.entries()){
    const lane=node('div','','pcLane')
    lane.style.setProperty('--pose-color',colors[i])
    const caption=node('div','','pcLaneHead')
    const identity=node('b',c.letter+(i===ref?' · Reference':''))
    const status=node('span')
    caption.append(identity,status)
    const canvas=node('canvas')
    canvas.width=632;canvas.height=368
    canvas.tabIndex=0
    canvas.setAttribute('role','img')
    const pairs=node('div','','pcAtoms')
    const state=c.fields['Input state']
    const info=node('div',(state==='Unspecified'?'State unspecified':state+' · conf. '+c.fields['State conformer'].split(' · ')[0])+
      ' · charge '+c.fields['Formal charge'],'pcState')
    info.title='Geometry · '+c.fields.Geometry+'. State source · '+c.fields['State source']
    const rotate=(x,y)=>{camera.yaw+=x;camera.pitch+=y;paint()}
    let drag
    canvas.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary)return
      canvas.setPointerCapture(e.pointerId)
      drag=e
    }
    canvas.onpointermove=e=>{
      if(!drag||e.pointerId!==drag.pointerId)return
      rotate((e.clientX-drag.clientX)*.012,(e.clientY-drag.clientY)*.012)
      drag=e
    }
    canvas.onlostpointercapture=()=>{drag=null}
    canvas.onkeydown=e=>{
      const dx={ArrowLeft:-.16,ArrowRight:.16}[e.key]??0,dy={ArrowUp:-.16,ArrowDown:.16}[e.key]??0
      if(dx||dy)rotate(dx,dy)
      else if(e.key==='Home')reset()
      else if(['+','=','-'].includes(e.key))zoom(e.key==='-'?.8:1.25)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    lane.append(caption,canvas,pairs,info)
    scenes.append(lane)
    panels.push({canvas,pairs,status})
  }
  function select(r,index){
    row=r;site.value=row.key
    active=null;detail.textContent=hint
    for(const [i,{canvas,pairs,status}] of panels.entries()){
      const p=row.pairs[i],letter=columns[i].letter
      pairs.replaceChildren()
      const distance=p?((p.distance>4&&p.distance<4.0005)?'>4.000':p.distance.toFixed(3))+' Å':''
      status.textContent=p?distance+' · '+row.changes[i]:'Chain omitted'
      canvas.setAttribute('aria-label','Pose '+letter+' · '+row.site+' · '+pairName(p)+' · '+status.textContent+'. Arrow keys rotate all views. Home resets.')
      if(!p){pairs.append('No receptor atoms at this site');continue}
      const atomLink=(text,v,description)=>{
        const link=button(text,'Center '+description,()=>{
          camera.anchor=v
          camera.zoom=2
          active={index:i,label:text}
          detail.textContent=letter+' · '+description+' · '+coordLabel(v)
          paint()
        })
        link.setAttribute('aria-label','Center pose '+letter+' · '+description)
        return link
      }
      const input=p.sourceIndex?' · source #'+p.sourceIndex:''
      pairs.append(atomLink(p.protein,proteinAtom(p).xyz,row.site+' '+p.protein),'↔',
        atomLink(ligandName(p),point(columns[i].ligand.atoms[p.index]),'ligand '+ligandName(p)+input))
      if(p.sourceIndex)pairs.append(node('span','src #'+p.sourceIndex))
    }
    if(index!=null){
      camera.zoom=1;camera.anchor=null
      panels[index].canvas.focus({preventScroll:true})
      root.scrollIntoView({block:'nearest'})
    }
    paint()
  }
  site.onchange=()=>{camera.zoom=1;camera.anchor=null;select(rows.find(r=>r.key===site.value))}
  root.append(controls,scenes,detail)
  select(row)
  return {root,show:select}
}
