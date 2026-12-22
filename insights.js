import {csv} from './reports.js'

const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—'
const sign=(x,n=2)=>(x>0?'+':'')+fmt(x,n)
// Two-sided 95% t critical values, scipy.stats.t.ppf(.975, df), df=1..62.
const t975=[12.70620474, 4.30265273, 3.18244631, 2.77644511, 2.57058184, 2.44691185, 2.36462425, 2.30600414, 2.26215716, 2.22813885, 2.20098516, 2.17881283, 2.16036866, 2.14478669, 2.13144955, 2.1199053, 2.10981558, 2.10092204, 2.09302405, 2.08596345, 2.07961384, 2.07387307, 2.06865761, 2.06389856, 2.05953855, 2.05552944, 2.05183052, 2.04840714, 2.04522964, 2.04227246, 2.03951345, 2.03693334, 2.0345153, 2.03224451, 2.03010793, 2.028094, 2.02619246, 2.02439416, 2.02269092, 2.02107539, 2.01954097, 2.0180817, 2.0166922, 2.01536757, 2.01410339, 2.0128956, 2.01174051, 2.01063476, 2.00957524, 2.00855911, 2.00758377, 2.00664681, 2.005746, 2.00487929, 2.00404478, 2.00324072, 2.00246546, 2.00171748, 2.00099538, 2.00029782, 1.99962358, 1.99897152]
export function replicaInterval(delta,sdA,sdB,nA,nB) {
  if(![delta,sdA,sdB].every(Number.isFinite)||sdA<0||sdB<0||
     ![nA,nB].every(n=>Number.isInteger(n)&&n>=2&&n<=32))return null
  const a=sdA**2/nA,b=sdB**2/nB,se=Math.sqrt(a+b)
  if(!se)return null
  const df=(a+b)**2/(a**2/(nA-1)+b**2/(nB-1))
  const critical=t975[Math.min(t975.length,Math.floor(df+1e-10))-1]
  return {se,df,low:delta-critical*se,high:delta+critical*se}
}
const intervalText=(x,d)=>x.interval?fmt(x.interval.low,d)+' to '+fmt(x.interval.high,d):'—'
const difference=(x,y,i,j,a,b)=>{
  const delta=y.mean[j]-x.mean[i],sdA=x.sd?.[i]??null,sdB=y.sd?.[j]??null
  const independent=a.params?.parent!==b.params?.parent&&a.trajectory!==b.trajectory
  return {meanA:x.mean[i],meanB:y.mean[j],delta,sdA,sdB,
    interval:independent?replicaInterval(delta,sdA,sdB,a.replicas.length,b.replicas.length):null}
}

export function contrast(a,b) {
  const map=new Map(b.sites.map((r,i)=>[r.site,i]))
  if(new Set(a.sites.map(r=>r.site)).size!==a.sites.length||map.size!==a.sites.length||map.size!==b.sites.length||!!a.occupancy!==!!b.occupancy)
    throw Error('Incompatible measurements.')
  return a.sites.map(({site,residue},i)=>{
    const j=map.get(site)
    if(j===undefined)throw Error('Missing comparison site '+site)
    return {site,from:residue,to:b.sites[j].residue,rmsf:difference(a.rmsf,b.rmsf,i,j,a,b),
      contact:a.occupancy?difference(a.occupancy,b.occupancy,i,j,a,b):null,i,j}
  })
}

