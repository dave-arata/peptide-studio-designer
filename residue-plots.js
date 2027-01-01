import {metrics,methods,scope,residueReport,residueCSV,residuePin,plotTarget,locatePlotTarget,plotModelId} from './residue-plots-model.js'
import {contours} from './residue-plots-contours.js'
import {selectedSites} from './bookmarks.js'

const label=r=>(r.chain||'–')+' · '+r.name+' '+r.number+r.icode
const fmt=(v,unit='')=>v==null?'—':v.toFixed(unit===' bonds'?0:1)+unit
const reading=(r,m)=>m==='rama'?'φ '+fmt(r.phi,'°')+'   ψ '+fmt(r.psi,'°'):fmt(r[m],' '+metrics[m][1])
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const width=380,chartHeight=m=>m==='rama'?312:225
const ink='#1b3847',muted='#527081',teal='#066860',red='#b42e3e',amber='#eb9c13'
const classes=['Favored','Allowed','Outlier','Missing']
const limits=(m,rows)=>{
  if(m==='rama')return [-180,180,-180,180]
  const max=rows.reduce((n,r)=>Math.max(n,r[m]??0),0)
  return [.5,(rows.at(-1)?.order??1)+.5,m==='hydropathy'?-5:-.15,m==='hydropathy'?5:m==='rotatable'?4.5:Math.max(20,Math.ceil(max/20)*20)]
}
const point=(m,r)=>m==='rama'?[r.phi,r.psi]:[r.order,r[m]]
function inBounds([x,y],[left,right,bottom,top]){
  return x!=null&&y!=null&&x>=left&&x<=right&&y>=bottom&&y<=top
}
function zoomAt(full,factor,center){
  const ranges=[]
  for(const i of [0,2]){
    const span=(full[i+1]-full[i])/factor
    const start=clamp((center?.[i/2]??(full[i]+full[i+1])/2)-span/2,full[i],full[i+1]-span)
    ranges.push(start,start+span)
  }
  return ranges
}
function marker(ctx,r,x,y,active,marked){
  ctx.beginPath()
  if(r.name==='GLY')ctx.rect(x-3,y-3,6,6)
  else if(r.name==='PRO'){
    ctx.moveTo(x,y-4.4);ctx.lineTo(x+4,y+3);ctx.lineTo(x-4,y+3);ctx.closePath()
  }else ctx.arc(x,y,3,0,2*Math.PI)
  ctx.fillStyle=r.quality==='Outlier'?red:r.name==='GLY'?'#67459b':r.name==='PRO'?'#146993':teal
  ctx.strokeStyle='#fff'
  ctx.lineWidth=.65
  ctx.fill()
  ctx.stroke()
  if(active||marked||r.quality==='Outlier'){
    ctx.beginPath()
    ctx.arc(x,y,active?7:5,0,Math.PI*2)
    ctx.strokeStyle=active?amber:marked?'#ad6900':red
    ctx.lineWidth=active?2.8:1.4
    ctx.stroke()
  }
}
function paint(ctx,{metric,reference,bounds,rows,selected,marked},drag){
  const [xmin,xmax,ymin,ymax]=bounds,rama=metric==='rama',height=chartHeight(metric)
  const left=rama?59:48,top=12,w=rama?258:313,h=height-54
  const X=x=>left+(x-xmin)/(xmax-xmin)*w,Y=y=>top+h-(y-ymin)/(ymax-ymin)*h
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,width,height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(left,top,w,h)
  ctx.clip()
  ctx.fillStyle='#f9fbfc'
  ctx.fillRect(left,top,w,h)
  if(rama){
    // The same discrete bins determine both point classes and shaded contours.
    const lines=contours[reference]
    for(let j=0;j<lines.length;j++){
      const row=lines[j],y=Y(-178+j*2),high=Y(-180+j*2)-y
      for(let i=0;i<row.length;i+=3){
        const x=X(-180+row[i]*2),end=X(-180+row[i+1]*2)
        ctx.fillStyle=row[i+2]===2?'#a7d8cc':'#dcedf6'
        ctx.fillRect(x,y,end-x+.1,high+.25)
      }
    }
  }
  ctx.restore()
  ctx.lineWidth=.8
  ctx.strokeStyle='#a7bcc7'
  ctx.strokeRect(left,top,w,h)
  ctx.fillStyle=muted
  ctx.font='11.5px "Segoe UI", sans-serif'
  function tick(v,horizontal){
    const x=horizontal?X(v):left,y=horizontal?top:Y(v)
    ctx.strokeStyle=v===0?'#98afbd':'#c5d7df'
    ctx.beginPath()
    ctx.moveTo(x,y);ctx.lineTo(horizontal?x:x+w,horizontal?top+h:y);ctx.stroke()
    ctx.textAlign=horizontal?'center':'right'
    ctx.fillText(String(+v.toFixed(1)),horizontal?x:left-7,horizontal?top+h+15:y+4)
  }
  if(rama){
    for(let i=0;i<=4;i++){
      tick(xmin+(xmax-xmin)*i/4,true)
      tick(ymin+(ymax-ymin)*i/4,false)
    }
    ctx.save()
    ctx.translate(13,top+h/2);ctx.rotate(-Math.PI/2)
    ctx.textAlign='center';ctx.fillText('ψ  (°)',0,0);ctx.restore()
  }else{
    const step=Math.max(1,Math.ceil((xmax-xmin)/6))
    for(let v=Math.ceil(xmin);v<=xmax;v+=step)tick(v,true)
    const ystep=metric==='rotatable'?1:Math.max(.5,Math.round((ymax-ymin)/4*2)/2)
    for(let v=Math.ceil(ymin/ystep)*ystep;v<=ymax;v+=ystep)tick(v,false)
    ctx.textAlign='left'
    ctx.fillText(metrics[metric][1],0,10)
  }
  ctx.textAlign='center'
  ctx.fillStyle=ink
  ctx.fillText(rama?'φ  (°)':'Residue order in this entry',left+w/2,height-6)
  const hits=[]
  let prev
  for(const r of rows){
    const xy=point(metric,r)
    if(!inBounds(xy,bounds)){prev=null;continue}
    const x=X(xy[0]),y=Y(xy[1])
    if(!rama&&prev&&prev.r.chain===r.chain&&prev.r.segment===r.segment&&r.ri===prev.r.ri+1){
      ctx.strokeStyle='#99bdc0';ctx.lineWidth=1.15
      ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(x,y);ctx.stroke()
    }
    prev={x,y,r}
    hits.push(prev)
  }
  const priority=r=>r.ri===selected?3:marked.has(r.ri)?2:r.quality==='Outlier'?1:0
  for(const {x,y,r} of [...hits].sort((a,b)=>priority(a.r)-priority(b.r)))
    marker(ctx,r,x,y,r.ri===selected,marked.has(r.ri))
  if(!hits.length){
    ctx.fillStyle='#ffffffec'
    ctx.fillRect(left,top+h/2-14,w,28)
    ctx.fillStyle=muted
    ctx.fillText('No points in this view',left+w/2,top+h/2+4)
  }
  if(drag){
    const {x,y,dx,dy}=drag
    ctx.fillStyle='#06686022';ctx.strokeStyle=teal;ctx.lineWidth=1
    ctx.fillRect(x,y,dx,dy);ctx.strokeRect(x,y,dx,dy)
  }
  return hits
}
function image(data,doc){
  const {metric,reference,rows,selected,marked}=data,height=chartHeight(metric)
  const canvas=document.createElement('canvas')
  canvas.width=width*4
  canvas.height=(height+130)*4
  const ctx=canvas.getContext('2d')
  ctx.scale(4,4)
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height+130)
  ctx.fillStyle=ink
  ctx.font='bold 15px "Segoe UI", sans-serif'
  ctx.fillText(metrics[metric][0]+'   ·   '+metrics[metric][1],12,20)
  ctx.font='11px "Segoe UI", sans-serif'
  ctx.fillText(doc.name+'   ·   r'+doc.cursor+'   ·   '+rows.length+' sites   ·   '+marked.size+' selected',12,37,width-24)
  ctx.save();ctx.translate(0,45);paint(ctx,data);ctx.restore()
  const r=rows.find(r=>r.ri===selected)
  ctx.fillText(r?label(r)+'   ·   '+reading(r,metric)+'   ·   '+r.quality:'No active residue in view',12,height+60,width-24)
  ctx.fillText('■ Gly   ▲ Pro   ○ Outlier (red)   ○ Selection (gold)',12,height+76)
  ctx.fillText(metric==='rama'?reference+' contours   ·   Green favored   ·   Blue allowed':methods[metric],12,height+92,width-24)
  ctx.fillText(metric==='rama'?'Top8000, Richardson Lab · CC BY 4.0 · nearest 2° bins':'All chains including ligand occlusion · no water or hydrogen',12,height+108)
  ctx.fillText(metric==='rama'?'Williams et al. 2018 · doi.org/10.1002/pro.3330':doc.entryId,12,height+122)
  return canvas.toDataURL('image/png')
}

