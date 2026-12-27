import {Viewport} from './viewport.js'
import {applyLoop,checkedLoops,loopCSV,loopRegions,loopSettings,predictionEdit,rangeName} from './loop-ensemble.js'
import {deviceLabel} from './pane-state.js'
import {toPDB} from './model.js'

const fields=[
  '<div class="lpBar"><b id="lpLabel">Select a loop</b><button id="lpFit">Fit loop</button><button id="lpSave">PNG</button></div>',
  '<div id="lpCanvas" class="dkViewport" aria-label="3D loop preview. Drag to rotate and scroll to zoom."></div>',
  '<div class="lpBar lpLegend"><span id="lpKey">Selected loop</span><label><input id="lpParent" type="checkbox" checked> Parent</label><label><input id="lpWhole" type="checkbox"> Full complex</label><label><input id="lpAtoms" type="checkbox"> Atoms</label></div>',
  '<div id="lpSites"><div class="lpBar"><b id="lpAxis">Sequence</b><span id="lpRange"></span></div><div id="lpBars" aria-label="Click a residue to focus it"></div></div>'
]
const controls=[
  '<div class="lpBar"><select id="lpJobs" aria-label="Saved predictions for this revision"><option value="">New prediction</option></select><button id="lpRefresh">Refresh</button></div>',
  '<div id="lpEmpty" hidden><h3>Choose a loop</h3><p>Number the antibody chains, or select 2–18 consecutive residues in a sequence using Shift and click. Leave one fixed residue at each end.</p>',
  '<button id="lpExample">Open D1.3 Fab</button> <button id="lpNumber">Number chains…</button></div>',
  '<div id="lpSetup" hidden><label class="lpField">Loop or selection<select id="lpLoop"></select></label><p id="lpHint"></p>',
  '<div class="lpFields"><label>Starts<input type="number" id="lpStarts" min="16" max="4096" value="128"></label>',
  '<label>Keep up to<input type="number" id="lpKeep" min="1" max="20" value="5"></label>',
  '<label>Seed<input type="number" id="lpSeed" min="0" max="2147483647" value="13"></label></div>',
  '<div class="lpBar"><button id="lpQuick">Quick · 32</button><button id="lpDefault">Standard · 128</button><button id="lpDeep">Extended · 512</button></div>',
  '<p>Each start samples a new backbone between fixed anchors. Side chains are packed together. Similar shapes are merged, so fewer models may return.</p>',
  '<div class="lpBar"><label for="lpDevice">CPU</label><select id="lpDevice"></select><button id="lpConnect">Connect…</button></div></div>',
  '<div id="lpStatus" role="status"></div><progress id="lpProgress" max="100" hidden></progress>',
  '<div id="lpReport" hidden><div class="lpBar"><b id="lpIndex"></b><button id="lpPrev" aria-label="Previous model">←</button><button id="lpPlay">Play</button><button id="lpNext" aria-label="Next model">→</button></div>',
  '<div id="lpGrid"><table><thead><tr><th>Model</th><th>Penalty</th><th>Clashes</th><th title="Closure error at the fixed right anchor">End (Å)</th><th title="Cα RMSD to parent">Cα (Å)</th><th title="Backbone RMSD to parent">Backbone (Å)</th></tr></thead><tbody></tbody></table></div>',
  '<p id="lpRisk"></p><p>Lower penalties favor geometry and fewer overlaps. Distances compare each model to the parent after ranking. Play cycles through independent models. Closure does not establish accuracy.</p></div>',
  '<details id="lpDetails"><summary>How predictions are ranked</summary><p>The search omits the original loop coordinates. It uses the sequence, two anchors and the surrounding structure. The penalty combines backbone angle preferences, closure error and steric overlap. Models differ by at least 0.5 Å in Cα RMSD.</p>',
  '<p>End error measures the fit at the right N and Cα. Clashes count nonlocal heavy-atom pairs under 2 Å. Backbone RMSD includes N, Cα, C and O in the fixed parent frame. The score has no energy units.</p></details>',
  '<details id="lpValidation"><summary>Experimental checks · 1JHL and 1BVK</summary><label class="lpField">Test structure<select id="lpTest"><option value="1JHL">1JHL · D11.15</option><option value="1BVK">1BVK · HuLys11</option></select></label><p id="lpBenchmark"></p><table><thead><tr><th>Loop</th><th>Length</th><th>Rank 1 (Å)</th><th>Closest (Å)</th></tr></thead><tbody></tbody></table>',
  '<p>The closest model can only be identified after revealing the experimental coordinates. These six loops come from one structure.</p><button id="lpReference">Open 1JHL in a new tab</button></details>'
]
const two=x=>x.toFixed(2)
const idsOf=job=>job.settings.sites.map(s=>s.ri)
const terminal=new Set(['Complete','Failed','Cancelled','Interrupted'])
export function loopTool({body,actions,doc,api,run,apply,fail,clearError,dialog,cancel,preset}){
  body.innerHTML='<section id="lpView">'+fields.join('')+'</section><section id="lpSide">'+controls.join('')+'</section>'
  actions.innerHTML='<button id="lpOpen" hidden>Show in Scheduler</button><button id="lpCSV" hidden>Review CSV</button><button id="lpPDB" hidden>Save PDB</button><button class="primary" id="lpFork" hidden>Open model in new tab</button><button class="primary" id="lpQueue" disabled>Queue held prediction</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#lp'+id)
  const m=doc.model,io=window.studio
  let view,regions=[],ids=[],settings,job,rows=[],selected=0,model=m,poll,playing,devices=[]
  const safe=fn=>()=>{clearError();try{fn()}catch(e){stop();fail(e.message)}}
  function stop(){
    clearInterval(playing)
    playing=null
    get('Play').textContent='Play'
  }
  function stage(reset){
    const prev=!reset&&view.model?view.getCamera():null
    const whole=get('Whole').checked||!ids.length
    const isolate=whole?null:m.residues.flatMap((r,i)=>r.chain===m.residues[ids[0]].chain&&!r.hetero&&
      (!get('Atoms').checked||i>=ids[0]-2&&i<=ids.at(-1)+2)?[i]:[])
    const style=get('Atoms').checked?'sticks':'cartoon'
    view.setModel(model,{style,color:'chain',highlight:ids,isolate,ligands:whole})
    const backbone=[]
    if(model!==m&&get('Parent').checked){
      let last
      for(const ri of [ids[0]-1,...ids,ids.at(-1)+1]){
        for(const key of ['N','CA','C']){
          const point=m.atoms[m.residues[ri].atoms.find(i=>m.atoms[i].name===key)]
          if(last&&point)backbone.push({a:last,b:point})
          last=point
        }
      }
    }
    view.dockOverlay({backbone})
    if(prev)view.setCamera(prev)
    else if(ids.length&&!get('Whole').checked)view.focus(undefined,ids)
  }
  function sequence(row){
    const bars=get('Bars')
    bars.replaceChildren()
    get('Range').textContent=ids.length?rangeName(m,ids)+' · '+ids.length+' residues':''
    get('Axis').textContent=row?'Cα movement from parent (Å)':'Loop sequence'
    const max=row?Math.max(.01,...rows.flatMap(r=>r.perSite.map(s=>s.ca))):1
    for(const [i,ri] of ids.entries()){
      const r=m.residues[ri],b=document.createElement('button'),d=row?.perSite[i].ca
      const tag=r.letter+r.number+(r.icode||'')
      b.title='Focus '+tag+(row?' · '+two(d)+' Å':'')
      b.setAttribute('aria-label',b.title)
      if(row){
        const h=document.createElement('span')
        h.textContent=d.toFixed(1)
        h.style.height=(18+45*d/max)+'px'
        b.append(h)
      }
      b.append(document.createTextNode(tag))
      b.onclick=()=>{stop();view.focus(ri)}
      bars.append(b)
    }
  }
  function review(index,reset=false){
    selected=(index+rows.length)%rows.length
    const row=rows[selected]
    model=applyLoop(m,predictionEdit(job,row))
    stage(reset)
    sequence(row)
    get('Label').textContent=(regionTitle(ids)||rangeName(m,ids))+' · model '+row.rank
    get('Key').textContent='Prediction '+row.rank
    get('Index').textContent='Model '+row.rank+' of '+rows.length
    for(const [i,tr] of [...get('Grid').querySelectorAll('tbody tr')].entries()){
      tr.classList.toggle('selected',i===selected)
      tr.querySelector('button').setAttribute('aria-pressed',String(i===selected))
      const box=get('Grid')
      if(i===selected&&tr.offsetTop<box.scrollTop+30)box.scrollTop=Math.max(0,tr.offsetTop-30)
      if(i===selected&&tr.offsetTop+tr.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTop=tr.offsetTop+tr.offsetHeight-box.clientHeight
    }
    const n=row.model.clashes
    get('Risk').classList.toggle('warning',!!n)
    get('Risk').textContent=(n?n+' close atom pair'+(n>1?'s':'')+' under 2 Å. Check overlaps.':'No counted clashes under 2 Å.')+
      (selected?' Cα RMSD to model 1 is '+two(row.fromFirst)+' Å.':' Inspect the predicted loop before use.')
  }
  function table(){
    const target=get('Grid').querySelector('tbody')
    target.replaceChildren()
    rows.forEach((r,i)=>{
      const tr=target.insertRow(),b=document.createElement('button')
      b.textContent=String(i+1)
      b.setAttribute('aria-label','Preview model '+(i+1))
      tr.insertCell().append(b)
      for(const v of [two(r.model.score),r.model.clashes,r.model.closure.toFixed(3),two(r.ca),two(r.backbone)])tr.insertCell().textContent=v
      tr.onclick=safe(()=>{stop();review(i)})
    })
    for(const key of ['Prev','Next','Play'])get(key).disabled=rows.length<2
    review(0,true)
  }

  function plan(){
    settings=null
    get('Queue').disabled=true
    try{
      const values=['Starts','Keep','Seed'].map(key=>get(key).valueAsNumber)
      settings=loopSettings(m,ids,...values)
      get('Status').textContent=get('Device').value?'Release the held job in Scheduler. Select Review loop models there when it finishes.':'Connect a Scheduler with loop prediction support.'
      get('Queue').disabled=!get('Device').value
    }catch(e){get('Status').textContent=e.message}
  }
  function reportMode(complete){
    for(const key of ['Report','CSV','Fork','PDB'])get(key).hidden=!complete
    get('Parent').disabled=!complete
    get('Key').textContent='Selected loop'
  }
  function setup(){
    clearTimeout(poll)
    stop()
    job=null
    model=m
    reportMode(false)
    get('Empty').hidden=!!regions.length
    get('Setup').hidden=get('Queue').hidden=!regions.length
    get('Queue').textContent='Queue held prediction'
    get('Open').hidden=get('Progress').hidden=true
    get('Jobs').value=''
    const reg=regions[get('Loop').selectedIndex]
    ids=reg?.ids||[]
    get('Label').textContent=reg?.label||'No loop selected'
    get('Status').textContent=''
    if(reg){
      get('Hint').textContent=ids.length+' residues · '+ids.map(i=>m.residues[i].letter).join('')+
        (ids.length>8?' · longer loops need extra scrutiny':' · fixed flanks')
      plan()
    }
    sequence()
    stage(true)
  }
  const regionTitle=indices=>regions.find(r=>r.ids.length===indices.length&&r.ids.every((v,i)=>v===indices[i]))?.label
  const caption=j=>(regionTitle(idsOf(j))||rangeName(m,idsOf(j)))+' · '+j.state+' · seed '+j.settings.seed+' · '+j.id.slice(0,7)
  function present(next){
    clearTimeout(poll)
    stop()
    const unchanged=job?.id===next.id&&job?.state===next.state
    job=next
    settings=job.settings
    ids=idsOf(job)
    const complete=job.state==='Complete',done=terminal.has(job.state)
    get('Open').hidden=false
    get('Setup').hidden=get('Empty').hidden=true
    get('Queue').hidden=!done||complete
    get('Queue').disabled=!get('Device').value
    get('Queue').textContent='Retry held prediction'
    reportMode(false)
    get('Label').textContent=rangeName(m,ids)+' · '+job.state
    let o=[...get('Jobs').options].find(o=>o.value===job.id||o.dataset.key===job.key)
    if(!o){o=new Option();get('Jobs').add(o)}
    o.dataset.key=job.key
    o.value=job.id
    o.textContent=caption(job)
    get('Jobs').value=job.id
    get('Progress').hidden=done||job.state==='Held'
    get('Progress').value=job.progress||0
    const desc=settings.attempts+' starts · seed '+settings.seed
    get('Status').textContent=job.state+' · '+desc+' · '+(job.state==='Held'?'Release this CPU job in Scheduler to start.':complete?
      'Ranked by geometry':job.message||'Waiting for worker')
    if(complete){
      rows=checkedLoops(job,m)
      reportMode(true)
      table()
    }else{
      model=m
      sequence()
      stage(!unchanged)
      if(!done)poll=setTimeout(()=>{if(dialog.open&&job===next)refresh()},10000)
    }
  }
  function refresh(connect=false,requested){
    stop()
    clearTimeout(poll)
    const id=requested||get('Jobs').value,old=get('Device').value
    run('Reading Scheduler…',async()=>{
      if(connect)await api.connect()
      if(!await api.location())return {list:[],history:[]}
      const list=(await api.devices()).filter(d=>d.kinds?.includes('analysis_loops')&&d.id!=='colab')
      const history=(await api.history()).filter(j=>j.kind==='loops')
      const previous=history.find(j=>j.id===id)
      if(requested&&!previous)throw Error('This result is unavailable on the current revision.')
      return {list,history,current:previous&&await api.job('loops','status',previous.settings)}
    },({list,history,current})=>{
      devices=list
      get('Device').replaceChildren()
      for(const d of devices)get('Device').add(new Option(deviceLabel(d,'cpu'),d.id))
      if(devices.some(d=>d.id===old))get('Device').value=old
      else if(devices.some(d=>d.id==='auto'))get('Device').value='auto'
      if(!devices.length)get('Device').add(new Option('Scheduler unavailable',''))
      get('Jobs').replaceChildren(new Option('New prediction · '+history.length+' saved jobs',''))
      const seen=new Set()
      for(const item of history){
        if(seen.has(item.key))continue
        seen.add(item.key)
        const o=new Option(caption(item),item.id)
        o.dataset.key=item.key
        get('Jobs').add(o)
      }
      if(current)present(current)
      else setup()
    })
  }
  get('Jobs').onchange=()=>get('Jobs').value?refresh():setup()
  get('Connect').onclick=()=>refresh(true)
  get('Refresh').onclick=()=>refresh()
  get('Device').onchange=plan
  get('Loop').onchange=safe(setup)
  for(const key of ['Starts','Keep','Seed'])get(key).oninput=plan
  for(const [key,n] of Object.entries({Quick:32,Default:128,Deep:512}))
    get(key).onclick=()=>{get('Starts').value=n;plan()}
  get('Queue').onclick=()=>{
    if(!settings||!get('Device').value)return
    api.route(get('Device').value)
    run('Saving the frozen structure and sampling plan…',()=>api.job('loops','submit',settings),result=>{
      present(result)
      io.pane('refresh').catch(e=>fail(e.message))
    },true)
  }
  get('Open').onclick=()=>apply('Opening Scheduler…',()=>io.pane('show',{id:job.id}))
  get('Prev').onclick=safe(()=>{stop();review(selected-1)})
  get('Next').onclick=safe(()=>{stop();review(selected+1)})
  get('Play').onclick=()=>{
    if(playing)return stop()
    get('Play').textContent='Pause'
    playing=setInterval(safe(()=>review(selected+1)),1550)
  }
  get('Fit').onclick=()=>ids.length?view.focus(undefined,ids):view.fit()
  for(const key of ['Whole','Atoms','Parent'])get(key).onchange=safe(()=>stage(key==='Whole'))
  function save(type,name,data){
    stop()
    run('Exporting…',()=>io.write(type,doc.name+' '+name,data(),null),()=>{})
  }
  get('Save').onclick=()=>save('png',get('Label').textContent,()=>view.snapshot())
  get('CSV').onclick=()=>save('csv','loop ensemble',()=>loopCSV(job,m,rows))
  get('PDB').onclick=()=>save('pdb','predicted loop '+(selected+1),()=>toPDB(model))
  get('Fork').onclick=()=>{
    stop()
    apply('Opening prediction…',()=>api.forkLoop(predictionEdit(job,rows[selected]),'Loop '+rangeName(m,ids)+' · model '+(selected+1)))
  }
  get('Example').onclick=()=>apply('Opening Fab…',()=>api.showTool('example','antibody'))
  get('Number').onclick=()=>apply('Opening numbering…',()=>setTimeout(()=>api.showTool('numbering'),0))
  get('Reference').onclick=()=>apply('Opening example…',async()=>{
    const code=get('Test').value
    api.openComplex(await io.example(code),get('Test').selectedOptions[0].text,'PDB '+code+' · experimental reference')
    setTimeout(()=>api.showTool('loops'),0)
  })
  dialog.addEventListener('close',()=>{clearTimeout(poll);stop();view?.dispose()},{once:true})
  return ()=>run('Finding loop boundaries…',async()=>{
    const [map,extra,second,one,two]=await Promise.all(['fab-domains','1JHL-domains','1BVK-domains','loop-validation','loop-validation-1BVK'].map(k=>io.example(k).then(JSON.parse)))
    regions=loopRegions(doc,{...map,...extra,...second},preset)
    return {one,two}
  },controls=>{
    view=new Viewport(get('Canvas'))
    for(const [i,r] of regions.entries())get('Loop').add(new Option(r.label,i))
    const target=typeof preset==='string'?Number(preset):doc.options.selected
    const hit=regions.findIndex(r=>r.ids.includes(target))
    const marked=doc.options.marked||[]
    const selection=regions.findIndex(r=>r.ids.length===marked.length&&r.ids.every((ri,i)=>marked.includes(ri)&&ri===r.ids[0]+i&&m.residues[ri].chain===m.residues[r.ids[0]].chain))
    if(!preset?.ids)get('Loop').selectedIndex=preset==null&&selection>=0?selection:Math.max(0,hit)
    get('Test').onchange=()=>benchmark(get('Test').value==='1JHL'?controls.one:controls.two)
    benchmark(controls.one)
    setup()
    setTimeout(()=>{if(dialog.open)refresh(false,preset?.jobId)},0)
  })
  function benchmark(data){
    get('Reference').textContent='Open '+data.code+' in a new tab'
    get('Validation').querySelector('tbody').replaceChildren()
    const count=data.results.filter(r=>r.models[0]?.ca<=2).length
    get('Benchmark').textContent='Rank 1 was within 2 Å of the observed Cα positions for '+count+' of '+data.results.length+
      ' loops. Each search used '+data.attempts+' starts and kept up to '+data.keep+' models. The framework and antigen stayed fixed. '+
      (data.code==='1BVK'?'HuLys11 shares all six loop sequences with the D1.3 example. This tests the same sequences on a different framework.':'The search method was fixed before testing this structure.')
    for(const r of data.results){
      const tr=get('Validation').querySelector('tbody').insertRow()
      for(const v of [r.label,r.length,r.models.length?two(r.models[0].ca):'—',r.models.length?two(Math.min(...r.models.map(x=>x.ca))):'—'])tr.insertCell().textContent=v
    }
  }
}
