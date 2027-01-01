import {observations,seriesKey,dateRange,fingerprint,frameRange,verifyRun,destination,timeRecord} from './patient-time-model.js'

const el=(tag,text,cls)=>{
  const item=document.createElement(tag)
  item.textContent=text??''
  if(cls)item.className=cls
  return item
}
const fmt=n=>Number(n.toPrecision(5)).toString()
const svg=(tag,props,text)=>{
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(props))n.setAttribute(k,v)
  if(text)n.textContent=text
  return n
}
function scatter(range,plot,choose){
  const {points,start,end}=range
  plot.replaceChildren()
  if(!points.length){plot.append(el('span','Expand the collection window to include observations.'));return}
  if(!start||!range.measuredDates){plot.append(el('span',!start?'Collection dates needed for plotting.':'No numeric results with known units in this window.'));return}
  if(points.length>1200){plot.append(el('span','Narrow the window to 1,200 rows to plot individual results.'));return}
  const nums=points.filter(p=>p.y!=null).map(p=>p.y)
  const min=Math.min(...nums),max=Math.max(...nums)
  const first=Date.parse(start),span=Date.parse(end)-first
  const graph=svg('svg',{viewBox:'0 0 570 124',role:'img','aria-label':'Individual recorded values by collection date. See table below.'})
  for(const [y,num] of min===max?[[53,min]]:[[17,max],[53,min/2+max/2],[89,min]]){
    graph.append(svg('line',{x1:76,y1:y,x2:540,y2:y,stroke:'#c9dbe0'}),svg('text',{x:67,y:y+4,'text-anchor':'end'},fmt(num)))
  }
  graph.append(svg('text',{x:76,y:117},start))
  if(start!==end)graph.append(svg('text',{x:540,y:117,'text-anchor':'end'},end))
  const circles=[]
  for(const [i,p] of points.entries()){
    if(p.y==null)continue
    const x=span?76+464*(Date.parse(p.row.date)-first)/span:308
    const y=min===max?53:89-72*((p.y-min)/(max-min))
    if(!Number.isFinite(y))continue
    const dot=svg('circle',{cx:x,cy:y,r:5,'data-index':i})
    dot.append(svg('title',{},[p.row.date,p.row.specimen,p.value,p.row.unit].filter(Boolean).join(' · ')))
    dot.onclick=()=>choose(i)
    circles.push(dot)
    graph.append(dot)
    if(nums.length<=5&&p.y!==min&&p.y!==max)
      graph.append(svg('text',{x:x>490?x-10:x+10,y:y+4,'text-anchor':x>490?'end':'start'},fmt(p.y)))
  }
  plot.append(graph)
  return index=>{for(const c of circles)c.classList.toggle('ptChosen',+c.dataset.index===index)}
}

