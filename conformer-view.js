import {parseSDF,toSDF} from './ligand.js'
import {measure} from './model.js'
import {csv} from './reports.js'

const metrics={distance:['Distance',2,'Å'],angle:['Angle',3,'°'],torsion:['Torsion',4,'°']}
const forces=['UFF','MMFF94','MMFF94s']
const finite=Number.isFinite
const number=(n,digits=2)=>finite(n)?n.toFixed(digits):'—'
const oneLine=s=>String(s??'').replace(/[\x00-\x1f\x7f]+/g,' ').replaceAll('$$$$','').trim()
const message=(e)=>e?.message||String(e)
const positive=n=>Number.isSafeInteger(n)&&n>0
const graph=m=>JSON.stringify([
  m.atoms.map(a=>[a.element,a.isotope,a.charge]),
  m.bonds.map(([i,j,order])=>[Math.min(i,j),Math.max(i,j),order]).sort()
])
function readShape(block,state){
  const files=parseSDF(block)
  const m=files[0],ids=state.atomMap
  if(files.length!==1||!m.is3D||m.atoms.length!==m.heavyAtoms)throw Error('Expected one heavy-atom 3D record.')
  if(m.charge!==state.charge)throw Error('The formal charge differs from this state.')
  if(!Array.isArray(ids)||ids.length!==m.atoms.length||!ids.every(positive)||new Set(ids).size!==ids.length)
    throw Error('The source atom map is missing or inconsistent.')
  return m
}
function status(row,force){
  if(row.issue)return 'Record error'
  if(force==='None')return 'Unminimized'
  if(!forces.includes(force))return 'Unknown force field'
  if(row.force&&row.force!==force)return 'Different force field'
  if(row.converged===false)return 'Not converged'
  if(row.converged!==true||!finite(row.energy))return 'Energy unavailable'
  return 'Converged'
}

