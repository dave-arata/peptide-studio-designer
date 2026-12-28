import {compare,freezeComparison,joinComparison,comparisonCSV,templates,kinds} from './comparison-model.js'
import study from './comparison-study.json' with {type:'json'}

const label=(tag,value,cls)=>{
  const node=document.createElement(tag)
  if(value!=null)node.textContent=value
  if(cls)node.className=cls
  return node
}
const fmt=x=>Number.isFinite(x)?Number(x.toPrecision(4)).toLocaleString('en-US',{maximumSignificantDigits:4}):'—'
const sign=x=>x>0?'+'+fmt(x):fmt(x)
const percent=x=>x==null?'—':fmt(100*x)+'%'
const count=(n,word,plural=word+'s')=>n+' '+(n===1?word:plural)
const range=s=>s.ci?s.ci.map(fmt).join(' to '):'Not estimable'
const table=(name,cols)=>{
  const t=label('table')
  t.setAttribute('aria-label',name)
  const head=t.createTHead().insertRow()
  for(const col of cols)head.append(label('th',col))
  t.createTBody()
  return t
}
const appendRow=(t,cells)=>{
  const row=t.tBodies[0].insertRow()
  for(const cell of cells){
    const td=row.insertCell()
    if(cell instanceof Node)td.append(cell)
    else td.textContent=cell
  }
  return row
}
const initial=[
  '<header><h2 id="cvTitle">Prediction comparison</h2><button id="cvImport" class="outline" aria-expanded="false" aria-controls="cvInputs">Compare my data…</button>',
  '<button id="cvExport" class="primary">Save de-identified CSV</button><button id="cvDone">Done</button></header>',
  '<section id="cvInputs" hidden><div><b>1. Model and baseline</b><p>Prepare one row per case. Freeze the predictions before loading observations.</p>',
  '<button class="outline" id="cvPredTemplate">Template</button><button id="cvFreeze" class="primary">Freeze predictions…</button></div>',
  '<div><b>2. Independent observations</b><p id="cvHash">Use the same case, endpoint and units. Give each replicate a distinct ID.</p>',
  '<button class="outline" id="cvObsTemplate">Template</button><button id="cvLoad" class="primary" disabled>Load observations…</button></div>',
  '<details id="cvHelp"><summary>File rules</summary><p>Use CSV or TSV with the original headers. Limit each table to 5,000 rows and 2 MB. Use local aliases for case and family. Never include personal identifiers. Each comparison must use one endpoint and assay condition.</p>',
  '<p>You can also load an Investigator assay table with an explicit measured or synthetic source. Use the series as the prediction case. Censored and below-limit measurements stay excluded. All units must match exactly.</p>',
  '<p>Use energy, aggregation, stability, binding, pocket, scaffold or recovery as kind. Split is test or development. Keep related proteins or scaffold families in the same split. Use an independent simple baseline available before the outcomes.</p>',
  '<p>For recovery, group all seeds from the same complex in one family. Use 1 if the first pose meets the RMSD cutoff and 0 otherwise. Confidence refers to the predicted class, including a predicted miss.</p>',
  '<p>Use signed numbers, with | between repeated predictions. For binary matches enter 1 for a match and 0 for no match, with unit binary and tolerance 0.5. Set a positive tolerance in the original units for other endpoints. Confidence is the probability of a prediction within tolerance, between 0 and 1.</p>',
  '<p>Parameters and convergence accept pass, fail or unknown. Review ligand identity, atom mapping, charges, parameter sources and trajectory stability first. A pass is your assertion. No force field or trajectory is checked by this importer.</p>',
  '<p>Predictions need status ok or failed, with a blank value for failure. Observations need ok, failed, censored or excluded. Do not encode limits as exact values. A rejected replicate holds the case, even if other replicates were measured.</p></details></section>',
  '<div id="cvBar"><label>Comparison<select id="cvPanel"></select></label><span id="cvCount"></span><button id="cvGate" aria-controls="cvReview"></button></div>',
  '<div id="cvLayout"><section id="cvMain"><div id="cvHead"><div><h3 id="cvHeading"></h3><span id="cvCaption"></span></div>',
  '<label>Show<select id="cvFilter"><option value="all">All cases</option><option value="evaluated">Compared</option><option value="miss">Misses</option><option value="held">Excluded</option></select></label></div>',
  '<div id="cvPlot"></div><div id="cvRows" tabindex="0" aria-label="Measured and predicted outcomes"></div>',
  '<div id="cvPager"><span id="cvPages"></span><button id="cvPrevious" aria-label="Previous cases">←</button><button id="cvNext" aria-label="Next cases">→</button></div></section>',
  '<section id="cvSide"><div id="cvTabs"><button id="cvCase">Case</button><button id="cvFamilies">Families</button><button id="cvCalibration">Confidence</button><button id="cvReview">Evidence</button></div>',
  '<div id="cvDetail" tabindex="0" aria-label="Comparison details"></div></section></div>',
  '<div id="cvFooter"><span role="status" id="cvStatus"></span><span>Local review · Chart data stay separate</span></div>'
].join('')