export function createResiduePlots({current,act,io,pin,entries=()=>[current()]}){
  const pane=document.createElement('aside')
  pane.id='residuePlots'
  pane.hidden=true
  pane.setAttribute('aria-label','Protein quality and residue properties')
  pane.innerHTML=`
    <div class="rpTop"><h2>Residue plots</h2><span class="flex"></span>
      <button id="rpPNG" title="Save this chart as a PNG image">PNG</button>
      <button id="rpCSV" title="Export all residue rows for this entry">Export CSV</button>
      <button id="rpClose" aria-label="Close residue plots">×</button></div>
    <div id="rpNotice" role="status"></div>
    <section id="rpBody">
      <p id="rpSource"></p>
      <div id="rpRecent" class="rpBar" hidden>
        <select id="rpHistory" aria-label="Recent plot picks across open entries"></select>
        <button id="rpRecall" title="Return to this entry, model and atom">Return to pick</button>
      </div>
      <div class="rpBar"><select id="rpMetric" aria-label="Residue property"></select>
        <select id="rpChain" aria-label="Show chain"></select>
        <select id="rpFilter" aria-label="Filter quality"><option value="">All sites</option></select></div>
      <div class="rpBar"><label id="rpRef">Contours <select id="rpContour" aria-label="Reference contours"><option value="">Auto</option></select></label>
        <span id="rpRefName"></span><span class="flex"></span>
        <button id="rpMinus" aria-label="Zoom out">−</button><button id="rpReset" title="Reset zoom">1×</button><button id="rpPlus" aria-label="Zoom in">+</button></div>
      <canvas id="rpChart" role="img" aria-label="Select points with the residue table or drag a rectangle on this chart"></canvas>
      <div id="rpLegend"><span>■ Gly</span><span>▲ Pro</span><span>◉ Outlier</span><span>◎ Selected</span></div>
      <div id="rpShades"><i></i> Favored <i></i> Allowed <span>· Top8000, 2° bins</span></div>
      <p id="rpHint"></p>
      <div id="rpActive">
        <div class="rpBar"><b id="rpSite"></b><span class="flex"></span><button id="rpFocus">Focus 3D</button><button class="primary" id="rpPin">Pin in Investigator</button></div>
        <div class="rpBar"><label for="rpAtom">3D atom</label><select id="rpAtom"></select></div>
        <p id="rpValue"></p><small id="rpMissing"></small></div>
      <div class="rpBar"><h4>Chain quality</h4><span id="rpCounts"></span></div>
      <div class="rpScrolly"><table><thead><tr><th>Chain</th><th>Sites</th><th>Favored</th><th>Allowed</th><th>Outlier</th><th>Missing</th></tr></thead>
        <tbody id="rpChains"></tbody></table></div>
      <div class="rpBar"><h4>Residues</h4><span class="flex"></span><button id="rpPrev" aria-label="Previous residues">‹</button>
        <span id="rpPage"></span><button id="rpNext" aria-label="Next residues">›</button></div>
      <div class="rpScrolly"><table aria-label="Residues. Arrow keys move between rows. Enter selects a site."><thead><tr><th>Site</th><th>φ °</th><th>ψ °</th><th id="rpHeading">Class</th><th>Quality</th></tr></thead>
        <tbody id="rpSites"></tbody></table></div>
      <div id="rpNotes"><p id="rpContext"></p><p id="rpCharge"></p><p id="rpAreaNote"></p>
        <details><summary>Methods and limits</summary><div id="rpMethods"></div></details></div>
    </section>`
  document.getElementById('inspector').before(pane)
  const el=id=>pane.querySelector('#rp'+id),canvas=el('Chart'),ctx=canvas.getContext('2d')
  for(const [key,[caption,unit]] of Object.entries(metrics))el('Metric').add(new Option(caption+(unit==='Å²'?' (Å²)':''),key))
  for(const k of Object.keys(contours))el('Contour').add(new Option(k,k))
  for(const k of classes)el('Filter').add(new Option(k,k))
  for(const line of [methods.rama,
    'All points are classified against their own residue class. Auto follows the active residue. Proline uses the incoming peptide ω, with |ω| below 30° treated as cis. Missing torsions include termini, chain breaks and incomplete geometry.',
    'Shading uses the Richardson Lab reference_data grids, adapted by reducing each bin to a class. © 2016–2026 David C. Richardson, Jane S. Richardson and contributors. https://creativecommons.org/licenses/by/4.0/',
    ...Object.values(methods).slice(1),
    'Area and rotary counts require a complete standard residue. Missing values appear as dashes, are omitted from plots and remain blank in CSV. Exports include every polymer residue of the active entry.']){
    const p=document.createElement('p')
    p.textContent=line
    el('Methods').append(p)
  }
  let model,report,data,hits=[],zoom=1,bounds,page=0,drag,active=-1,busy=false
  const pageSize=10
  const message=text=>{el('Notice').textContent=text}
  const history=[]
  function remember(target){
    const same=t=>t.entryId===target.entryId&&t.revision===target.revision&&t.model===target.model&&
      t.metric===target.metric&&t.atom.serial===target.atom.serial
    const old=history.findIndex(same)
    if(old>=0)history.splice(old,1)
    history.unshift(target)
    history.splice(20)
    el('Recent').hidden=false
    el('History').replaceChildren(...history.map((t,i)=>new Option(
      t.title+' · r'+t.revision+' · model '+t.model+' · '+label(t.site)+' · '+t.atom.name+
      (t.atom.altloc?' alt '+t.atom.altloc:'')+' #'+t.atom.serial+' · '+metrics[t.metric][0],i)))
    el('History').value='0'
  }
  const valid=s=>s&&s.doc===current()&&s.model===s.doc.model&&s.revision===s.doc.cursor&&!s.doc.preview
  function close(){
    pane.hidden=true
    drag=null
    model=report=data=null
    hits=[]
    document.getElementById('viewport').focus({preventScroll:true})
  }
  function open(metric='rama'){
    pane.hidden=false
    el('Metric').value=Object.hasOwn(metrics,metric)?metric:'rama'
    model=null
    update()
    el('Metric').focus()
  }
  function showPage(){
    const snapshot=data
    const {rows,selected,marked,metric}=data
    page=clamp(page,0,Math.max(0,Math.ceil(rows.length/pageSize)-1))
    const start=page*pageSize,body=el('Sites')
    body.replaceChildren()
    for(const r of rows.slice(start,start+pageSize)){
      const tr=body.insertRow(),b=document.createElement('button')
      tr.dataset.ri=r.ri
      tr.classList.toggle('rpMarked',marked.has(r.ri))
      tr.setAttribute('aria-current',String(selected===r.ri))
      b.textContent=label(r)
      b.title=label(r)+' · segment '+r.segment+' · residue index '+r.ri
      b.setAttribute('aria-label',b.title+' · '+reading(r,metric)+' · '+r.quality)
      b.onclick=()=>select([r.ri],true,snapshot)
      b.onkeydown=e=>{
        if(!valid(snapshot)||!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
        e.preventDefault()
        e.stopPropagation()
        const n=e.key==='Home'?0:e.key==='End'?rows.length-1:
          clamp(rows.indexOf(r)+(e.key==='ArrowDown'?1:-1),0,rows.length-1)
        page=Math.floor(n/pageSize)
        showPage()
        body.rows[n%pageSize].querySelector('button').focus()
      }
      tr.insertCell().append(b)
      const fields=[fmt(r.phi),fmt(r.psi),metric==='rama'?r.reference||'—':fmt(r[metric],metric==='rotatable'?' bonds':''),r.quality]
      for(const value of fields)tr.insertCell().textContent=value
      if(r.quality==='Outlier')tr.lastChild.className='rpRed'
    }
    el('Heading').textContent=metric==='rama'?'Class':metrics[metric][1]
    el('Prev').disabled=!page
    el('Next').disabled=start+pageSize>=rows.length
    el('Page').textContent=rows.length?start+1+'–'+Math.min(rows.length,start+pageSize)+' of '+rows.length:'No matching sites'
  }
  function chains(){
    const snapshot=data
    const body=el('Chains')
    body.replaceChildren()
    for(const s of report.chains){
      const tr=body.insertRow()
      tr.classList.toggle('rpMarked',s.chain===report.byIndex.get(data.selected)?.chain)
      for(const key of ['chain','total',...classes]){
        const b=document.createElement('button')
        b.textContent=key==='chain'?s.chain||'–':s[key]
        b.disabled=key!=='chain'&&!s[key]
        if(key==='Outlier'&&s[key])b.className='rpRed'
        b.title='Select '+(classes.includes(key)?key.toLowerCase():'all')+' sites in chain '+(s.chain||'–')
        b.onclick=()=>{
          if(!valid(snapshot))return message('Entry changed. Pick a row in the current table.')
          el('Chain').value=JSON.stringify(s.chain)
          el('Filter').value=classes.includes(key)?key:''
          reset()
          select(data.rows.map(r=>r.ri))
        }
        tr.insertCell().append(b)
      }
    }
  }
  function hint(){
    const count=data.rows.filter(r=>point(data.metric,r).includes(null)).length
    el('Hint').textContent=hits.length+' shown · '+count+' missing · Click a point or drag to select.'
  }
  function repaint(){
    hits=paint(ctx,data,drag)
    hint()
  }
  function update(){
    if(pane.hidden)return
    const d=current(),disabled=!d||!!d.preview
    pane.classList.toggle('rpSuspended',disabled)
    el('Body').hidden=disabled
    el('CSV').disabled=el('PNG').disabled=disabled
    if(disabled){message('Apply or cancel the preview to inspect this revision.');model=data=drag=null;return}
    const {selected}=d.options,metric=el('Metric').value,rama=metric==='rama',moved=active!==selected||model!==d.model
    if(model!==d.model||data?.doc!==d||data?.revision!==d.cursor){
      model=d.model
      report=residueReport(model)
      el('Chain').replaceChildren(new Option('All chains',''))
      for(const {chain} of report.chains)el('Chain').add(new Option('Chain '+(chain||'–'),JSON.stringify(chain)))
      el('Filter').value=el('Contour').value=''
      bounds=drag=null
      page=0
    }
    const r=report.byIndex.get(selected)
    const matches=row=>(!el('Chain').value||JSON.stringify(row.chain)===el('Chain').value)&&(!el('Filter').value||row.quality===el('Filter').value)
    if(moved&&r&&!matches(r)){
      el('Filter').value=el('Chain').value=''
      bounds=null
    }
    const rows=report.rows.filter(matches),full=limits(metric,report.rows),marked=new Set(selectedSites(d.options))
    const reference=el('Contour').value||r?.reference||'General'
    if(moved){
      active=selected
      message('')
      drag=null
      page=Math.max(0,Math.floor(rows.indexOf(r)/pageSize))
      if(r&&bounds&&!inBounds(point(metric,r),bounds))bounds=null
    }
    if(!bounds){bounds=full;zoom=1}
    data={rows,marked,selected,metric,reference,bounds,full,doc:d,model:d.model,revision:d.cursor}
    const source=el('Source')
    source.title=d.entryId
    source.textContent=d.name+'   ·   r'+d.cursor+'   ·   model '+plotModelId(d)+'   ·   '+d.entryId.slice(0,8)
    const atom=el('Atom'),snapshot=data
    atom.replaceChildren(new Option('Select an atom…',''))
    atom.disabled=!r
    if(r)for(const i of d.model.residues[r.ri].atoms){
      const a=d.model.atoms[i]
      atom.add(new Option(a.name+(a.altloc?' · alt '+a.altloc:'')+' · #'+a.serial,i))
    }
    atom.value=r&&d.model.atoms[d.options.atom]?.ri===r.ri?String(d.options.atom):''
    atom.onchange=()=>{if(r&&atom.value!=='')select([r.ri],false,snapshot,Number(atom.value))}
    el('Ref').hidden=el('Shades').hidden=el('RefName').hidden=!rama
    el('RefName').textContent=el('Contour').value?'':reference
    el('Reset').textContent=zoom+'×'
    el('Minus').disabled=zoom<=1
    el('Plus').disabled=zoom>=16
    canvas.width=width*2
    canvas.height=chartHeight(metric)*2
    ctx.scale(2,2)
    repaint()
    el('Site').textContent=r?label(r):'Pick a residue'
    el('Focus').disabled=!r
    el('Pin').disabled=!r||busy||typeof pin!=='function'
    el('Value').textContent=r?reading(r,metric)+'   ·   '+r.quality+'   ·   '+marked.size+' selected':'Select a polymer residue in the sequence, model or table.'
    el('Missing').textContent=r?.missing||''
    el('Counts').textContent=report.rows.length+' polymer sites'
    el('Context').textContent=scope
    el('AreaNote').textContent=report.areaNote
    el('Charge').textContent=r?r.chargeSource:''
    chains()
    showPage()
    if(!report.rows.length)message('No polymer residues in this entry.')
  }
  function reset(){
    drag=bounds=null
    page=0
    update()
  }
  async function select(sites,focus=false,snapshot=data,atom=null){
    if(!sites.length)return
    if(!valid(snapshot))return message('Entry changed. Pick a point in the updated plot.')
    try{
      const target=sites.length===1?plotTarget(snapshot.doc,sites[0],snapshot.metric,atom):null
      const pick=target?locatePlotTarget([snapshot.doc],target):null
      await act('highlightSites',{sites,atom:pick?.atom})
      if(!valid(snapshot))return
      if(target)remember(target)
      if(focus)pane.querySelector('tr[aria-current=true] button')?.focus({preventScroll:true})
    }catch(e){message(e.message)}
  }
  function setZoom(next){
    const r=report.byIndex.get(data.selected)
    zoom=clamp(next,1,16)
    bounds=zoomAt(data.full,zoom,r?point(data.metric,r):null)
    update()
  }
  async function save(kind){
    if(!data||model!==current()?.model||current().preview)return
    const d=current(),{metric}=data
    try{
      busy=el('Pin').disabled=true
      if(kind==='pin'){
        const item=await residuePin(d,metric)
        if(current()!==d||data?.metric!==metric)throw Error('Pick the point again in the active entry.')
        const result=await pin(item)
        if(result!==false&&d===current())message('Sent '+label(item.site)+' to Investigator.')
      }else{
        const name=d.name+' r'+d.cursor+' '+(kind==='csv'?'residue report':metrics[metric][0])
        const result=await io.write(kind,name,kind==='csv'?residueCSV(d):image(data,d),null)
        if(result&&d===current())message('Saved '+result.name)
      }
    }catch(e){message(e.message)}
    finally{
      busy=false
      if(data)el('Pin').disabled=!report.byIndex.has(data.selected)||typeof pin!=='function'
    }
  }
  el('Close').onclick=close
  el('Recall').onclick=async()=>{
    const target=history[Number(el('History').value)]
    if(!target||!valid(data))return
    try{
      const pick=locatePlotTarget(entries(),target)
      if(current()!==pick.doc)await act('tab',pick.tab)
      const live=locatePlotTarget(entries(),target)
      if(current()!==pick.doc||live.doc!==pick.doc)throw Error('Active entry changed. Choose the point again.')
      el('Metric').value=target.metric
      el('Chain').value=el('Filter').value=''
      reset()
      await select([live.ri],false,data,live.atom)
      if(current()===live.doc&&live.changed)message('Same site and atom. Values reflect the current revision.')
    }catch(e){message(e.message)}
  }
  el('CSV').onclick=()=>save('csv')
  el('PNG').onclick=()=>save('png')
  el('Pin').onclick=()=>save('pin')
  el('Focus').onclick=()=>act('focus')
  el('Prev').onclick=()=>{page--;showPage()}
  el('Next').onclick=()=>{page++;showPage()}
  el('Plus').onclick=()=>setZoom(zoom*2)
  el('Minus').onclick=()=>setZoom(zoom/2)
  el('Reset').onclick=()=>setZoom(1)
  for(const id of ['Metric','Chain','Filter'])el(id).onchange=reset
  el('Contour').onchange=update
  function coords(event){
    const rect=canvas.getBoundingClientRect()
    return {x:(event.clientX-rect.left)*width/rect.width,y:(event.clientY-rect.top)*chartHeight(data.metric)/rect.height}
  }
  function near(p){
    const dist=h=>Math.hypot(p.x-h.x,p.y-h.y)
    const close=hits.filter(h=>dist(h)<9).sort((a,b)=>dist(a)-dist(b))
    const stack=close.filter(h=>dist(h)<dist(close[0])+.1)
    const i=stack.findIndex(h=>h.r.ri===data.selected)
    return stack[(i+1)%stack.length]?.r
  }
  canvas.onpointerdown=event=>{
    if(event.button!==0||!event.isPrimary)return
    canvas.setPointerCapture(event.pointerId)
    drag={...coords(event),dx:0,dy:0}
  }
  canvas.onpointermove=event=>{
    if(!data)return
    const p=coords(event)
    if(drag){drag.dx=p.x-drag.x;drag.dy=p.y-drag.y;repaint();return}
    const r=near(p)
    if(r)el('Hint').textContent=label(r)+'   ·   '+reading(r,data.metric)+'   ·   '+r.quality
    else hint()
  }
  canvas.onpointerup=event=>{
    if(!drag||!data)return
    const p=coords(event),{x,y}=drag
    drag=null
    repaint()
    if(Math.hypot(p.x-x,p.y-y)<4){
      const r=near(p)
      if(r)select([r.ri])
    }else{
      const region=[Math.min(x,p.x),Math.max(x,p.x),Math.min(y,p.y),Math.max(y,p.y)]
      const sites=hits.filter(h=>inBounds([h.x,h.y],region)).map(h=>h.r.ri)
      if(sites.length)select(sites)
      else message('No points in that region.')
    }
  }
  canvas.onpointercancel=()=>{drag=null;if(data)repaint()}
  canvas.onpointerleave=()=>{if(data)hint()}
  return {open,update,close}
}