// Deliberately scoped to one source and one chemical state. Energies remain
// individual diagnostics unless minimization and graph consistency both pass.
export function conformerState(report,recordIndex,stateIndex){
  const record=report.records?.[recordIndex],state=record?.states?.[stateIndex]
  if(!state)throw Error(record?.error||'This record has no chemical states.')
  const force=report.settings?.force
  const warnings=[...(record.warnings||[]),...(state.warnings||[])]
  if(record.error)warnings.push(record.error)
  if(state.error)warnings.push(state.error)
  let signature,source
  if(record.source){
    try{source=parseSDF(record.source)[0]}
    catch(e){warnings.push('Source drawing unavailable. '+message(e))}
  }
  const seen=new Set()
  const rows=(state.rows||[]).map(raw=>{
    const row={...raw,shape:null,prior:null,delta:null,issue:''}
    try{
      if(!positive(row.index)||seen.has(row.index))throw Error('Missing or repeated conformer index.')
      seen.add(row.index)
      if(row.error)throw Error(row.error)
      const shape=readShape(row.mol,state)
      if(source&&!state.atomMap.every((id,i)=>source.atoms[id-1]?.element===shape.atoms[i].element))
        throw Error('The source atom map does not match these elements.')
      const key=graph(shape)
      if(signature!==undefined&&key!==signature)throw Error('Connectivity differs from the first shape in this state.')
      signature=key
      row.shape=shape
      if(row.beforeMol){
        try{
          const prior=readShape(row.beforeMol,state)
          if(graph(prior)!==signature)throw Error('Starting graph differs from the final graph.')
          row.prior=prior
        }catch(e){warnings.push('Shape '+row.index+' · Starting coordinates unavailable. '+message(e))}
      }
    }catch(e){row.issue=message(e);warnings.push('Shape '+(row.index??'?')+' · '+row.issue)}
    row.status=status(row,force)
    return row
  })
  const position=String(report.settings?.restraints||'').split(/\r?\n/).some(line=>/^\s*position\s/i.test(line))
  const separateOrigins=position&&rows.length>1
  if(separateOrigins)warnings.unshift('Relative energies are hidden. Position restraints use a different starting reference for each shape.')
  const comparable=separateOrigins?[]:rows.filter(r=>r.status==='Converged')
  const minimum=comparable.reduce((min,r)=>Math.min(min,r.energy),Infinity)
  for(const row of comparable)row.delta=row.energy-minimum
  return {record,state,rows,recordIndex,stateIndex,settings:report.settings||{},rdkit:report.rdkit,
    plan:report.plan,input:report.source,stateId:state.id??(stateIndex+1),
    force,warnings,comparable:comparable.length,minimum:finite(minimum)?minimum:null}
}
export function metricAtoms(text,kind,n){
  const spec=metrics[kind]
  if(!spec||!/^\s*\d+(?:(?:\s*,\s*|\s+)\d+)*\s*$/.test(text))throw Error('Enter atom numbers separated by spaces or commas.')
  const ids=text.trim().split(/[\s,]+/).map(Number)
  if(ids.length!==spec[1]||new Set(ids).size!==ids.length||ids.some(id=>id<1||id>n))
    throw Error('Choose '+spec[1]+' different atoms from 1 to '+n+'.')
  return ids
}
export function measureRows(rows,ids,before=false){
  return rows.map(r=>{
    const model=before?r.prior:r.shape
    if(!model||!ids?.length)return null
    try{
      const value=measure(model,ids.map(id=>id-1))
      return finite(value)?value:null
    }catch{return null}
  })
}
function labelOf(view,row){
  return oneLine(view.record.name).slice(0,88)+' · state '+view.stateId+' · shape '+row.index
}
function metadata(view){
  const {record,state,recordIndex,rdkit,settings,force}=view
  return {record:record.index??recordIndex+1,name:record.name,state:view.stateId,kind:state.kind,charge:state.charge,
    smiles:state.smiles,source_atom_numbers:state.atomMap?.join(' '),force_field:force,rdkit,
    plan_sha256:view.plan,input_sha256:view.input,
    settings:JSON.stringify(settings),attempts:state.attempts,failures:JSON.stringify(state.failures||{}),
    embedding_failures:JSON.stringify(state.embedFailures||{}),warnings:view.warnings.join(' | ')}
}
export function shapeSDF(view,selected,before=false){
  if(!selected.length)throw Error('Choose at least one shape.')
  const common=metadata(view)
  return toSDF(selected.map(i=>{
    const row=view.rows[i],shape=before?row?.prior:row?.shape
    if(!shape)throw Error('Some checked shapes lack the requested coordinates. Change the selection or geometry.')
    const properties={...common,shape:row.index,seed:row.seed,coordinates:before?'before minimization':'output',
      output_cluster:row.cluster,status:row.status,steps:row.steps,
      initial_kcal_mol:finite(row.before)?row.before:null,output_kcal_mol:finite(row.energy)?row.energy:null,
      output_delta_kcal_mol:row.delta}
    const fields=Object.entries(properties).filter(([,v])=>v!=null&&oneLine(v))
      .map(([key,v])=>'>  <PS_'+key.toUpperCase()+'>\n'+oneLine(v)+'\n\n').join('')
    return {name:labelOf(view,row)+(before?' · start':''),mol:shape.mol,fields}
  }))
}
export function conformerCSV(view,ids=[],kept=new Set()){
  const meta=metadata(view),final=measureRows(view.rows,ids),start=measureRows(view.rows,ids,true)
  const metric=['','','distance_A','angle_deg','torsion_deg'][ids.length]||''
  const rows=view.rows.map((r,i)=>[...Object.values(meta),r.index,r.seed,r.cluster,r.status,r.steps,
    finite(r.before)?r.before:'',finite(r.energy)?r.energy:'',r.delta,kept.has(i),metric,ids.join(' '),start[i],final[i],r.issue])
  if(!rows.length)rows.push([...Object.values(meta),'','','','No shapes','','','','',false,'','','','',view.state.error||''])
  return csv([[...Object.keys(meta),'shape','seed','output_cluster','status','steps','before_kcal_mol','after_kcal_mol',
    'delta_converged_kcal_mol','checked','measure','output_atom_numbers','before_value','after_value','error'],...rows])
}

