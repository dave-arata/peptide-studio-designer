import {listSketchMotion,queueSketchMotion,readSketchMotion,contrastSketchMotion} from './sketch-motion.js'
import {csv} from './reports.js'

const el=(tag,...items)=>{const node=document.createElement(tag);node.append(...items);return node}
const block=(name,...items)=>{const node=el('div',...items);node.className=name;return node}
const line=(...items)=>block('prLine',...items)
const small=text=>el('small',text)
const num=value=>value.toFixed(3)
const signed=value=>(value>=.0005?'+':'')+num(value)
const replicaLabel=r=>r.runs.length+' run'+(r.runs.length===1?'':'s')+' · '+r.framesPerRun+' frames per run · '+r.firstPs+'–'+r.lastPs+' ps · every '+r.stepPs+' ps'
const stamp=(id,node)=>{node.id='prMotion'+id;return node}
const estimate=r=>num(r.mean)+(r.sd==null?'': ' ± '+num(r.sd))

function motionCSV(data){
  const comparisons=!!data.start
  const rows=[['revision','dynamics','analysis','trajectory_sha256','first_ps','last_ps','step_ps','frames_per_run','site','residue','replica','rmsf_A','mean_A','sample_sd_A','edited_minus_start_A']]
  for(const report of comparisons?[data.start,data.current]:[data]){
    report.sites.forEach((s,i)=>report.runs.forEach((run,j)=>rows.push([
      report.revision,report.id,report.job,report.trajectory,report.firstPs,report.lastPs,report.stepPs,
      report.framesPerRun,s.site,s.name,run,s.values[j],s.mean,s.sd,report===data.current?data.sites[i].delta:null
    ])))
  }
  return csv(rows)
}

