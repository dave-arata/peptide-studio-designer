import {changedElsewhere,comparisonExample,describeLink,linkFor,recoverDraft,safeImport} from './campaign-drafts.js'
import {defaultDirectTask} from './complex-inputs.js'
import {hashText} from './observation-link.js'
import {openTask} from './task-editor.js'
import {addTask,blank,cpuValidation,gates,conditions,readPlan,references,totals} from './campaign-plan.js'
import {changedStages,sourceTrail,splitFields,splitPlan} from './campaign-flow.js'
import {campaignPortable} from './campaign-portable.js'
import {renderCampaignMonitor} from './campaign-monitor.js'
import {offlineRoot,offlineCatalog,previewOffline} from './campaign-offline.js'

function el(tag,text='',cls=''){
  const n=document.createElement(tag)
  if(text)n.textContent=text
  if(cls)n.className=cls
  return n
}
function box(cls,...nodes){
  const n=el('div','',cls)
  n.append(...nodes)
  return n
}
const note=text=>el('p',text,'cpNote')
const line=(...nodes)=>box('cpLine',...nodes)
const label=(title,input)=>{const l=el('label',title,'cpField');l.append(input);return l}
const format=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:4})
const amounts=(h,m)=>format(h)+' h · '+format(m)+' MB'
function select(id,entries,value,action){
  const s=el('select')
  s.id=id
  for(const [key,title] of entries)s.add(new Option(title,key))
  s.value=value
  s.onchange=()=>action(s.value)
  return s
}
function check(id,title,checked,action){
  const l=el('label','','cpCheck')
  const input=el('input')
  input.id=id
  input.type='checkbox'
  input.checked=checked
  input.disabled=!action
  input.onchange=()=>action(input.checked)
  l.append(input,title)
  return l
}
function bar(value,title){
  const p=el('progress')
  p.max=100
  p.value=value
  p.setAttribute('aria-label',title)
  return p
}

