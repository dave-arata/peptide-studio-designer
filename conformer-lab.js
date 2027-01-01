import {importSeries} from './series-model.js'
import {showConformers} from './conformer-view.js'
import {submitted} from './agent-effects.js'

const kind='prepare_conformers'
const el=(tag,...children)=>{const n=document.createElement(tag);n.append(...children);return n}
const example='CCOC(=O)c1ccccc1 Ethyl benzoate\nCC(=O)Oc1ccccc1C(=O)O Aspirin\nC1CCCCC1 Cyclohexane'
export function reviewedRecords(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>16)throw Error('Choose 1 to 16 source molecules.')
  return rows.map((r,i)=>{
    const text=r.text||r.sdf||r.smiles
    if(typeof text!=='string'||!text.trim()||new TextEncoder().encode(text).length>64000)throw Error('Check record '+(i+1)+'. Each structure needs 1 to 64,000 bytes.')
    const name=String(r.name||r.id||'Molecule '+(i+1)).replace(/\s+/g,' ').trim().slice(0,100)
    return {name,text}
  })
}
export function planCount(states,settings){
  const selected=states.filter(v=>v.selected)
  const minimize=settings.mode==='Minimize supplied'
  const n=selected.length*(minimize?1:settings.count)
  const fail=reason=>({n,error:reason})
  if(!n)return fail('Check a state before scheduling.')
  if(!Number.isInteger(n)||n>128)return fail('Choose at most 128 candidate shapes in total.')
  if((minimize||settings.fixed.trim())&&selected.some(v=>v.kind!=='input'||!v.has3D))
    return fail('For fixed atoms or supplied minimization, select original 3D states only.')
  if((settings.fixed.trim()||settings.restraints.trim())&&new Set(selected.map(v=>v.record)).size>1)
    return fail('Apply atom-specific restraints to one source molecule at a time.')
  if(settings.force==='None'&&(minimize||settings.restraints.trim()))return fail('Choose a force field to minimize or apply restraints.')
  return {n,selected:selected.map(x=>x.id)}
}
const number=(id,name,min,max,value,step=1)=>'<label>'+name+'<input id="cl'+id+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"></label>'
const markup='<header><h2 id="clTitle">Conformer lab</h2><button id="clSetup">Prepare</button><button id="clResults">Results</button><span id="clVersion"></span><button id="clClose">Done</button></header>'+
  '<section id="clPrepare"><aside><h3>1 · Choose molecules</h3><div class="clLine"><button id="clProject">Workspace</button><button id="clFile">Open file…</button><button id="clExample">Example</button></div>'+
  '<div id="clSources"></div><label>Paste SMILES or a MOL block<textarea id="clPaste" rows="3" maxlength="1050000" spellcheck="false" placeholder="One SMILES per line. Optional name after a space."></textarea></label>'+
  '<button id="clUse">Use pasted records</button><small>Choose up to 16 molecules. Each needs 2–96 heavy atoms and verified bonds. Input files stay unchanged.</small>'+
  '<h3>2 · Check chemical states</h3><div class="clLine">'+number('Limit','States per input',1,8,5)+'</div>'+
  '<label class="clCheck"><input id="clProtons" type="checkbox" checked>Protonation rules</label><label class="clCheck"><input id="clTautomers" type="checkbox" checked>RDKit tautomers</label>'+
  '<button id="clReview" class="primary">Review states</button><small>Includes the input. This does not estimate pH or state populations.</small></aside>'+
  '<section id="clChem"><div class="clLine"><h3>State selection</h3><button id="clOriginal">Originals</button><button id="clAll">All</button><button id="clNone">None</button></div>'+
  '<div id="clStates"></div><div id="clDetail"></div></section>'+
  '<aside id="clSettings"><h3>3 · Prepare shapes</h3><label>Starting geometry<select id="clMode"><option>Generate</option><option>Minimize supplied</option></select></label>'+
  '<div id="clEmbed"><label>Embedding method<select id="clMethod"><option>ETKDGv3</option><option>ETKDGv2</option><option>srETKDGv3</option><option>Distance geometry</option></select></label>'+
  '<div class="clGrid">'+number('Count','Shapes / state',1,32,8)+number('Attempts','Tries / shape',1,500,50)+number('Seed','First seed',0,2147483647,42)+
  number('Prune','Prune below Å',0,5,0.5,'any')+'</div><label class="clCheck"><input id="clSmall" type="checkbox">Small-ring torsions</label>'+
  '<label class="clCheck"><input id="clMacro" type="checkbox" checked>Macrocycle terms</label><label class="clCheck"><input id="clChiral" type="checkbox" checked>Enforce chirality on embedding</label>'+
  '<small>Pruning compares fitted heavy atoms before optimization. Each candidate advances the seed by one.</small></div>'+
  '<div class="clGrid"><label>Force field<select id="clForce"><option>MMFF94s</option><option>MMFF94</option><option>UFF</option><option>None</option></select></label>'+
  number('Steps','Max steps',1,2000,200)+'</div><div id="clClustering">'+number('Cluster','Group final shapes within Å',.1,5,1,'any')+'</div>'+
  '<details><summary>Fixed atoms and restraints</summary><label>Fixed heavy atoms (3D input)<input id="clFixed" placeholder="1,2,3" maxlength="1024"></label>'+
  '<label>Restraints, one per line<textarea id="clRestraints" rows="4" maxlength="8192" spellcheck="false" placeholder="distance 1 3 2.0 3.0 100"></textarea></label>'+
  '<small>Use the atom numbers in the drawing. After the atoms enter the lower and upper limits in Å or degrees, then the strength. Position uses a maximum displacement from the starting shape.</small>'+
  '<pre>distance 1 3 2 3 100\nangle 1 2 3 95 115 10\ntorsion 1 2 3 4 -60 -45 5\nposition 1 0.25 100</pre></details>'+
  '<small>The selected force field must support every atom. A failed calculation stays visible in the report.</small></aside></section>'+
  '<section id="clHistory" hidden><div class="clLine"><label>Scheduler task<select id="clJobs"></select></label><button id="clRefresh">Refresh</button><button id="clScheduler">Show in Scheduler</button></div>'+
  '<div id="clBody"></div></section><footer><span id="clStatus" role="status"></span><strong id="clSize"></strong>'+
  '<button id="clSubmit" data-agent-job="new" class="primary">Queue on local CPU</button></footer>'

