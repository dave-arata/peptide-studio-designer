import {createSession} from './trajectory.js'
import {listDynamics} from './motion-api.js'
import {submitted} from './agent-effects.js'
import {parseTrackAtoms,validateTrackDefinition,validateTrack,trackCSV,trackSummary,trackValue,pocketGridCount} from './feature-track-model.js'

const el=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text,className:cls||''})
const option=(text,value)=>new Option(text,String(value))
const labels={distance:'Distance',torsion:'Torsion',groupA:'Group A',groupB:'Group B',fit:'Fit atoms',shape:'Shape atoms'}
const specs={distance:'2 atoms',torsion:'4 in order',groupA:'1–256 atoms',groupB:'1–256 atoms',fit:'3–4,096 atoms',shape:'1–256 atoms'}
const keys=Object.keys(labels)
const pocketMetrics={freeA3:'Free space',maskedA3:'After omission',obstructionA3:'Space gained'}
const display=n=>n==null?'—':Number(n.toFixed(4)).toLocaleString('en-US',{maximumFractionDigits:4})
const entry=(key)=>'<label>'+labels[key]+'<input id="ft'+key+'" placeholder="'+specs[key]+'" autocomplete="off" data-map="'+key+'"></label>'
const field=(id,label,value)=>'<label>'+label+'<input type="number" min="0" step="1" id="ft'+id+'" value="'+value+'"></label>'
function compact(ids){
  const parts=[]
  for(let i=0;i<ids.length;i++){
    const from=ids[i]
    while(ids[i+1]===ids[i]+1)i++
    parts.push(from===ids[i]?from:from+'-'+ids[i])
  }
  return parts.join(', ')
}
const layout=`
  <header><h2>Trajectory features</h2><button id="ftSetup" aria-pressed="true">Measurements</button>
    <button id="ftResults" aria-pressed="false">Charts</button><span class="ftGrow"></span>
    <button id="ftScheduler" class="outline">Scheduler</button><button id="ftClose" class="outline">Close</button></header>
  <div id="ftPlan">
    <div class="ftLine ftTop">
      <label class="ftGrow">Dynamics <select id="ftSource"></select></label>
      <button class="outline" id="ftReload">Reload list</button>
      ${field('Start','From (ps)',0)}${field('End','To (ps)',0)}${field('Every','Every N frames',1)}
    </div>
    <div class="ftLine ftReps"><strong>Replicas</strong><div id="ftRuns" class="ftLine"></div>
      <button class="outline" id="ftAll">All</button><span id="ftSample"></span></div>
    <div class="ftGrid">
      <section class="ftBrowser">
        <h3>Playback atom map</h3><p id="ftInfo">Choose a completed dynamics task.</p>
        <input id="ftSearch" type="search" placeholder="Search chain, residue or atom" aria-label="Search atoms">
        <div class="ftLine"><label class="ftGrow">Add to <select id="ftTarget"></select></label>
          <button class="outline" id="ftClear">Clear field</button></div>
        <div id="ftAtoms" aria-label="Available playback atoms"></div>
        <div class="ftLine"><span id="ftFound" class="ftGrow"></span><button id="ftPrev" class="outline">Back</button><button id="ftNext" class="outline">More</button></div>
      </section>
      <section id="ftForm">
        <div class="ftLine"><h3 class="ftGrow">Measurements</h3>
          <button id="ftPicked" class="outline" hidden>Use picked pair</button>
          <button id="ftExample" class="outline">Try a residue</button><button id="ftReset" class="outline">Reset</button></div>
        <p>Click a field, then add atoms from the map. Or enter playback numbers such as 2, 6–9. Leave unused fields blank.</p>
        <div class="ftPair">${entry('distance')}${entry('torsion')}</div>
        <div class="ftLine ftRule"><h3 class="ftGrow">Closest contact</h3><label>Cutoff (Å) <input id="ftCutoff" type="number" min="0.01" max="30" value="4" step="any"></label></div>
        <div class="ftPair">${entry('groupA')}${entry('groupB')}</div>
        <div class="ftLine ftRule"><h3 class="ftGrow">Fit to submitted structure</h3><button id="ftCA" class="outline">Fit all Cα</button></div>
        <div class="ftPair">${entry('fit')}${entry('shape')}</div>
        <p>Choose at least three noncollinear atoms. Shape, pocket and feature measurements share this alignment.</p>
        <div class="ftLine ftRule"><label><input id="ftPocket" type="checkbox" aria-controls="ftPocketFields"><b>Pocket volume</b></label><span class="ftGrow"></span>
          <button class="outline" id="ftUseCenter" hidden>Center on picked atoms</button>
          <button class="outline" id="ftPocketExample" title="Use one side chain for both the center and omission. Keep other measurements.">Try a side chain</button></div>
        <div id="ftPocketFields" hidden>
          <div class="ftLine">
            <label>Center <select id="ftCenterMode"><option value="atoms">Input atoms</option><option value="xyz">Input XYZ (Å)</option></select></label>
            <label class="ftGrow" id="ftAtomCenter"><input id="ftCenter" data-map="Center" placeholder="1–32 atoms" aria-label="Pocket center atom numbers"></label>
            <label class="ftGrow" id="ftManualCenter" hidden><input id="ftXYZ" placeholder="x, y, z" aria-label="Input coordinates in angstroms"></label>
            <label class="ftGrow">Omit <input id="ftMask" data-map="Mask" placeholder="Optional, 1–256 atoms" aria-label="Omit atoms in the comparison"></label>
          </div>
          <div class="ftLine ftDimensions">
            <label>Radius (Å) <input type="number" id="ftRadius" min="0.5" max="12" step="any" value="5"></label>
            <label>Grid (Å) <input type="number" id="ftGrid" min="0.25" max="2" step="any" value="0.5"></label>
            <label>Probe (Å) <input type="number" id="ftProbe" min="0" max="5" step="any" value="0"></label>
            <span id="ftVoxelCount"></span>
          </div>
          <p>The sphere stays fixed at the input coordinates or the center of the chosen atoms. The probe adds to each atom’s radius. Omit atoms to repeat the count without them in the same frame.</p>
        </div>
        <div class="ftLine ftRule"><h3 class="ftGrow">Feature centers</h3><button class="outline" id="ftAdd">+ Add feature</button></div>
        <p>A match means the mapped atoms’ center stays within your tolerance of its original position. Labels describe geometry only.</p>
        <div id="ftFeatures"></div>
      </section>
    </div>
  </div>
  <div id="ftReview" hidden>
    <div class="ftLine ftTop"><label class="ftGrow">Tracking task <select id="ftJobs"></select></label>
      <button id="ftRefresh" class="outline">Refresh</button><button id="ftReuse" class="outline">Reuse settings</button></div>
    <div id="ftReport" hidden>
      <div class="ftLine"><label class="ftGrow">Measurement <select id="ftMetric"></select></label>
        <label>Replica <select id="ftReplica"></select></label><span id="ftOrigin"></span></div>
      <p id="ftExplanation"></p>
      <div class="ftGrid ftResultsGrid">
        <section><div id="ftPlot"></div>
          <input id="ftCursor" type="range" min="0" value="0" step="1" aria-label="Sampled frame">
          <div class="ftLine"><output id="ftValue" class="ftGrow"></output><button id="ftJump" class="primary">Open frame</button></div>
          <div id="ftVolumes" role="group" aria-label="Compare volumes at this time" hidden></div>
          <p id="ftIssue"></p></section>
        <section><h3 id="ftStatTitle">By replica</h3><div id="ftStats"></div><p id="ftNotes"></p>
          <h3 class="ftRule">Related tasks</h3>
          <div class="ftLine"><button id="ftPreparation" class="outline">Preparation</button>
            <button id="ftDynamics" class="outline">Dynamics</button>
            <button id="ftHelicity" class="outline" title="Set up helicity for the same replicas and sampling times">Set up helicity</button>
          </div></section>
      </div>
      <details id="ftProvenance"><summary>Atom mapping and sampling</summary><div id="ftMapping"></div></details>
      <div id="ftWarnings"></div>
    </div>
  </div>
  <footer><div role="status" id="ftStatus"></div><button id="ftCSV" class="outline" hidden>Save CSV</button>
    <button id="ftJSON" class="outline" hidden>Save report</button>
    <button id="ftSubmit" class="primary" data-agent-job="new" disabled>Queue tracking</button></footer>`