export function poseChoices(report,view,index,kept,before=false){
  const result=[],seen=new Set()
  function add(v,i,start=false){
    const row=v.rows[i],mol=start?row?.prior:row?.shape
    const key=[v.recordIndex,v.stateIndex,i,start].join(':')
    if(!mol||seen.has(key))return
    seen.add(key)
    result.push({text:mol.mol,name:labelOf(v,row)+(start?' · start':''),source:'Conformer lab · '+v.plan,
      origin:report.settings?.mode==='Generate'?'generated':'supplied'})
  }
  add(view,index,before)
  for(const i of kept)if(i!==index)add(view,i,before)
  if(before)add(view,index)
  view.rows.forEach((r,i)=>add(view,i))
  add(view,index,true)
  for(const [ri,record] of report.records.entries())for(const [si,state] of (record.states||[]).entries()){
    if(ri===view.recordIndex&&si===view.stateIndex||!state.rows?.length)continue
    const other=conformerState(report,ri,si)
    other.rows.forEach((r,i)=>add(other,i))
  }
  return result
}

const make=(tag,...content)=>{const node=document.createElement(tag);node.append(...content);return node}
const color={C:'#506775',N:'#3568ca',O:'#d13d3d',F:'#579533',CL:'#409245',BR:'#99462c',I:'#734a9a',P:'#c87718',S:'#d49d13'}
const palette=['#176f68','#536cba','#aa5340','#734d96','#356c83','#87681e','#3d7b45']
const clusterColor=id=>positive(id)?palette[(id-1)%palette.length]:'#667881'