export function openConformerLab({io,records=[],initial=[],job,save,open,notify,draft}){
  if(!document.querySelector('link[href$="conformer-lab.css"]')){
    const link=el('link')
    link.rel='stylesheet';link.href=new URL('./conformer-lab.css',import.meta.url).href
    document.head.append(link)
  }
  const dialog=el('dialog')
  dialog.id='conformerLab'
  dialog.setAttribute('aria-labelledby','clTitle')
  dialog.innerHTML=markup
  const $=id=>dialog.querySelector('#cl'+id)
  if(draft){
    $('Submit').textContent='Use these settings'
    delete $('Submit').dataset.agentJob
    $('Setup').hidden=$('Results').hidden=true
    $('File').hidden=!io.open
  }
  const chem=(op,params)=>io.compute('request',{action:'chemistry',op,params})
  const history=params=>io.compute('request',{action:'evaluation',kind,...params})
  let items=[],input,review,states=[],viewer,busy=false,held=false,epoch=0
  const status=(msg,warn=false)=>{$('Status').textContent=msg;$('Status').classList.toggle('clError',warn)}
  function fields(){
    const get=id=>$(id).value,number=id=>$(id).valueAsNumber,checked=id=>$(id).checked
    const method=get('Method'),right=method!=='Distance geometry'
    return {mode:get('Mode'),method,count:number('Count'),seed:number('Seed'),attempts:number('Attempts'),
      prune:number('Prune'),cluster:number('Cluster'),smallRing:right&&(method==='srETKDGv3'||checked('Small')),
      macrocycle:right&&checked('Macro'),chirality:checked('Chiral'),force:get('Force'),steps:number('Steps'),
      fixed:get('Fixed').trim(),restraints:get('Restraints').trim()}
  }
  function sync(){
    const settings=fields(),min=settings.mode==='Minimize supplied',distance=settings.method==='Distance geometry'
    $('Embed').hidden=$('Clustering').hidden=min
    $('Embed').querySelectorAll('input[type=number]').forEach(n=>n.disabled=min)
    $('Cluster').disabled=min
    $('Small').disabled=distance||settings.method==='srETKDGv3'
    $('Macro').disabled=distance
    $('Steps').disabled=settings.force==='None'
    const plan=planCount(states,settings)
    const selected=items.filter(r=>r.selected).length
    $('Review').disabled=busy||selected<1||selected>16
    $('Review').textContent='Review states · '+selected
    for(const k of ['Original','All','None'])$(k).disabled=!review||!states.length
    $('Size').textContent=review&&plan.n?plan.n+' candidate'+(plan.n===1?'':'s'):''
    $('Submit').disabled=busy||!review||!!plan.error||states.some(s=>s.selected&&s.record==null)
    $('Submit').title=plan.error||'Run the reviewed states with these settings'
    if(!busy&&review&&$('History').hidden)status(plan.error||'Review the selected states and settings. No source structures will be changed.',!!plan.error)
  }
  function clear(){
    epoch++;review=input=null;states=[]
    $('Version').textContent=''
    $('States').replaceChildren(el('p','Review the selected molecules to see their charge, stereochemistry and atom numbering.'))
    $('Detail').replaceChildren()
    status('Select a workspace ligand, open a file or try the example.')
    sync()
  }
  function list(rows,all){
    items=rows.map((r,i)=>({...r,selected:all?i<16:i===0}))
    $('Sources').replaceChildren(...items.map((r,i)=>{
      const c=el('input');c.type='checkbox';c.checked=r.selected
      c.onchange=()=>{r.selected=c.checked;clear()}
      const l=el('label',c,(i+1)+' · '+(r.name||r.id||'Molecule'))
      l.className='clCheck';l.title=r.source||r.name||''
      return l
    }))
    clear()
    if(items.length>16)status('Check up to 16 molecules. Only checked items will be reviewed.')
  }
  function selectState(s){
    for(const x of states)x.link.setAttribute('aria-pressed',String(x===s))
    const img=el('img')
    img.alt='Heavy-atom numbers for '+s.smiles
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s.svg)
    const stereo=s.stereo.map(v=>v.type+' '+v.at+' · '+v.assignment+(v.assignment==='Specified'?' · '+v.descriptor:''))
    const title=el('strong',s.name+' · '+s.kind)
    $('Detail').replaceChildren(title,img,el('code',s.smiles),el('p',s.reason),
      el('small',stereo.join(' / ')||'No potential stereo sites reported.'),
      el('small','Drawing → source atom numbers · '+s.atomMap.map((v,i)=>i+1+'→'+v).join('  ')),
      ...s.warnings.map(w=>el('p',w)))
  }
  function showReview(data){
    review=data;states=[]
    $('Version').textContent='RDKit '+data.rdkit
    const elements=[]
    for(const r of data.records){
      elements.push(el('h4',r.index+' · '+r.name+(r.has3D?' · 3D source':'')))
      if(r.error)elements.push(el('p',r.error))
      for(const v of r.states){
        const c=el('input')
        c.type='checkbox';c.checked=v.kind==='input'
        c.setAttribute('aria-label','Choose '+r.name+' state '+v.id)
        const link=el('button',v.id+' · '+v.kind+' · charge '+(v.charge>0?'+':'')+v.charge)
        const s={...v,name:r.name,record:r.index,has3D:r.has3D,selected:c.checked,link,c}
        link.onclick=()=>selectState(s)
        c.onchange=()=>{s.selected=c.checked;selectState(s);sync()}
        const line=el('div',c,link);line.className='clLine'
        elements.push(line)
        states.push(s)
      }
    }
    $('States').replaceChildren(...elements)
    $('Detail').replaceChildren()
    if(states.length)selectState(states[0])
    sync()
  }
  function mode(results){
    $('Setup').setAttribute('aria-pressed',String(!results));$('Results').setAttribute('aria-pressed',String(results))
    $('Prepare').hidden=$('Submit').hidden=$('Size').hidden=results
    $('History').hidden=!results
    status('')
  }
  function connect(id,action){
    $(id).onclick=async()=>{
      if(busy)return
      try{await action()}catch(e){status(e.message,true)}
    }
  }
  async function lock(fn,submitting=false){
    if(busy)return
    const active=[...dialog.querySelectorAll(':enabled')].filter(n=>submitting||n!==$('Close'))
    busy=true;held=submitting
    active.forEach(n=>n.disabled=true)
    try{return await fn()}
    finally{
      busy=held=false
      active.forEach(n=>n.disabled=false)
      sync()
    }
  }
  async function loadResult(){
    viewer?.destroy();viewer=null
    const id=$('Jobs').value
    const token=++epoch
    $('Body').replaceChildren()
    $('Scheduler').disabled=!id
    const state=$('Jobs').selectedOptions[0]?.dataset.state
    if(!id||state!=='Complete'){
      const msg=id?'Current state · '+state+'. Follow this task in Scheduler.':'No conformer jobs yet. Choose Prepare to set up the first one.'
      $('Body').append(el('p',msg))
      status(msg)
      return
    }
    status('Verifying the completed report…')
    const result=await history({id})
    if(token!==epoch||!dialog.open)return
    if(result.id!==id||result.report?.version!=='ps-conformers/1')throw Error('Reopen this report from its original queue.')
    viewer=showConformers({host:$('Body'),report:result.report,save,io,open:(text,name)=>{
      dialog.close()
      return open(text,name)
    }})
    const settings=result.report.settings
    const setup=el('details',el('summary','Original task settings and checksums'),el('pre',JSON.stringify({settings,rdkit:result.report.rdkit,
      source:result.report.source,plan:result.report.plan,report:result.sha256},null,2)))
    $('Body').append(setup)
    status(result.report.shapes+' shapes saved · '+settings.mode+' · '+settings.force+' · RDKit '+result.report.rdkit)
  }
  async function results(id){
    mode(true);viewer?.destroy();viewer=null
    $('Body').replaceChildren();$('Jobs').replaceChildren()
    const token=++epoch
    status('Reading Scheduler history…')
    const data=await history({})
    if(!dialog.open||token!==epoch)return
    for(const item of data.jobs){
      const option=new Option(item.state+' · '+item.name+' · '+item.id.slice(0,8),item.id)
      option.dataset.state=item.state
      $('Jobs').add(option)
    }
    if(id&&!data.jobs.some(j=>j.id===id))throw Error('That task is outside the recent history. Check its Scheduler output.')
    if(id)$('Jobs').value=id
    await loadResult()
  }
  connect('Project',()=>list(records,false))
  $('Project').disabled=!records.length
  connect('Example',()=>list(importSeries({text:example,name:'Example.smi'}),true))
  connect('File',async()=>{
    const file=await io.open('series')
    if(file)list(importSeries({...file,name:file.name+file.ext}),true)
  })
  connect('Use',()=>list(importSeries({text:$('Paste').value,name:'Pasted'}),true))
  for(const key of ['Protons','Tautomers','Limit'])$(key).oninput=clear
  $('Settings').oninput=()=>{
    const method=$('Method').value
    if(method==='srETKDGv3')$('Small').checked=true
    if(method==='Distance geometry')$('Small').checked=$('Macro').checked=false
    sync()
  }
  connect('Review',async()=>{
    if(!$('Limit').reportValidity())return
    clear()
    input={records:reviewedRecords(items.filter(r=>r.selected)),limit:$('Limit').valueAsNumber,
      protonation:$('Protons').checked,tautomers:$('Tautomers').checked}
    status('Checking ligand graphs locally…')
    const token=epoch
    const result=await lock(()=>chem('conformerReview',{input}))
    if(token===epoch&&dialog.open)showReview(result)
  })
  for(const key of ['Original','All','None'])connect(key,()=>{
    for(const v of states)v.c.checked=v.selected=key==='All'||key==='Original'&&v.kind==='input'
    sync()
  })
  connect('Submit',async()=>{
    for(const field of $('Settings').querySelectorAll('input[type=number]'))if(!field.reportValidity())return
    const settings=fields()
    if(settings.mode==='Minimize supplied')Object.assign(settings,{count:1,prune:0,attempts:50,seed:42,cluster:1})
    if(settings.force==='None')settings.steps=200
    const plan=planCount(states,settings)
    if(!review||plan.error)throw Error(plan.error||'Review states first.')
    status('Verifying the state selection and settings…')
    const id=await lock(async()=>{
      const params=await chem('conformerStage',{input,sha256:review.sha256,settings,selected:plan.selected})
      if(!params?.plan_file||!/^[a-f0-9]{64}$/.test(params.plan_sha))throw Error('The reviewed input could not be verified.')
      if(draft){await draft(params);dialog.close();return null}
      const receipt=await submitted(io.compute('request',{action:'submit',kind,params,receipt:true,target:'local',
        name:'Conformers · '+plan.selected.length+' states · '+settings.force}),'local')
      if(!receipt?.id)throw Error('No task ID returned. Check Scheduler before trying again.')
      return receipt.id
    },true)
    if(!dialog.open||draft)return
    mode(true)
    await io.pane('refresh')
    await results(id)
  })
  connect('Setup',()=>{epoch++;mode(false);sync()})
  connect('Results',()=>results($('Jobs').value))
  connect('Refresh',()=>results($('Jobs').value))
  $('Jobs').onchange=()=>loadResult().catch(e=>status(e.message,true))
  connect('Scheduler',async()=>{
    const id=$('Jobs').value
    await io.pane('show',id?{id}:{})
    dialog.close()
  })
  $('Close').onclick=()=>{if(!held)dialog.close()}
  dialog.oncancel=e=>{if(held)e.preventDefault()}
  dialog.onclose=()=>{epoch++;viewer?.destroy();dialog.remove()}
  document.body.append(dialog);dialog.showModal()
  mode(false)
  list(initial.length?initial:records,initial.length>0)
  if(job)results(job).catch(e=>status(e.message,true))
  return dialog
}