export function openFeatureTrack({io,playback,draft,act},payload={}){
  if(document.getElementById('featureTrack'))return
  const dialog=document.createElement('dialog')
  dialog.id='featureTrack'
  dialog.setAttribute('aria-label','Trajectory features')
  dialog.innerHTML=layout
  const $=id=>dialog.querySelector('#ft'+id)
  const request=(op,args={})=>io.compute('request',{action:'track',op,...args})
  let meta,atoms=[],ca=[],offset=0,report,jobs=[],busy=false,queueing=false
  const status=(message,bad=false)=>{
    $('Status').textContent=message
    $('Status').classList.toggle('ftBad',bad)
  }
  async function lock(fn){
    if(busy)return
    busy=true
    dialog.setAttribute('aria-busy','true')
    $('Plan').inert=$('Review').inert=true
    try{await fn()}catch(e){status(e.message,true)}
    finally{
      busy=false
      dialog.removeAttribute('aria-busy')
      $('Plan').inert=$('Review').inert=false
    }
  }
  const on=(key,fn)=>{$(key).onclick=()=>{if(!busy)try{fn()}catch(e){status(e.message,true)}}}
  const mode=review=>{
    $('Setup').setAttribute('aria-pressed',String(!review))
    $('Results').setAttribute('aria-pressed',String(review))
    $('Plan').hidden=$('Submit').hidden=review
    $('Review').hidden=!review
    $('CSV').hidden=$('JSON').hidden=!review||!report
  }
  const runs=()=>[...$('Runs').querySelectorAll(':checked')].map(n=>+n.value)
  function definition(){
    const read=input=>parseTrackAtoms(input.value.replaceAll('–','-'),meta.sites)
    const d=Object.fromEntries(keys.map(k=>[k,read($(k))]))
    if($('Pocket').checked){
      const manual=$('CenterMode').value==='xyz'
      const coords=$('XYZ').value.trim().split(/\s*,\s*|\s+/).map(s=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)?Number(s):NaN)
      d.pocket={atoms:manual?[]:read($('Center')),xyz:manual?coords:[],mask:read($('Mask')),
        radius:$('Radius').valueAsNumber,grid:$('Grid').valueAsNumber,probe:$('Probe').valueAsNumber}
    }
    d.cutoff=$('Cutoff').valueAsNumber
    d.features=[...$('Features').children].map(row=>({id:+row.dataset.id,type:row.querySelector('.ftName').value.trim(),
      atoms:read(row.querySelector('[data-map]')),tolerance:row.querySelector('input[type=number]').valueAsNumber}))
    validateTrackDefinition(d,meta.sites)
    return d
  }
  function settings(){
    if(!meta)throw Error('Select a completed Designer trajectory.')
    const [startPs,endPs,every]=['Start','End','Every'].map(k=>$(k).valueAsNumber)
    const selected=runs(),first=Math.max(1,Math.ceil(startPs/meta.stride))*meta.stride
    if(![startPs,endPs,every].every(Number.isSafeInteger)||startPs<0||endPs>meta.production||first>endPs||every<1||every>1000000)
      throw Error('Choose a production window containing a saved frame and a whole stride of at least 1.')
    if(!selected.length)throw Error('Select at least one replica.')
    const count=1+Math.floor((endPs-first)/(meta.stride*every)),n=count*selected.length
    $('Sample').textContent=count.toLocaleString()+' frames × '+selected.length+' · every '+(every*meta.stride).toLocaleString()+' ps · first '+first+' ps'
    const d=definition()
    const limit=Math.min(d.shape.length||d.pocket?2000:10000,Math.floor(150000/Math.max(1,d.features.length)))
    if(n>limit)throw Error('Up to '+limit.toLocaleString()+' samples with these measurements. Increase the stride or shorten the window.')
    return {id:meta.id,token:meta.token,runs:selected,startPs,endPs,every,definition:d}
  }
  function sync(){
    if($('Plan').hidden)return
    $('Sample').textContent=''
    $('Submit').disabled=true
    if(!meta)return
    $('VoxelCount').textContent=''
    try{
      const p=settings()
      const region=p.definition.pocket
      if(region){
        const count=pocketGridCount(region)
        $('VoxelCount').textContent=count.toLocaleString()+' points · '+display(count*region.grid**3)+' Å³'
      }
      $('Submit').disabled=false
      status('Local CPU · '+p.runs.length+' replica'+(p.runs.length===1?'':'s')+' · '+(region?'matched protein heavy atoms only.':'reads existing files in place.')+' No periodic wrapping.')
    }catch(e){status(e.message,true)}
  }
  function target(value=$('Target').value){
    const fields=keys.map(k=>option(labels[k],k))
    if($('Pocket').checked){
      if($('CenterMode').value==='atoms')fields.push(option('Pocket center','Center'))
      fields.push(option('Omit in comparison','Mask'))
    }
    for(const row of $('Features').children)fields.push(option('Feature '+row.dataset.id,'site'+row.dataset.id))
    $('Target').replaceChildren(...fields)
    $('Target').value=fields.some(f=>f.value===value)?value:'distance'
    highlight()
  }
  function highlight(){
    for(const input of $('Form').querySelectorAll('[data-map]'))input.classList.toggle('ftActive',input.dataset.map===$('Target').value)
  }
  function addSite(feature){
    const box=$('Features')
    if(box.children.length>=32)throw Error('This task already has 32 features.')
    const taken=new Set([...box.children].map(n=>+n.dataset.id))
    let id=feature?.id||1
    while(taken.has(id))id++
    const row=el('div','','ftLine ftFeature')
    row.dataset.id=id
    row.innerHTML='<b>#'+id+'</b><label>Name <input class="ftName" maxlength="40"></label><label class="ftGrow">Atoms <input data-map="site'+id+'" id="ftsite'+id+'" placeholder="1–32 atoms"></label>'+
      '<label>± Å <input type="number" step="any" min="0.01" max="30"></label><button class="outline" aria-label="Remove feature '+id+'">×</button>'
    row.querySelector('.ftName').value=feature?.type??'Center '+id
    row.querySelector('[data-map]').value=compact(feature?.atoms||[])
    row.querySelector('[type=number]').value=feature?.tolerance??1.5
    row.querySelector('button').onclick=()=>{row.remove();target();sync()}
    box.append(row)
    target('site'+id)
    if(!feature)$('site'+id).focus()
  }
  function fill(d){
    for(const k of keys)$(k).value=compact(d?.[k]||[])
    $('Cutoff').value=d?.cutoff??4
    const p=d?.pocket
    $('Pocket').checked=!!p
    $('CenterMode').value=p?.xyz.length?'xyz':'atoms'
    $('XYZ').value=p?.xyz.join(', ')||''
    $('Center').value=compact(p?.atoms||[])
    $('Mask').value=compact(p?.mask||[])
    $('Radius').value=p?.radius??5
    $('Grid').value=p?.grid??0.5
    $('Probe').value=p?.probe??0
    showPocket()
    $('Features').replaceChildren()
    for(const feature of d?.features||[])addSite(feature)
    target('distance')
    sync()
  }
  function addAtoms(ids){
    const input=$($('Target').value)
    const before=parseTrackAtoms(input.value.replaceAll('–','-'),meta.sites)
    const next=[...new Set([...before,...ids])]
    const limit=({distance:2,torsion:4,groupA:256,groupB:256,shape:256,fit:4096,Mask:256})[input.dataset.map]||32
    if(next.length>limit)throw Error('This field takes up to '+limit+' atoms. Choose a different field or use Clear field.')
    input.value=compact(next)
    sync()
  }
  function search(){
    const words=$('Search').value.toUpperCase().trim().split(/\s+/)
    const found=atoms.filter(a=>words.every(word=>a.search.includes(word)))
    offset=Math.min(offset,Math.max(0,found.length-1))
    $('Found').textContent=found.length?(offset+1)+'–'+Math.min(offset+60,found.length)+' of '+found.length.toLocaleString():'No matching atoms'
    $('Prev').disabled=!offset
    $('Next').disabled=offset+60>=found.length
    const items=document.createDocumentFragment()
    for(const a of found.slice(offset,offset+60)){
      const row=el('div','','ftAtom')
      const button=el('button'),res=el('button','Residue')
      button.append(el('span',a.id),el('span',a.label),el('b',a.name))
      button.title='Add atom '+a.id
      res.title='Add all mapped atoms of '+a.label
      res.setAttribute('aria-label',res.title)
      for(const [b,group] of [[button,[a.id]],[res,a.ids]])b.onclick=()=>{
        try{addAtoms(group)}catch(e){status(e.message,true)}
      }
      row.append(button,res)
      items.append(row)
    }
    $('Atoms').replaceChildren(items)
    $('Atoms').scrollTop=0
  }
  function quick(){
    const a=atoms.find(x=>x.name==='CA'&&x.ids.length>=4&&x.ids.length<=32)
    if(!a)throw Error('Choose atoms manually for this structure.')
    const byName=n=>a.ids.find(i=>atoms[i-1].name===n)
    const torsion=['N','CA','C','O'].map(byName)
    const pair=[byName('N')||a.id,byName('O')||a.ids.at(-1)]
    const side=a.ids.filter(i=>!['N','CA','C','O','OXT'].includes(atoms[i-1].name))
    const neighbor=atoms.find(x=>x.ri!==a.ri&&x.chain===a.chain)
    const fit=ca.length>=3&&ca.length<=4096?ca:a.ids
    fill({distance:pair,torsion:torsion.every(Boolean)?torsion:[],fit,shape:a.ids,
      groupA:neighbor?a.ids:[],groupB:neighbor?.ids||[],cutoff:4,
      features:[{id:1,type:a.label+(side.length?' side chain':' center'),atoms:side.length?side:a.ids,tolerance:1.5}]})
  }
  function showPocket(){
    const manual=$('CenterMode').value==='xyz'
    $('PocketFields').hidden=!$('Pocket').checked
    $('AtomCenter').hidden=manual
    $('ManualCenter').hidden=!manual
  }
  function enablePocket(){
    showPocket()
    const active=$('Pocket').checked
    if(active&&!$('fit').value.trim()&&ca.length>=3&&ca.length<=4096)$('fit').value=compact(ca)
    target(active?($('CenterMode').value==='xyz'?'Mask':'Center'):'distance')
    if(active)$('PocketFields').scrollIntoView({block:'nearest'})
    sync()
  }
  $('Pocket').onchange=$('CenterMode').onchange=enablePocket
  on('UseCenter',()=>{
    $('Pocket').checked=true
    $('CenterMode').value='atoms'
    $('Center').value=compact(payload.picked)
    enablePocket()
  })
  on('PocketExample',()=>{
    const side=atoms.find(a=>a.name==='CB')
    if(!side)throw Error('No mapped Cβ atom. Select a center manually.')
    const ids=side.ids.filter(i=>!['N','CA','C','O','OXT'].includes(atoms[i-1].name))
    $('Pocket').checked=true
    $('CenterMode').value='atoms'
    $('Mask').value=$('Center').value=compact(ids)
    enablePocket()
  })
  async function source(pref={}){
    const id=$('Source').value
    meta=null;atoms=[];ca=[];offset=0
    $('Search').value=''
    $('Runs').replaceChildren()
    $('Sample').textContent=''
    $('Picked').hidden=true
    $('UseCenter').hidden=true
    $('Info').textContent='Choose a completed dynamics task.'
    $('Submit').disabled=true
    $('Form').inert=true
    fill();search()
    if(!id)return status('No completed Designer dynamics found. Run dynamics in Scheduler or open an existing chart.')
    status('Checking trajectory and playback atom identities…')
    const data=await io.compute('playback',{id})
    if(data.id!==id||pref.token&&data.token!==pref.token)throw Error('The trajectory changed. Choose the current source and review the atom map.')
    const {source:model}=createSession(data),groups=new Map()
    atoms=model.atoms.map((atom,i)=>{
      const id=i+1,{name,ri}=atom,r=model.residues[ri]
      const label=[r.chain,r.name,r.number+(r.icode||'')].filter(v=>v!=='').join(' ')
      if(!groups.has(ri))groups.set(ri,[])
      groups.get(ri).push(id)
      if(name==='CA')ca.push(id)
      return {id,name,ri,chain:r.chain,label,ids:groups.get(ri),search:(id+' '+label+' '+name+' '+r.name+r.number).toUpperCase()}
    })
    let d=pref.definition
    if(d&&typeof d==='string')d=JSON.parse(d)
    if(d)validateTrackDefinition(d,data.sites)
    const ids=pref.runs==='all'?data.replicas:!pref.runs?(pref.replica?[pref.replica]:data.replicas):
      typeof pref.runs==='string'?pref.runs.split(',').map(Number):pref.runs.map(r=>r.replica??r)
    if(ids.some(n=>!data.replicas.includes(n)))throw Error('Some replicas are no longer available.')
    meta=data
    $('Info').textContent=meta.sites.toLocaleString()+' matched protein atoms · input r'+meta.revision+' · saved every '+meta.stride+' ps'
    $('Info').title=meta.digest
    for(const i of meta.replicas){
      const label=el('label'),input=el('input')
      input.type='checkbox';input.value=i;input.checked=ids.includes(i)
      label.append(input,String(i));$('Runs').append(label)
    }
    $('Start').value=pref.startPs??0
    $('End').value=+pref.endPs||meta.production
    $('Every').min=1
    $('Every').value=pref.every||Math.max(1,Math.ceil(meta.production/meta.stride*ids.length/2000))
    $('Picked').hidden=!(meta.id===payload.id&&meta.token===payload.token&&payload.picked?.length===2)
    $('UseCenter').hidden=!(meta.id===payload.id&&meta.token===payload.token&&payload.picked?.length)
    $('Form').inert=false
    search()
    if(!d&&!$('Picked').hidden)$('distance').value=compact(payload.picked)
    if(d)fill(d)
    sync()
  }
  async function sources(pref={}){
    mode(false)
    status('Finding completed Designer dynamics…')
    const options=await listDynamics(io),key=pref.parent||pref.id
    if(key&&!options.some(o=>o.id===key)){
      meta=null
      $('Source').replaceChildren()
      await source()
      throw Error('The original trajectory is unavailable. Choose Reload list to start a new measurement.')
    }
    $('Source').replaceChildren(...options.map(o=>option(o.name+' · '+o.id.slice(0,8),o.id)))
    if(key)$('Source').value=key
    await source(pref)
  }
  $('Form').addEventListener('focusin',e=>{
    const key=e.target.dataset.map
    if(key){$('Target').value=key;highlight()}
  })
  $('Target').onchange=highlight
  $('Search').oninput=()=>{offset=0;search()}
  $('Plan').oninput=e=>{if(e.target!==$('Search')&&e.target!==$('Source'))sync()}
  $('Source').onchange=()=>lock(()=>source())
  on('Prev',()=>{offset=Math.max(0,offset-60);search()})
  on('Next',()=>{offset+=60;search()})
  on('Example',quick)
  on('Reset',()=>fill())
  on('All',()=>{for(const x of $('Runs').querySelectorAll('input'))x.checked=true;sync()})
  on('Picked',()=>{$('distance').value=compact(payload.picked);sync()})
  on('Clear',()=>{$($('Target').value).value='';sync()})
  on('CA',()=>{
    if(ca.length<3||ca.length>4096)throw Error('Choose a subset of 3–4,096 fit atoms for this structure.')
    $('fit').value=compact(ca);sync()
  })
  on('Add',()=>{addSite();sync()})
  on('Reload',()=>lock(()=>sources()))
  on('Setup',()=>{if(!meta)lock(()=>sources(payload.params||payload));else{mode(false);sync()}})
  on('Submit',()=>lock(async()=>{
    const p=settings()
    if(draft){
      const {id,...fields}=p
      await draft({...fields,parent:id,runs:p.runs.join(','),definition:JSON.stringify(p.definition)})
      return dialog.close()
    }
    $('Close').disabled=queueing=true
    status('Sending this measurement to Scheduler…')
    try{
      const ticket=await submitted(request('submit',p),'local')
      if(!ticket?.id)throw Error('Check Scheduler before trying again. No task ID returned.')
      mode(true)
      await io.pane('refresh')
      await results(ticket.id)
    }finally{$('Close').disabled=queueing=false}
  }))
  function metrics(d){
    const choices=[]
    const add=(id,name,description)=>choices.push({id,name,description})
    if(d.pocket){
      const {radius,grid,probe,mask}=d.pocket
      const region='Fixed sphere of radius '+radius+' Å · grid '+grid+' Å · probe '+probe+' Å. '
      add('freeA3','Free space (Å³)',region+'Grid volume clear of the mapped protein atoms after alignment.')
      if(mask.length){
        const group=mask.length+' atom'+(mask.length===1?'':'s')
        add('maskedA3','Free space after omission (Å³)',region+'Free space after excluding '+group+' from the count. The alignment stays the same.')
        add('obstructionA3','Space gained by omission (Å³)',region+'Extra space exposed by excluding '+group+'. Overlaps with the remaining atoms still count as blocked.')
      }
    }
    if(d.distance.length)add('distance','Pair distance (Å)','Straight-line distance between atoms '+d.distance.join(' and ')+'.')
    if(d.torsion.length)add('torsion','Signed torsion (°)','Atom order '+d.torsion.join(' → ')+'. The plot breaks at the ±180° boundary. Means and deviations use circular statistics.')
    if(d.groupA.length){
      add('closest','Nearest separation (Å)','Closest pair across the two atom groups. Cutoff '+d.cutoff+' Å.')
      add('contact','Contact','1 when the nearest pair is within '+d.cutoff+' Å, 0 otherwise. The mean is the fraction in contact.')
    }
    if(d.shape.length){
      add('shape','Shape overlap (0–1)','Volume Tanimoto on fitted atoms. A value of 1 means full overlap with the submitted shape.')
      add('rmsd','Shape RMSD (Å)','Root mean square displacement of the shape atoms after the selected fit to the input.')
    }
    if(d.features.length)add('matched','Matched centers','Number of the '+d.features.length+' mapped centers within their own tolerances after fitting.')
    for(const f of d.features){
      add('feature:'+f.id,'#'+f.id+' '+f.type+' · displacement (Å)','Distance of the fitted center from its input position. Tolerance '+f.tolerance+' Å.')
      add('hit:'+f.id,'#'+f.id+' '+f.type+' · match','1 within '+f.tolerance+' Å of the input center, 0 outside. The mean is the fraction matched.')
    }
    return choices
  }
  function mapping(r){
    const box=$('Mapping'),d=r.definition
    box.replaceChildren(el('p','Input '+r.digest+' · r'+r.revision+' · task '+r.parent),
      el('p','Production '+r.startPs+'–'+r.endPs+' ps of '+r.production+' ps. Every '+r.every+' saved frame(s) at '+r.stride+' ps per frame. Equilibration '+r.eq+' ps excluded.'))
    if(r.preparation)box.append(el('div','Preparation · '+r.preparation))
    for(const k of keys)if(d[k].length)box.append(el('div',labels[k]+' · '+compact(d[k])))
    if(d.pocket){
      const p=d.pocket,m=r.pocket
      box.append(el('div','Sphere center ('+m.center.map(display).join(', ')+') Å · '+(p.atoms.length?'input centroid of atoms '+compact(p.atoms):'input XYZ')),
        el('div','Radius '+p.radius+' Å · spacing '+p.grid+' Å · probe '+p.probe+' Å · '+m.voxels.toLocaleString()+' grid points × '+display(m.voxelA3)+' Å³'),
        el('div','Exclusion uses all '+m.sites.toLocaleString()+' matched protein heavy atoms. Radii (Å) · '+Object.entries(m.radii).map(([k,v])=>k+' '+v).join(', ')))
      if(p.mask.length)box.append(el('div','Omitted in comparison · '+compact(p.mask)))
    }
    for(const f of d.features)box.append(el('div','#'+f.id+' '+f.type+' · '+compact(f.atoms)+' · '+f.tolerance+' Å'))
    const table=el('table'),head=table.createTHead().insertRow()
    for(const name of ['Playback','Prepared','Chain','Residue','Atom','Element'])head.append(el('th',name))
    const body=table.createTBody()
    for(const a of r.atoms){
      const row=body.insertRow()
      for(const v of [a.id,a.prepared,a.chain||'—',a.residue+' '+a.position,a.name,a.element])row.insertCell().textContent=v
    }
    box.append(table)
  }
  function currentRun(){return report.runs.find(r=>r.replica===+$('Replica').value)}
  function cursor(){
    const run=currentRun(),i=+$('Cursor').value,row=run.frames[i],v=trackValue(row,$('Metric').value)
    const unit=$('Metric').selectedOptions[0].text.match(/\((Å³|Å|°)\)$/)?.[1]
    for(const b of $('Volumes').children){
      const value=trackValue(row,b.dataset.metric)
      b.lastElementChild.textContent=value==null?'Unavailable':display(value)+' Å³'
    }
    $('Value').textContent=row.timePs+' ps · frame '+(row.index+1)+' · '+(v==null?'Unavailable':display(v)+(unit?' '+unit:''))
    $('Cursor').setAttribute('aria-valuetext',$('Value').textContent)
    $('Issue').textContent=row.issues.join(' ')||(row.status==='ok'?'Click a point to open its coordinates, or move the slider and press Open frame.':row.status)
    $('Jump').disabled=!['ok','partial'].includes(row.status)
    const svg=$('Plot').querySelector('svg')
    if(svg){
      const x=svg.xAt(i),mark=svg.querySelector('circle.ftMark')
      svg.querySelector('.ftHair').setAttribute('x1',x)
      svg.querySelector('.ftHair').setAttribute('x2',x)
      mark.setAttribute('visibility',v==null?'hidden':'visible')
      mark.setAttribute('cx',x);mark.setAttribute('cy',svg.yAt(v??0))
    }
  }
  function jump(){
    const run=currentRun(),row=run.frames[+$('Cursor').value]
    if($('Jump').disabled||!playback)return
    const d=report.definition,metric=$('Metric').value,feature=d.features.find(f=>metric.endsWith(':'+f.id))
    const pocket=Object.hasOwn(pocketMetrics,metric)?{center:report.pocket.center,radius:d.pocket.radius,
      value:trackValue(row,metric),omitted:d.pocket.mask.length}:null
    const atoms=pocket?(pocket.omitted?d.pocket.mask:d.pocket.atoms):feature?feature.atoms:metric==='matched'?[...new Set(d.features.flatMap(f=>f.atoms))]:
      ['closest','contact'].includes(metric)?[...d.groupA,...d.groupB]:metric==='rmsd'?d.shape:d[metric]
    const fitIds=d.shape.length||d.features.length||d.pocket?d.fit:[]
    const label=$('Metric').selectedOptions[0].text
    dialog.close()
    playback.open(report.parent,null,{token:report.token,digest:report.digest,replica:run.replica,atoms,metric,fitIds,label,
      index:row.index,timePs:row.timePs,blocks:run.blocks,track:report.id,pocket})
  }
  function plot(){
    if(!report||!dialog.open||$('Review').hidden||$('Report').hidden)return
    const metric=$('Metric').value,run=currentRun(),frames=run.frames
    const active=frames.map(row=>trackValue(row,metric))
    const values=report.runs.flatMap(r=>r.frames.map(row=>trackValue(row,metric))).filter(Number.isFinite)
    const binary=metric==='contact'||metric.startsWith('hit:')
    let lo=Math.min(...values),hi=Math.max(...values)
    if(metric==='torsion'){lo=-180;hi=180}
    else if(binary||metric==='shape'||!values.length){lo=0;hi=1}
    else if(metric==='matched'){lo=0;hi=report.definition.features.length}
    else{
      const pad=Math.max(.001,(hi-lo)*.1,hi===lo?Math.abs(hi)*.05:0)
      lo=Math.max(0,lo-pad);hi+=pad
    }
    const box=$('Plot'),w=Math.max(285,box.clientWidth),h=238,left=78,width=w-left-31,bottom=h-40
    const x=i=>frames.length===1?left+width/2:left+i*width/(frames.length-1)
    const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-19)
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('viewBox','0 0 '+w+' '+h)
    svg.setAttribute('role','img')
    svg.setAttribute('aria-label',$('Metric').selectedOptions[0].text+' by production time. Replica '+run.replica+' highlighted.')
    svg.xAt=x;svg.yAt=y
    function draw(name,attrs,text=''){
      const n=document.createElementNS(svg.namespaceURI,name)
      for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v)
      n.textContent=text
      svg.append(n)
    }
    const ticks=binary?1:metric==='matched'?Math.min(4,hi):4
    for(let i=0;i<=ticks;i++){
      const v=lo+(hi-lo)*i/ticks
      draw('line',{x1:left-6,x2:w-22,y1:y(v),y2:y(v),stroke:'#dfe7eb'})
      draw('text',{x:left-12,y:y(v)+4,'text-anchor':'end'},display(v))
    }
    const count=Math.min(frames.length,Math.max(2,Math.floor(width/85)))
    for(let i=0;i<count;i++){
      const k=Math.round((frames.length-1)*i/Math.max(1,count-1))
      draw('text',{x:x(k),y:bottom+17,'text-anchor':'middle'},frames[k].timePs)
    }
    draw('text',{x:left+width/2,y:h-3,'text-anchor':'middle'},'Production time (ps)')
    for(const r of [...report.runs.filter(r=>r!==run),run]){
      const data=r===run?active:r.frames.map(row=>trackValue(row,metric))
      let path='',dots=''
      data.forEach((v,i)=>{
        if(v==null)return
        const prev=data[i-1]
        const broken=prev==null||metric==='torsion'&&Math.abs(prev-v)>180
        const px=x(i).toFixed(2),py=y(v).toFixed(2)
        path+=broken?'M'+px+' '+py:binary?'H'+px+'V'+py:'L'+px+' '+py
        if(data.length<=80||broken||data[i+1]==null)dots+='M'+px+' '+py+'h0.01'
      })
      const color=r===run?'#007366':'#bacad3'
      draw('path',{d:path,stroke:color,'stroke-width':r===run?2:1.3,fill:'none'})
      draw('path',{d:dots,stroke:color,'stroke-width':r===run?5:3,'stroke-linecap':'round',fill:'none'})
    }
    draw('line',{class:'ftHair',y1:10,y2:bottom+3,stroke:'#9a541b','stroke-dasharray':'4 3'})
    draw('circle',{class:'ftMark',r:5,fill:'#bf5c0e',stroke:'white','stroke-width':1.3})
    svg.onclick=e=>{
      const rect=svg.getBoundingClientRect(),px=(e.clientX-rect.left)*w/rect.width
      if(px<left-10||px>left+width+10||e.clientY-rect.top>rect.height*bottom/h+8)return
      const pos=Math.max(0,Math.min(frames.length-1,Math.round((px-left)*(frames.length-1)/width)))
      const py=(e.clientY-rect.top)*h/rect.height
      // Pick the closest series as well as time. Overlapping traces favor the active replica.
      let chosen=run,dist=12
      for(const r of [run,...report.runs]){
        const v=trackValue(r.frames[pos],metric)
        if(v!=null&&Math.abs(y(v)-py)<dist){chosen=r;dist=Math.abs(y(v)-py)}
      }
      $('Cursor').value=pos
      if(chosen!==run){$('Replica').value=chosen.replica;render()}else cursor()
      if(dist<12&&!$('Jump').disabled)jump()
    }
    box.replaceChildren(svg)
    cursor()
  }
  function render(){
    const metric=$('Metric').value
    $('Explanation').textContent=metrics(report.definition).find(m=>m.id===metric).description
    const summary=trackSummary(report,metric)
    const table=el('table'),head=table.createTHead().insertRow()
    for(const v of ['Run','Valid','Mean','SD'])head.append(el('th',v))
    const body=table.createTBody()
    for(const s of summary){
      const row=body.insertRow(),b=el('button',s.replica,'outline')
      b.setAttribute('aria-label','Highlight replica '+s.replica)
      b.setAttribute('aria-pressed',String(s.replica===+$('Replica').value))
      b.onclick=()=>{$('Replica').value=s.replica;render()}
      row.insertCell().append(b)
      for(const v of [s.n+' / '+s.total,display(s.mean),display(s.sd)])row.insertCell().textContent=v
    }
    $('Stats').replaceChildren(table)
    $('Notes').textContent='Teal shows the selected replica. Gray shows the others. Gaps stay empty and are excluded from statistics. SD measures variation across frames.'
    const pair=report.definition.pocket?.mask.length
    $('Volumes').hidden=!pair
    $('Volumes').replaceChildren()
    if(pair)for(const [id,name] of Object.entries(pocketMetrics)){
      const button=el('button','','outline')
      button.dataset.metric=id
      button.append(el('span',name),el('b'))
      button.setAttribute('aria-pressed',String(id===metric))
      button.onclick=()=>{
        $('Metric').value=id
        render()
        $('Volumes').querySelector('[data-metric="'+id+'"]').focus({preventScroll:true})
      }
      $('Volumes').append(button)
    }
    if(Object.hasOwn(pocketMetrics,metric))$('Notes').append(el('p','The sphere can include space outside the pocket. These counts do not establish a path for a ligand or predict binding.'))
    $('Cursor').max=currentRun().frames.length-1
    plot()
  }
  function review(r){
    report=r
    $('Report').hidden=$('CSV').hidden=$('JSON').hidden=$('Reuse').disabled=false
    $('Origin').textContent=r.startPs+'–'+r.endPs+' ps · every '+r.stride*r.every+' ps'
    $('Preparation').hidden=!r.preparation
    $('Preparation').title='Open the original preparation in Scheduler · '+(r.preparation||'')
    $('Dynamics').title='Open the original dynamics task in Scheduler · '+r.parent
    $('Helicity').hidden=!act
    $('Metric').replaceChildren(...metrics(r.definition).map(m=>option(m.name,m.id)))
    $('Replica').replaceChildren(...r.runs.map(run=>option(run.replica,run.replica)))
    const restore=r.id===payload.job
    if(restore&&metrics(r.definition).some(m=>m.id===payload.metric))$('Metric').value=payload.metric
    if(restore&&r.runs.some(run=>run.replica===payload.replica))$('Replica').value=payload.replica
    $('Cursor').max=currentRun().frames.length-1
    $('Cursor').value=restore?Math.max(0,currentRun().frames.findIndex(row=>row.timePs===payload.timePs)):0
    $('Provenance').open=false
    $('Mapping').replaceChildren()
    $('Warnings').replaceChildren(...r.warnings.map(w=>el('p',w,w.startsWith('Replica ')?'ftBad':'')))
    const missing=r.runs.flatMap(r=>r.frames).filter(f=>f.status!=='ok').length
    status(r.name+' · input r'+r.revision+' · '+r.atoms.length+' mapped atoms · '+missing+' incomplete frames · geometric measurements only.')
    render()
  }
  let timer
  async function results(id){
    clearTimeout(timer)
    report=null
    mode(true)
    $('Report').hidden=$('Reuse').disabled=true
    status('Reading Scheduler history…')
    jobs=await request('list')
    if(!dialog.open)return
    $('Jobs').replaceChildren(...jobs.map(j=>option(j.name+' · '+j.state+' · '+j.id.slice(0,8),j.id)))
    if(id)$('Jobs').value=id
    const job=jobs.find(j=>j.id===$('Jobs').value)
    if(!job)return status(id?'This tracking task is no longer available.':'No tracking tasks yet. Choose Measurements to create one.')
    if(job.state==='Complete'){
      status('Checking the saved atom map and sampling times…')
      const r=validateTrack(await request('result',{id:job.id}))
      if(r.id!==job.id||r.parent!==job.parent)throw Error('This report belongs to another trajectory.')
      if(dialog.open)review(r)
    }else{
      status(job.state+' · '+Math.round(job.progress||0)+'% · '+(job.message||'Open Scheduler for progress and controls.'),job.state==='Failed')
      if(['Queued','Starting','Running','Finishing'].includes(job.state))timer=setTimeout(()=>{
        if(dialog.open&&!$('Review').hidden&&$('Jobs').value===job.id)lock(()=>results(job.id))
      },3800)
    }
  }
  on('Jump',jump)
  on('Results',()=>lock(()=>results($('Jobs').value)))
  on('Refresh',()=>lock(()=>results($('Jobs').value)))
  on('Reuse',()=>lock(()=>sources(report)))
  for(const [key,field] of [['Preparation','preparation'],['Dynamics','parent']])on(key,()=>lock(async()=>{
    if(!report?.[field])return
    await io.pane('show',{id:report[field]})
    dialog.close()
  }))
  on('Helicity',()=>lock(async()=>{
    const {parent:id,token,runs,startPs,endPs,every}=report
    dialog.close()
    await act('motionStudio',{tab:'helicity',id,token,runs:runs.map(r=>r.replica),startPs,endPs,every})
  }))
  $('Jobs').onchange=()=>lock(()=>results($('Jobs').value))
  $('Metric').onchange=$('Replica').onchange=render
  $('Provenance').ontoggle=()=>{if($('Provenance').open&&report)mapping(report)}
  $('Cursor').oninput=cursor
  for(const ext of ['csv','json'])on(ext.toUpperCase(),()=>lock(async()=>{
    const data=ext==='csv'?trackCSV(report):JSON.stringify(report,null,2)
    const out=await io.write(ext,'Trajectory '+report.id.slice(0,8),data,null)
    status(out?'Saved '+out.name:'Save canceled.')
  }))
  on('Scheduler',()=>lock(async()=>{
    const id=$('Review').hidden?meta?.id:$('Jobs').value
    await io.pane('show',id?{id}:{})
    dialog.close()
  }))
  $('Close').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(queueing)e.preventDefault()}
  const observer=new ResizeObserver(plot)
  observer.observe($('Plot'))
  dialog.onclose=()=>{observer.disconnect();clearTimeout(timer);dialog.remove()}
  if(draft){
    $('Results').hidden=$('Scheduler').hidden=true
    $('Submit').textContent='Use settings'
    $('Submit').removeAttribute('data-agent-job')
  }
  document.body.append(dialog)
  dialog.showModal()
  lock(()=>payload.job?results(payload.job):sources(payload.params||payload))
  return dialog
}
