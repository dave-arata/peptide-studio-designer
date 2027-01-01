// Both structures and every annotation pass through the same orthographic camera.
// Camera moves are for display only. Residuals come from the original 3D fit.
const sides=['reference','probe']
const colors={reference:'#00756f',probe:'#cb660e'}
const ink={reference:'#005b56',probe:'#904100'}
const sideName={reference:'Reference',probe:'Probe'}
const symbols={Donor:'D',Acceptor:'A',Aromatic:'Ar',Hydrophobic:'H',Positive:'+',Negative:'−'}
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const xyz=([x,y,z])=>({x,y,z})
const help='Drag to rotate. Shift-drag to pan. Scroll to zoom. Home resets the view.'
const keys='Arrow keys rotate. Shift and arrows pan. Plus and minus zoom. Home resets. Brackets cycle atoms. Enter picks.'

function blend(from,to,t){
  const rgb=[1,3,5].map(i=>{
    const a=parseInt(from.slice(i,i+2),16),b=parseInt(to.slice(i,i+2),16)
    return Math.round(a+(b-a)*t).toString(16).padStart(2,'0')
  })
  return '#'+rgb.join('')
}

// Saturation affects only the fill. The readout always uses the source value.
function propertyAt(properties,i,count){
  const {kind,values,limit}=properties
  const value=values?.length===count?values[i]:null
  if(!Number.isFinite(value)||!Number.isFinite(limit)||limit<=0||
      (kind!=='charge'&&kind!=='area')||(kind==='area'&&value<0))
    return {color:'#9ba7af',label:'Unavailable'}
  const charge=kind==='charge'
  const end=charge?(value<0?'#b94431':'#2067b2'):'#006e67'
  const color=blend(charge?'#f5f1e9':'#dff5ef',end,Math.min(1,Math.abs(value)/limit))
  const digits=charge?3:2
  const number=value!==0&&Math.abs(value)<10**(-digits)?value.toExponential(2):value.toFixed(digits)
  return {color,label:(charge&&value>0?'+':'')+number+' '+(properties.unit||(charge?'e':'Å²'))}
}

function rotate(yaw,pitch){
  const c=Math.cos(yaw),s=Math.sin(yaw),v=Math.cos(pitch),u=Math.sin(pitch)
  return ({x,y,z})=>{
    const d=c*z-s*x
    return {x:c*x+s*z,y:d*u-v*y,z:d*v+u*y}
  }
}

function bounds(points,source){
  let x=Infinity,y=Infinity,maxX=-Infinity,maxY=-Infinity
  for(const [i,p] of points.entries()){
    const r=source[i].extent||0
    x=Math.min(x,p.x-r);y=Math.min(y,p.y-r)
    maxX=Math.max(maxX,p.x+r);maxY=Math.max(maxY,p.y+r)
  }
  const w=maxX-x,h=maxY-y
  return {x:x+w/2,y:y+h/2,w,h}
}

// Pick a readable initial angle. Avoid projecting separated atoms onto each
// other, especially for a translated control viewed down its displacement.
function initialView(atoms,width,height){
  let best=-Infinity,result
  for(let i=0;i<12;i++)for(let j=-4;j<=4;j++){
    const yaw=i*Math.PI/12,pitch=j*Math.PI/9
    const pts=atoms.map(rotate(yaw,pitch)),{w,h}=bounds(pts,atoms)
    const unit=Math.min(width/Math.max(1,w),height/Math.max(1,h),82)
    let cost=0
    for(let a=1;a<pts.length;a++)for(let b=0;b<a;b++){
      const dx=pts[a].x-pts[b].x,dy=pts[a].y-pts[b].y,dz=pts[a].z-pts[b].z
      const square=dx*dx+dy*dy
      if(square<1)cost+=(1-square)*Math.min(1,dz*dz)
    }
    const score=unit*(w/width+h/height)/(1+cost/atoms.length*4)
    if(score>best){best=score;result={yaw,pitch,unit}}
  }
  return result
}

