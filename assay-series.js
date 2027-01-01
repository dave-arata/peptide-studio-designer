import {assayCSV,assaySDF,cliffs,compareChemistry,defaults,evaluate,exampleCSV,joined,packageAssay,prepareAssay,preset,restoreAssay,resultsOnlyCSV,summarize,
  splitExampleCSV,previewSplit,applySplit,undoSplit,splitAudit,splitCSV} from './assay-series-model.js'
import {linkSearch,searchHistory,addSearch,removeSearch,SEARCH_LIMIT} from './assay-series-search.js'
import {modes} from './series-model.js'

const node=(tag,text='',props={})=>Object.assign(document.createElement(tag),{textContent:text},props)
const box=(className,...children)=>{const div=node('div','',{className});div.append(...children);return div}
const line=(...children)=>box('asLine',...children)
const field=(label,input)=>{const l=node('label',label);l.append(input);return l}
const title=text=>node('h3',text)
const hint=text=>node('p',text,{className:'asHint'})
const fmt=n=>Number.isFinite(n)?String(Number(n.toPrecision(5))):'—'
const choose=(items,value,change)=>{
  const s=node('select')
  for(const entry of items){
    const [v,label]=Array.isArray(entry)?entry:[entry,entry]
    s.append(new Option(label,v))
  }
  s.value=value
  s.onchange=()=>change(s.value)
  return s
}
const button=(label,onclick,props={})=>node('button',label,{type:'button',onclick,...props})
const picture=(svg,alt)=>svg?node('img','',{src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),alt}):hint('Drawing omitted from this copy.')
function grid(headings,rows,label){
  const table=node('table')
  table.setAttribute('aria-label',label)
  const tr=table.createTHead().insertRow()
  for(const name of headings)tr.append(node('th',name,{scope:'col'}))
  const body=table.createTBody()
  for(const values of rows){
    const tr=body.insertRow()
    for(const value of values)tr.insertCell().append(value??'—')
  }
  const wrapper=box('asGrid',table)
  wrapper.tabIndex=0
  return wrapper
}
function disclosure(name,...body){
  const el=node('details')
  el.append(node('summary',name),...body)
  return el
}
function svg(tag,attrs={},text=''){
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v)
  if(text)el.textContent=text
  return el
}
function chart(width,height,label){
  const root=svg('svg',{viewBox:'0 0 '+width+' '+height,width,height,role:'img','aria-label':label,'font-family':'Segoe UI, sans-serif','font-size':14,fill:'#163c49'})
  root.append(svg('title',{},label),svg('rect',{x:0,y:0,width,height,fill:'white'}))
  return root
}
function plot(points,xtitle,ytitle,activate){
  const isROC=!activate
  const root=chart(660,307,ytitle+' by '+xtitle)
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y)
  const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys)
  const x=v=>xmin===xmax?346:84+524*(v-xmin)/(xmax-xmin)
  const y=v=>ymin===ymax?153:247-195*(v-ymin)/(ymax-ymin)
  root.append(svg('text',{x:20,y:24,'font-weight':'600'},ytitle),
    svg('path',{d:'M84 48V247H608',stroke:'#66818c',fill:'none'}),
    svg('text',{x:346,y:298,'text-anchor':'middle'},xtitle))
  for(const v of new Set([xmin,xmax]))root.append(svg('text',{x:x(v),y:269,'text-anchor':'middle'},fmt(v)))
  for(const v of new Set([ymin,ymax]))root.append(svg('text',{x:76,y:y(v)+5,'text-anchor':'end'},fmt(v)))
  if(isROC){
    root.append(svg('line',{x1:84,y1:247,x2:608,y2:52,stroke:'#829ca6','stroke-dasharray':'4 5'}),
      svg('polyline',{stroke:'#08766f',fill:'none','stroke-width':3,points:points.map(p=>x(p.x)+','+y(p.y)).join(' ')}))
  }else{
    for(const p of points){
      const c=svg('circle',{cx:x(p.x),cy:y(p.y),r:6,stroke:'#074848',fill:'#1b998c','fill-opacity':.74,tabindex:0,
        role:'button','aria-label':p.label,'pointer-events':'all'})
      c.append(svg('title',{},p.label))
      c.onclick=()=>activate(p)
      c.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();activate(p)}}
      root.append(c)
    }
  }
  return root
}
function asFigure(drawing,width,height,caption,key){
  const root=chart(width,height+101,caption+' · '+key)
  root.append(svg('image',{href:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(drawing),width,height}),
    svg('text',{x:12,y:height+25,'font-weight':'600'},caption),
    svg('text',{x:12,y:height+50},key),
    svg('text',{x:12,y:height+75},'Morgan radius 2 · 2,048 bits with chirality · Tanimoto'))
  return root
}
async function renderPNG(text,w,h){
  const img=picture(text,'Export')
  await img.decode()
  const canvas=node('canvas','',{width:w*2,height:h*2})
  const ctx=canvas.getContext('2d')
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/png')
}
function magnitude(value){
  const level=Math.min(220,Math.round(216*value))
  return 'rgb('+(238-level)+','+(248-Math.round(level*.79))+','+(248-Math.round(level*.77))+')'
}

