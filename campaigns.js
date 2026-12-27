import {openTask} from './task-editor.js'
import {addTask,blank,cpuValidation,gates,readPlan,references,totals} from './campaign-plan.js'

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

export async function openCampaigns(io,{monitor=false}={}){
  if(document.getElementById('campaignEditor'))return
  if(!document.getElementById('campaignStyles')){
    const link=el('link')
    Object.assign(link,{rel:'stylesheet',id:'campaignStyles',href:new URL('./campaigns.css',import.meta.url).href})
    document.head.append(link)
  }
  const dialog=el('dialog','','cp')
  dialog.id='campaignEditor'
  dialog.setAttribute('aria-labelledby','cpTitle')
  const heading=el('h2','Research Campaigns')
  heading.id='cpTitle'
  const nav=line(),body=box('cpBody'),status=el('div','','cpStatus'),actions=line()
  status.setAttribute('role','status')
  status.id='cpStatus'
  let page=monitor?'runs':'edit',data={runs:[],drafts:[]},catalog,plan=blank(),draft='',selected='',runId=''
  let busy=false,dirty=false,refreshing=false,preview=null,timer
  const request=(op,params={})=>io.compute('request',{action:'plans',op,...params})
  const spec=s=>catalog.types.find(t=>t.id===s.kind)
  const where=id=>id==='auto'?'Automatic · all eligible workers':catalog.devices.find(d=>d.id===id)?.name||id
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
    try{await action()}catch(e){report(e.message,true)}
    finally{
      busy=false
      dialog.removeAttribute('aria-busy')
      if(dialog.open&&document.activeElement===document.body&&focus.isConnected)focus.focus()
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
  function close(){
    if(discard())dialog.close()
  }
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
    const incoming=item?readPlan(item.plan,catalog.types):blank()
    plan=incoming
    if(item&&copy)plan.name=plan.name.slice(0,93)+' · copy'
    draft=copy?'':item?.id||''
    selected=plan.stages[0]?.id||''
    dirty=!!item&&!draft
    preview=null
    render('edit','cpName')
  }
  function params(task){
    const detail=el('details')
    detail.append(el('summary','Task parameters'))
    const dl=el('dl')
    for(const [k,v] of Object.entries(task.params)){
      dl.append(el('dt',spec(task)?.fields.find(f=>f.key===k)?.label||k),el('dd',String(v)||'Default'))
    }
    detail.append(dl)
    return detail
  }
  async function add(old){
    const idx=old?plan.stages.indexOf(old):plan.stages.length
    const task=await openTask(io,{planStage:true,initial:old,priorStages:plan.stages.slice(0,idx)})
    if(!task)return
    if(!old&&plan.stages.length>=100)throw Error('A campaign can have up to 100 stages.')
    const next=addTask(plan,task,spec(task),old)
    plan.stages[idx]=next
    selected=next.id
    changed()
    render('edit','cpEdit')
    report('Check the time and storage estimates for this task.')
  }
  function editor(){
    const choice=select('cpDraft',[['','New draft'],...data.drafts.map(d=>[d.id,d.name])],draft,id=>{
      choice.value=draft
      if(discard())use(()=>load(data.drafts.find(d=>d.id===id)))
    })
    choice.setAttribute('aria-label','Saved drafts')
    const badge=el('span',dirty?'Unsaved':draft?'Saved':'','cpNote')
    badge.id='cpSaved'
    const tools=line(choice,button('cpNew','New',()=>{if(discard())load()}),
      button('cpCopy','Duplicate',()=>{if(discard())load({plan},true)}),
      button('cpImport','Import',async()=>{
        if(!discard())return
        const file=await io.campaignFile('import')
        if(file)load({plan:file})
      }),button('cpExport','Export',async()=>{
        readPlan(plan,catalog.types)
        if(confirm('Export settings and local file paths? Check the file before sharing it.')&&await io.campaignFile('export',plan))report('Plan exported. Data files stay on this computer.')
      }),badge)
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
    body.append(tools,limits,allowed)
    const list=box('cpList',line(el('h3','Stages · '+plan.stages.length),button('cpAdd','Add stage',()=>add(),'primary')))
    const detail=box('cpDetail')
    body.append(box('cpGrid',list,detail))
    const stage=plan.stages.find(s=>s.id===selected)
    if(stage){
      plan.stages.forEach((s,i)=>{
        const b=button('cpSelect-'+s.id,'',()=>{selected=s.id;render('edit','cpSelect-'+s.id)},'cpEntry')
        b.setAttribute('aria-pressed',String(stage===s))
        b.append(el('small',s.id+'   '+(s.depends.length?'after '+s.depends.join(', '):'independent')),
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
        note(spec(stage).title+' · '+where(stage.target)),
        box('cpStageFields',label('Before releasing dependents',select('cpGate',Object.entries(gates),stage.gate,v=>{stage.gate=v;changed()})),
          field(stage,'computeHours','Hours','cpCost'),field(stage,'storageMB','Storage (MB)','cpSize')))
      detail.append(note('Adjust these starting allowances for your system. Estimates guide launch checks and do not stop running jobs.'))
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
      detail.append(params(stage))
    }else{
      detail.append(el('h3','Build your workflow'),note('Add a Scheduler task and choose a computer. Later stages can run independently, wait for earlier work, or use its output as input.'),
        note('For example, start with molecular dynamics. Add a distance analysis and select the dynamics stage as its input folder.'))
      const example=cpuValidation()
      const mode=spec(example.stages[0])?.fields.find(f=>f.key==='mode')
      if(mode&&example.stages.every(s=>!mode.options||mode.options.includes(s.params.mode))){
        detail.append(line(button('cpCpuCheck','CPU check',()=>{
          if(!discard())return
          load({plan:example})
          report('Both stages use this computer. To switch, allow a destination and use Edit task. Review both destinations before starting.')
        },'outline'),note('Load a local example with a full panel followed by an installation check.')))
      }
    }
    const save=button('cpSave','Save draft',async()=>{
      readPlan(plan,catalog.types)
      const saved=await request('save',{id:draft,plan})
      draft=saved.id
      dirty=false
      data=await request('list')
      render('edit','cpSave')
      report('Draft saved in Compute Scheduler.')
    },'outline')
    const review=button('cpPreview','Review plan',async()=>{
      report('Checking tasks, files and budgets…')
      preview=await request('preview',{plan})
      render('preview','cpConfirm')
    },'primary')
    review.disabled=!plan.stages.length
    actions.append(summary,save,review)
  }

  function review(){
    body.append(el('h3',plan.name+' · '+amounts(preview.computeHours,preview.storageMB)),
      note('Plan budget   '+amounts(plan.computeHours,plan.storageMB)),
      note('Allowed destinations   '+plan.targets.map(where).join(', ')))
    const table=box('cpTable')
    for(const s of preview.stages){
      const row=box('cpRow',box('',el('b',s.id+' · '+s.name),note(spec(s).title),params(plan.stages.find(t=>t.id===s.id))),
        box('',el('b',s.depends.length?'After '+s.depends.join(', '):'Independent'),note(gates[s.gate])),
        box('',el('b',where(s.target)),note(amounts(s.computeHours,s.storageMB))))
      table.append(row)
    }
    body.append(table,...preview.warnings.map(note))
    const launch=button('cpLaunch','Start campaign',async()=>{
      report('Submitting to Scheduler…')
      const result=await request('launch',{token:preview.token,plan})
      runId=result.id
      preview=null
      dirty=false
      draft=''
      plan=blank()
      selected=''
      render('runs')
      data=await request('list')
      render('runs','cpRun')
      report(result.warning||'Submitted. The run keeps a copy of this plan.')
    },'primary')
    launch.disabled=true
    body.append(check('cpConfirm','I reviewed the tasks, inputs and permitted computers.',false,v=>{launch.disabled=!v}))
    actions.append(button('cpBack','Back to editor',()=>render('edit','cpPreview')),launch)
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
    const operate=async(op,stage)=>{
      const result=await request(op,{id:runId,stage})
      data=await request('list')
      render('runs','cpRun')
      report(result.warning||'Request saved.')
    }
    for(const s of run.stages){
      const controls=line()
      if(s.taskId)controls.append(button('cpOutput-'+s.id,'Output',()=>io.compute('open',{id:s.taskId,what:'output'})))
      if(!monitor&&s.state==='Review'&&run.state!=='Paused')
        controls.append(button('cpApprove-'+s.id,'Approve stage',async()=>{
          if(confirm('Release dependents of '+s.name+' after reviewing its results?'))await operate('approve',s.id)
        },'primary'))
      const row=box('cpRun',line(el('h3',s.id+' · '+s.name),el('b',s.state+' · '+format(s.progress)+'%'),controls),
        bar(s.progress,s.name),note('Worker   '+where(s.worker)+(s.taskId?'   /   Task '+s.taskId.slice(0,8):'   /   No task assigned')),
        note('Checkpoint   '+(s.checkpoint||'None verified')+(s.analysis?'   /   Analysis   '+s.analysis:'')))
      if(s.reason)row.append(el('p',s.reason,['Blocked','Failed','Cancelled'].includes(s.state)?'cpError':''))
      body.append(row)
    }
    if(monitor){
      actions.append(button('cpManage','Manage campaigns',()=>{monitor=false;render('runs','cpRun')},'outline'))
      return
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
    const top=body.scrollTop
    const origin=document.activeElement?.id
    page=next
    nav.replaceChildren()
    body.replaceChildren()
    actions.replaceChildren()
    if(!monitor){
      for(const [key,title] of [['edit','Plan editor'],['runs','Runs']]){
        const btn=button('cpTab-'+key,title,async()=>{
          if(key==='runs')data=await request('list')
          render(key,'cpTab-'+key)
        })
        btn.setAttribute('aria-pressed',String(key==='runs'?page==='runs':page!=='runs'))
        nav.append(btn)
      }
    }else nav.append(el('span','Read-only monitor','cpNote'))
    if(page==='edit')editor()
    else if(page==='preview')review()
    else runs()
    if(same)body.scrollTop=top
    else body.scrollTop=0
    const target=focus||origin
    if(target&&dialog.contains(document.getElementById(target)))document.getElementById(target).focus({preventScroll:!focus})
  }

  async function refresh(){
    catalog=await io.compute('request',{action:'catalog'})
    data=await request('list')
    if(dialog.open)render()
  }
  const reload=button('cpRefresh','Refresh',refresh)
  const header=box('cpHeader',heading,nav,reload,button('cpClose','Close',close))
  dialog.append(header,body,box('cpFooter',status,actions))
  body.tabIndex=0
  body.setAttribute('aria-label','Campaign details')
  dialog.oncancel=e=>{e.preventDefault();if(!busy)close()}
  for(const name of ['click','keydown','beforeinput'])dialog.addEventListener(name,e=>{
    if(busy){e.preventDefault();e.stopPropagation()}
  },true)
  document.body.append(dialog)
  const done=new Promise(resolve=>dialog.onclose=()=>{clearInterval(timer);dialog.remove();resolve()})
  dialog.showModal()
  await use(async()=>{
    await refresh()
    dialog.querySelector(monitor?'#cpRun':'#cpName')?.focus()
  })
  if(dialog.open)timer=setInterval(async()=>{
    if(page!=='runs'||busy||refreshing||!catalog||document.hidden)return
    refreshing=true
    try{
      const result=await request('list')
      if(!busy&&page==='runs'&&dialog.open&&JSON.stringify(result)!==JSON.stringify(data)){
        data=result
        render()
      }
    }catch(e){report(e.message,true)}
    finally{refreshing=false}
  },6500)
  return done
}