export async function mountSketchMotion({pane,io,doc,check,save,locate,route,button,table}){
  let epoch=0,submitting=false
  const status=stamp('Status',small(''))
  status.setAttribute('role','status')
  const controls=block('prMotionChoices'),out=stamp('Results',block('prMotionResults')),history=el('details')
  const refresh=stamp('Refresh',button('Refresh',()=>load()))
  const active=id=>{
    if(id!==epoch||!pane.isConnected||!pane.closest('dialog')?.open)return false
    check()
    return true
  }
  const reset=()=>{status.textContent='';out.replaceChildren();return ++epoch}
  const fail=(id,e)=>{
    if(id===epoch){
      out.replaceChildren()
      status.textContent=e.message
    }
  }
  pane.replaceChildren(
    line(el('h3','Backbone motion'),refresh,button('Open Scheduler',()=>route('queue'))),
    small('Compare how far each Cα atom moves around its average position during a simulation. Higher RMSF means more movement after alignment.'),
    controls,status,out,history)
  function show(data,id){
    const pair=!!data.start,b=pair?data.current:data
    const download=(label,ext)=>stamp(ext.toUpperCase(),button(label,async()=>{
      if(!active(id))return
      const content=ext==='csv'?motionCSV(data):JSON.stringify(data,null,2)
      if(await save('sketch-motion.'+ext,content)&&active(id))status.textContent='Saved '+ext.toUpperCase()+' with simulation IDs and per-run measurements.'
    }))
    const max=Math.max(.000001,...b.sites.map(s=>s.mean),...(pair?data.start.sites.map(s=>s.mean):[]))
    function measure(site,initial){
      const bar=el('i')
      bar.style.width=100*site.mean/max+'%'
      bar.setAttribute('aria-hidden','true')
      const cell=block('prMotionMeter'+(initial?' initial':''),estimate(site),bar)
      cell.title=b.runs.map((n,j)=>'Run '+n+' · '+num(site.values[j])+' Å').join('\n')
      return cell
    }
    const labels=['Position',...(pair?['Original · Å','Edited · Å','Change · Å']:['RMSF · Å']),...(b.role==='start'?[]:['Designer'])]
    const rows=b.sites.map((s,i)=>{
      const a=pair&&data.start.sites[i]
      const name=(a&&a.name!==s.name?a.name+' → ':'')+s.name
      const row=[s.address+'  '+name]
      if(pair)row.push(measure(a,true),measure(s,false),signed(data.sites[i].delta))
      else row.push(measure(s,false))
      if(b.role!=='start'){
        const view=locate([s.ri])
        view.setAttribute('aria-label','Locate '+s.address+' '+s.name+' in 3D')
        row.push(view)
      }
      return row
    })
    const list=block('prList',table('Aligned Cα motion by residue',labels,rows))
    list.tabIndex=0
    out.replaceChildren(
      line(el('h3',pair?'Original vs revision '+b.revision:'Revision '+b.revision),small(replicaLabel(b)),download('Per-run CSV','csv'),download('Save report…','json')),
      small((b.runs.length>1?'Mean ± sample SD across runs.':'One run. Between-run SD unavailable.')+(pair?' Change = edited minus original.':'')+' Bars use a common scale up to '+num(max)+' Å.'),
      ...data.warnings.map(w=>block('prHint',w)),list,
      el('details',el('summary','Alignment and interpretation'),...data.limitations.map(s=>el('p',s))))
  }
  async function read(a,b){
    const id=reset()
    status.textContent='Checking simulation settings and results…'
    try{
      if(!active(id))return
      const result=await (b?contrastSketchMotion(io,doc,a,b):readSketchMotion(io,doc,a))
      if(!active(id))return
      status.textContent=''
      show(result,id)
    }catch(e){fail(id,e)}
  }
  function choices(items){
    const pair=stamp('Compare',button('Compare motion',()=>read(start(),current())))
    function choose(role,label){
      const select=stamp(role,el('select'))
      select.setAttribute('aria-label',label+' analysis')
      const available=[]
      for(const item of items){
        if(!item.token||(item.role==='start')!==(role==='Start'))continue
        for(const j of item.jobs){
          if(j.state!=='Complete'||j.settings?.partner)continue
          const title=item.name+' · '+j.id.slice(0,8)
          available.push({id:item.id,token:item.token,job:j.id})
          select.add(new Option(title,String(available.length-1)))
        }
      }
      select.onchange=reset
      const selected=()=>available[select.selectedIndex]
      const view=stamp('View'+role,button('View',()=>read(selected())))
      view.setAttribute('aria-label','View '+label.toLowerCase()+' motion')
      if(!available.length){
        select.add(new Option('No completed analysis',''))
        select.disabled=view.disabled=true
      }
      controls.append(line(el('label',label,select),view))
      return selected
    }
    const start=doc.cursor?choose('Start','Original'):()=>null
    const current=choose('Current',doc.cursor?'Edited':'Original')
    if(doc.cursor){
      pair.disabled=!start()||!current()
      controls.append(pair)
    }
    return !!start()||!!current()
  }
  function simulation(row){
    const info=row.error||(!row.token?row.state:row.replicas.length+' run(s) · '+row.production+' ps · saved every '+row.stride+' ps')
    const name=el('strong','r'+row.revision+' · '+row.name)
    const states=row.jobs.map(j=>j.id.slice(0,8)+' · '+j.state).join(' / ')
    const record=block('prMotionTask',line(name,small(info)),small(states?'Analyses · '+states:'No replica analyses'))
    if(row.token){
      const add=button('Queue Cα analysis',async()=>{
        if(submitting)return
        check()
        const id=reset()
        submitting=add.disabled=refresh.disabled=true
        status.textContent='Checking for an existing analysis…'
        try{
          const job=await queueSketchMotion(io,doc,row)
          if(active(id))status.textContent='Analysis '+job.id.slice(0,8)+' · '+job.state+(job.state==='Held'?'. Release it in Scheduler to start.':'. Refresh for the latest state.')
          await io.pane?.('refresh')
        }catch(e){fail(id,e)}
        finally{refresh.disabled=add.disabled=submitting=false}
      })
      add.dataset.agentJob='new'
      add.setAttribute('aria-label','Queue Cα analysis for '+row.name+' revision '+row.revision)
      record.firstChild.append(add)
    }
    return record
  }
  async function load(){
    if(submitting)return
    const id=reset()
    controls.replaceChildren()
    history.hidden=true
    status.textContent='Checking linked simulations…'
    try{
      if(!active(id))return
      const items=await listSketchMotion(io,doc)
      if(!active(id))return
      const ready=choices(items)
      status.textContent=ready?'':items.length?'Choose a completed simulation below to analyze. Refresh after the analysis finishes.':'Run Dynamics from this peptide entry, then return here. To compare revisions, simulate the original and edited drafts with matching settings.'
      history.hidden=!items.length
      history.open=!ready
      history.replaceChildren(el('summary','Linked simulations · '+items.length),
        small('Queue Cα analysis uses all saved production frames, runs and Cα fit sites. New local analyses start held in Scheduler.'),
        ...items.map(simulation))
    }catch(e){fail(id,e)}
  }
  await load()
}