export function openAssaySeries({records=[],project=false,load,offlineExample,request,groups,save,draw,visit,hasSite,conformers,notify}){
  const previous=document.getElementById('assaySeries')
  if(previous?.open)return previous
  previous?.remove()
  if(!document.getElementById('assaySeriesStyle')){
    document.head.append(node('link','',{id:'assaySeriesStyle',rel:'stylesheet',href:new URL('./assay-series.css',import.meta.url).href}))
  }
  const panel=node('dialog','',{id:'assaySeries'})
  panel.setAttribute('aria-labelledby','asTitle')
  const status=node('div','',{id:'asStatus'})
  status.setAttribute('role','status')
  const speak=(message,bad=false)=>{status.textContent=message;status.classList.toggle('asError',bad)}
  const perform=action=>async(...args)=>{
    try{await action(...args)}
    catch(e){
      if(panel.open)speak(e.message||String(e),true)
      else notify?.(e.message||String(e),true)
    }
  }
  const run=(name,action,props)=>button(name,perform(action),props)
  const close=()=>panel.close()
  const body=box('asBody'),main=box('asMain'),detail=box('asDetail'),bar=box('asTabs'),selection=box('asSelection')
  main.tabIndex=detail.tabIndex=0
  main.setAttribute('role','region')
  main.setAttribute('aria-label','Assay results')
  detail.setAttribute('role','region')
  detail.setAttribute('aria-label','Compound details')
  body.append(main,detail)
  const header=node('header')
  const origin=node('span','',{className:'asOrigin'})
  const attach=node('input','',{type:'checkbox',id:'asLink',disabled:!records.length})
  const attachField=field('Link collection IDs',attach)
  attachField.hidden=!records.length
  const planFirst=node('input','',{type:'checkbox',id:'asPlanFirst'})
  const planField=field('Plan split before viewing CSV',planFirst)
  planField.title='Open the next CSV with measurements and scores hidden while assigning training and test groups.'
  header.append(node('h2','Assay series',{id:'asTitle'}),origin,attachField,planField,
    run('Example',()=>openText(exampleCSV,true),{id:'asExample'}),
    run('Open CSV or review…',async()=>{
      const f=await load()
      if(!f||!panel.open)return
      if(f.ext==='.json'){
        const restored=await restoreAssay(f.text)
        show(restored.data,restored.options,restored.group)
      }else await openText(f.text)
    },{id:'asOpen',className:'primary'}),button('Close',close,{id:'asClose'}))
  panel.append(header,selection,bar,body,status)
  document.body.append(panel)
  const pages=['Measurements','Properties','Similarity','Matched pairs','Screening','Share']
  bar.setAttribute('role','group')
  bar.setAttribute('aria-label','Assay views')
  bar.onkeydown=e=>{
    const direction={ArrowLeft:-1,ArrowRight:1}[e.key]
    if(!direction||planning)return
    e.preventDefault()
    bar.children[(pages.indexOf(page)+direction+pages.length)%pages.length].click()
  }
  let data=null,group='',page=pages[0],options={...defaults},current=null,all=[],series=[],busy=false,revision=0
  let planning=false
  let sortBy='row',ascending=true,filter='all',core='',pairResult=null,focusSet=null
  function figure(visual,name){
    const exportPlot=async format=>{
      const copy=visual.cloneNode(true)
      for(const marker of copy.querySelectorAll('[tabindex]')){
        marker.removeAttribute('role');marker.removeAttribute('tabindex')
      }
      const content=new XMLSerializer().serializeToString(copy)
      const output=format==='png'?await renderPNG(content,+copy.getAttribute('width'),+copy.getAttribute('height')):content
      await save(name+'.'+format,output)
    }
    return box('asPlot',visual,line(run('SVG',()=>exportPlot('svg'),{title:'Save accessible SVG figure'}),
      run('PNG',()=>exportPlot('png'),{title:'Save double-resolution PNG'})))
  }
  async function job(message,task){
    if(busy)return
    busy=true
    speak(message)
    for(const el of [body,selection,bar,...header.children].filter(el=>el.id!=='asClose'))el.inert=true
    try{
      const value=await task()
      if(panel.open)speak('')
      return value
    }finally{
      busy=false
      for(const el of [body,selection,bar,...header.children])el.inert=false
    }
  }
  async function openText(text,example=false,plan=planFirst.checked){
    const catalog=example||!attach.checked?[]:records
    const result=await job('Checking structures locally…',()=>prepareAssay(text,request,catalog))
    if(result&&panel.open)show({...result,synthetic:example,linked:catalog.length&&project},{...defaults},null,plan?'plan':pages[0])
  }
  function show(result,settings={...defaults},selectedGroup=null,start=pages[0]){
    if(!panel.open)return
    data=result
    options=settings
    all=joined(data)
    origin.textContent=(data.synthetic?'Synthetic example':'Imported measurements')+(data.offline?' · offline copy':'')
    const list=[...new Set(all.map(r=>r.group))]
    const change=value=>{
      group=value;series=summarize(data,group)
      current=series[0]?.rows[0]||all.find(r=>r.group===group)
      filter='all';sortBy='row';ascending=true
      core=series.find(x=>x.mol.scaffold)?.mol.scaffold||''
      focusSet=pairResult=null
      render()
    }
    const picker=choose(list.map(key=>[key,JSON.parse(key).map(v=>v||'Missing conditions').join(' · ')]),selectedGroup||list[0],change)
    picker.id='asGroup'
    selection.replaceChildren(field('Assay',picker),node('span','',{id:'asSummary'}))
    planning=start==='plan'
    page=planning?'Screening':start
    change(picker.value)
    speak(planning?'Preview only. Measurements and scores are hidden until you apply the split or keep the current assignments.':
      data.offline?'Checksum verified. Recomputed from saved rows and the recorded fingerprint matrix.':'RDKit '+data.rdkit+' · '+data.molecules.length+' structures · '+data.failures.length+' failed inputs · '+all.length+' measurements')
  }
  function access(row){
    const actions=line()
    if(row?.mol){
      const m=row.mol
      actions.append(run('Open drawing',()=>{close();return draw(m.sdf||m.smiles)}),
        run('Inspect 3D…',()=>{close();return conformers([{id:m.id,name:'Assay molecule',text:m.sdf||m.smiles}])},
          {title:'Review or generate coordinates with Conformer lab'}))
      if(data.linked&&row.link)actions.prepend(run('Locate in Designer',()=>{close();return visit(row.link)},{className:'primary'}))
    }
    return actions
  }
  function inspect(row){
    revision++
    current=row
    for(const b of main.querySelectorAll('[data-measurement]'))b.setAttribute('aria-pressed',String(+b.dataset.measurement===row.row))
    const m=row.mol
    detail.replaceChildren(title(row.id+(m?' · '+m.id:'')+' · row '+row.row),node('p',row.excluded||'Exact match'))
    if(m)detail.append(picture(m.svg,m.smiles),node('code',m.smiles),access(row))
    detail.append(grid(['Observation','Recorded'],[
      ['Measured',row.qualifier+' '+fmt(row.value)+' '+row.unit],['Target',row.target],['Endpoint',row.endpoint],
      ['Conditions',row.condition||'Missing'],['Source',row.source||'Missing'],['Replicate',row.replicate||'Missing'],
      ['Score',fmt(row.score)],['Split',row.split],['Family',row.family||'Missing']
    ],'Measurement provenance'))
    if(m)detail.append(title('Calculated properties'),grid(['Property','Value','Unit'],data.descriptors.map(d=>[d.name,fmt(m.properties[d.name]),d.unit]),'Calculated descriptors'),
      hint('Full graph with supplied charge, salts and explicit stereochemistry. Verify bond orders and unassigned centers before interpretation.'))
    if(row.excluded==='Ambiguous ID'){
      detail.append(hint('Supply the exact SMILES or a unique collection ID before comparing this measurement.'))
      const options=data.refs.filter(ref=>ref.id===row.id).map(ref=>data.molecules.find(m=>m.id===ref.key)).filter(Boolean)
      for(const item of options)detail.append(title('Possible match '+item.id),picture(item.svg,item.smiles),node('code',item.smiles))
    }
    if(row.excluded==='Qualified value')detail.append(hint('A bound or approximate result cannot be treated as an exact measurement.'))
    detail.scrollTop=0
  }
  const selectRow=(r,label=r.id)=>{
    const b=button(label,()=>inspect(r),{className:'asID',title:'Inspect row '+r.row})
    b.dataset.measurement=r.row;b.setAttribute('aria-pressed',String(current?.row===r.row))
    return b
  }
  function table(rows){
    const sorted=rows.filter(r=>filter==='all'||(filter==='review'?r.excluded:!r.excluded))
    sorted.sort((a,b)=>{
      if(a[sortBy]==null||b[sortBy]==null)return Number(a[sortBy]==null)-Number(b[sortBy]==null)
      const x=a[sortBy],y=b[sortBy]
      return (ascending?1:-1)*(typeof x==='number'?x-y:x.localeCompare(y,undefined,{numeric:true}))
    })
    const controls=line(
      field('Rows',choose([['all','All'],['review','Excluded'],['kept','Included']],filter,v=>{filter=v;render()})),
      field('Sort by',choose([['row','Input order'],['id','Compound'],['nM','Measured nM'],['score','Score'],['excluded','Status']],sortBy,v=>{sortBy=v;render()})),
      button(ascending?'Ascending ↑':'Descending ↓',()=>{ascending=!ascending;render()}))
    main.append(controls,grid(['#','Compound','Measured','nM','Replicate','Score','Status'],sorted.map(r=>[
      r.row,selectRow(r),r.qualifier+' '+fmt(r.value)+' '+r.unit,fmt(r.nM),r.replicate||'—',fmt(r.score),
      node('span',r.excluded||'Exact',{className:r.excluded?'asWarning':''})
    ]),'Measurements'),hint('Each row is a measurement. The analysis uses the median of exact, positive concentrations per structure within this assay. Scores are supplied separately.'))
    if(!sorted.length)main.append(hint('No rows in this filter.'))
  }
  function control(key,label,min,max,scale=1){
    const input=node('input','',{type:'number',step:'any',min,max,value:+(options[key]*scale).toPrecision(7)})
    input.id='asOption-'+key
    input.onchange=()=>{
      if(!input.value||!input.checkValidity()){input.reportValidity();input.value=options[key]*scale;return}
      options[key]=input.valueAsNumber/scale
      render()
    }
    return field(label,input)
  }
  function properties(){
    const d=options.property
    const property=choose(data.descriptors.map(x=>[x.name,x.name+' ('+x.unit+')']),d,v=>{options.property=v;focusSet=null;render()})
    const points=series.map(r=>({x:r.mol.properties[d],y:Math.log10(r.nM),r,label:r.id+' · '+d+' '+fmt(r.mol.properties[d])+' · '+fmt(r.nM)+' nM'}))
      .filter(p=>Number.isFinite(p.x))
    main.append(line(field('Calculated property',property),hint((series.length-points.length)+' missing')))
    if(!points.length)return
    const min=Math.min(...points.map(p=>p.x)),max=Math.max(...points.map(p=>p.x))
    const bins=Array.from({length:min===max?1:Math.min(8,Math.ceil(Math.sqrt(points.length)))},()=>[])
    for(const p of points)bins[Math.min(bins.length-1,Math.floor((p.x-min)/(max-min||1)*bins.length))].push(p)
    const selected=focusSet||points
    const diagram=plot(selected,d,'Measured log₁₀(nM)',p=>inspect(p.r.rows[0]))
    const from=node('input','',{type:'number',step:'any',value:min}),to=node('input','',{type:'number',step:'any',value:max})
    const apply=chosen=>{
      if(!chosen.length)return speak('This range contains no structures.',true)
      focusSet=chosen;current=chosen[0].r.rows[0];render()
    }
    main.append(figure(diagram,'assay-property'),line(field('From',from),field('To',to),
      button('Brush range',()=>apply(points.filter(p=>p.x>=from.valueAsNumber&&p.x<=to.valueAsNumber))),
      button('Reset',()=>{focusSet=null;render()})),title('Distribution · select a bin'),
      line(...bins.map((bin,i)=>{
        const edge=j=>fmt(min+(max-min)*j/bins.length)
        return button(edge(i)+' – '+edge(i+1)+' · '+bin.length,()=>apply(bin),{disabled:!bin.length,className:'outline'})
      })),
      grid(['Structure',d,'Median nM','Replicates'],selected.map(p=>[selectRow(p.r.rows[0],p.r.id),fmt(p.x),fmt(p.r.nM),p.r.rows.length]),'Property plot values'))

  }
  function asRecord(item){
    return {id:item.mol.id,text:item.mol.sdf||item.mol.smiles}
  }
  async function compare(target,reference){
    inspect(target.rows[0])
    const token=revision
    const result=await job('Mapping atom contributions…',()=>request({...preset,op:'contributions',query:reference.mol.smiles,records:[asRecord(target)]}))
    if(!panel.open||token!==revision||!result)return
    const explanation='Green increases similarity. Purple decreases it. ±'+fmt(result.scale)
    const caption=target.mol.id+' against '+reference.mol.id+' · Tanimoto '+fmt(result.score)
    const ref=target.rows[0].link
    const sourceAtom=c=>data.linked&&hasSite?.(ref)?run(String(c.atom+1),()=>{close();return visit(ref,c.atom)},{title:'Select this atom in Designer'}):c.atom+1
    detail.replaceChildren(title(target.id+' vs '+reference.id),
      hint(target.mol.id+' · '+target.mol.smiles),hint('Reference '+reference.mol.id+' · '+reference.mol.smiles),
      figure(asFigure(result.svg,520,320,caption,explanation),'atom-contributions'),access(target.rows[0]),
      hint('Change after masking each atom’s fingerprint environments. Effects are nonadditive. Color does not indicate binding strength.'),
      grid(['Input atom','Element','Δ similarity'],result.contributions.map(c=>[sourceAtom(c),c.symbol,fmt(c.delta)]),'Atom contributions'))
  }
  function similarity(){
    const matrix=grid(['#',...series.map((_,i)=>i+1)],series.map((a,i)=>[
      selectRow(a.rows[0],(i+1)+' · '+a.id),...series.map(b=>{
        const v=data.matrix[a.mol.index][b.mol.index]
        const label=a.id+' against '+b.id+' · '+fmt(v)+' · show atom contributions'
        const cell=run(v.toFixed(2),()=>compare(a,b),{title:label,className:'asCell'})
        cell.setAttribute('aria-label',label)
        cell.style.backgroundColor=magnitude(v)
        cell.style.color=v>.72?'#fff':'#000'
        return cell
      })
    ]),'Fingerprint similarity, row vs reference column')
    matrix.classList.add('asHeat')
    const cells=Array.from(matrix.querySelectorAll('.asCell'))
    const select=cell=>{for(const c of cells)c.tabIndex=c===cell?0:-1}
    select(cells[0])
    matrix.onfocusin=e=>{if(e.target.classList.contains('asCell'))select(e.target)}
    matrix.onkeydown=e=>{
      const i=cells.indexOf(e.target)
      if(i<0)return
      const n=series.length,start=i-i%n
      const target={ArrowRight:Math.min(start+n-1,i+1),ArrowLeft:Math.max(start,i-1),
        ArrowDown:i+n,ArrowUp:i-n,Home:start,End:start+n-1}[e.key]
      if(Number.isInteger(target)){
        e.preventDefault()
        cells[target]?.focus()
      }
    }
    const pairs=cliffs(data,series,options.similarity,options.fold)
    main.append(hint('Morgan radius 2 · 2,048 bits · chirality on. Use arrow keys to move. Select a cell to map the row against its column. Darker cells are more similar, from 0 to 1.'),matrix,
      title('Activity cliffs · '+pairs.length),line(control('similarity','Minimum similarity',0,1),control('fold','Minimum fold difference',1,1e9)))
    if(pairs.length)main.append(grid(['Reference','Comparison','Tanimoto','Fold change',''],pairs.map(({a,b,score,ratio})=>[
      selectRow(a.rows[0],a.id),selectRow(b.rows[0],b.id),fmt(score),fmt(ratio),run('Map atoms',()=>compare(b,a))
    ]),'Activity cliffs'))
    else main.append(hint('No pairs meet both thresholds.'))
  }
  function matched(){
    if(series.length>32)return main.append(hint('Open a subset of up to 32 measured structures for a local R-group comparison.'))
    const input=node('input','',{type:'text',value:core,placeholder:'Core SMILES',id:'asCore'})
    const calculate=async(selectedPair=0)=>{
      const chosen=input.value.trim()
      if(!chosen)throw Error('Enter a core SMILES first.')
      const result=await job('Checking R-group assignments…',()=>groups({cores:[chosen],records:series.map(asRecord),selectedPair}))
      if(!panel.open||!result)return
      core=chosen;pairResult=result
      render()
    }
    main.append(line(field('Core',input),run('Compare groups',()=>calculate(),{className:'primary',id:'asCompare'})),
      hint('Only molecules rebuilt from their assigned groups qualify. Pairs must differ at one labeled position on the same core.'))
    input.oninput=()=>{core=input.value;pairResult=null;while(main.children.length>2)main.lastChild.remove();inspect(current)}
    if(!pairResult)return
    const {rows,pairs,labels,selectedPair,leftSvg,rightSvg,warnings}=pairResult
    main.append(grid(['Compound','Median nM','Rebuild',...labels],rows.map((r,i)=>[
      selectRow(series[i].rows[0],series[i].id),fmt(series[i].nM),r.verified?'Verified':r.status,...labels.map(k=>r.groups[k])
    ]),'R-group table'))
    if(!pairs.length)return main.append(hint('No verified single-position changes for this core.'))
    const p=pairs[selectedPair]
    const a=series[p.left],b=series[p.right]
    const select=choose(pairs.map((x,i)=>[i,x.label+' · '+series[x.left].id+' → '+series[x.right].id+' · '+fmt(series[x.right].nM/series[x.left].nM)+'× nM']),selectedPair,v=>perform(()=>calculate(+v))())
    main.append(field('Matched pair',select),hint('Highlight shows the substituted atoms. A hydrogen may have no visible heavy atom.'))
    const views=box('asPair')
    for(const [side,item,drawing] of [['left',a,leftSvg],['right',b,rightSvg]]){
      const atoms=p[side+'Atoms'].map(i=>i+1)
      views.append(box('asMember',selectRow(item.rows[0],item.id),picture(drawing,item.id+' · '+p.label+' group'),
        node('code',rows[p[side]].groups[p.label]),hint('Input atoms '+(atoms.join(', ')||'H'))))
    }
    main.append(views,...warnings.map(hint))
    const combined=chart(700,308,'Single-position change at '+p.label)
    for(const [x,record,drawing] of [[15,a,leftSvg],[365,b,rightSvg]])combined.append(
      svg('image',{href:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(drawing),width:320,height:190,x,y:34}),
      svg('text',{x,y:247},record.mol.id+' · '+fmt(record.nM)+' nM'))
    combined.append(svg('text',{x:15,y:22,'font-weight':600},'R-group comparison · '+p.label+' · reference at left'),
      svg('text',{x:15,y:281},'Highlight = changed group · median concentration ratio, right / left = '+fmt(b.nM/a.nM)))
    main.append(disclosure('Save pair figure',figure(combined,'matched-pair')))
  }
  // The planner deliberately receives no analytical result, rank or plot.
  // The neighboring detail column also changes to a group inventory.
  function splitRows(audit){
    const lookup=new Map(all.map(r=>[r.row,r]))
    return grid(['Row','Compound','Target','Family','Group','Set','Reason'],audit.assignments.map(a=>{
      const row=lookup.get(a.row)
      return [a.row,row?.id,row?.target,row?.family||'Missing',a.block||'—',
        a.split==='explore'?'Outside split':a.split==='train'?'Training':'Test',a.reason||'—']
    }),'Split membership by input row')
  }
  function splitCounts(audit){
    const parts=[['train','Training',audit.train],['test','Test',audit.test],['omitted','Outside split',audit.omitted]]
    const bar=box('asSplitBar')
    bar.setAttribute('aria-hidden','true')
    const labels=box('asSplitCounts',node('strong','Rows'))
    for(const [key,name,n] of parts){
      const part=node('i')
      part.dataset.split=key
      part.style.flex=String(n||0)
      bar.append(part)
      const text=node('span',name+' ')
      text.dataset.split=key
      text.append(node('b',String(n)))
      labels.append(text)
    }
    return box('asSplitTally',bar,labels)
  }
  function splitIssues(audit){
    return grid(['Split issue','Input rows'],audit.issues.map(i=>[i.kind,i.rows.join(', ')]),'Split checks')
  }
  function setPlan(active){
    planning=active
    speak(active?'Preview only. Assignments apply to every assay in the table.':'Current assignments kept.')
    render()
    panel.querySelector(active?'#asTestFraction':'#asSplitToggle')?.focus()
  }
  function adopt(next,reset=false){
    const tests=joined(next).filter(r=>r.split==='test')
    const key=tests.some(r=>r.group===group)?group:tests[0]?.group||group
    show(next,options,key,'Screening')
    speak(reset?'Original assignments restored.':'Grouped split applied. You can restore the original assignments or export the split table.')
    panel.querySelector('#asSplitToggle')?.focus()
  }
  function splitControl(){
    const toggle=button('Plan a grouped split',()=>setPlan(!planning),{id:'asSplitToggle'})
    toggle.setAttribute('aria-expanded',String(planning))
    const summary=line(toggle)
    const setup=box('asSplitSetup',summary)
    setup.id='asSplitSetup'
    main.append(setup)
    const explanation=disclosure('How grouping works',
      hint('Rows sharing a chemical structure, exact ring scaffold, target or target family stay together. Linked groups stay together even across several targets. Rows with missing or uncertain membership stay outside the split.'),
      hint('Test % sets the desired fraction of distinct eligible structures. Whole groups can make the actual fraction different. The seed makes the proposal repeatable. Choose it before examining scores.'))
    explanation.className='asSplitHelp'
    if(!planning){
      const audit=data.splitPlan?previewSplit(data,data.splitPlan):splitAudit(data)
      const review=disclosure('Check all '+all.length+' rows · '+audit.train+' training, '+audit.test+' test, '+audit.omitted+' outside split',
        splitCounts(audit),...(audit.issues.length?[splitIssues(audit)]:[]),splitRows(audit))
      review.id='asSplitAudit'
      if(data.splitPlan){
        const {fraction,seed}=data.splitPlan
        const total=audit.blocks.reduce((n,b)=>n+b.compounds,0)
        const held=audit.blocks.reduce((n,b)=>n+(b.split==='test'?b.compounds:0),0)
        summary.append(run('Restore original',()=>adopt(undoSplit(data),true),{id:'asSplitUndo'}),
          run('Save split CSV',()=>save('assay-split.csv',splitCSV(data)),{id:'asSplitCSV',className:'outline'}))
        setup.append(hint('Test set · '+held+' of '+total+' eligible structures ('+fmt(100*held/total)+'% vs '+fmt(100*fraction)+'% requested) · seed '+seed+'. Scores may predate these assignments.'))
      }
      if(audit.issues.length){
        const blocked=!!audit.train&&!!audit.test
        setup.append(node('p',audit.issues.map(i=>i.kind).join(' · '),{className:blocked?'asError':'asWarning'}))
        review.open=blocked
      }
      setup.append(review)
      return
    }
    const fraction=node('input','',{type:'number',id:'asTestFraction',required:true,min:1,max:99,step:'any',
      value:fmt(100*(data.splitPlan?.fraction??.25))})
    const seed=node('input','',{type:'number',id:'asSplitSeed',required:true,min:0,max:4294967295,step:1,value:data.splitPlan?.seed??1})
    const preview=box('asSplitPreview')
    preview.id='asSplitPreview'
    toggle.setAttribute('aria-controls',preview.id)
    const fields=line(field('Test %',fraction),field('Seed',seed))
    const config=()=>({fraction:fraction.valueAsNumber/100,seed:seed.valueAsNumber})
    const apply=run('Apply split',()=>{
      if(!fraction.reportValidity()||!seed.reportValidity())return
      adopt(applySplit(data,config()))
    },{id:'asSplitApply',className:'primary'})
    const cancel=button('Keep current split',()=>setPlan(false),{id:'asSplitCancel',className:'outline'})
    fields.append(apply,cancel)
    summary.append(explanation)
    setup.append(hint('Create training and test sets across all assays. Related compounds and target families move together.'),
      fields,preview)
    const update=()=>{
      apply.disabled=true
      preview.replaceChildren()
      detail.replaceChildren(title('Group membership'))
      if(!fraction.checkValidity()||!seed.checkValidity()){
        preview.append(node('p','Use a test percentage from 1 to 99 and a whole seed from 0 to 4294967295.',{className:'asWarning'}))
        return
      }
      const audit=previewSplit(data,config())
      apply.disabled=!audit.ok
      const sum=split=>audit.blocks.reduce((n,b)=>n+(b.split===split?b.compounds:0),0)
      const held=sum('test'),eligible=held+sum('train')
      const outcome=node('p',audit.ok?
        'Test set · '+held+' of '+eligible+' eligible structures ('+fmt(100*held/eligible)+'%)':
        audit.reason||'Unable to separate training and test sets.',{className:audit.ok?'asSplitResult':'asWarning'})
      outcome.setAttribute('role','status')
      preview.append(outcome,splitCounts(audit))
      if(!audit.ok)preview.append(hint('Provide at least two unrelated groups with complete target, family and scaffold information, or keep the current split for an exploratory review.'))
      if(audit.issues.length)preview.append(splitIssues(audit))
      preview.append(splitRows(audit))
      const byBlock=new Map(audit.blocks.map(b=>[b.id,new Set()]))
      const lookup=new Map(all.map(r=>[r.row,r]))
      for(const a of audit.assignments)byBlock.get(a.block)?.add(lookup.get(a.row)?.family)
      detail.append(hint('Each group stays in one set. Repeat measurements count as one structure.'))
      if(audit.blocks.length)detail.append(grid(['Group','Set','Structures'],audit.blocks.map(b=>[
        b.id,b.split==='train'?'Training':b.split==='test'?'Test':'Outside',b.compounds
      ]),'Linked groups'))
      for(const [id,names] of byBlock)if(names.size)detail.append(node('p',id+' · '+[...names].join(', ')))
      detail.append(hint('Check when scores were generated. A model may already have seen these test compounds.'))
      detail.scrollTop=0
    }
    fraction.oninput=seed.oninput=update
    fraction.onchange=seed.onchange=update
    update()
  }
  function screening(){
    splitControl()
    if(planning)return
    const {threshold,lower,excluded,overlap,training,test,metrics:m,entries}=evaluate(data,group,options)
    main.append(line(control('threshold','Active ≤ nM',1e-12,1e12),control('fraction','Top %',.1,100,100),control('alpha','Alpha',.01,100),
      field('Better score',choose([['high','Higher'],['low','Lower']],lower?'low':'high',v=>{options.lower=v==='low';render()}))),
      hint('Scored structures '+m.n+' · '+m.p+' active · '+m.negative+' inactive · '+excluded+' unscored, conflicting or outside this split. Measured median ≤ '+threshold+' nM defines active.'))
    const counts=all.filter(r=>r.group===group)
    const testRows=counts.filter(r=>r.split==='test').length
    main.append(title(training&&test?'Test ranking':'Exploratory comparison'),
      hint(training&&test?'This assay has '+testRows+' test rows and '+counts.filter(r=>r.split==='train').length+' training rows. Only scored test structures enter the ranking.':
        'No complete training and test split was supplied. Independent performance cannot be inferred.'))
    if(training&&test&&!testRows)main.append(hint('This assay has no test rows. Choose an assay with test rows above.'))
    if(overlap.length)main.append(node('p','Review the flagged rows in the split check above.',{className:'asError'}))
    if(m.reason)main.append(node('p',m.reason,{className:'asWarning'}))
    else{
      main.append(grid(['ROC AUC','Enrichment @ '+m.k,'RIE','BEDROC','Tied scores'],[[fmt(m.auc),fmt(m.ef),fmt(m.rie),fmt(m.bedroc),m.ties]],'Rank metrics'),
        hint('Ties share the expected credit over all orders. '+fmt(m.top)+' expected actives among the first '+m.k+'. RIE and BEDROC weight early ranks with α = '+m.alpha+'.'),
        figure(plot(m.roc.map(([x,y])=>({x,y})),'False positive rate','True positive rate'),'assay-roc'),
        disclosure('ROC coordinates',grid(['False positive rate','True positive rate'],m.roc.map(pair=>pair.map(fmt)),'ROC coordinates')))
    }
    if(entries.length&&!overlap.length)main.append(grid(['Compound','Median nM','Score','Activity','Split'],entries.slice().sort((a,b)=>(lower?1:-1)*(a.score-b.score)).map(r=>[
      selectRow(r.rows[0],r.id),fmt(r.nM),fmt(r.score),r.nM<=threshold?'Active':'Inactive',r.split
    ]),'Scored structures'))
  }
  function inventory(review,saved){
    const {scope,figures,rows,availability,metrics,interpretation}=review
    const label=saved?'Saved analysis':'Review contents'
    const summary=box('asInventory',title(label),hint(scope))
    summary.id=saved?'asReviewInventory':'asPreviewInventory'
    if(saved)summary.append(hint('This describes the analysis when the review was saved. Preview contents to see what a new copy would contain.'))
    summary.append(grid(['Operation','Status','What you can check'],availability.map(i=>[
      i.operation,i.status,i.detail
    ]),label+' availability'))
    const used=rows.filter(r=>r.ranked).length
    summary.append(disclosure('Review inclusion and ranking · '+used+' of '+rows.length+' rows contributed to ranking',
      hint(metrics.reason||'ROC AUC '+fmt(metrics.auc)+' · '+metrics.n+' scored structures · '+interpretation),
      grid(['Row','Key','Set','Inclusion','Ranking'],rows.map(r=>[
        r.row,r.key,r.split,r.included?'Included':r.exclusion,r.ranked?'Included':r.ranking
      ]),label+' inclusion')),
      disclosure('Plot data in this review',node('p',figures.map(f=>f.title).join(' · ')),
        hint('Reopen the review and select Properties, Similarity or Screening to see the corresponding figures. A missing ranking also prevents drawing a ROC curve.')))
    return summary
  }
  function share(){
    const include=node('input','',{type:'checkbox',checked:true,id:'asDrawings'})
    const patterns=node('input','',{type:'checkbox',id:'asPatterns'})
    const hasOrder=data.molecules.length>0&&data.molecules.every(m=>m.sdf)
    const coordinates=node('input','',{type:'checkbox',id:'asCoordinates',disabled:!hasOrder})
    const preview=box('asPreviewBody')
    let previewVersion=0
    const packageButton=run('Preview contents',async()=>{
      const version=++previewVersion
      const text=await packageAssay(data,group,options,include.checked,patterns.checked,coordinates.checked)
      if(!panel.open||version!==previewVersion||!preview.isConnected)return
      const {payload,sha256}=JSON.parse(text)
      preview.replaceChildren()
      if(payload.review)preview.append(inventory(payload.review,false))
      preview.append(disclosure('Inspect the full JSON before sharing',node('pre',JSON.stringify({sha256,payload},null,2))))
      output.hidden=false
      output.onclick=perform(()=>save('assay-review.json',text))
      speak('Review the included structures and settings before saving.')
    },{id:'asPreview',className:'primary'})
    const output=button('Save review…',null,{hidden:true,id:'asSave',className:'outline'})
    function invalidatePreview(){
      previewVersion++
      preview.replaceChildren()
      output.hidden=true
      output.onclick=null
    }
    include.onchange=patterns.onchange=coordinates.onchange=()=>{
      invalidatePreview()
      speak('Preview again to include your changes.')
    }
    const owner=data
    const history=box('asHistory')
    history.id='asSearchHistory'
    function listSearches(){
      const searches=searchHistory(owner)
      history.replaceChildren(line(title('Scheduler searches'),hint(searches.length+' of '+SEARCH_LIMIT+' linked')))
      if(searches.length)history.append(hint(
        (searches.length>1?'Numbered in the order linked. ':'')+
        'Ranks and atom numbers refer to the original collection. Assay scores are unchanged.'))
      for(const [index,search] of searches.entries()){
        const n=index+1,s=search.settings
        const report=disclosure(n+' · '+modes[s.mode]+' · '+search.matches.length+(search.matches.length===1?' match':' matches')+' · '+search.summaryHash.slice(0,8)+(search.limited?' · partial results':''),
          hint(search.returned+' returned · '+search.total+' examined · '+search.invalid+' invalid · RDKit '+search.rdkit),
          disclosure('Matched structures and original atoms',grid(['Search rank','Source row','Structure','Score','Input atoms (1-based)'],
            search.matches.map(m=>[m.rank,m.source,m.keys.join(', '),fmt(m.score),m.atoms.map(a=>a+1).join(', ')||'—']),'Scheduler search '+n+' matches')),
          disclosure('View settings and checksums',node('pre',JSON.stringify({...s,inputHash:search.inputHash,resultsHash:search.resultsHash,summaryHash:search.summaryHash},null,2))))
        report.className='asSearchReport'
        report.dataset.searchIndex=n
        report.open=searches.length===1
        const remove=run('Remove from review',()=>{
          if(!panel.open||!report.isConnected||data!==owner)return
          removeSearch(owner,search)
          invalidatePreview()
          listSearches()
          const remaining=history.querySelectorAll('.asRemoveSearch')
          ;(remaining[index]||remaining[index-1]||history.querySelector('#asSearchSummary'))?.focus()
          speak('Removed search '+n+' from this review. Scheduler results are unchanged.')
        },{className:'asRemoveSearch'})
        remove.setAttribute('aria-label','Remove search '+n+' from review')
        history.append(box('asSearchItem',report,remove))
      }
      const visible=searches.filter(({settings:s})=>s.query||s.core||s.exclude).length
      if(visible)history.append(field('Share visible patterns from '+visible+(visible===1?' search':' searches')+'. Leave unchecked to share hashes only.',patterns))
      else patterns.checked=false
      if(searches.length>=SEARCH_LIMIT){
        history.append(hint('Remove a linked search to add another.'))
        return
      }
      let summary
      // A new render detaches these controls. Ignore late picker and checksum
      // results, even if the user has already switched back to the same assay.
      const live=()=>panel.open&&owner===data&&attachSummary.isConnected
      async function attach(work){
        if(!live()||attachSummary.disabled)return
        attachSummary.disabled=attachResults.disabled=true
        try{await work()}
        catch(e){if(live())speak(e.message||'Check the files from this search.',true)}
        finally{if(live())attachSummary.disabled=attachResults.disabled=false}
      }
      const attachSummary=button('Choose summary.json…',async()=>{
        await attach(async()=>{
          const file=await load()
          if(!file||!live())return
          summary=undefined
          attachResults.hidden=true
          let valid=false
          try{valid=file.ext==='.json'&&JSON.parse(file.text)?.schema==='series-1'}catch{}
          if(!valid)throw Error('Choose summary.json from a Scheduler compound search.')
          summary=file.text
          attachResults.hidden=false
          speak('Choose results.csv from the same search to verify and link it.')
        })
        if(live()&&summary)attachResults.focus()
      },{id:'asSearchSummary',className:'outline'})
      const attachResults=button('Choose results.csv…',()=>attach(async()=>{
        if(!summary)return
        const result=await load()
        if(!result||!live())return
        if(result.ext!=='.csv')throw Error('Choose the original results.csv from this search.')
        const record=await linkSearch(owner.molecules,summary,result.text)
        if(!live())return
        addSearch(owner,record)
        invalidatePreview()
        patterns.checked=false
        listSearches()
        const count=searchHistory(owner).length
        history.querySelector('.asSearchReport[data-search-index="'+count+'"] > summary')?.focus()
        speak('Verified results checksum. Matched by exact canonical structure. Search '+count+' linked.')
      }),{id:'asSearchResults',className:'outline',hidden:true})
      history.append(hint(searches.length?'Link another search with its summary and original results.':
        'Optionally link a Compound search and comparison task. Choose its summary.json followed by the original results.csv.'),line(attachSummary,attachResults))
    }
    listSearches()
    if(data.review)main.append(inventory(data.review,true))
    main.append(title('Portable review'),node('p',all.length+' observations across '+new Set(all.map(r=>r.group)).size+' assays, including exclusions. The review replaces labels and free text with consistent aliases.'),
      hint('Contains structures, numeric values, qualifiers, assay groups, scores, split labels, fingerprint matrix, computed descriptors and software versions. Chart fields, file paths and project links are excluded. Review these scientific data before sharing.'),
      history,line(field('Include 2D drawings',include),field('Keep atom order and coordinates (V2000)',coordinates),packageButton,output),preview,
      line(run('Results only CSV',()=>save('assay-results-only.csv',resultsOnlyCSV(data,group,options)),{className:'outline'}),
        hint('Current assay, numeric values and screening metrics. Omits structures and source labels.')),
      title('Local exports'),hint('CSV keeps original labels and assay conditions. SDF contains original structure coordinates and median nM for this assay. Check for sensitive information before sending either file.'),
      line(run('All measurements CSV',()=>save('assay-measurements.csv',assayCSV(data)),{id:'asCSV'}),
        run('Included structures SDF',()=>save('assay-structures.sdf',assaySDF(data,group)),{disabled:!series.length||data.offline}),
        run('Printable report',()=>printable(),{id:'asPrint'})),
      title('Methods'),hint('RDKit '+data.rdkit+' · Morgan radius 2, 2,048 bits with chirality. Tanimoto similarities and scores are separate from measured concentrations. Reopen JSON through Open CSV or review.'),
      grid(['Property','Version','Unit'],data.descriptors.map(r=>[r.name,r.version,r.unit]),'Descriptor versions'))
    if(data.offline)main.append(hint((hasOrder?'Atom order retained in the included molecule records. ':'Original atom indices and coordinates were omitted. ')+
      'Project links were removed. R-group assignment, atom maps and structure checks need a local RDKit worker.'))
    main.append(run('Recalculate and compare',async()=>{
      const result=await job('Recalculating from saved chemistry…',()=>compareChemistry(data,request))
      if(!result||!panel.open)return
      speak('RDKit '+result.rdkit+(result.versionsMatch?' · matching versions':' · versions differ')+' · '+
        (result.changed.length?result.changed.length+' discrepancies · '+result.changed.slice(0,8).join(', '):'All structures and calculated values match.'),result.changed.length>0)
    },{id:'asVerify',disabled:!data.molecules.length}),hint('Absolute tolerance of 10⁻⁶ for properties and 10⁻¹² for fingerprint similarities. Exact canonical SMILES and scaffold check.'))
  }
  function printable(){
    const {metrics:m,overlap}=evaluate(data,group,options)
    const audit=splitAudit(data)
    const table=grid(['Row','ID','Observed','nM','Score','Set','Inclusion'],all.filter(r=>r.group===group).map(r=>[
      r.row,r.id,r.qualifier+' '+fmt(r.value)+' '+r.unit,fmt(r.nM),fmt(r.score),r.split,r.excluded||'Included'
    ]),'Measured series')
    const report=box('asPrint',node('h2','Assay series · '+JSON.parse(group).join(' · ')),
      node('p',origin.textContent+' · RDKit '+data.rdkit+' · Median per exact graph. Active ≤ '+options.threshold+' nM.'),
      node('p',(data.splitPlan?'Requested '+fmt(100*data.splitPlan.fraction)+'% test · seed '+data.splitPlan.seed:'As supplied')+
        ' · All rows · '+audit.train+' training, '+audit.test+' test, '+audit.omitted+' outside the split. '+(audit.reason||'Training history has not been verified.')),
      node('p',m.reason?m.reason+' '+overlap.join(' · '):'n = '+m.n+' · AUC '+fmt(m.auc)+' · RIE '+fmt(m.rie)+' · BEDROC '+fmt(m.bedroc)+' · α = '+m.alpha),
      table)
    document.body.append(report)
    try{window.print()}finally{report.remove()}
  }
  function render(){
    if(!panel.open||!data)return
    const rows=all.filter(r=>r.group===group)
    selection.hidden=planning
    detail.setAttribute('aria-label',planning?'Split preview groups':'Compound details')
    document.getElementById('asSummary').textContent=planning?'':rows.length+' rows · '+series.length+' structures included · '+rows.filter(r=>r.excluded).length+' rows excluded'
    bar.replaceChildren(...pages.map(name=>{
      const b=button(name,()=>{page=name;render();bar.children[pages.indexOf(page)].focus()})
      b.setAttribute('aria-pressed',String(name===page))
      b.disabled=planning
      return b
    }))
    main.replaceChildren()
    if(planning){revision++;detail.replaceChildren()}
    else inspect(current)
    if(!series.length&&![pages[0],pages[4],pages[5]].includes(page))main.append(hint('No compatible measurements. Check the excluded rows under Measurements.'))
    else [()=>table(rows),properties,similarity,matched,screening,share][pages.indexOf(page)]()
    main.scrollTop=0
  }
  if(offlineExample)main.append(
    title('Explore a saved review'),
    hint('See how six structures were ranked and why three rows were excluded. The synthetic example opens offline without a compute worker.'),
    run('Open offline example',async()=>{
      const restored=await restoreAssay(await offlineExample())
      if(panel.open)show(restored.data,restored.options,restored.group)
    },{id:'asOfflineExample',className:'outline'}))
  main.append(title('Connect measured activity to chemical structures'),
    node('p','Import an assay CSV or reopen a portable JSON review. Choose Example to try a synthetic series with a censored value, two stereoisomers and an ambiguous ID.'),
    title('CSV columns'),node('code','id,smiles,target,endpoint,value,unit,condition,source,replicate,score,split,family'),
    hint('Use one measurement per row. Include a target, endpoint, conditions and a concentration unit such as nM or µM. Use >100 or a qualifier column for bounds. Scores are optional.'),
    hint('Use a single ID for repeat measurements of the same compound.'),
    run('Save example CSV',()=>save('synthetic-assays.csv',exampleCSV),{className:'outline'}),
    title('Plan training and test sets'),
    hint('Check “Plan split before viewing CSV” above to keep outcomes hidden while you group related structures and target families. Try it with a synthetic table first.'),
    run('Try grouped split',()=>openText(splitExampleCSV,true,true),{id:'asSplitExample',className:'outline'}))
  detail.append(title('Linking rules'),hint('SMILES identify exact structures. With a linked collection, supply its ID and optionally the SMILES for verification. Conflicting matches stay unresolved.'),
    hint('Preview up to 64 distinct chemical inputs and 512 measurements. No patient record is required.'))
  if(records.length)detail.append(disclosure(records.length+' available IDs',grid(['ID','Structure'],records.map(r=>[r.sourceId||r.id,r.name]),'Collection identifiers')))
  else detail.append(hint('Open Compound series to load a separate chemical collection.'))
  panel.addEventListener('close',()=>{revision++;panel.remove()},{once:true})
  panel.showModal()
  return panel
}