export function openComparison({io},payload={}){
  if(document.getElementById('comparisonStudio')?.open)return
  if(!document.getElementById('comparisonStyle'))document.head.append(Object.assign(label('link'),{
    rel:'stylesheet',id:'comparisonStyle',href:new URL('./comparison-studio.css',import.meta.url).href}))
  const dialog=label('dialog')
  dialog.id='comparisonStudio'
  dialog.setAttribute('aria-labelledby','cvTitle')
  dialog.innerHTML=initial
  const $=name=>dialog.querySelector('#cv'+name)
  const panels=study.panels.slice()
  const addOption=(p,i)=>$('Panel').add(new Option((p.local?'Local':'Reference')+' · '+p.endpoint+' ('+p.unit+')',i))
  panels.forEach(addOption)
  let report,current,tab='Case',page=0,frozen,reviewed=false,busy=false
  const perPage=40
  function status(text,error=false){
    $('Status').textContent=text
    $('Status').classList.toggle('cvAlert',error)
  }
  const protect=fn=>async()=>{
    if(busy)return
    busy=true
    try{await fn()}catch(e){status(e.message,true)}
    finally{busy=false}
  }
  function load(i){
    const r=compare(panels[i])
    report=r
    reviewed=false;current=null
    $('Panel').value=String(i)
    $('Filter').value='all'
    $('Heading').textContent=r.panel.endpoint
    $('Count').textContent=r.usable+' / '+r.planned+' compared · '+count(r.grouped.length,'family','families')+(r.rows.some(x=>x.development)?' · '+r.rows.filter(x=>x.development).length+' development':'')
    $('Caption').textContent=r.panel.kind==='recovery'?'1 = recovered · 0 = missed · Correct compares the forecast to the result':
      r.bin?(r.panel.kind==='aggregation'?'1 = high aggregation class':'Positive = reference match'):'Signed error = prediction − measurement · '+r.panel.unit
    overview()
    status(r.panel.kind==='recovery'?'A correct forecast of a missed pose is a true negative. Seeds share a complex.':
      r.bin?'Review false matches and missed positives separately.':'Each family receives equal weight. Select a case for its measurements.')
    page=0;tab='Case';rows()
  }
  function overview(){
    const r=report,plot=$('Plot')
    const unit=r.bin?'':' '+r.panel.unit
    plot.replaceChildren()
    const title=label('div',r.bin?'Mismatch rate':'Mean absolute error'+unit)
    title.append(label('span','Lower is better'))
    plot.append(title)
    const max=Math.max(r.model.mean||0,r.baseline.mean||0,Number.EPSILON)
    for(const [k,s] of [['Model',r.model],['Baseline',r.baseline]]){
      const meter=label('meter')
      meter.max=max;meter.min=0;meter.value=s.mean||0
      meter.setAttribute('aria-label',k+' mean absolute error')
      const line=label('div',k)
      line.append(meter,label('strong',r.bin?percent(s.mean):fmt(s.mean)))
      plot.append(line)
    }
    const sub=r.bin?count(r.falseMatches,'false positive')+' · '+count(r.missed,'false negative'):
      'Baseline − model   '+sign(r.gain.mean)+'   ·   95% CI   '+range(r.gain)
    plot.append(label('small',sub))
    $('Gate').textContent=r.holds.length?'Evidence held':reviewed?'Review recorded':'Review required'
    $('Gate').classList.toggle('cvAlert',!reviewed)
  }
  function rows(){
    const r=report,filter=$('Filter').value
    const filtered=r.rows.filter(x=>filter==='all'||(filter==='evaluated'?!x.code:filter==='held'?x.code:x.hit===false))
    const t=table('Cases · '+r.panel.unit,['Case','Observed','Model','Baseline',r.bin?'Correct':'Error','Assessment'])
    const start=perPage*page,list=filtered.slice(start,start+perPage)
    if(!list.includes(current))current=list[0]
    for(const x of list){
      const b=label('button',x.id)
      b.setAttribute('aria-label',x.id+' · '+x.family)
      b.title=x.id+' · '+x.family
      b.setAttribute('aria-pressed',x===current)
      const tr=appendRow(t,[b,fmt(x.observed.mean),fmt(x.pred.mean),fmt(x.base),
        r.bin?(x.hit==null?'—':x.hit?'Yes':'No'):sign(x.error),x.result])
      tr.className=x.code?'cvExclude':x.hit?'':'cvMiss'
      tr.classList.toggle('cvChosen',x===current)
      const pick=()=>{
        b.focus({preventScroll:true})
        current=x
        for(const row of t.tBodies[0].rows){
          row.classList.toggle('cvChosen',row===tr)
          row.querySelector('button').setAttribute('aria-pressed',row===tr)
        }
        detail('Case')
      }
      b.onclick=pick
      tr.onclick=e=>{if(!e.target.closest('button'))pick()}
    }
    $('Rows').replaceChildren(list.length?t:label('p','No cases in this filter.'))
    $('Rows').scrollTop=0
    $('Pages').textContent=list.length?(start+1)+'–'+(start+list.length)+' of '+filtered.length:'No rows'
    $('Next').disabled=start+perPage>=filtered.length
    $('Previous').disabled=!page
    detail(tab)
  }
  function detail(next){
    tab=next
    for(const name of ['Case','Families','Calibration','Review'])$(name).setAttribute('aria-pressed',name===tab)
    const host=$('Detail'),r=report,p=r.panel,d=current
    host.replaceChildren()
    host.scrollTop=0
    const put=(tag,v,cls)=>host.append(label(tag,v,cls))
    const heading=v=>put('h3',v)
    const note=v=>put('p',v,'cvMuted')
    if(next==='Case'){
      if(!d){note('Choose an available case.');return}
      put('small',d.family+' · '+(d.development?'Development':d.unplanned?'Unplanned':p.cases[d.index-1].split==='test'?'Held out':'Reference'),'cvKicker')
      heading(d.id)
      put('p',d.result+(d.reason?' · '+d.reason:''),d.hit?'cvOK':'cvAlert')
      const t=table('Replicate estimates',['Source','Mean','n','95% CI'])
      for(const [name,s] of [['Observed',d.observed],['Model',d.pred]])appendRow(t,[name,fmt(s.mean),s.n,range(s)])
      host.append(t)
      if(d.excluded)note(count(d.excluded,'excluded measurement')+'. The remaining values are descriptive only.')
      if(d.mismatches?.length)note('Different units · '+d.mismatches.slice(0,10).map(m=>fmt(m.value)+' '+m.unit).join(', ')+(d.mismatches.length>10?' …':''))
      note('Values in '+p.unit+'. Intervals require at least two independent repeats. Prediction and observation counts are separate.')
      if(['binding','energy','stability'].includes(p.kind))put('p','Parameters '+d.parameters+'  ·  Convergence '+d.convergence)
      if(d.confidence!=null)put('p',(r.bin?'Confidence in predicted class':'Confidence within tolerance')+' · '+percent(d.confidence))
      heading(p.kind==='recovery'?'Benchmark and method':'Assay and method')
      put('p',p.source)
      note(p.method)
      if(p.reference)put('p',p.reference,'cvReference')
    }else if(next==='Families'){
      heading('Family-level comparison')
      note('Baseline absolute error minus model absolute error. A positive difference favors the model. All values use '+p.unit+'.')
      put('p','Difference   '+sign(r.gain.mean)+'   ·   95% CI   '+range(r.gain),'cvOK')
      const t=table('Family-level mean absolute errors',['Family','n','Model','Baseline','Gain'])
      for(const g of r.grouped.slice(0,100))appendRow(t,[g.family,g.n,fmt(g.model),fmt(g.baseline),sign(g.gain)])
      host.append(t)
      if(r.grouped.length>100)note('First 100 families shown. All contribute to the interval and export.')
      note('Average errors within each family first. A two-sided Student t interval uses the paired family differences and assumes independent families. It is unavailable for one family. Degrees of freedom are capped at 30. Small samples give unstable uncertainty estimates.')
      if(r.bin)note('Binary error intervals are restricted to 0–1 and differences to −1–1. These limits do not improve coverage for small samples.')
    }else if(next==='Calibration'){
      heading('Forecast reliability')
      note('Confidence estimates the probability of '+(r.bin?'a correct binary decision.':'an absolute error within '+fmt(r.tolerance)+' '+p.unit+'.'))
      if(p.kind==='recovery'){
        const recovered=r.rows.filter(row=>!row.code&&row.observed.mean===1).length
        put('p',recovered+' / '+r.usable+' poses recovered · '+r.hits+' / '+r.usable+' correct forecasts')
        note('A confident forecast of no recovery can be correct. Repeated trials on one complex do not measure performance on new complexes.')
      }else put('p',count(r.hits,'hit')+' · '+count(r.usable-r.hits,'miss','misses')+' · '+count(r.failures,'failed prediction'))
      const t=table('Calibration bins',['Probability','n','Forecast','Observed'])
      for(const b of r.bins)appendRow(t,[percent(b.low)+'–'+percent(b.low+.25),b.n,percent(b.predicted),percent(b.actual)])
      host.append(t)
      put('p','Brier score   '+fmt(r.brier)+'  ·  '+r.calibrated+' of '+r.usable+' comparable cases')
      note('Mean squared probability error, with smaller values indicating better forecasts. A constant 50% forecast scores 0.25. Bins include their lower boundary, with 100% in the last bin. Only comparable cases with confidence contribute.')
      note('Failures and exclusions remain visible in the case table and block evidence clearance.')
    }else{
      heading('Evidence review')
      put('p',reviewed?'Local review recorded':r.eligible?'Independent review required':'Descriptive use only',reviewed?'cvOK':'cvAlert')
      if(r.holds.length){
        const list=label('ul')
        for(const hold of r.holds)list.append(label('li',hold))
        host.append(list)
      }
      note('Review independent family assignments, assay conditions, ligand parameters and replicate convergence before interpreting any score. A local review records your decision for this panel only.')
      const rules=label('details')
      rules.append(label('summary','Review criteria'),label('p','At least five families, complete matching, supported units and a positive lower bound on improvement over baseline are required. Continuous outcomes need at least two repeats. Binary comparisons need positive and negative references. Energy, stability and binding also require model repeats and complete parameter and convergence checks.'),
        label('p','All compared cases need confidence forecasts, with both hits and misses and a Brier score below 0.25. These are software review rules. They do not validate the underlying science.'))
      host.append(rules)
      const confirm=label('button',reviewed?'Withdraw review':'Record independent review','outline')
      confirm.id='cvConfirm'
      confirm.disabled=!reviewed
      if(r.eligible&&!reviewed){
        const checks=['I verified independent family assignments and the baseline.',
          'I reviewed assay conditions, replicates and model assumptions.'].map(text=>{
          const wrap=label('label',null,'cvReviewCheck'),input=label('input')
          input.type='checkbox'
          input.onchange=()=>{confirm.disabled=!checks.every(c=>c.checked)}
          wrap.append(input,text)
          host.append(wrap)
          return input
        })
      }
      confirm.onclick=()=>{reviewed=!reviewed;overview();detail('Review');$('Confirm').focus()}
      host.append(confirm)
      note('Comparison alone cannot authorize molecular proposals or affinity ranking. No recommendations are generated.')
      heading('Exclusions and privacy')
      note('The CSV includes every comparison row, all holds and the original supported units. It replaces IDs and families with local aliases and removes labels, paths and notes. Rare quantitative measurements can still be identifying. Review before sharing.')
    }
  }
  for(const k of ['Case','Families','Calibration','Review'])$(k).onclick=()=>detail(k)
  $('Gate').onclick=()=>{detail('Review');$('Review').focus()}
  $('Panel').onchange=()=>load(+$('Panel').value)
  $('Filter').onchange=()=>{page=0;rows()}
  $('Previous').onclick=()=>{page--;rows()}
  $('Next').onclick=()=>{page++;rows()}
  $('Import').onclick=()=>{
    $('Inputs').hidden=!$('Inputs').hidden
    $('Import').setAttribute('aria-expanded',!$('Inputs').hidden)
  }
  const save=async(name,data)=>{
    const file=await io.write('csv',name,data,null)
    status(file?'CSV saved.':'Export canceled.')
  }
  $('Export').onclick=protect(()=>save('Prediction comparison',comparisonCSV(report,reviewed)))
  $('PredTemplate').onclick=protect(()=>save('Prediction template',templates.predictions))
  $('ObsTemplate').onclick=protect(()=>save('Measurement template',templates.observations))
  const pick=kind=>globalThis.location?.search==='?proof=1'?globalThis.proof.comparisonFixtures?.[kind]:io.evidenceOpen(kind)
  $('Freeze').onclick=protect(async()=>{
    const raw=await pick('results')
    if(raw==null)return
    frozen=null
    $('Load').disabled=true
    $('Hash').textContent='Checking predictions…'
    try{frozen=await freezeComparison(raw)}
    catch(e){$('Hash').textContent='Freeze a valid prediction file first.';throw e}
    $('Hash').textContent=frozen.count+' cases · frozen '+frozen.digest.slice(0,12)
    $('Hash').title=frozen.digest
    $('Load').disabled=false
    status('Frozen for this session. Load independent observations next.')
  })
  $('Load').onclick=protect(async()=>{
    const raw=await pick('assay')
    if(raw==null)return
    const p=await joinComparison(frozen,raw)
    compare(p)
    panels.push(p);addOption(p,panels.length-1)
    load(panels.length-1)
    $('Import').click()
  })
  $('Done').onclick=()=>dialog.close()
  dialog.addEventListener('close',()=>dialog.remove(),{once:true})
  document.body.append(dialog)
  try{
    const index=payload.kind?panels.findIndex(p=>p.kind===payload.kind):0
    if(index<0)throw Error('No reference panel for this review.')
    load(index)
    if(payload.review)detail('Review')
    dialog.showModal()
    if(payload.review)$('Review').focus()
  }catch(e){dialog.remove();throw e}
}