// Orthographic projection keeps picked coordinates in the original frame.
function modelCanvas(canvas,pick){
  const ctx=canvas.getContext('2d')
  let yaw=.28,pitch=-.25,zoom=1,fit=0,model=null,picked=[],points=[],drag=null,labels=false
  // Choose a camera angle once for the state. This changes only the projection.
  // Favour a spread across the viewport with few overlapping atom centres.
  function frame(atoms,w,h){
    let best=-1
    for(let i=0;i<12;i++)for(let j=-4;j<=4;j++){
      const a=i*Math.PI/12,b=j*Math.PI/9,cx=Math.cos(a),sx=Math.sin(a),cy=Math.cos(b),sy=Math.sin(b)
      const xy=atoms.map(({x,y,z})=>[x*cx+z*sx,y*cy-(z*cx-x*sx)*sy])
      const u=xy.map(v=>v[0]),v=xy.map(v=>v[1])
      const dx=Math.max(...u)-Math.min(...u),dy=Math.max(...v)-Math.min(...v)
      const scale=Math.min((w-64)/Math.max(dx,1),(h-64)/Math.max(dy,1),76)
      let loss=0
      for(let k=0;k<xy.length;k++)for(let l=0;l<k;l++){
        const dist=(u[k]-u[l])**2+(v[k]-v[l])**2
        if(dist<1.44)loss+=1.44-dist
      }
      const score=scale*(.6+.4*Math.min(1,Math.min(dx*scale/w,dy*scale/h)*1.8))/(1+loss)
      if(score>best){best=score;yaw=a;pitch=b;fit=scale}
    }
  }
  function paint(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    const scale=Math.min(2,window.devicePixelRatio||1)
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    ctx.scale(scale,scale)
    points=[]
    if(!model)return
    const {atoms,bonds}=model
    const avg=k=>atoms.reduce((sum,a)=>sum+a[k],0)/atoms.length
    const ox=avg('x'),oy=avg('y'),oz=avg('z')
    const radius=Math.max(1,...atoms.map(a=>Math.hypot(a.x-ox,a.y-oy,a.z-oz)))
    if(!fit)frame(atoms,w,h)
    const units=Math.max(1,fit||Math.min(w,h)*.42/radius)*zoom
    const r=Math.max(4,Math.min(19,.26*units)),sx=Math.sin(yaw),cx=Math.cos(yaw),sy=Math.sin(pitch),cy=Math.cos(pitch)
    points=atoms.map((a,i)=>{
      const x=a.x-ox,y=a.y-oy,z=a.z-oz,depth=z*cx-x*sx
      return {id:i+1,element:a.element,x:w/2+units*(x*cx+z*sx),y:h/2-units*(y*cy-depth*sy),z:depth*cy+y*sy,
        r:a.element==='C'?r:r*1.12}
    })
    const u=points.map(p=>p.x),v=points.map(p=>p.y)
    const dx=(w-Math.min(...u)-Math.max(...u))/2,dy=(h-Math.min(...v)-Math.max(...v))/2
    for(const p of points){p.x+=dx;p.y+=dy}
    function segment(x,y,u,v,width,stroke){
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.lineCap='round';ctx.stroke()
    }
    const order=[]
    for(const [i,j,type] of bonds){
      const a=points[i],b=points[j],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1
      const count=type===4?1:type
      for(let k=0;k<count;k++){
        const off=(k-(count-1)/2)*r*.51,ux=-dy/len*off,uy=dx/len*off
        for(let part=0;part<2;part++){
          const v=part?b:a,z=.72*v.z+.28*(part?a:b).z
          order.push({z,render:()=>{
            const x=v.x+ux,y=v.y+uy,u=(a.x+b.x)/2+ux,t=(a.y+b.y)/2+uy
            segment(x,y,u,t,Math.max(2,r*(count===1?.6:.32)),color[v.element]||'#875e9d')
          }})
        }
      }
    }
    const circle=(p,r)=>{ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI)}
    for(const p of points){
      order.push({z:p.z+.13,render:()=>{
        const g=ctx.createRadialGradient(p.x-.35*p.r,p.y-.45*p.r,0,p.x,p.y,p.r)
        g.addColorStop(0,'#f3fbff');g.addColorStop(.48,color[p.element]||'#875e9d');g.addColorStop(1,'#20343f')
        circle(p,p.r);ctx.fillStyle=g;ctx.fill()
      }})
    }
    order.sort((a,b)=>a.z-b.z).forEach(item=>item.render())
    ctx.setLineDash([5,4])
    for(let i=1;i<picked.length;i++){
      const a=points[picked[i-1]-1],b=points[picked[i]-1]
      if(a&&b)segment(a.x,a.y,b.x,b.y,2,'#d17d00')
    }
    ctx.setLineDash([])
    ctx.font='600 12px Segoe UI, sans-serif'
    ctx.textAlign='center';ctx.lineJoin='round'
    for(const p of points){
      const active=picked.includes(p.id)
      if(active){
        circle(p,p.r+2);ctx.lineWidth=2.5;ctx.strokeStyle='#cf7800';ctx.stroke()
      }
      if(labels||active||p.element!=='C'){
        const caption=p.element+(labels||active?p.id:''),y=p.y-p.r-4
        ctx.strokeStyle='white';ctx.lineWidth=3;ctx.strokeText(caption,p.x,y)
        ctx.fillStyle=active?'#844300':'#183945';ctx.fillText(caption,p.x,y)
      }
    }
    points.sort((a,b)=>b.z-a.z)
  }
  const near=e=>{
    const box=canvas.getBoundingClientRect()
    return [...points].sort((a,b)=>b.z-a.z).find(p=>Math.hypot(e.clientX-box.left-p.x,e.clientY-box.top-p.y)<=p.r+4)
  }
  canvas.onpointerdown=e=>{
    if(e.button||!model)return
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch}
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId){
      const p=near(e)
      canvas.title=p?p.element+' · atom '+p.id:'Drag to rotate. Scroll to zoom.'
      return
    }
    yaw=drag.yaw+(e.clientX-drag.x)*.013
    pitch=drag.pitch+(e.clientY-drag.y)*.013
    paint()
  }
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null}
  canvas.onpointerup=e=>{
    if(drag?.id===e.pointerId&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=4){
      const p=near(e);if(p)pick(p.id)
    }
    drag=null
  }
  const magnify=factor=>{zoom=Math.max(.4,Math.min(4,zoom*factor));paint()}
  const reset=()=>{fit=0;zoom=1;paint()}
  canvas.onwheel=e=>{if(!model)return;e.preventDefault();magnify(e.deltaY<0?1.13:1/1.13)}
  canvas.onkeydown=e=>{
    if(e.key==='Home')reset()
    else if(e.key==='+'||e.key==='=')magnify(1.13)
    else if(e.key==='-')magnify(1/1.13)
    else if(e.key==='ArrowLeft')yaw-=.15
    else if(e.key==='ArrowRight')yaw+=.15
    else if(e.key==='ArrowUp')pitch-=.15
    else if(e.key==='ArrowDown')pitch+=.15
    else return
    e.preventDefault();paint()
  }
  const observer=new ResizeObserver(()=>{if(model&&fit&&zoom===1)fit=0;paint()})
  observer.observe(canvas)
  return {reset,show(m,ids,all){model=m;picked=ids;labels=all;paint()},destroy(){observer.disconnect()}}
}