export function mountCampaigns(io,{mount,current,chart,close}){
  if(!document.getElementById('campaignStyles')){
    const link=el('link')
    Object.assign(link,{rel:'stylesheet',id:'campaignStyles',href:new URL('./campaigns.css',import.meta.url).href})
    document.head.append(link)
  }
  const dialog=el('section','','cp')
  dialog.id='campaignEditor'
  dialog.setAttribute('aria-labelledby','cpTitle')
  const heading=el('h2','Research Campaigns')
  heading.id='cpTitle'
  const nav=line(),body=box('cpBody'),status=el('div','','cpStatus'),actions=line()
  status.setAttribute('role','status')
  status.id='cpStatus'
  let page='edit',data={runs:[],drafts:[]},catalog,plan=blank(),draft='',selected='',runId=''
  let busy=false,dirty=false,refreshing=false,preview=null,timer,root='',store='',link=null,updated=null,restored=false
  let expanded=false,editTop=0,runTop=0,scopeOpen=false,resetScroll=false,suspendedTop=null
  const showing=()=>!mount.hidden&&!mount.closest('[hidden]')
  const stampKey=(type,id)=>store+':'+type+':'+id
  function stored(key){
    try{return JSON.parse(localStorage.getItem(key))}catch{return null}
  }
  function remember(key,value){
    try{
      if(value==null)localStorage.removeItem(key)
      else localStorage.setItem(key,JSON.stringify(value))
      return true
    }catch{
      report('Local recovery unavailable. Save this draft in Scheduler before closing.',true)
      return false
    }
  }
  function journal(){
    if(!store||!restored)return
    if(page==='edit')editTop=body.scrollTop
    if(page==='runs')runTop=body.scrollTop
    remember(store,{plan,draft,updated,dirty,link,selected,editTop,runTop,runId})
  }
  function scopeLabel(scope){
    const {patient,revision}=chart()
    return describeLink(scope,patient,revision)
  }
  function rememberScope(type,id,stamp){
    remember(stampKey(type,id),link?{ref:link,stamp}:null)
  }
  function savedScope(type,id,stamp){
    const saved=stored(stampKey(type,id))
    return saved&&saved.stamp===stamp?saved.ref:null
  }
  const planning=()=>root===offlineRoot
  async function request(op,params={}){
    if(planning()){
      if(op==='preview')return previewOffline(params.plan)
      throw Error('This is a planning copy. Connect a compute engine and open the saved plan before running it.')
    }
    if(root!==await io.scheduler('location'))throw Error('The active queue changed. Refresh Campaigns before continuing.')
    return io.compute('request',{action:'plans',op,...params})
  }
  const spec=s=>catalog.types.find(t=>t.id===s.kind)
  const supportsFlow=()=>catalog?.artifacts?.version===1
  const where=id=>{
    if(id==='auto')return 'Automatic · all eligible workers'
    const d=catalog.devices.find(item=>item.id===id)
    if(id==='local')return d?.name||'This computer'
    const checked=d?.checked?new Date(d.checked*1000):null
    const recent=checked&&Date.now()-checked.getTime()<=180000
    return (d?.name||id)+' · '+(recent&&d.available?'Available':'Unavailable')+
      (checked?' · last checked '+checked.toLocaleString():' · no recent check')
  }
  function report(text='',error=false){
    status.textContent=String(text).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'')
    status.classList.toggle('cpError',error)
  }
  async function use(action){
    if(busy)return
    busy=true
    dialog.setAttribute('aria-busy','true')
    report()
    const focus=document.activeElement
    try{await action();return true}catch(e){report(e.message,true);return false}
    finally{
      busy=false
      dialog.removeAttribute('aria-busy')
      if(showing()&&document.activeElement===document.body&&focus.isConnected)focus.focus()
    }
  }
  function button(id,text,fn,cls=''){
    const b=el('button',text,cls)
    b.id=id
    b.type='button'
    b.onclick=()=>use(fn)
    return b
  }
  const discard=()=>!dirty||confirm('Discard unsaved changes to this campaign draft?')
  function changed(){
    dirty=true
    preview=null
    const badge=dialog.querySelector('#cpSaved')
    if(badge)badge.textContent='Unsaved'
    const sums=dialog.querySelector('#cpTotals')
    if(sums){
      const [h,m]=totals(plan)
      sums.textContent=amounts(h,m)+' estimated'
      sums.classList.toggle('cpError',h>plan.computeHours||m>plan.storageMB)
    }
    report()
    journal()
  }
  function field(obj,key,name,id){
    const input=el('input')
    input.id=id
    const numeric=key!=='name'
    if(numeric)Object.assign(input,{type:'number',min:key==='storageMB'?'1':'0.0001',step:key==='storageMB'?'1':'any',required:true})
    else input.maxLength=100
    input.value=obj[key]
    input.oninput=()=>{
      obj[key]=numeric?Number(input.value):input.value
      changed()
    }
    return label(name,input)
  }
  function load(item,copy=false){
    const incoming=item?safeImport(item.plan,catalog.types):blank()
    plan=incoming
    if(item&&copy){
      plan.name=plan.name.slice(0,93)+' · copy'
      delete plan.reuseRun
    }
    draft=copy?'':item?.id||''
    updated=draft?item.updated:null
    link=draft?savedScope('draft',draft,updated):null
    scopeOpen=false
    resetScroll=true
    selected=plan.stages[0]?.id||''
    dirty=!!item&&!draft
    preview=null
    render('edit','cpName')
    journal()
  }
  function params(task){
    const detail=el('details')
    detail.append(el('summary','Task parameters'))
    const dl=el('dl')
    for(const [k,v] of Object.entries(task.params)){
      if(k==='molBlock'&&!v)continue
      dl.append(el('dt',spec(task)?.fields.find(f=>f.key===k)?.label||k),el('dd',String(v)||'Default'))
    }
    detail.append(dl)
    return detail
  }
  async function add(old,presetKind){
    const idx=old?plan.stages.indexOf(old):plan.stages.length
    const task=await openTask(io,{planStage:true,planCatalog:planning()?catalog:null,initial:old,presetKind,priorStages:plan.stages.slice(0,idx)})
    if(!task)return
    if(!old&&plan.stages.length>=100)throw Error('A campaign can have up to 100 stages.')
    const next=addTask(plan,task,spec(task),old)
    plan.stages[idx]=next
    selected=next.id
    changed()
    render('edit','cpEdit')
    report('Check the time and storage estimates for this task.')
  }
  function scopePanel(){
    const {patient,revision,selected:selectedSite}=chart()
    const panel=el('fieldset')
    panel.className='cpLink'
    panel.append(el('legend','Campaign link · stored only in Investigator'))
    const controls=line()
    if(patient){
      const specimen=select('cpSpecimen',[['','All specimens'],...[...new Set(patient.sites.map(s=>s.specimen).filter(Boolean))].map(s=>[s,s])],'',()=>populate())
      if(link?.chart===patient.id&&link.specimen&&patient.sites.some(s=>s.specimen===link.specimen))specimen.value=link.specimen
      const search=el('input')
      search.id='cpFindSite'
      search.type='search'
      search.placeholder='Gene or observation'
      search.setAttribute('aria-label','Filter observations')
      const site=select('cpObservation',[],null,()=>{})
      const hint=note('')
      const describe=s=>[s.specimen,s.date,s.label,s.gene,s.mutation].filter(Boolean).join(' · ')
      function populate(preferred){
        const query=search.value.trim().toLowerCase()
        const choices=patient.sites.filter(s=>(!specimen.value||s.specimen===specimen.value)&&(!query||describe(s).toLowerCase().includes(query)))
        const matches=choices.slice(0,150)
        const picked=choices.find(s=>s.id===preferred)
        if(picked&&!matches.includes(picked))matches.unshift(picked)
        site.replaceChildren(new Option(specimen.value?'Entire specimen':'Entire chart',''),...matches.map(s=>new Option(describe(s),s.id)))
        site.value=picked?.id||(query?matches[0]?.id||'':'')
        hint.textContent=choices.length>matches.length?'Showing the first '+matches.length+' observations. Narrow the search.':''
      }
      search.oninput=()=>populate()
      populate(link?.chart===patient.id?link.site:selectedSite)
      controls.append(label('Specimen',specimen),label('Find',search),label('Observation',site))
      panel.append(controls,hint)
      panel.append(button('cpUseChart','Link to '+patient.code,()=>{
        if(patient!==chart().patient||revision!==chart().revision)throw Error('The chart changed. Reopen the link picker.')
        if(link?.chart&&link.chart!==patient.id&&!confirm('Replace this draft’s earlier chart link?'))return
        link=linkFor(patient,revision,patient.sites.find(s=>s.id===site.value),specimen.value)
        scopeOpen=false
        changed()
        render('edit','cpScope')
      },'primary'))
    }else panel.append(note('Choose a patient above to link a chart, or continue without one.'))
    if(link)panel.append(button('cpUnlink','Remove link',()=>{
      link=null
      scopeOpen=false
      changed()
      render('edit','cpScope')
    }))
    panel.append(button('cpLinkCancel','Cancel',()=>{scopeOpen=false;render('edit','cpScope')}))
    return panel
  }
  function addSketch({file,sha256,positions,fresh}){
    if(!fresh())throw Error('The scaffold draft changed. Open the current version first.')
    if(plan.stages.length>=100)throw Error('A campaign can have up to 100 stages.')
    const kind='inspect',definition=spec({kind})
    if(!definition?.fields.some(f=>f.key==='peptide'))throw Error('This Scheduler needs the structure inspection task.')
    const params={peptide:file,positions,radius:4}
    const task={kind,name:'Inspect scaffold · '+sha256.slice(0,10),target:'local',params}
    const stage=addTask(plan,task,definition)
    Object.assign(stage,{gate:'review',computeHours:.05,storageMB:10})
    plan.stages.push(stage)
    selected=stage.id
    if(!plan.targets.includes('local'))plan.targets.push('local')
    if(plan.stages.length===1&&plan.name==='New campaign')plan.name='Scaffold inspection'
    changed()
    render('edit','cpEdit')
    report('Draft only. Inspect up to 32 residue positions. The peptide PDB includes the original sketch. Include this file when sharing the plan.')
  }
  function addSubset({file,count,sha256}){
    if(plan.stages.length>=100)throw Error('A campaign can have up to 100 stages.')
    const kind='library_build',definition=spec({kind})
    if(!definition?.fields.some(f=>f.key==='registration'))throw Error('Update the active compute workspace for compound subsets.')
    const params={file,mode:'SDF file',unique:false,registration:'Canonical structure',invalid:'Stop',batch_size:250,prefix:'MOL'}
    const stage=addTask(plan,{kind,name:'Selected compounds · '+count+' · '+sha256.slice(0,8),target:'local',params},definition)
    plan.stages.push(stage)
    selected=stage.id
    if(!plan.targets.includes('local'))plan.targets.push('local')
    if(plan.stages.length===1&&plan.name==='New campaign')plan.name='Compound comparison'
    changed()
    render('edit','cpEdit')
    report('Draft only. '+count+' source records with a selection manifest. Use compounds.sdf as input to a later step.')
  }
  async function addPrediction(params){
    if(plan.stages.length>=100)throw Error('A campaign can have up to 100 stages.')
    if(!spec({kind:'analysis_boltz'})?.fields.some(f=>f.key==='sequence'))throw Error('Update the connected Scheduler to enable direct prediction.')
    const p={...params}
    if(p.molBlock){
      if(planning())throw Error('Converting coordinates to a ligand needs the compute engine. Add a prediction stage and enter a ligand SMILES or local file instead.')
      const check=await io.compute('request',{action:'evaluation',kind:'analysis_boltz',preview:p})
      if(!check.smiles)throw Error('Check the ligand in Predict complex before adding this step.')
      delete p.molBlock
      p.smiles=check.smiles
    }
    const task={name:'Predict complex · Boltz-2',target:'local',kind:'analysis_boltz',params:p}
    const stage=addTask(plan,task,spec(task))
    plan.stages.push(stage)
    selected=stage.id
    if(plan.stages.length===1&&plan.name==='New campaign')plan.name='Protein–ligand prediction'
    changed()
    render('edit','cpEdit')
    document.getElementById('cpEdit')?.scrollIntoView({block:'nearest'})
    if(!p.sequence||!p.smiles&&!p.ligandFile){
      report('Stage added. Edit task to complete the protein sequence and ligand before review.')
    }else report('Prediction added to your draft. Check inputs and the destination before starting.')
  }
  async function saveDraft(){
    readPlan(plan,catalog.types)
    if(planning()){
      const {reuseRun,...portable}=plan
      if(!confirm('Save this plan with task settings and any local paths? Files and chart links stay on this computer.'))return
      if(await io.campaignFile('export',portable)){
        dirty=false
        journal()
        render('edit','cpSave')
        report('Saved a .pscampaign file. Open it with Open template after connecting Scheduler.')
      }
      return
    }
    let conflict=false
    if(draft){
      const latest=await request('list')
      conflict=changedElsewhere(latest.drafts.find(d=>d.id===draft),updated)
      if(conflict){
        draft=''
        updated=null
        plan.name=plan.name.slice(0,86)+' · recovered'
        journal()
      }
    }
    const saved=await request('save',{id:draft,plan,...draft?{expected:updated}:{}})
    draft=saved.id
    updated=saved.updated
    dirty=false
    rememberScope('draft',draft,updated)
    journal()
    data=await request('list')
    render('edit','cpSave')
    report(conflict?'This draft changed elsewhere. Your edits were saved as a new copy.':'Draft saved in Compute Scheduler.')
  }
  function splitEditor(stage){
    const panel=el('details')
    panel.id='cpBranches'
    const method=spec(stage)
    const fields=splitFields(method,stage.params)
    const choices=[...fields.map(f=>[f.key,f.label]),['$repeat','Repeat identical settings']]
    const picker=select('cpAxis',choices,choices[0][0],()=>reset())
    const area=el('textarea')
    Object.assign(area,{rows:3,id:'cpRows',maxLength:100000,spellcheck:false})
    const hint=note(''),results=note('')
    results.setAttribute('role','status')
    const wait=check('cpWaitAll','Make dependent stages wait for every branch',true,()=>previewSplit())
    const expand=()=>splitPlan(plan,stage.id,method,picker.value,area.value,wait.querySelector('input').checked)
    const apply=button('cpSplit','Create branches',()=>{
      const change=expand()
      plan=change.plan
      changed()
      render('edit','cpSelect-'+stage.id)
      report('Created '+change.count+' branches. Recheck estimates and any file links before starting.')
    },'outline')
    function previewSplit(){
      try{
        const change=expand()
        results.textContent=change.count+' branches · '+change.plan.stages.length+' total stages · '+amounts(...change.totals)+' estimated'
        apply.disabled=false
      }catch(e){results.textContent=e.message;apply.disabled=true}
    }
    function reset(){
      const repeat=picker.value==='$repeat'
      area.value=repeat?'2':String(stage.params[picker.value]??'')
      hint.textContent=repeat?'Identical settings reuse the same seed. Vary a seed field for independent trials.':
        'One value per line, including the first branch. The first retains its ID and existing file links. Other branches have separate outputs.'
      previewSplit()
    }
    area.oninput=previewSplit
    panel.append(el('summary','Split into parallel stages'),label('Vary a task input',picker),hint,
      label('Values or repeat count',area))
    if(plan.stages.some(s=>s.depends.includes(stage.id)))panel.append(wait)
    panel.append(line(apply,results))
    reset()
    return panel
  }
  function limitsPanel(){
    const group=el('fieldset')
    const controls=line()
    for(const [key,title,min,max] of [['maxParallel','Simultaneous jobs',1,100],['retryLimit','Automatic retries',0,3]]){
      const input=el('input')
      Object.assign(input,{type:'number',min,max,step:1,value:plan[key]??(min===1?100:1),id:'cp-'+key})
      input.oninput=()=>{plan[key]=input.value===''?-1:Number(input.value);changed()}
      controls.append(label(title,input))
    }
    group.append(el('legend','Execution limits'),controls,note('The queue also enforces device capacity. Retries require a verified local checkpoint. A paused task stays paused.'))
    return group
  }
  function editor(){
    const choice=select('cpDraft',[['','New draft'],...data.drafts.map(d=>[d.id,d.name])],draft,id=>{
      choice.value=draft
      if(discard())use(()=>load(data.drafts.find(d=>d.id===id)))
    })
    choice.setAttribute('aria-label','Saved drafts')
    const badge=el('span',dirty?'Unsaved':draft?'Saved':'','cpNote')
    badge.id='cpSaved'
    const scope=button('cpScope',scopeLabel(link),()=>{
      scopeOpen=!scopeOpen
      render('edit',scopeOpen?'cpObservation':'cpScope')
      if(scopeOpen)body.scrollTop=0
    },'outline')
    scope.title='Link this draft to a chart or observation. Links stay on this laptop.'
    scope.setAttribute('aria-expanded',String(scopeOpen))
    const tools=line(choice,button('cpNew','New',()=>{if(discard())load()}),
      button('cpCopy','Duplicate',()=>{if(discard())load({plan},true)}),
      button('cpImport','Open template',async()=>{
        if(!discard())return
        const file=await campaignPortable(io,{mode:'import',catalog})
        if(file)load({plan:file})
      }),button('cpTemplate','Save template',async()=>{
        readPlan(plan,catalog.types)
        if(await campaignPortable(io,{mode:'export',plan,catalog}))report('Template saved. No jobs were submitted.')
      }),button('cpExport','Export plan',async()=>{
        readPlan(plan,catalog.types)
        const {reuseRun,...portable}=plan
        if(confirm('Export settings and local file paths? Check the file before sharing it.')&&await io.campaignFile('export',portable))report('Plan exported. Data files stay on this computer.')
      }),scope,badge)
    const summary=el('span','','cpSum')
    summary.id='cpTotals'
    const [hours,mb]=totals(plan)
    summary.textContent=amounts(hours,mb)+' estimated'
    summary.classList.toggle('cpError',hours>plan.computeHours||mb>plan.storageMB)
    const limits=box('cpLimits',field(plan,'name','Campaign name','cpName'),
      field(plan,'computeHours','Budget (hours)','cpHours'),field(plan,'storageMB','Budget (MB)','cpSpace'))
    const allowed=el('fieldset')
    allowed.append(el('legend','Allowed destinations'))
    const devices=[...new Set([...catalog.devices.map(d=>d.id),...plan.targets,...plan.stages.map(s=>s.target)])]
    if(!devices.includes('auto')&&catalog.devices.some(d=>d.auto&&d.id!=='local'))devices.push('auto')
    const picks=line()
    for(const id of devices)picks.append(check('cpAllow-'+id,where(id),plan.targets.includes(id),on=>{
      plan.targets=on?[...plan.targets,id]:plan.targets.filter(t=>t!==id)
      changed()
    }))
    allowed.append(picks)
    if(planning()){
      choice.hidden=true
      tools.querySelector('#cpExport').hidden=true
      scope.hidden=true
      body.append(note('Planning only · No compute engine connected. Add and edit stages, review dependencies or save a plan. Connect Scheduler to check files and submit jobs.'))
    }else if(stored('campaigns.planOnly.v1')?.plan?.stages?.length){
      tools.append(button('cpOfflineCopy','Copy offline draft',()=>{
        const saved=stored('campaigns.planOnly.v1')
        if(!saved?.plan)throw Error('This offline draft is no longer available.')
        if(discard()){
          load({plan:saved.plan},true)
          report('Copied the offline plan without a chart link. Check destinations and input paths before review.')
        }
      },'outline'))
    }
    body.append(tools)
    if(scopeOpen)body.append(scopePanel())
    const settings=el('details')
    settings.id='cpSettings'
    settings.open=expanded
    settings.ontoggle=()=>{if(settings.isConnected)expanded=settings.open}
    const destinations=el('summary')
    const describe=()=>{destinations.textContent=(supportsFlow()?'Limits & destinations · ':'Destinations · ')+(plan.targets.map(where).join(', ')||'None selected')}
    describe()
    allowed.addEventListener('change',describe)
    settings.append(destinations,allowed)
    if(supportsFlow())settings.append(limitsPanel())
    body.append(box('cpTop',limits,settings))
    if(plan.reuseRun){
      const source=data.runs.find(r=>r.id===plan.reuseRun)
      const updated=changedStages(plan,source?.plan)
      body.append(box('cpRevision',line(el('b','Revision of '+(source?.name||plan.reuseRun)),
        button('cpFresh','Run everything instead',()=>{delete plan.reuseRun;changed();render('edit','cpPreview')})),
        note(updated.size+' changed or downstream stages. Review plan verifies file hashes and worker settings before reusing any result.')))
    }
    const list=box('cpList',line(el('h3','Stages · '+plan.stages.length),button('cpAdd','Add stage',()=>add(),'primary')))
    const detail=box('cpDetail')
    body.append(box('cpGrid',list,detail))
    const stage=plan.stages.find(s=>s.id===selected)
    if(stage){
      plan.stages.forEach((s,i)=>{
        const b=button('cpSelect-'+s.id,'',()=>{selected=s.id;render('edit','cpSelect-'+s.id);journal()},'cpEntry')
        b.setAttribute('aria-pressed',String(stage===s))
        b.append(el('small',s.id+'   '+(s.condition==='skip'?'skipped':s.depends.length?'after '+s.depends.join(', '):'independent')),
          el('strong',s.name),el('span',where(s.target)+' · '+amounts(s.computeHours,s.storageMB)))
        list.append(b)
      })
      const i=plan.stages.indexOf(stage)
      const duplicate=()=>{
        if(plan.stages.length>=100)throw Error('A campaign can have up to 100 stages.')
        const next=structuredClone(stage)
        next.id=addTask(plan,{kind:stage.kind,params:stage.params},spec(stage)).id
        next.name=stage.name.slice(0,93)+' · copy'
        plan.stages.splice(i+1,0,next)
        selected=next.id
        changed()
        render('edit','cpEdit')
      }
      const remove=()=>{
        const users=plan.stages.filter(s=>s.depends.includes(selected))
        if(users.length)throw Error('Remove references to this stage from '+users.map(s=>s.name).join(', ')+' first.')
        if(!confirm('Remove '+stage.name+' from this draft?'))return
        plan.stages.splice(i,1)
        selected=plan.stages.at(Math.max(0,i-1))?.id||''
        changed()
        render('edit',selected?'cpEdit':'cpAdd')
      }
      detail.append(line(el('h3',stage.name),button('cpEdit','Edit task',()=>add(stage),'outline'),
        button('cpClone','Duplicate stage',duplicate),button('cpRemove','Remove',remove,'cpError')),
        note(stage.kind==='analysis_boltz'?
          [stage.params.study,stage.params.platform,stage.params.physics].filter(Boolean).join(' · '):
          spec(stage).title+' · '+where(stage.target)),
        box('cpStageFields',label('Before releasing dependents',select('cpGate',Object.entries(gates),stage.gate,v=>{stage.gate=v;changed()})),
          field(stage,'computeHours','Hours','cpCost'),field(stage,'storageMB','Storage (MB)','cpSize')))
      detail.append(note('Adjust these starting allowances for your system. Estimates guide launch checks and do not stop running jobs.'))
      if(supportsFlow()){
        const options=Object.entries(conditions).filter(([k])=>i||['always','skip'].includes(k))
        detail.append(label('Run rule',select('cpCondition',options,stage.condition||'always',v=>{
          if(v==='always')delete stage.condition
          else stage.condition=v
          changed()
          render('edit','cpCondition')
        })))
        if(stage.condition==='join'||stage.condition==='ifSkipped')detail.append(note('Skipped stages cannot supply files. A failed prerequisite still blocks submission.'))
      }
      if(i){
        const deps=el('fieldset')
        deps.append(el('legend','Wait for'))
        const refs=references(stage,spec(stage))
        for(const s of plan.stages.slice(0,i)){
          const linked=refs.includes(s.id)
          deps.append(check('cpAfter-'+s.id,s.id+' · '+s.name+(linked?' (uses output)':''),stage.depends.includes(s.id),linked?null:on=>{
            stage.depends=on?[...stage.depends,s.id]:stage.depends.filter(d=>d!==s.id)
            changed()
            render('edit','cpAfter-'+s.id)
          }))
        }
        detail.append(deps)
      }else detail.append(note('This stage can start as soon as its worker is available.'))
      if(supportsFlow()){
        const outputs=Object.entries(catalog.artifacts.tasks[stage.kind]?.outputs||{})
        if(outputs.length){
          const paths=el('details')
          paths.append(el('summary','Outputs for later stages'))
          for(const [file,kind] of outputs)paths.append(note(catalog.artifacts.types[kind]+' · @'+stage.id+(file?'/'+file:'')))
          detail.append(paths)
        }
        detail.append(splitEditor(stage))
      }
      detail.append(params(stage))
    }else{
      detail.append(el('h3','Build your workflow'),note('Choose a template or add a stage. Each stage can run independently, wait for another task, or use its results.'))
      const examples=line()
      if(supportsFlow()&&spec({kind:'library_build'}))examples.append(button('cpLibrary','Import a molecule library',()=>add(null,'library_build'),'outline'))
      if(!planning()&&root&&spec({kind:'inspect'}))examples.append(button('cpCompareExample','Compare two structures',()=>{
        if(!discard())return
        load({plan:comparisonExample(root)})
        report('Two independent, local CPU inspections. Review the plan to check both files.')
      },'outline'))
      if(spec({kind:'analysis_boltz'})?.fields.some(f=>f.key==='sequence'))examples.append(button('cpDirect','Predict complex from Designer',()=>{
        const project=current()
        if(project?.preview)throw Error('Finish the mutation preview before using the active chain.')
        return addPrediction(defaultDirectTask(project))
      },'outline'))
      detail.append(examples)
      const example=cpuValidation()
      const mode=spec(example.stages[0])?.fields.find(f=>f.key==='mode')
      if(mode&&example.stages.every(s=>!mode.options||mode.options.includes(s.params.mode))){
        const cpu=button('cpCpuCheck','CPU check',()=>{
          if(!discard())return
          load({plan:example})
          report(planning()?'Two-stage local example. Review the dependencies before saving.':'Both stages use this computer. To switch, allow a destination and use Edit task. Review both destinations before starting.')
        },'outline')
        cpu.title='Load a local example with a frozen panel followed by an installation check.'
        examples.append(cpu)
      }
    }
    const save=button('cpSave',planning()?'Save plan…':'Save draft',saveDraft,'outline')
    const review=button('cpPreview','Review plan',async()=>{
      report(planning()?'Checking plan structure and estimates…':'Checking tasks, files and budgets…')
      try{
        preview=await request('preview',{plan})
      }catch(e){
        // A stage may be hidden further up a long plan. Put its correction
        // beside the error, without throwing away the rest of the draft.
        const blocked=plan.stages.filter(s=>e.message.includes(s.name+' · '))
        if(blocked.length!==1)throw e
        const task=blocked[0]
        selected=task.id
        journal()
        render('edit','cpEdit')
        const paths=spec(task).fields.filter(f=>['peptide','file','folder'].includes(f.kind))
          .map(f=>task.params[f.key]).filter(p=>typeof p==='string'&&p&&!p.startsWith('@'))
        report(e.message+(paths.length?' · '+paths.join(' · '):''),true)
        const fix=button('cpFix','Edit blocked task',()=>add(task),'outline')
        status.append(' ',fix)
        fix.focus({preventScroll:true})
        return
      }
      report(planning()?'Draft checked. No jobs were submitted.':'Plan checked. Review the settings before starting.')
      render('preview','cpReviewTitle')
      body.scrollTop=0
    },'primary')
    review.disabled=!plan.stages.length
    actions.append(summary,save,review)
  }

  function review(){
    const title=el('h3',plan.name+' · '+amounts(preview.computeHours,preview.storageMB))
    title.id='cpReviewTitle'
    title.tabIndex=-1
    body.append(title,
      note(planning()?'Offline draft · No jobs can be submitted here.':scopeLabel(link)+' · Local link only. Chart details are excluded from this submission.'),
      note('Plan budget   '+amounts(plan.computeHours,plan.storageMB)),
      note('Allowed destinations   '+plan.targets.map(where).join(', ')))
    if(preview.newJobs!=null){
      const n=Math.min(preview.newJobs,preview.maxParallel)
      const jobs=preview.newJobs+' new job'+(preview.newJobs===1?'':'s')
      const reused=preview.reused+' verified result'+(preview.reused===1?'':'s')+' to reuse'
      const limits=(n===1?'One job at a time':'Up to '+n+' jobs at once')+' · '+preview.retryLimit+
        ' automatic '+(preview.retryLimit===1?'retry':'retries')+' per eligible stage · Estimated elapsed time '+
        (preview.elapsedHours==null?'unknown':preview.elapsedHours+' h')
      body.append(box('cpRevision',el('b',jobs+' · '+reused+' · '+preview.skipped+' skipped'),
        note(n?limits:'No computation required. The original results stay in Scheduler history.'),
        note('Results folder · '+root+'/runs/studio-queue/jobs')))
    }
    const table=box('cpTable')
    for(const s of preview.stages){
      const row=box('cpRow',box('',el('b',s.id+' · '+s.name),note(spec(s).title),params(plan.stages.find(t=>t.id===s.id))),
        box('',el('b',s.depends.length?'After '+s.depends.join(', '):'Independent'),note(gates[s.gate])),
        box('',el('b',where(s.target)),note(amounts(s.computeHours,s.storageMB))))
      if(s.warning||s.skipped||s.reuseTaskId)row.firstChild.append(el('strong',s.warning||(s.skipped?'Skip':'Reuse '+s.reuseTaskId)))
      if(s.condition)row.children[1].append(note(conditions[s.condition]))
      table.append(row)
    }
    const extra=preview.warnings.filter(w=>!preview.stages.some(s=>w.startsWith(s.name+' · ')&&s.warning?.includes(w.slice(s.name.length+3))))
    body.append(table,...extra.map(note))
    if(preview.planOnly||planning()){
      actions.append(button('cpBack','Back to editor',()=>render('edit','cpPreview')),
        button('cpSave','Save plan…',saveDraft,'primary'))
      return
    }
    const launch=button('cpLaunch','Start campaign',async()=>{
      report('Submitting to Scheduler…')
      const result=await request('launch',{token:preview.token,plan})
      runId=result.id
      rememberScope('run',runId,null)
      updated=link=null
      scopeOpen=false
      preview=null
      dirty=false
      draft=''
      plan=blank()
      selected=''
      journal()
      render('runs')
      data=await request('list')
      render('runs','cpRun')
      report(result.warning||'Submitted. The run keeps a copy of this plan.')
    },'primary')
    launch.disabled=true
    body.append(check('cpConfirm','I reviewed the tasks, inputs and permitted computers.',false,v=>{launch.disabled=!v}))
    actions.append(button('cpBack','Back to editor',()=>render('edit','cpPreview')),launch)
  }
  function comparison(stages){
    const area=box('cpComparison',el('h3','Structure comparison'))
    if(stages.some(s=>s.state!=='Complete')){
      area.append(note('Comparison will appear after all structure inspections finish.'))
      return area
    }
    const table=el('table')
    table.id='cpComparison'
    table.setAttribute('aria-label','Inspection results by stage')
    const heading=el('tr')
    for(const name of ['Inspection','Chains','Residues','Atoms','Contacts'])heading.append(el('th',name))
    const heads=el('thead'),values=el('tbody')
    heads.append(heading)
    for(const s of stages){
      const tr=el('tr')
      tr.append(el('th',s.name))
      for(const key of ['chains','residues','atoms','contacts']){
        const v=s.inspection?.[key]
        tr.append(el('td',v!=null?format(v):'—'))
      }
      values.append(tr)
    }
    table.append(heads,values)
    area.append(table,note('Contacts count reported rows at requested positions. A dash means unrequested or unavailable. Check each output for the distance cutoff.'))
    return area
  }
  function runs(){
    const run=data.runs.find(r=>r.id===runId)||data.runs[0]
    if(!run){
      body.append(el('h3','No campaign runs'),note('After you start a plan, its tasks and verified checkpoints will appear here.'))
      return
    }
    runId=run.id
    const choice=select('cpRun',data.runs.map(r=>[r.id,r.name+' · '+new Date(r.created*1000).toLocaleString()]),runId,v=>{
      runId=v
      render('runs','cpRun')
    })
    choice.setAttribute('aria-label','Campaign run')
    const progress=line(el('b',run.state+' · '+format(run.progress)+'%'),bar(run.progress,'Mean stage progress'))
    body.append(line(choice,progress),note('Progress averages all stages equally. Checkpoints show the latest verified simulation time.'))
    const context=note(scopeLabel(savedScope('run',runId,null)))
    context.id='cpRunScope'
    body.append(context)
    const summary=new Map()
    for(const s of run.stages)summary.set(s.state,(summary.get(s.state)||0)+1)
    body.append(el('strong',[...summary].map(([k,n])=>n+' '+k.toLowerCase()).join(' · ')+(run.reused?' · '+run.reused+' reused':'')))
    const inspections=run.stages.filter(s=>s.kind==='inspect'&&s.state!=='Skipped')
    if(inspections.length>1)body.append(comparison(inspections))
    const operate=async(op,stage)=>{
      const result=await request(op,{id:runId,stage})
      data=await request('list')
      render('runs','cpRun')
      report(result.warning||'Request saved.')
    }
    for(const s of run.stages){
      const controls=line()
      if(s.taskId)controls.append(button('cpOutput-'+s.id,'Output',()=>io.compute('open',{id:s.taskId,what:'output'})))
      if(s.state==='Review'&&run.state!=='Paused')
        controls.append(button('cpApprove-'+s.id,'Approve stage',async()=>{
          if(confirm('Release dependents of '+s.name+' after reviewing its results?'))await operate('approve',s.id)
        },'primary'))
      const row=box('cpRun',line(el('h3',s.id+' · '+s.name),el('b',s.state+' · '+format(s.progress)+'%'),controls),
        bar(s.progress,s.name),note('Worker   '+where(s.worker)+(s.taskId?'   /   Task '+s.taskId.slice(0,8):'   /   No task assigned')),
        note('Checkpoint   '+(s.checkpoint||'None verified')+(s.analysis?'   /   Analysis   '+s.analysis:'')))
      if(s.reason)row.append(el('p',s.reason,['Blocked','Failed','Cancelled'].includes(s.state)?'cpError':''))
      if(s.reusedFrom)row.append(note('Reused from run '+s.reusedFrom+' · Read only'))
      if(s.library){
        const v=s.library
        row.append(note(format(v.records)+' source rows · '+format(v.accepted)+' accepted · '+format(v.duplicate)+' duplicates excluded · '+format(v.invalid)+' invalid'),
          note('Open Output for compounds.csv, compounds.sdf, the complete records.csv ledger and issues.csv.'))
        if(v.registration){
          const {groups,repeated_groups,ungrouped_records}=v.registration
          row.append(note('registration.csv · '+format(groups)+' identity groups · '+format(repeated_groups)+' repeated groups · '+format(ungrouped_records)+' ungrouped rows'))
        }
      }
      if(s.restart)row.append(note(s.restart))
      const trace=el('details')
      trace.append(el('summary','Inputs and verification'))
      const original=run.plan.stages.find(t=>t.id===s.id)
      if(original)trace.append(params(original))
      for(const p of sourceTrail(run.stages,s.id))trace.append(note(p.id+' · '+p.name+' · '+(p.taskId||p.state)))
      if(s.taskId)trace.append(note('Scheduler ID · '+s.taskId))
      if(s.manifest)trace.append(note('Verified output digest · '+s.manifest))
      row.append(trace)
      body.append(row)
    }
    if(supportsFlow()&&run.stages.some(s=>s.state==='Complete'&&s.manifest)){
      actions.append(button('cpRevise','Revise & reuse',()=>{
        if(!discard())return
        load({plan:{...run.plan,name:run.plan.name.slice(0,87)+' · revision',reuseRun:run.id}})
        report('Edit an input or stage. Review plan will show exactly which jobs need to run.')
      },'outline'))
    }
    actions.append(button('cpReuse','Use as new plan',()=>{if(discard())load(run,true)},'outline'))
    if(run.state!=='Complete'){
      const paused=run.state==='Paused'
      actions.append(button('cpPause',paused?'Resume campaign':'Pause campaign',async()=>{
        if(paused||confirm('Pause this campaign? Running tasks that cannot pause will finish. Other stages will wait.'))
          await operate(paused?'resume':'pause')
      },'primary'))
    }
  }
  function render(next=page,focus){
    const same=page===next
    const top=suspendedTop??body.scrollTop
    suspendedTop=null
    if(page==='edit')editTop=top
    if(page==='runs')runTop=top
    const origin=document.activeElement?.id
    page=next
    nav.replaceChildren()
    body.replaceChildren()
    actions.replaceChildren()
    for(const [key,title] of [['edit','Plan editor'],['runs','Runs'],['monitor','Monitor']]){
      if(planning()&&key!=='edit')continue
      const btn=button('cpTab-'+key,title,async()=>{
        if(key==='runs')data=await request('list')
        render(key,'cpTab-'+key)
      })
      btn.setAttribute('aria-pressed',String(key===page||key==='edit'&&page==='preview'))
      nav.append(btn)
    }
    if(page==='edit')editor()
    else if(page==='preview')review()
    else if(page==='monitor'){
      const host=box('cpMonitorHost')
      body.append(host)
      renderCampaignMonitor(io,host).catch(e=>{if(host.isConnected)report(e.message,true)})
    }
    else runs()
    body.scrollTop=resetScroll?0:same?top:page==='edit'?editTop:page==='runs'?runTop:0
    resetScroll=false
    const target=focus||origin
    if(target&&dialog.contains(document.getElementById(target)))document.getElementById(target).focus({preventScroll:!focus})
  }

  async function refresh(){
    const folder=await io.scheduler('location')||offlineRoot
    if(folder!==root){
      if(root)journal()
      const key=folder===offlineRoot?'campaigns.planOnly.v1':'campaigns.v1.'+await hashText(folder)
      root=folder
      store=key
      catalog=null
      plan=blank()
      runId=draft=selected=''
      preview=link=updated=null
      dirty=restored=expanded=scopeOpen=false
      suspendedTop=null
      editTop=runTop=0
      page='edit'
      body.replaceChildren()
      nav.replaceChildren()
      actions.replaceChildren()
    }
    catalog=planning()?offlineCatalog():await io.compute('request',{action:'catalog'})
    data=planning()?{drafts:[],runs:[]}:await request('list')
    heading.textContent=planning()?'Campaigns · Planning only':'Research Campaigns'
    const recovery=!restored&&stored(store)
    let message=''
    if(recovery){
      try{
        const state=recoverDraft(recovery,catalog.types,data.drafts)
        if(state){
          ;({plan,draft,selected,dirty,link,updated}=state)
          if(planning())link=null
          runId=recovery.runId||''
          message=state.conflict?'A saved draft changed. Your local edits are in a separate recovered copy.':dirty?'Restored an unsaved local draft.':''
        }
      }catch(e){message=e.message}
    }
    restored=true
    render()
    if(recovery){
      editTop=Number(recovery.editTop)||0
      runTop=Number(recovery.runTop)||0
      body.scrollTop=page==='edit'?editTop:runTop
    }
    if(message)report(message,true)
  }
  const reload=button('cpRefresh','Refresh',()=>refresh())
  const back=el('button','Close')
  back.id='cpClose'
  back.onclick=()=>close()
  back.title='Return to the chart. Your draft stays in Campaigns.'
  const header=box('cpHeader',heading,nav,reload,back)
  dialog.append(header,body,box('cpFooter',status,actions))
  body.tabIndex=0
  body.setAttribute('aria-label','Campaign details')
  for(const name of ['click','keydown','beforeinput'])dialog.addEventListener(name,e=>{
    if(busy&&e.target!==back){e.preventDefault();e.stopPropagation()}
  },true)
  dialog.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&!e.shiftKey){
      e.preventDefault()
      e.stopPropagation()
      if(page==='edit'&&restored)use(saveDraft)
    }
  })
  mount.append(dialog)
  function suspend(){
    if(showing())suspendedTop=body.scrollTop
    clearInterval(timer)
    journal()
  }
  function chartChanged(){
    if(!restored)return
    if(scopeOpen&&page==='edit'){
      scopeOpen=false
      render()
    }
    const scope=document.getElementById('cpScope')
    if(scope)scope.textContent=scopeLabel(link)
    const run=document.getElementById('cpRunScope')
    if(run)run.textContent=scopeLabel(savedScope('run',runId,null))
  }
  async function poll(){
    if(page!=='runs'||busy||refreshing||!restored||document.hidden||!showing())return
    refreshing=true
    try{
      const origin=root,result=await request('list')
      if(origin===root&&!busy&&page==='runs'&&showing()&&JSON.stringify(result)!==JSON.stringify(data)){
        data=result
        render()
      }
    }catch(e){report(e.message,true)}
    finally{refreshing=false}
  }
  async function show(options={}){
    if(busy)throw Error('Campaigns is still loading. Try again when it finishes.')
    clearInterval(timer)
    const success=await use(async()=>{
      await refresh()
      if(options.monitor&&!planning()&&page!=='runs')render('runs')
      if(options.sketch)addSketch(options.sketch)
      else if(options.subset)addSubset(options.subset)
      else if(options.prediction)await addPrediction(options.prediction)
      else if(showing())dialog.querySelector(page==='runs'?'#cpRun':'#cpName')?.focus({preventScroll:true})
    })
    if(showing()&&!planning())timer=setInterval(poll,6500)
    return success
  }
  return {show,suspend,chartChanged}
}