export function poseCanvas(canvas,onPick=()=>{}){
  const ctx=canvas.getContext('2d')
  const controller=new AbortController()
  const listen=(event,handler)=>canvas.addEventListener(event,handler,{signal:controller.signal,passive:false})
  const label=canvas.getAttribute('aria-label')||'3D overlay of reference and probe'
  if(canvas.tabIndex<0)canvas.tabIndex=0
  canvas.setAttribute('aria-label',label)
  canvas.setAttribute('aria-description',keys)
  canvas.style.touchAction='none'
  canvas.title=help
  let state={},camera=null,points=[],badges=[],sites=[],drag,cursor,panX=0,panY=0,zoom=1
  let refKey='',sceneKey='',closed=false,hovered=null
  function line(a,b,color,width=1){
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()
  }
  function disk(p,r,fill,stroke,width=1){
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI)
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  function text(s,x,y,color){
    ctx.lineWidth=3.5;ctx.strokeStyle='white';ctx.strokeText(s,x,y)
    ctx.fillStyle=color;ctx.fillText(s,x,y)
  }
  function arrow(a,b,color){
    const len=distance(a,b)
    if(len<5)return // A vector parallel to the viewing axis has no visible shaft.
    const size=Math.min(6,len*.38),u=(b.x-a.x)*size/len,v=(b.y-a.y)*size/len
    line(a,b,'#ffffffda',4);line(a,b,color,2)
    for(const d of [-.55,.55])line(b,{x:b.x-u+d*v,y:b.y-v-d*u},color,2)
  }
  function paint(){
    if(closed)return
    const w=canvas.clientWidth,h=canvas.clientHeight
    const pixel=Math.min(2,globalThis.devicePixelRatio||1)
    points=[];badges=[];sites=[]
    if(w<2||h<2)return
    if(canvas.width!==Math.round(w*pixel))canvas.width=Math.round(w*pixel)
    if(canvas.height!==Math.round(h*pixel))canvas.height=Math.round(h*pixel)
    ctx.setTransform(pixel,0,0,pixel,0,0);ctx.clearRect(0,0,w,h)
    const atoms=sides.flatMap(side=>state[side]?.atoms||[])
    const pattern=state.pattern
    const features=pattern?.features||[],excluded=pattern?.excluded||[]
    // The same Å scale applies to atom coordinates, tolerance shells and
    // excluded volumes. An empty reference model is valid for saved patterns.
    for(const f of features)atoms.push({...xyz(f.position),extent:state.showRadii?f.tolerance:0})
    for(const e of excluded)atoms.push({...xyz(e.position),extent:e.radius})
    if(!atoms.length){camera=null;return}
    const pad=pattern?0:state.showFeatures?Math.min(128,Math.min(w,h)*.35):0
    const width=Math.max(w-78-pad,20),height=Math.max(h-86-pad,20)
    if(!camera)camera=initialView(atoms,width,height)
    const turn=rotate(camera.yaw,camera.pitch)
    const box=bounds(atoms.map(turn),atoms)
    if(!camera.unit)camera.unit=Math.min(82,width/Math.max(1,box.w),height/Math.max(1,box.h))
    const unit=camera.unit*zoom
    function project(a){
      const p=turn(a)
      return {x:w/2+panX+(p.x-box.x)*unit,y:h/2+panY-5+(p.y-box.y)*unit,z:p.z}
    }
    ctx.lineCap='round';ctx.lineJoin='round'
    ctx.font='600 12px "Segoe UI", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
    const missing=new Set(state.missing||[])
    const focused=p=>p.feature!=null
      ?p.feature===state.selectedFeature||p.feature===cursor?.feature
      :p.excluded===state.selectedExclusion||p.excluded===cursor?.excluded
    const centers=new Map(),links=[]
    const matches=new Map((state.matches||[]).map(m=>[m.reference,m]))
    if(pattern){
      for(const f of features){
        const absent=missing.has(f.id),match=matches.get(f.id)
        const info=absent?'missing':match?'matched at '+match.distance.toFixed(2)+' Å':''
        const site={...project(xyz(f.position)),side:'reference',feature:f.id,optional:!f.required,
          color:absent?'#7d3e94':colors.reference,value:(symbols[f.type]||'?')+f.id+(absent?'!':''),
          title:[f.type+' '+f.id,f.required?'required':'optional',info,'tolerance '+f.tolerance+' Å'].filter(Boolean).join(' · ')}
        sites.push(site);centers.set(f.id,site)
        if(state.showRadii){
          if(!f.required)ctx.setLineDash([4,4])
          disk(site,f.tolerance*unit,site.color+'0b',site.color+(focused(site)?'bb':'60'),focused(site)?2:1)
          ctx.setLineDash([])
        }
      }
      for(const [i,e] of excluded.entries()){
        const site={...project(xyz(e.position)),side:'reference',excluded:i+1,color:'#b02931',
          value:'X'+(i+1),title:'Keep clear '+(i+1)+' · radius '+e.radius+' Å'}
        sites.push(site)
        disk(site,e.radius*unit,'#cf30301b',focused(site)?site.color:'#bb3b4890',focused(site)?2.5:1.4)
      }
      for(const d of pattern.distances||[]){
        const a=centers.get(d.a),b=centers.get(d.b)
        if(!a||!b)continue
        const focus=focused(a)||focused(b)
        ctx.setLineDash([6,4])
        line(a,b,focus?'#244a61':'#526d8d99',focus?2.3:1.3)
        ctx.setLineDash([])
        if(focus)links.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,value:d.min+'–'+d.max+' Å'})
      }
    }
    const r=clamp(unit*.22,4,15),bySide={},items=[]
    for(const side of sides){
      const model=state[side],ref=side==='reference'
      if(!model)continue
      // A broad reference and narrow probe leave both visible at exact overlap.
      const size=r*(ref?1:.66)
      const cloud=bySide[side]=model.atoms.map((a,i)=>{
        const point={...project(a),side,atom:i+1,element:a.element,r:size}
        if(ref&&state.properties){
          point.property=propertyAt(state.properties,i,model.atoms.length)
          point.title=a.element+(i+1)+' · '+point.property.label
        }
        return point
      })
      points.push(...cloud)
      for(const [i,j,order] of model.bonds){
        const a=cloud[i],b=cloud[j],n=order===4?1:order
        const len=distance(a,b)||1
        for(let k=0;k<n;k++){
          const off=(k-(n-1)/2)*r*.52/len
          const x=(a.y-b.y)*off,y=(b.x-a.x)*off
          const mid={x:(a.x+b.x)/2+x,y:(a.y+b.y)/2+y}
          for(const p of [a,b]){
            const start={x:p.x+x,y:p.y+y}
            const thickness=Math.max(ref?2.6:1.4,size*(n===1 ? .8 : .41))
            // Give the narrow probe priority for coincident depths within
            // coordinate-rounding precision. This affects paint order only.
            items.push({z:.5*p.z+.25*(a.z+b.z)+(ref?0:.0005),draw:()=>line(start,mid,p.property?'#83979f':colors[side],thickness)})
          }
        }
      }
      for(const p of cloud)items.push({z:p.z+(ref ? .13 : .1305),draw:()=>{
        const g=ctx.createRadialGradient(p.x-size*.32,p.y-size*.42,0,p.x,p.y,size)
        if(p.property){
          const c=p.property.color
          g.addColorStop(0,blend(c,'#ffffff',.66));g.addColorStop(.56,c);g.addColorStop(1,blend(c,'#1e3842',.32))
          disk(p,size,g,'#314d5c99',.9)
        }else{
          g.addColorStop(0,ref?'#cdeee6':'#ffe4bc');g.addColorStop(.56,colors[side]);g.addColorStop(1,ink[side])
          disk(p,size,g,'#ffffffbd',.8)
        }
      }})
    }
    ctx.globalAlpha=state.showFeatures||pattern ? .56 : 1
    items.sort((a,b)=>a.z-b.z).forEach(item=>item.draw())
    ctx.globalAlpha=1
    const selected=state.highlight
    const active=p=>selected?.[p.side]===p.atom||(cursor?.side===p.side&&cursor.atom===p.atom)||Boolean(p.property&&p.atom===hovered)
    if(cursor?.property&&state.properties){
      cursor=bySide.reference?.[cursor.atom-1]
      if(cursor)canvas.setAttribute('aria-label',label+' · '+cursor.title)
    }
    let residual
    for(const pair of state.pairs||[]){
      const a=bySide.reference?.[pair.reference-1],b=bySide.probe?.[pair.probe-1]
      if(!a||!b)continue
      const focus=active(a)||active(b)
      if(focus)residual=state.before?pair.before:pair.after
      if(state.showErrors||focus){
        ctx.setLineDash(focus?[4,3]:[2,4])
        if(focus)line(a,b,'white',4)
        line(a,b,focus?'#6a3c85':'#5e486ab8',focus?2.2:1.4)
        ctx.setLineDash([])
      }
    }
    // Place feature badges and atom labels beside their real projected centers.
    const occupied=points.map(p=>({x:p.x,y:p.y,w:p.r,h:p.r}))
    for(const p of sites)occupied.push({x:p.x,y:p.y,w:6,h:6})
    if(pattern||state.properties)occupied.push({x:70,y:h-13,w:70,h:13})
    function locate(p,rx,ry,offset){
      const dir=p.side==='reference'?-1:1
      let best,cost=Infinity
      offsets: for(const d of [offset,offset+15,offset+30])for(const angle of [0,.8,-.8,1.57,-1.57,2.35,-2.35,Math.PI]){
        const x=clamp(p.x+d*Math.sin(angle),rx+1,w-rx-1)
        const y=clamp(p.y+dir*d*Math.cos(angle),ry+1,h-ry-1)
        let loss=0
        for(const q of occupied){
          const dx=rx+q.w-Math.abs(x-q.x),dy=ry+q.h-Math.abs(y-q.y)
          if(dx>0&&dy>0)loss+=dx*dy
        }
        if(loss<cost){best={x,y,w:rx,h:ry};cost=loss}
        if(!cost)break offsets
      }
      occupied.push(best)
      return best
    }
    const visible=p=>p.x>0&&p.y>0&&p.x<w&&p.y<h
    // Reserve space for pattern badges before the supporting annotations.
    // Paint them last so a probe direction never crosses a site ID.
    const siteLabels=[],linkLabels=[]
    const visibleSites=sites.filter(visible).sort((a,b)=>Number(focused(b))-Number(focused(a)))
    for(const p of visibleSites){
      const radius=Math.max(12,ctx.measureText(p.value).width/2+4)
      const b=locate(p,radius+2,radius+2,radius+(points.length?Math.max(14,r+4):8))
      line(p,b,p.color,1.4)
      disk(p,4,p.color,'white')
      siteLabels.push({p,b,radius})
      badges.push({...p,...b,hitRadius:radius+2})
    }
    for(const link of links.filter(visible)){
      const p=locate(link,ctx.measureText(link.value).width/2+4,10,0)
      if(distance(p,link)>15)line(p,link,'#244a6199',1)
      linkLabels.push({value:link.value,...p})
    }
    if(state.showFeatures){
      const markers={},features=[]
      for(const side of sides){
        if(pattern&&side==='reference'){markers.reference=centers;continue}
        markers[side]=new Map()
        for(const f of state[side+'Features']||[]){
          const p={...project(xyz(f.position)),side,f}
          markers[side].set(f.id,p);features.push(p)
        }
      }
      for(const match of state.matches||[]){
        const a=markers.reference.get(match.reference),b=markers.probe.get(match.probe)
        if(!a||!b)continue
        a.match=b.match=match
        line(a,b,'white',4);line(a,b,'#4a5472',1.8)
      }
      for(const p of features){
        const {f,side}=p
        if(f.direction)for(const sign of f.axial?[-1,1]:[1]){
          const end=f.position.map((v,i)=>v+sign*f.direction[i])
          arrow(p,project(xyz(end)),colors[side])
        }
      }
      features.sort((a,b)=>Number(!!a.match)-Number(!!b.match))
      for(const p of features.filter(visible)){
        const b=locate(p,12,12,r+14)
        const {side,f,match}=p
        line(p,b,ink[side],1.4);disk(p,3,colors[side],'white')
        if(!match&&!pattern)ctx.setLineDash([3,3])
        disk(b,10,'white',colors[side],match?1.6:2.2)
        ctx.setLineDash([]);text(symbols[f.type]||'?',b.x,b.y,ink[side])
        const detail=match?'matched at '+match.distance.toFixed(2)+' Å':'unmatched'
        const atoms=f.atoms?.length?' · atoms '+f.atoms.join(', '):''
        badges.push({...b,title:sideName[side]+' · '+f.type+' · '+detail+atoms})
      }
    }
    const labels=points.filter(p=>visible(p)&&(active(p)||state.showNumbers||(!state.showFeatures&&!pattern&&p.element!=='C')))
    labels.sort((a,b)=>Number(active(b))-Number(active(a)))
    for(const p of labels){
      const focus=active(p)
      const value=focus&&p.property?p.title:p.element+(state.showNumbers||focus?p.atom:'')
      const color=p.property?'#183746':ink[p.side]
      const b=locate(p,ctx.measureText(value).width/2+2,8,p.r+11)
      if(distance(p,b)>p.r+16)line(p,b,color,1)
      if(focus){
        disk(p,p.r+2,null,'white',4);disk(p,p.r+2,null,color,2)
      }
      text(value,b.x,b.y,color)
    }
    for(const p of linkLabels)text(p.value,p.x,p.y,'#244a61')
    for(const {p,b,radius} of siteLabels.reverse()){
      if(focused(p))disk(b,radius+3,'white','#173743',2)
      if(p.optional)ctx.setLineDash([4,3])
      disk(b,radius,'white',p.color,2)
      ctx.setLineDash([])
      text(p.value,b.x,b.y,p.color)
    }
    if(w>180&&h>120){
      const desired=Math.min(76,w*.18)/unit
      const decade=10**Math.floor(Math.log10(desired))
      const span=([5,2,1].find(v=>v*decade<=desired)||1)*decade
      const x=12,y=h-13,stop=x+span*unit
      for(const color of ['white','#315362']){
        const thickness=color==='white'?4:1.5
        line({x,y},{x:stop,y},color,thickness)
        for(const t of [x,stop])line({x:t,y:y-3},{x:t,y:y+3},color,thickness)
      }
      ctx.textAlign='left';text(Number(span.toPrecision(2))+' Å',stop+6,y,'#315362')
      if(w>360&&Number.isFinite(residual)){
        ctx.textAlign='center';text('3D gap  '+residual.toFixed(2)+' Å',w/2,y,'#6a3c85')
      }
    }
  }

  function reset(){
    camera=null;zoom=1;panX=panY=0;hovered=null;paint()
  }
  function hit(event){
    const box=canvas.getBoundingClientRect()
    const p={x:(event.clientX-box.left)*canvas.clientWidth/box.width,y:(event.clientY-box.top)*canvas.clientHeight/box.height}
    const badge=badges.find(b=>distance(p,b)<(b.hitRadius||11))
    if(badge)return badge
    const center=sites.find(site=>distance(p,site)<6)
    if(center)return center
    // Prefer a direct hit to the extra touch margin around a nearby atom.
    const inside=points.filter(a=>distance(a,p)<=a.r)
    const hits=inside.length?inside:points.filter(a=>distance(a,p)<=a.r+3)
    return hits.sort((a,b)=>distance(a,p)-distance(b,p)||b.z-a.z||a.r-b.r)[0]
  }
  const pick=p=>{
    if(p?.feature!=null)state.onSite?.({feature:p.feature})
    else if(p?.excluded!=null)state.onSite?.({excluded:p.excluded})
    else if(p?.atom)onPick({side:p.side,atom:p.atom})
  }
  const describe=p=>p.title||sideName[p.side]+' · '+p.element+' · atom '+p.atom
  const zoomBy=factor=>{zoom=clamp(zoom*factor,.25,10);paint()}
  listen('pointerdown',e=>{
    if(e.button||drag||!camera)return
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,...camera,panX,panY,pan:e.shiftKey}
    canvas.style.cursor='grabbing'
  })
  listen('pointermove',e=>{
    if(!drag){
      const p=hit(e)
      canvas.title=p?.title||(p?describe(p):help)
      canvas.style.cursor=p?.atom||p?.feature||p?.excluded?'pointer':p?'help':'grab'
      const next=p?.property?p.atom:null
      if(hovered!==next){hovered=next;paint()}
    }else if(drag.id===e.pointerId){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y
      if(Math.hypot(dx,dy)<4&&!drag.moved)return
      drag.moved=true
      hovered=null
      if(drag.pan){panX=drag.panX+dx;panY=drag.panY+dy}
      else{camera.yaw=drag.yaw+dx*.012;camera.pitch=drag.pitch+dy*.012}
      paint()
    }
  })
  listen('pointerleave',()=>{if(hovered!=null){hovered=null;canvas.title=help;paint()}})
  const release=e=>{
    if(drag?.id!==e.pointerId)return
    const click=!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4
    drag=null;canvas.style.cursor='grab'
    if(click&&e.type==='pointerup')pick(hit(e))
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(type,release)
  listen('wheel',e=>{
    if(!camera||!e.deltaY||e.ctrlKey)return
    e.preventDefault();zoomBy(e.deltaY<0?1.14:1/1.14)
  })
  listen('keydown',e=>{
    if(!camera||e.altKey||e.ctrlKey||e.metaKey)return
    const step={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if(step){
      const [x,y]=step
      if(e.shiftKey){panX+=x*20;panY+=y*20}
      else{camera.yaw+=x*.16;camera.pitch+=y*.16}
      paint()
    }else if(e.key==='Home')reset()
    else if(e.key==='+'||e.key==='=')zoomBy(1.14)
    else if(e.key==='-')zoomBy(1/1.14)
    else if(e.key==='['||e.key===']'){
      const targets=[...sites,...points]
      if(!targets.length)return
      const i=targets.findIndex(p=>cursor?.side===p.side&&cursor.atom===p.atom&&cursor.feature===p.feature&&cursor.excluded===p.excluded)
      cursor=targets[(e.key===']'?i+1:Math.max(0,i)-1+targets.length)%targets.length]
      canvas.setAttribute('aria-label',label+' · '+describe(cursor))
      paint()
    }else if(e.key==='Enter'&&cursor)pick(cursor)
    else return
    e.preventDefault();e.stopPropagation()
  })
  listen('blur',()=>{cursor=null;canvas.setAttribute('aria-label',label);paint()})
  const observer=new ResizeObserver(()=>{if(camera)camera.unit=0;paint()})
  observer.observe(canvas)
  return {
    show(next){
      const changesPadding=!next?.pattern&&!!state.showFeatures!==!!next?.showFeatures
      if(camera&&(changesPadding||!!state.showRadii!==!!next?.showRadii))camera.unit=0
      const propertiesChanged=!!state.properties!==!!next?.properties
      state=next||{}
      canvas.setAttribute('aria-description',state.pattern?keys.replace('cycle atoms','cycle pattern sites and atoms'):keys)
      const key=m=>JSON.stringify(m?.atoms.map(a=>[a.element,a.x,a.y,a.z])||[])
      const ref=key(state.reference),scene=ref+key(state.probe)+(state.pattern?JSON.stringify([
        state.pattern.features?.map(f=>[f.id,f.position,f.tolerance]),
        state.pattern.excluded?.map(e=>[e.position,e.radius])
      ]):'')
      if(scene!==sceneKey){
        hovered=null
        drag=cursor=null;canvas.setAttribute('aria-label',label)
        if(ref!==refKey)camera=null
        else if(camera)camera.unit=0
        refKey=ref;sceneKey=scene;zoom=1;panX=panY=0
      }
      if(propertiesChanged){
        hovered=null;cursor=null;canvas.title=help
        canvas.setAttribute('aria-label',label)
      }
      paint()
      if(hovered!=null)canvas.title=points.find(p=>p.property&&p.atom===hovered)?.title||help
    },
    reset,
    destroy(){closed=true;observer.disconnect();controller.abort();points=[];badges=[];sites=[];state={}}
  }
}