function chart(host,rows,values,caption,unit,empty,select){
  const nums=values.filter(finite)
  host.replaceChildren()
  if(!nums.length){host.append(make('small',empty));return}
  const whole=unit==='cluster',lo=Math.min(...nums),hi=Math.max(...nums)
  const format=n=>whole?String(n):number(n)
  const axis=make('div',make('span',format(hi)),make('span',hi===lo?'':format(lo)))
  axis.className='cvAxis'
  const plot=make('div');plot.className='cvPlot'
  host.append(axis,plot)
  values.forEach((v,i)=>{
    if(!finite(v))return
    const b=make('button')
    b.type='button';b.dataset.row=i
    b.title='Shape '+rows[i].index+' · '+caption+' '+format(v)+(whole?'':' '+unit)
    b.setAttribute('aria-label',b.title)
    b.style.left=(100*(i+.5)/rows.length)+'%'
    b.style.bottom=(hi===lo?50:100*(v-lo)/(hi-lo))+'%'
    b.style.setProperty('--dot',clusterColor(rows[i].cluster))
    b.onclick=()=>select(i)
    plot.append(b)
  })
}

function suggested(shape,n){
  if(!shape||shape.atoms.length<n)return []
  const links=shape.atoms.map(()=>[])
  for(const [i,j] of shape.bonds){links[i].push(j);links[j].push(i)}
  function path(ids){
    if(ids.length===n){
      try{measure(shape,ids);return ids}catch{return null}
    }
    for(const next of links[ids.at(-1)]){
      if(ids.includes(next))continue
      const result=path([...ids,next])
      if(result)return result
    }
    return null
  }
  for(const i of links.keys()){
    const found=path([i])
    if(found)return found.map(n=>n+1)
  }
  return Array.from({length:n},(_,i)=>i+1)
}

const shell='<div class="cvBar">'+
  '<label>Record<select id="cvRecord"></select></label><label>State<select id="cvState"></select></label>'+
  '<button id="cvPrevious" aria-label="Previous shape">←</button><label>Shape<select id="cvShape"></select></label>'+
  '<button id="cvNext" aria-label="Next shape">→</button><label><input type="checkbox" id="cvBefore">Before minimization</label></div>'+
  '<div id="cvInfo"></div><div id="cvError" role="alert"></div>'+
  '<div id="cvMain"><div id="cvLeft"><div id="cvStage">'+
  '<canvas id="cvModel" tabindex="0" role="img" aria-label="3D conformer. Drag or use the arrow keys to rotate. Use plus and minus to zoom. Enter atom numbers in the measurement field."></canvas>'+
  '<div id="cvTools"><label><input type="checkbox" id="cvLabels">Atom numbers</label><button id="cvReset">Reset view</button></div></div>'+
  '<div class="cvBar" id="cvMeasureBar"><select id="cvMeasure" aria-label="Measurement"><option value="distance">Distance</option>'+
  '<option value="angle">Angle</option><option value="torsion">Torsion</option></select>'+
  '<input id="cvAtoms" aria-label="Shape atom numbers in measurement order" spellcheck="false" placeholder="Atom numbers">'+
  '<button id="cvClear">Clear</button><output id="cvValue"></output></div><small id="cvMapping"></small></div>'+
  '<div id="cvCharts"><div><h3>Relative energy <small>kcal/mol</small><span id="cvDelta"></span></h3>'+
  '<div id="cvEnergy" class="cvChart" role="group" aria-label="Converged relative energies"></div></div>'+
  '<div><h3>Output cluster<span id="cvGroup"></span></h3><div id="cvCluster" class="cvChart" role="group" aria-label="Output cluster numbers"></div></div>'+
  '<div><h3><span id="cvMetric"></span><span id="cvMetricVal"></span></h3><div id="cvGeometry" class="cvChart" role="group" aria-label="Geometric measurements"></div></div>'+
  '<small>Each column is a shape in table order. Choose a point to inspect it. Energy is relative to the lowest converged result in this state.</small></div></div>'+
  '<div class="cvBar" id="cvActions"><span id="cvStatus" role="status" aria-live="polite"></span>'+
  '<button id="cvCompare" class="outline">Compare…</button><button id="cvPharm">Pharmacophore…</button><button id="cvProperties">3D properties…</button><button id="cvKeep" aria-pressed="false">Keep shape</button><button id="cvSDF" class="outline">Save SDF</button>'+
  '<button id="cvCSV">State CSV</button><button id="cvOpen" class="primary">Open copy</button></div>'+
  '<div id="cvTable"><table><thead><tr><th>Keep</th><th>Shape</th><th>Cluster</th><th>Minimization</th><th>Steps</th>'+
  '<th>Before</th><th>After</th><th>ΔE</th><th id="cvMetricHead">Measure</th></tr></thead><tbody id="cvRows"></tbody></table></div>'+
  '<details id="cvAudit"><summary>State details, settings and failures</summary><div id="cvAuditBody"></div></details>'