export async function timePanel({panel,chart,io,safe,active,selection,onImport,onSave,onNavigate}){
  const data=observations(chart),saved=chart.timeLinks||[]
  panel.id='pcTime'
  if(!data.all.length&&!saved.length){
    const empty=el('div',null,'ptEmpty')
    const add=el('button','Import results…','primary')
    add.onclick=onImport
    empty.append(el('h3','Add a dated observation'),el('p','Import a molecular or lab table with specimen, date, value and unit columns. Dates use YYYY-MM-DD. Use SIM-01 for an example.'),add)
    panel.append(empty)
    return
  }
  panel.innerHTML='<div class="ptBar"><strong id="ptTitle"></strong><label>Saved windows<select id="ptHistory"></select></label>'+
    '<button class="outline" id="ptRemove">Remove</button><button class="primary" id="ptSave">Save window</button></div>'+
    '<div class="ptMain"><section class="ptCalendar"><h4>Specimen collection · calendar dates</h4>'+
    '<div class="ptSeries"><input id="ptFilter" type="search" placeholder="Gene, assay, lab…" aria-label="Filter observation series">'+
    '<select id="ptSeries" aria-label="Observation series"></select></div>'+
    '<div class="ptDates"><label>From<input type="date" id="ptFrom"></label><label>Through<input type="date" id="ptTo"></label>'+
    '<button id="ptAll" class="outline">All dates</button></div>'+
    '<div id="ptSummary" role="status"></div><div id="ptPlot"></div>'+
    '<div class="ptRows"><table aria-label="Collection records in the selected window"><thead><tr><th>Date</th><th>Specimen</th><th>Value</th><th>Coverage / note</th></tr></thead><tbody id="ptRows"></tbody></table></div>'+
    '<div id="ptPaging"><button id="ptPrevious">Previous</button><span id="ptPage"></span><button id="ptNext">Next</button></div>'+
    '<div class="ptNotice" id="ptSampling"></div></section>'+
    '<section class="ptSimulation"><h4>Simulation · production time (ps)</h4>'+
    '<p>Optionally link a trajectory for review. A picosecond interval has no calendar equivalent.</p>'+
    '<label class="ptStack">Completed dynamics<select id="ptRun"></select></label>'+
    '<div id="ptRunNote" role="status"></div><button id="ptRefresh" class="outline">Refresh runs</button>'+
    '<div id="ptOptions" hidden><div class="ptBounds"><label>Replica<select id="ptReplica"></select></label>'+
    '<label>Start (ps)<input id="ptStart" type="number" min="0" step="1"></label>'+
    '<label>End (ps)<input id="ptEnd" type="number" min="0" step="1"></label></div>'+
    '<div id="ptFrames" role="status"></div><div id="ptPlayer">'+
    '<label for="ptFrame">Selected frame <output id="ptInstant"></output></label>'+
    '<input type="range" id="ptFrame" min="0" value="0" aria-label="Production frame in this window">'+
    '<div class="ptActions"><button id="ptJump" class="outline">Open frame</button><button id="ptMotion" class="outline">Review helicity…</button></div></div></div>'+
    '<div id="ptSnapshot" class="ptNotice" role="status"></div></section></div>'+
    '<div class="ptFoot"><span id="ptSummaryLink"></span><span>Stored in this chart only</span></div>'
  const $=id=>panel.querySelector('#pt'+id)
  const value=id=>$(id).value
  const set=(id,text)=>{$(id).textContent=text}
  const error=text=>{document.getElementById('pcError').textContent=text}
  const built=saved.find(s=>s.id===selection.selected)
  let frozen,series,current,sim,ready=false,jobs=[],generation=0,pending=false,working=false
  const chooser=$('History')
  set('Title',chart.demo?'SIM-01 · Synthetic specimens':chart.code)
  const description=s=>s.label+' · '+(s.start?s.start+' – '+s.end:'Undated')+(s.link?' · R'+s.link.replica+' · '+s.link.startPs+'–'+s.link.endPs+' ps':'')
  chooser.add(new Option('New window',''))
  for(const s of saved.slice().reverse())chooser.add(new Option(description(s),s.id))
  chooser.value=built?.id||''
  function availability(){
    $('Save').disabled=working||pending||!current?.points.length||!!frozen||(!sim&&!!value('Run'))
    $('Remove').hidden=!frozen
    $('Remove').disabled=working
    $('Jump').disabled=$('Motion').disabled=working||!ready||!sim
    $('Run').disabled=!!frozen||pending||!jobs.length
    $('Refresh').disabled=pending
    const timing=sim?' · replica '+sim.link.replica+' · '+sim.count+' frame'+(sim.count===1?'':'s'):
      frozen?.link?' · replica '+frozen.link.replica+' · '+frozen.frameCount+' scheduled frames':''
    set('SummaryLink',frozen?'Saved · '+frozen.rows+' rows · '+frozen.dates+' dates'+timing:
      current?current.points.length+' rows selected'+timing:'Choose an observation')
  }
  function drawRows(){
    const range=current,rows=$('Rows')
    const plot=$('Plot')
    rows.replaceChildren()
    plot.replaceChildren()
    $('Paging').hidden=true
    if(!range)return
    const {points,dates,measuredDates,missing}=range
    const total=points.length
    set('Summary',[dates+' collection date'+(dates===1?'':'s'),(total-missing)+' of '+total+' values plottable',series.unit].filter(Boolean).join(' · '))
    set('Sampling',range.warnings.join(' ')||(measuredDates?'Points are individual measurements. Intervening values are unknown.':''))
    const size=40
    let page=0,highlight
    $('Paging').hidden=total<=size
    function choose(index){
      if(Math.floor(index/size)!==page)show(Math.floor(index/size))
      for(const row of rows.children)row.setAttribute('aria-selected',+row.dataset.index===index)
      highlight?.(index)
      rows.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
    }
    function show(n){
      page=n
      rows.replaceChildren()
      const offset=page*size
      for(const [i,p] of points.slice(offset,offset+size).entries()){
        const tr=el('tr'),select=el('button',p.row.date||'Unknown')
        tr.dataset.index=i+offset
        const cell=el('td')
        select.onclick=()=>choose(i+offset)
        cell.append(select)
        const note=[p.reason,p.row.depth!=null?p.row.depth+' reads':null,p.row.label&&p.row.label!=='Assay'?p.row.label:null].filter(Boolean).join(' · ')
        const label=p.value==null||p.value===''?'—':[p.value,p.row.unit].filter(Boolean).join(' ')
        tr.append(cell,el('td',p.row.specimen||'—'),el('td',label),el('td',note||'—'))
        tr.onclick=e=>{if(e.target!==select)choose(i+offset)}
        rows.append(tr)
      }
      $('Previous').disabled=!page
      $('Next').disabled=offset+size>=total
      set('Page',(offset+1)+'–'+Math.min(total,offset+size)+' of '+total)
      rows.parentElement.parentElement.scrollTop=0
    }
    $('Previous').onclick=()=>show(page-1)
    $('Next').onclick=()=>show(page+1)
    highlight=scatter(range,plot,choose)
    show(0)
  }
  function redraw(){
    error('')
    ready=!frozen
    set('Summary','');set('Sampling','')
    try{current=dateRange(series,data.collections,value('From'),value('To'))}
    catch(e){current=null;set('Sampling',e.message)}
    drawRows()
    availability()
  }
  function pick(item,start=item?.first,end=item?.last){
    series=item
    $('From').value=start||'';$('To').value=end||''
    for(const key of ['From','To','All'])$(key).disabled=!!frozen||!item?.first
    redraw()
  }
  function fill(target){
    const q=value('Filter').toLowerCase().trim()
    const all=data.all.filter(g=>g.label.toLowerCase().includes(q)),rows=all.slice(0,250)
    if(target&&!rows.includes(target))rows.unshift(target)
    const field=$('Series')
    field.replaceChildren(...rows.map(g=>new Option(g.label,g.key)))
    if(!rows.length)field.add(new Option('No matching observations',''))
    if(all.length>rows.length){
      const extra=new Option('Refine search for '+(all.length-rows.length)+' more…','');extra.disabled=true
      field.add(extra)
    }
    if(target)field.value=target.key
    field.title=field.selectedOptions[0]?.text||''
    field.disabled=!!frozen||!rows.length
  }
  $('Filter').oninput=()=>{fill();pick(data.groups.get(value('Series')))}
  $('Series').onchange=()=>{pick(data.groups.get(value('Series')));$('Series').title=series?.label||''}
  $('From').onchange=$('To').onchange=redraw
  $('All').onclick=()=>pick(series)
  function updateFrame(){
    if(!sim)return
    const ps=sim.first+(+$('Frame').value)*sim.link.stride
    set('Instant',ps+' ps')
    $('Frame').setAttribute('aria-valuetext',ps+' picoseconds')
  }
  function sample(){
    error('')
    $('Player').hidden=true
    sim=null
    const job=jobs.find(j=>j.id===value('Run'))
    $('Options').hidden=!job
    if(job){
      try{
        sim=frozen?verifyRun(frozen.link,jobs):frameRange(job,+value('Replica'),$('Start').valueAsNumber,$('End').valueAsNumber)
        const {count,first,last}=sim
        set('Frames',count+' production frame'+(count===1?'':'s')+' · '+(count===1?first:first+'–'+last)+' ps'+
          (count<3?' · Sparse window. No variability estimate.':''))
        $('Frames').classList.toggle('ptWarn',count<3)
        $('Frame').max=count-1
        $('Frame').value=0
        $('Frame').disabled=count===1
        $('Player').hidden=false
        updateFrame()
      }catch(e){set('Frames',e.message);$('Frames').classList.add('ptWarn')}
    }
    availability()
  }
  function changeJob(){
    const job=jobs.find(j=>j.id===value('Run')),link=frozen?.link
    $('Run').title=$('Run').selectedOptions[0]?.text||''
    const note=$('RunNote')
    note.classList.remove('ptWarn')
    if(job){
      $('Replica').replaceChildren(...job.replicas.map(n=>new Option(n,n)))
      $('Start').max=$('End').max=job.production
      $('Start').value=link?.startPs??0
      $('End').value=link?.endPs??job.production
      if(link)$('Replica').value=link.replica
      for(const id of ['Replica','Start','End'])$(id).disabled=!!frozen
      set('RunNote',job.production+' ps · every '+job.stride+' ps · '+job.id.slice(0,8))
    }else set('RunNote',frozen?'This window has no simulation link.':jobs.length?'Choose a run to include simulated time.':'No completed Designer dynamics. Run a simulation in Scheduler first.')
    sample()
  }
  $('Run').onchange=changeJob
  for(const id of ['Replica','Start','End'])$(id).onchange=sample
  $('Frame').oninput=updateFrame
  async function fetchRuns(){
    const request=++generation
    const link=frozen?.link,prior=sim?.link
    pending=true
    sim=null
    jobs=[]
    $('Options').hidden=true
    $('Run').replaceChildren(new Option(link?'Verifying linked run…':'No simulation link',''))
    set('RunNote','Reading completed dynamics…')
    availability()
    try{
      const {listDynamics}=await import('./motion-api.js')
      const result=await listDynamics(io)
      if(!active()||request!==generation)return
      jobs=result
      if(link)verifyRun(link,jobs)
      for(const j of jobs)$('Run').add(new Option(j.name+' · '+j.id.slice(0,8),j.id))
      if(link)$('Run').value=link.id
      const keep=prior&&jobs.some(j=>j.id===prior.id&&j.token===prior.token)
      if(!link&&keep)$('Run').value=prior.id
      changeJob()
      if(!link&&keep){
        $('Replica').value=prior.replica
        $('Start').value=prior.startPs;$('End').value=prior.endPs
        sample()
      }
    }catch(e){
      if(!active()||request!==generation)return
      $('Run').replaceChildren(new Option(link?'Unavailable · '+link.id.slice(0,8):'No simulation link',''))
      set('RunNote',link?'Replica '+link.replica+' · '+link.startPs+'–'+link.endPs+' ps. '+e.message:'Scheduler unavailable. You can still save collection windows.')
      $('RunNote').classList.add('ptWarn')
    }finally{if(request===generation){pending=false;availability()}}
  }
  $('Refresh').onclick=safe(fetchRuns)
  async function load(savedItem,item){
    ++generation
    frozen=savedItem
    sim=null
    ready=false
    error('')
    $('Remove').textContent='Remove'
    $('Filter').value=''
    $('Filter').disabled=!!frozen
    set('Snapshot','')
    fill(item)
    pick(item,savedItem?.start,savedItem?.end)
    const req=fetchRuns()
    if(savedItem){
      const range=current
      const same=range&&await fingerprint(range)===savedItem.hash
      if(!active()||frozen!==savedItem)return
      ready=!!same
      if(!same){
        drawRowsCleared()
        set('Snapshot','These records changed or are unavailable. Start a new window to review the current observations.')
      }else if(range.absent!==savedItem.absent||range.undated!==savedItem.undated){
        set('Snapshot','Other collections or undated rows changed. The original selected observations still match.')
      }
      set('Sampling',savedItem.warnings.join(' '))
      availability()
    }
    await req
  }
  function drawRowsCleared(){
    current=null
    set('Summary','Saved · '+frozen.label)
    $('Series').replaceChildren(new Option('Unavailable · '+frozen.label,frozen.key))
    drawRows()
    $('Paging').hidden=true
  }
  chooser.onchange=safe(async()=>{
    const entry=saved.find(r=>r.id===chooser.value)
    await load(entry,entry?data.groups.get(entry.key):series||data.all[0])
  })
  const withLock=fn=>safe(async()=>{
    if(working||!active())return
    working=true
    panel.inert=true
    error('')
    try{await fn()}finally{working=panel.inert=false;if(active())availability()}
  })
  $('Remove').onclick=withLock(async()=>{
    if(!frozen)return
    if($('Remove').textContent!=='Confirm removal'){
      set('Snapshot','Remove this saved window? Observations and simulation files will be kept.')
      $('Remove').textContent='Confirm removal'
      return
    }
    await onSave(saved.filter(s=>s.id!==frozen.id))
  })
  const verify=async()=>{
    if(!sim)return null
    const {listDynamics}=await import('./motion-api.js')
    return verifyRun(sim.link,await listDynamics(io))
  }
  $('Save').onclick=withLock(async()=>{
    if(!current||frozen||(!sim&&value('Run')))throw Error('Review the selected range.')
    const record=await timeRecord(current,await verify(),saved)
    await onSave([...saved,record],record.id)
  })
  async function navigate(frame){
    if(!ready||!sim)throw Error('The original time link must be available.')
    const range=await verify()
    const timePs=frame?range.first+(+value('Frame'))*range.link.stride:null
    await onNavigate(frame?'motionFrame':'motionStudio',destination(range,timePs))
  }
  $('Jump').onclick=withLock(()=>navigate(true))
  $('Motion').onclick=withLock(()=>navigate(false))
  const initial=built?.key||(selection.item&&seriesKey(selection.item))
  await load(built,initial?data.groups.get(initial):data.all[0])
}