export function contrastCSV(a,b) {
  const header=['source_A','source_B','site','residue_A','residue_B','metric','units','mean_A','mean_B','B_minus_A',
    'sample_sd_A','sample_sd_B','delta_se','welch_df','delta_95_low','delta_95_high','values_A_by_replica','values_B_by_replica','first_ps','last_ps','step_ps','sha256_A','sha256_B']
  const rows=[header]
  for(const row of contrast(a,b))for(const metric of ['rmsf','contact']) {
    const x=row[metric]
    if(!x)continue
    const values=(r,index)=>r.replicas.map(run=>'R'+run.replica+'='+(
      metric==='rmsf'?run.rmsf[index]:run.hits[index]*100/run.count)).join(' ')
    rows.push([a.params.parent,b.params.parent,row.site,row.from,row.to,metric,metric==='rmsf'?'Å':'%',
      x.meanA,x.meanB,x.delta,x.sdA,x.sdB,x.interval?.se,x.interval?.df,x.interval?.low,x.interval?.high,values(a,row.i),values(b,row.j),
      a.replicas[0].first,a.replicas[0].last,a.stepPs,a.trajectory,b.trajectory])
  }
  return csv(rows)
}

function node(tag,label,cls='') {
  const el=document.createElement(tag)
  el.textContent=label
  el.className=cls
  return el
}
function button(text,handler,id) {
  const b=node('button',text,'outline')
  if(id)b.id=id
  b.onclick=handler
  return b
}
function table(host,columns,rows) {
  const wrap=node('div','','insGrid'),t=document.createElement('table')
  const head=t.createTHead().insertRow()
  for(const name of columns)head.append(node('th',name))
  const body=t.createTBody()
  for(const values of rows) {
    const row=body.insertRow()
    for(const value of values)row.insertCell().append(value)
  }
  wrap.append(t)
  host.append(wrap)
}