export function showConformers({host,report,save,io,open}){
  const box=make('div');box.className='cvBrowser';box.innerHTML=shell
  host.replaceChildren(box)
  const el=id=>box.querySelector('#cv'+id)
  const records=report?.records||[]
  if(!records.length){box.replaceChildren(make('p','No conformer records were returned.'));return {destroy(){box.remove()}}}
  let view=null,index=-1,ids=[],geometry=[],kept=new Set(),firstShape=null,notice=''
  const before=()=>el('Before').checked
  const current=()=>view?.rows[index]
  const visibleModel=()=>before()?current()?.prior:current()?.shape
  const kind=()=>el('Measure').value
  const status=(text,bad=false)=>{el('Status').textContent=text;el('Status').classList.toggle('cvBad',bad)}
  const guard=fn=>async()=>{try{await fn()}catch(e){status(message(e),true)}}
  const click=(id,fn)=>{const b=el(id);b.type='button';b.onclick=guard(fn)}
  const model=modelCanvas(el('Model'),id=>{
    const values=ids.length>=metrics[kind()][1]?[]:ids
    el('Atoms').value=(values.includes(id)?values.filter(i=>i!==id):[...values,id]).join(' ')
    updateGeometry()
  })
  function buttons(){
    const row=current()
    el('Previous').disabled=index<=0
    el('Next').disabled=!row||index>=view.rows.length-1
    el('Shape').disabled=!row
    el('Before').disabled=!row?.prior
    el('Properties').disabled=!io||!visibleModel()
    el('Pharm').disabled=!io
    el('Compare').disabled=!io||!visibleModel()
    el('Compare').title='Use the current shape as reference. Checked shapes appear first.'
    el('Keep').disabled=!row?.shape
    el('Keep').setAttribute('aria-pressed',String(kept.has(index)))
    el('Keep').textContent=kept.has(index)?'Kept ✓':'Keep shape'
    el('Open').disabled=!open||!visibleModel()
    el('SDF').disabled=!save||!(kept.size||visibleModel())||(before()&&[...kept].some(i=>!view.rows[i].prior))
    el('SDF').textContent=kept.size?'Save '+kept.size+' kept · SDF':'Current SDF'
    el('SDF').title=(before()?'Starting':'Output')+' coordinates from this state only'
    el('CSV').disabled=!view||!save
    for(const [i,tr] of Array.from(el('Rows').rows).entries())tr.querySelector('input').checked=kept.has(i)
  }
  function select(i,scroll=true){
    index=i
    const row=current()
    if(!row?.prior&&before()){el('Before').checked=false;updateGeometry(false)}
    el('Shape').value=String(i)
    const value=geometry[i],unit=metrics[kind()][2]
    el('Value').textContent=el('MetricVal').textContent=finite(value)?number(value)+' '+unit:'—'
    el('Delta').textContent=number(row?.delta)
    el('Group').textContent=positive(row?.cluster)?String(row.cluster):'—'
    const sourceIds=ids.map(id=>view.state.atomMap?.[id-1])
    el('Mapping').textContent=notice||(!row?.shape?row?.issue||'No coordinates available.':
      !finite(value)?'This geometry is undefined for the selected atoms.':
      'Source atoms '+sourceIds.join(' → ')+' · Click atoms in order or type their numbers. Drag to rotate.')
    el('Mapping').classList.toggle('cvBad',Boolean(notice||!finite(value)))
    model.show(visibleModel(),ids,el('Labels').checked)
    for(const b of el('Charts').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.row)===i))
    const body=el('Rows')
    for(const [j,tr] of Array.from(body.rows).entries()){
      tr.classList.toggle('cvSelected',i===j)
      tr.querySelector('button').setAttribute('aria-pressed',String(i===j))
    }
    if(scroll&&body.rows[i]){
      const tr=body.rows[i],pane=el('Table')
      const top=tr.offsetTop-pane.querySelector('thead').offsetHeight
      if(top<pane.scrollTop||tr.offsetTop+tr.offsetHeight>pane.scrollTop+pane.clientHeight)pane.scrollTop=Math.max(0,top)
    }
    if(row)status('Shape '+row.index+' · '+row.status+(before()?' · Starting geometry':'')+(row.issue?' · '+row.issue:''),!!row.issue||row.converged===false)
    else status('No shapes available in this state.')
    buttons()
  }
  function updateGeometry(refresh=true){
    if(!view)return
    const spec=metrics[kind()],text=el('Atoms').value.trim(),n=firstShape?.atoms.length||0
    ids=[];notice=''
    try{ids=metricAtoms(text,kind(),n)}
    catch(e){
      const partial=text?text.split(/[\s,]+/).map(Number):[]
      if(partial.length<spec[1]&&partial.every(id=>positive(id)&&id<=n)&&new Set(partial).size===partial.length){
        ids=partial;notice='Choose '+(spec[1]-ids.length)+' more atom'+(spec[1]-ids.length===1?'':'s')+' for '+spec[0].toLowerCase()+'.'
      }else notice=message(e)
    }
    geometry=notice?view.rows.map(()=>null):measureRows(view.rows,ids,before())
    const title=spec[0]+' · '+spec[2]+(before()?' · before':'')
    el('Metric').textContent=title
    el('MetricHead').textContent=title
    for(const [i,tr] of Array.from(el('Rows').rows).entries())tr.lastElementChild.textContent=number(geometry[i])
    chart(el('Geometry'),view.rows,geometry,spec[0],spec[2],notice||'Undefined geometry. Choose different atoms.',select)
    if(refresh)select(index,false)
  }
  function table(){
    const body=el('Rows')
    body.replaceChildren()
    el('Shape').replaceChildren()
    for(const [i,row] of view.rows.entries()){
      el('Shape').append(new Option(String(row.index),i))
      const tr=body.insertRow(),box=make('input'),button=make('button',String(row.index))
      box.type='checkbox';box.disabled=!row.shape;box.setAttribute('aria-label','Keep shape '+row.index)
      box.onchange=()=>{if(box.checked)kept.add(i);else kept.delete(i);buttons()}
      button.type='button';button.onclick=()=>select(i)
      button.setAttribute('aria-label','Select shape '+row.index)
      tr.insertCell().append(box);tr.insertCell().append(button)
      tr.insertCell().textContent=positive(row.cluster)?row.cluster:'—'
      const cell=tr.insertCell();cell.textContent=row.status
      if(row.issue||row.converged===false)cell.className='cvBad'
      tr.insertCell().textContent=row.steps??'—'
      for(const num of [row.before,row.energy,row.delta,null])tr.insertCell().textContent=number(num)
    }
  }
  function stateChange(){
    const ri=el('Record').selectedIndex,si=el('State').selectedIndex
    view=null;index=-1;kept=new Set();el('Before').checked=false
    el('Rows').replaceChildren();el('Shape').replaceChildren();el('Info').replaceChildren()
    el('AuditBody').replaceChildren()
    model.show(null,[],false);model.reset()
    try{view=conformerState(report,ri,si)}
    catch(e){el('Error').textContent=message(e)}
    const state=view?.state,rows=view?.rows||[]
    const available=rows.some(r=>r.shape)
    el('Main').hidden=!available
    el('Table').hidden=!rows.length
    el('Audit').hidden=!view
    if(!view){buttons();status('Check another record.');return}
    const warnings=view.warnings
    const issues=warnings.filter(w=>!/^Pruning compares|^Energies in kcal|^One supplied conformer/.test(w))
    el('Error').textContent=!available?(issues.join(' ')||'No 3D shapes could be read. Open the state details to review failures.'):
      issues.length?issues[0]+(issues.length>1?' · '+(issues.length-1)+' more in state details.':''):''
    el('Info').textContent=[rows.length+' shapes','Charge '+state.charge,view.force||'No force field',
      view.comparable+' comparable energies',state.reason].filter(Boolean).join(' · ')
    const audit=el('AuditBody')
    audit.append(make('code',state.smiles||''),make('p','Source atom numbers in output order · '+(state.atomMap?.join(', ')||'Unavailable')),
      make('p','RDKit '+report.rdkit+' · '+(state.attempts??'Unknown')+' attempts. Energies are in kcal/mol. Unconverged results are excluded from ΔE. Clusters describe output geometry.'),
      ...warnings.map(w=>make('p',w)))
    for(const [title,data] of [['Failed attempts',state.failures],['Internal embedding counts',state.embedFailures],['Settings',view.settings]]){
      const list=Object.entries(data||{}).map(([key,val])=>key+' = '+(typeof val==='object'?JSON.stringify(val):val))
      audit.append(make('p',make('strong',title+' · '),list.join(' · ')||'None reported'))
    }
    el('Audit').open=!available
    table()
    firstShape=rows.find(r=>r.shape)?.shape
    if(!rows.length){buttons();status('No saved shapes.');return}
    index=Math.max(0,rows.findIndex(r=>r.shape))
    const size=firstShape?.atoms.length||0
    el('Measure').value=size>=4?'torsion':size===3?'angle':'distance'
    el('Atoms').value=suggested(firstShape,metrics[kind()][1]).join(' ')
    chart(el('Energy'),rows,rows.map(r=>r.delta),'Relative energy','kcal/mol',
      view.force==='None'?'No force field was requested.':'No comparable converged results.',select)
    chart(el('Cluster'),rows,rows.map(r=>r.shape&&positive(r.cluster)?r.cluster:null),'Cluster','cluster','No clusters recorded.',select)
    updateGeometry()
  }
  function recordChange(){
    const states=records[el('Record').selectedIndex].states||[]
    el('State').replaceChildren(...states.map((s,i)=>new Option((s.id??i+1)+' · '+s.kind+' · '+(s.rows?.length||0)+' shapes',i)))
    el('State').disabled=!states.length
    stateChange()
  }
  el('Record').replaceChildren(...records.map((r,i)=>new Option((i+1)+' · '+(r.name||'Record'),i)))
  el('Record').onchange=recordChange
  el('State').onchange=stateChange
  el('Shape').onchange=()=>select(el('Shape').selectedIndex)
  el('Measure').onchange=()=>{
    el('Atoms').value=suggested(firstShape,metrics[kind()][1]).join(' ')
    updateGeometry()
  }
  el('Atoms').oninput=el('Before').onchange=()=>updateGeometry()
  el('Labels').onchange=()=>model.show(visibleModel(),ids,el('Labels').checked)
  click('Previous',()=>select(index-1))
  click('Next',()=>select(index+1))
  click('Reset',model.reset)
  click('Clear',()=>{el('Atoms').value='';updateGeometry();el('Atoms').focus()})
  click('Keep',()=>{if(kept.has(index))kept.delete(index);else kept.add(index);buttons()})
  click('Properties',async()=>{
    const records=poseChoices(report,view,index,kept,before())
    const {openProperties3D}=await import('./properties3d.js')
    if(box.isConnected)openProperties3D({io,records,save})
  })
  click('Pharm',async()=>{
    const records=view?poseChoices(report,view,index,kept,before()):[]
    const {openPharmacophore}=await import('./pharmacophore.js')
    if(box.isConnected)openPharmacophore({io,records,save,report})
  })
  click('Compare',async()=>{
    const records=poseChoices(report,view,index,kept,before())
    const {openPoseCompare}=await import('./pose-compare.js')
    if(!box.isConnected)return
    openPoseCompare({io,records,save,method:'fit',context:'The current shape is the reference. Other checked shapes appear next, then the remaining outputs and any starting geometry.'})
  })
  click('Open',()=>open(visibleModel().mol,labelOf(view,current())+(before()?' · start':'')))
  click('CSV',async()=>{
    const data=conformerCSV(view,notice?[]:ids,kept)
    if(await save('conformer-state.csv',data))status('Saved state audit and measurements.')
  })
  click('SDF',async()=>{
    const selected=kept.size?[...kept].sort((a,b)=>a-b):[index]
    const data=shapeSDF(view,selected,before())
    if(await save(before()?'starting-shapes.sdf':'conformers.sdf',data))status('Saved '+selected.length+' shapes.')
  })
  recordChange()
  return {destroy(){model.destroy();box.remove()}}
}