export function insights({host,io,data,variants,devices,job,call,jump,close}) {
  host.replaceChildren()
  const d=data.diagnostics
  if(!d) {
    host.append(node('p','This earlier analysis has no sampling diagnostics. Reuse its settings to run the current analysis.','hint'))
    return
  }
  const menu=node('div','','insMenu'),panel=node('div','','insPanel')
  host.append(menu,panel)
  let view=0
  function tab(title,id,show) {
    const control=button(title,()=>{
      const opened=control.getAttribute('aria-pressed')==='true'
      for(const c of menu.children)c.setAttribute('aria-pressed','false')
      panel.replaceChildren()
      view++
      if(!opened){control.setAttribute('aria-pressed','true');show(view)}
    },id)
    menu.append(control)
  }
  tab('Sampling','insSampling',()=>{
    panel.append(node('p',d.times.length+' observations per replica · every '+data.stepPs*d.every+
      ' ps. ESS estimates independent observations. Split R̂ compares runs and their halves. Values above 1 suggest disagreement. Constant or short traces can give no estimate.','hint'))
    const metric=document.createElement('select')
    metric.add(new Option('Cα distance from input (Å)','motion'))
    if(d.contacts)metric.add(new Option('Contact indicator (%)','contacts'))
    const runs=document.createElement('select')
    data.replicas.forEach((r,i)=>runs.add(new Option('Replica '+r.replica,String(i))))
    const holder=node('div','')
    panel.append(metric,runs,holder)
    const render=()=>{
      const info=d[metric.value],r=+runs.value
      holder.replaceChildren()
      table(holder,['Residue','ESS','Split R̂','Late − early'],data.sites.map((s,i)=>[
        s.site+' '+s.residue,fmt(info.ess[r][i],1),fmt(info.rhat[i],3),sign(info.drift[r]?.[i])]))
    }
    runs.onchange=metric.onchange=render
    render()
    panel.append(node('p','Drift compares second and first half means. Check units above. Contact differences use percentage points. Agreement here cannot establish convergence.','hint'))
  })
  if(d.clusters)tab('Conformations','insGroups',()=>{
    const c=d.clusters
    panel.append(node('p',c.samples+' observations · every '+data.stepPs*d.every+
      ' ps. Select a representative to jump to the recorded frame nearest that cluster’s mean. Spread is the Cα RMS distance from the cluster mean.','hint'))
    table(panel,['Group','Share','Spread (Å)','Counts by run','Representative'],
      c.groups.map(g=>[String(g.cluster),fmt(100*g.count/c.samples,1)+'%',fmt(g.spreadA,3),
        g.counts.map((count,i)=>'R'+data.replicas[i].replica+' '+count).join(' · '),
        button('R'+g.replica+' · '+g.timePs+' ps',()=>{close();jump(g)})]))
    panel.append(button('Save cluster assignments',async()=>{
      const rows=[['source_job','replica','production_ps','cluster','representative','trajectory_sha256']]
      data.replicas.forEach((r,i)=>d.times.forEach((time,j)=>{
        const id=c.membership[i][j],g=c.groups[id-1]
        rows.push([data.params.parent,r.replica,time,id,Number(r.replica===g.replica&&time===g.timePs),data.trajectory])
      }))
      try{await io.write('csv','Conformations',csv(rows),null)}catch(e){panel.append(node('p',e.message,'ensError'))}
    }))
  })
  tab('Compare jobs','insCompare',token=>{
    panel.append(node('p','A is this trajectory. Choose B to compare the same sites, sampling window and settings. Each job contributes its own replica mean.','hint'))
    if(!variants.length) {
      panel.append(node('p','Complete another Designer dynamics job to compare variants.'))
      return
    }
    const select=document.createElement('select'),target=document.createElement('select')
    for(const v of variants)select.add(new Option(v.name+' · '+v.id.slice(0,8),v.id))
    for(const device of devices)target.add(new Option(device.name,device.id))
    target.value='local'
    select.id='insOther'
    const reply=node('div','')
    const match=button('Find comparison',()=>check(false),'insFind')
    const controls=node('div','','insControls')
    controls.append(select,match)
    panel.append(controls,reply)
    select.onchange=()=>reply.replaceChildren()
    async function check(queue) {
      match.disabled=select.disabled=true
      reply.replaceChildren(node('p','Checking protocols and site identities…'))
      try {
        const r=await call(queue?'pair':'match',{other:select.value,job:job.id,target:target.value})
        if(view!==token)return
        reply.replaceChildren()
        if(r.state==='New') {
          reply.append(node('p','Matched '+r.replicas+' replicas. A new analysis will be held for review.'),target,
            button('Queue matching analysis',()=>check(true),'insPair'))
        } else if(r.state!=='Complete'||!r.result) {
          reply.append(node('p','Matching analysis · '+r.state),button('Show in Scheduler',async()=>{
            await io.pane('show',{id:r.id})
            close()
          }))
        } else {
          const b=r.result,rows=contrast(data,b)
          const count=rows.filter(r=>r.from!==r.to).length
          reply.append(node('p','B − A · '+data.replicas.length+' vs '+b.replicas.length+' replicas · '+count+' substituted site'+(count===1?'':'s')+'. CSV includes individual replicas and SD.','hint'))
          reply.append(node('p','95% intervals use between-replica variation and assume independent runs. A dash means insufficient runs, identical sources or no observed variation. Interpret small samples cautiously.','hint'))
          const columns=['Site','A → B','A (Å)','B (Å)','Δ RMSF (Å)','95% interval (Å)']
          if(data.occupancy)columns.push('A %','B %','Δ pp','95% interval (pp)')
          table(reply,columns,rows.map(r=>[r.site,r.from===r.to?r.from:r.from+' → '+r.to,
            fmt(r.rmsf.meanA,3),fmt(r.rmsf.meanB,3),sign(r.rmsf.delta,3),intervalText(r.rmsf,3),
            ...(r.contact?[fmt(r.contact.meanA,1),fmt(r.contact.meanB,1),sign(r.contact.delta,1),intervalText(r.contact,1)]:[])]))
          reply.append(button('Save comparison CSV',async()=>{
            try {await io.write('csv','Variant comparison',contrastCSV(data,b),null)}
            catch(error){reply.append(node('p',error.message,'ensError'))}
          }))
          for(const warning of b.warnings)reply.append(node('p','B · '+warning,'hint'))
        }
      } catch(e) {reply.replaceChildren(node('p',e.message,'ensError'))}
      finally {match.disabled=select.disabled=false}
    }
  })
}
